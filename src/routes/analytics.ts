import { Router, Request, Response, NextFunction } from 'express';
import { authenticate } from '../middleware/auth';
import { db } from '../config/database';
import { DateTime } from 'luxon';

const router = Router();
router.use(authenticate);

// Tendências dos últimos 3 meses por categoria
router.get('/trends', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const now = DateTime.now().setZone('America/Sao_Paulo');
    const { rows } = await db.query(
      `SELECT
         TO_CHAR(DATE_TRUNC('month', date), 'YYYY-MM') AS mes,
         categoria,
         tipo,
         SUM(valor) AS total,
         COUNT(*) AS qtd
       FROM transactions
       WHERE user_id = $1
         AND date >= (DATE_TRUNC('month', NOW()) - INTERVAL '2 months')
       GROUP BY DATE_TRUNC('month', date), categoria, tipo
       ORDER BY mes DESC, total DESC`,
      [req.user!.sub]
    );

    // Agrupa por mês
    const byMonth: Record<string, { entradas: number; saidas: number; categorias: Record<string, number> }> = {};
    for (const r of rows) {
      if (!byMonth[r.mes]) byMonth[r.mes] = { entradas: 0, saidas: 0, categorias: {} };
      if (r.tipo === 'entrada') byMonth[r.mes].entradas += Number(r.total);
      else {
        byMonth[r.mes].saidas += Number(r.total);
        byMonth[r.mes].categorias[r.categoria] = (byMonth[r.mes].categorias[r.categoria] || 0) + Number(r.total);
      }
    }

    res.json({ months: byMonth, raw: rows });
  } catch (err) { next(err); }
});

// Anomalias de gasto (comparado à média dos 3 meses anteriores)
router.get('/anomalies', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { rows } = await db.query(
      `WITH historico AS (
         SELECT categoria,
           AVG(mensal) AS media,
           STDDEV(mensal) AS desvio
         FROM (
           SELECT categoria, DATE_TRUNC('month', date) AS mes, SUM(valor) AS mensal
           FROM transactions
           WHERE user_id = $1 AND tipo = 'saida'
             AND date >= DATE_TRUNC('month', NOW()) - INTERVAL '3 months'
             AND date < DATE_TRUNC('month', NOW())
           GROUP BY categoria, DATE_TRUNC('month', date)
         ) sub
         GROUP BY categoria
       ),
       atual AS (
         SELECT categoria, SUM(valor) AS gasto_atual
         FROM transactions
         WHERE user_id = $1 AND tipo = 'saida'
           AND date >= DATE_TRUNC('month', NOW())
         GROUP BY categoria
       )
       SELECT
         a.categoria,
         a.gasto_atual,
         h.media,
         h.desvio,
         ROUND(((a.gasto_atual - h.media) / NULLIF(h.media, 0)) * 100) AS variacao_pct
       FROM atual a
       JOIN historico h ON h.categoria = a.categoria
       WHERE a.gasto_atual > h.media * 1.3
       ORDER BY variacao_pct DESC`,
      [req.user!.sub]
    );

    res.json(rows.map((r: Record<string, unknown>) => ({
      categoria: r.categoria,
      gasto_atual: Number(r.gasto_atual),
      media_historica: Number(r.media),
      variacao_pct: Number(r.variacao_pct),
      nivel: Number(r.variacao_pct) > 80 ? 'critico' : 'atencao',
    })));
  } catch (err) { next(err); }
});

// Recomendações de economia baseadas nos dados reais
router.get('/recommendations', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { rows } = await db.query(
      `SELECT
         categoria,
         SUM(valor) AS total_mes,
         COUNT(*) AS qtd_transacoes,
         AVG(valor) AS ticket_medio
       FROM transactions
       WHERE user_id = $1 AND tipo = 'saida'
         AND date >= DATE_TRUNC('month', NOW())
       GROUP BY categoria
       ORDER BY total_mes DESC
       LIMIT 10`,
      [req.user!.sub]
    );

    const recommendations: Array<{ categoria: string; dica: string; potencial_economia: number }> = [];

    for (const r of rows) {
      const total = Number(r.total_mes);
      const qtd = Number(r.qtd_transacoes);
      const ticket = Number(r.ticket_medio);

      if (r.categoria === 'Alimentação' && total > 800) {
        recommendations.push({
          categoria: r.categoria,
          dica: `Você gastou R$ ${total.toFixed(2)} em alimentação. Preparar refeições em casa 2x por semana pode economizar até R$ ${(total * 0.2).toFixed(2)}/mês.`,
          potencial_economia: total * 0.2,
        });
      } else if (r.categoria === 'Corridas' && total > 300) {
        recommendations.push({
          categoria: r.categoria,
          dica: `R$ ${total.toFixed(2)} em corridas (${qtd}x, média R$ ${ticket.toFixed(2)}). Considere transporte público ou bicicleta para trajetos curtos.`,
          potencial_economia: total * 0.3,
        });
      } else if (r.categoria === 'Lazer' && total > 500) {
        recommendations.push({
          categoria: r.categoria,
          dica: `R$ ${total.toFixed(2)} em lazer este mês. Definir um orçamento fixo para essa categoria pode ajudar a controlar os gastos.`,
          potencial_economia: total * 0.25,
        });
      }
    }

    res.json(recommendations);
  } catch (err) { next(err); }
});

// Comparativo mensal (este mês vs mês anterior)
router.get('/monthly-comparison', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { rows } = await db.query(
      `SELECT
         TO_CHAR(DATE_TRUNC('month', date), 'YYYY-MM') AS mes,
         SUM(CASE WHEN tipo='entrada' THEN valor ELSE 0 END) AS entradas,
         SUM(CASE WHEN tipo='saida' THEN valor ELSE 0 END) AS saidas,
         COUNT(*) AS total_transacoes
       FROM transactions
       WHERE user_id = $1
         AND date >= DATE_TRUNC('month', NOW()) - INTERVAL '1 month'
       GROUP BY DATE_TRUNC('month', date)
       ORDER BY mes`,
      [req.user!.sub]
    );

    const result = rows.map((r: Record<string, unknown>) => ({
      mes: r.mes,
      entradas: Number(r.entradas),
      saidas: Number(r.saidas),
      saldo: Number(r.entradas) - Number(r.saidas),
      total_transacoes: Number(r.total_transacoes),
    }));

    let variacao_saidas = null;
    if (result.length === 2) {
      variacao_saidas = Math.round(((result[1].saidas - result[0].saidas) / result[0].saidas) * 100);
    }

    res.json({ meses: result, variacao_saidas_pct: variacao_saidas });
  } catch (err) { next(err); }
});

export default router;
