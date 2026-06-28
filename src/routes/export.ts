import { Router, Request, Response, NextFunction } from 'express';
import { authenticate } from '../middleware/auth';
import { db } from '../config/database';
import { AppError } from '../middleware/errorHandler';
import { sugerirCategoria } from '../services/autoCategorize';
import { VALID_CATEGORIES } from '../types';
import { DateTime } from 'luxon';

const router = Router();
router.use(authenticate);

// Export CSV do extrato
router.get('/csv', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { start, end, categoria } = req.query as Record<string, string>;
    let query = `SELECT date, tipo, valor, categoria, descricao FROM transactions WHERE user_id = $1`;
    const params: unknown[] = [req.user!.sub];
    let i = 2;
    if (start) { query += ` AND date >= $${i++}`; params.push(start); }
    if (end) { query += ` AND date <= $${i++}`; params.push(end + 'T23:59:59-03:00'); }
    if (categoria) { query += ` AND categoria = $${i++}`; params.push(categoria); }
    query += ' ORDER BY date DESC';

    const { rows } = await db.query(query, params);

    const header = 'Data,Tipo,Valor,Categoria,Descrição\n';
    const csvRows = rows.map((r: Record<string, unknown>) => {
      const date = DateTime.fromISO(r.date as string).setZone('America/Sao_Paulo').toFormat('dd/MM/yyyy');
      const valor = Number(r.valor).toFixed(2).replace('.', ',');
      const descricao = `"${String(r.descricao || '').replace(/"/g, '""')}"`;
      return `${date},${r.tipo},${valor},${r.categoria},${descricao}`;
    }).join('\n');

    const csv = header + csvRows;

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="extrato-regis-${DateTime.now().toFormat('yyyy-MM-dd')}.csv"`);
    res.send('﻿' + csv); // BOM para Excel reconhecer UTF-8
  } catch (err) { next(err); }
});

// Import CSV do extrato bancário
router.post('/csv/import', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { rows: csvRows, preview_only = false } = req.body as {
      rows: Array<{ date: string; descricao: string; valor: number; tipo?: string }>;
      preview_only?: boolean;
    };

    if (!Array.isArray(csvRows) || csvRows.length === 0) {
      throw new AppError('rows é obrigatório e deve ser um array', 400);
    }

    const processed = csvRows.map((row) => {
      const sugestao = sugerirCategoria(row.descricao);
      const categoria = sugestao.categoria || 'Diversos';
      const tipo = row.tipo || (row.valor >= 0 ? 'entrada' : 'saida');
      const valor = Math.abs(row.valor);
      return {
        date: row.date,
        descricao: row.descricao,
        valor,
        tipo,
        categoria,
        categoria_confianca: sugestao.confianca,
        categoria_sugerida: sugestao.categoria,
      };
    });

    if (preview_only) {
      return res.json({
        total: processed.length,
        preview: processed.slice(0, 20),
        categorias_nao_identificadas: processed.filter(r => r.categoria_confianca === 'baixa').length,
      });
    }

    // Importa em batch
    let importados = 0;
    let erros = 0;
    for (const row of processed) {
      try {
        const categoriaFinal = VALID_CATEGORIES.includes(row.categoria as never)
          ? row.categoria
          : 'Diversos';
        await db.query(
          `INSERT INTO transactions (user_id, tipo, valor, categoria, descricao, date)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT DO NOTHING`,
          [req.user!.sub, row.tipo, row.valor, categoriaFinal, row.descricao, row.date]
        );
        importados++;
      } catch { erros++; }
    }

    res.json({
      message: `Importação concluída: ${importados} registros importados, ${erros} com erro.`,
      importados,
      erros,
    });
  } catch (err) { next(err); }
});

// Export PDF do extrato (gera HTML para o front converter com print())
router.get('/pdf', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { start, end } = req.query as Record<string, string>;
    const now = DateTime.now().setZone('America/Sao_Paulo');
    const startDate = start || now.startOf('month').toFormat('yyyy-MM-dd');
    const endDate = end || now.toFormat('yyyy-MM-dd');

    const [profile, transactions] = await Promise.all([
      db.query('SELECT name, email FROM profiles WHERE id = $1', [req.user!.sub]),
      db.query(
        `SELECT date, tipo, valor, categoria, descricao
         FROM transactions
         WHERE user_id = $1 AND date >= $2 AND date <= $3::date + INTERVAL '1 day'
         ORDER BY date DESC`,
        [req.user!.sub, startDate, endDate]
      ),
    ]);

    const user = profile.rows[0];
    const txns = transactions.rows;

    const totalEntradas = txns.filter((t: { tipo: string }) => t.tipo === 'entrada').reduce((s: number, t: { valor: number }) => s + Number(t.valor), 0);
    const totalSaidas = txns.filter((t: { tipo: string }) => t.tipo === 'saida').reduce((s: number, t: { valor: number }) => s + Number(t.valor), 0);
    const saldo = totalEntradas - totalSaidas;

    // Agrupa por categoria
    const porCategoria: Record<string, number> = {};
    for (const t of txns) {
      if ((t as { tipo: string }).tipo === 'saida') {
        const cat = (t as { categoria: string }).categoria;
        porCategoria[cat] = (porCategoria[cat] || 0) + Number((t as { valor: number }).valor);
      }
    }

    const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; font-family: Arial, sans-serif; }
  body { padding: 32px; color: #1a1a1a; font-size: 13px; }
  .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #7c3aed; padding-bottom: 16px; margin-bottom: 24px; }
  .logo { font-size: 22px; font-weight: 800; color: #7c3aed; }
  .periodo { color: #666; font-size: 12px; }
  .summary { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 16px; margin-bottom: 24px; }
  .summary-card { background: #f8f7ff; border-left: 4px solid #7c3aed; padding: 12px 16px; border-radius: 4px; }
  .summary-card .label { font-size: 11px; color: #666; text-transform: uppercase; letter-spacing: 0.05em; }
  .summary-card .value { font-size: 18px; font-weight: 700; margin-top: 4px; }
  .green { color: #16a34a; } .red { color: #dc2626; } .purple { color: #7c3aed; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 24px; }
  th { background: #7c3aed; color: white; padding: 8px 10px; text-align: left; font-size: 11px; text-transform: uppercase; }
  td { padding: 7px 10px; border-bottom: 1px solid #f0f0f0; font-size: 12px; }
  tr:nth-child(even) td { background: #fafafa; }
  .cat-table { margin-top: 8px; }
  .cat-table td:last-child { text-align: right; }
  .footer { margin-top: 24px; text-align: center; color: #999; font-size: 11px; border-top: 1px solid #eee; padding-top: 12px; }
  @media print { body { padding: 16px; } }
</style>
</head>
<body>
<div class="header">
  <div>
    <div class="logo">Régis Assistente</div>
    <div class="periodo">Extrato de ${DateTime.fromISO(startDate).toFormat('dd/MM/yyyy')} a ${DateTime.fromISO(endDate).toFormat('dd/MM/yyyy')}</div>
    <div class="periodo">Usuário: ${user?.name || ''} — Gerado em ${now.toFormat('dd/MM/yyyy HH:mm')}</div>
  </div>
</div>

<div class="summary">
  <div class="summary-card"><div class="label">Total Entradas</div><div class="value green">R$ ${totalEntradas.toFixed(2)}</div></div>
  <div class="summary-card"><div class="label">Total Saídas</div><div class="value red">R$ ${totalSaidas.toFixed(2)}</div></div>
  <div class="summary-card"><div class="label">Saldo</div><div class="value ${saldo >= 0 ? 'green' : 'red'}">R$ ${saldo.toFixed(2)}</div></div>
</div>

<table>
  <thead><tr><th>Data</th><th>Descrição</th><th>Categoria</th><th>Tipo</th><th style="text-align:right">Valor</th></tr></thead>
  <tbody>
    ${txns.map((t: Record<string, unknown>) => `
    <tr>
      <td>${DateTime.fromISO(t.date as string).toFormat('dd/MM/yy')}</td>
      <td>${t.descricao || '-'}</td>
      <td>${t.categoria}</td>
      <td>${t.tipo === 'entrada' ? '📈 Entrada' : '📉 Saída'}</td>
      <td style="text-align:right;color:${t.tipo === 'entrada' ? '#16a34a' : '#dc2626'}">R$ ${Number(t.valor).toFixed(2)}</td>
    </tr>`).join('')}
  </tbody>
</table>

${Object.keys(porCategoria).length > 0 ? `
<strong>Saídas por Categoria</strong>
<table class="cat-table" style="margin-top:8px">
  <thead><tr><th>Categoria</th><th style="text-align:right">Total</th><th style="text-align:right">%</th></tr></thead>
  <tbody>
    ${Object.entries(porCategoria).sort((a,b)=>b[1]-a[1]).map(([cat, val]) => `
    <tr>
      <td>${cat}</td>
      <td style="text-align:right">R$ ${val.toFixed(2)}</td>
      <td style="text-align:right">${Math.round((val/totalSaidas)*100)}%</td>
    </tr>`).join('')}
  </tbody>
</table>` : ''}

<div class="footer">Régis Assistente Financeiro — falaregis.com — ${txns.length} transações no período</div>
</body></html>`;

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  } catch (err) { next(err); }
});

export default router;
