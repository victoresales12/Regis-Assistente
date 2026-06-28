/**
 * Executor de intents (Camadas 1 e 2).
 * Recebe um ClassifiedIntent com dados já extraídos e executa a operação
 * diretamente no banco, sem chamar IA.
 *
 * Retorna a resposta formatada em PT-BR pronta para enviar ao WhatsApp,
 * ou null se o intent não puder ser resolvido aqui (fallback para runAgent).
 */

import { db } from '../config/database';
import { Profile } from '../types';
import { ClassifiedIntent } from './intentClassifier';
import { DateTime } from 'luxon';

const BR = 'America/Sao_Paulo';
const now = () => DateTime.now().setZone(BR);

function brl(n: number) {
  return `R$ ${n.toFixed(2).replace('.', ',')}`;
}

function signo(tipo: string) {
  return tipo === 'entrada' ? '+' : '-';
}

// ─────────────────────────────────────────────────────────────
// GET_BALANCE
// ─────────────────────────────────────────────────────────────

async function handleGetBalance(userId: string): Promise<string> {
  const mes = now().toFormat('yyyy-MM');
  const { rows } = await db.query(
    `SELECT
       COALESCE(SUM(CASE WHEN tipo='entrada' THEN valor ELSE 0 END), 0) AS entradas,
       COALESCE(SUM(CASE WHEN tipo='saida'   THEN valor ELSE 0 END), 0) AS saidas
     FROM transactions
     WHERE user_id = $1 AND to_char(date, 'YYYY-MM') = $2`,
    [userId, mes]
  );

  const entradas = Number(rows[0].entradas);
  const saidas = Number(rows[0].saidas);
  const saldo = entradas - saidas;
  const emoji = saldo >= 0 ? 'verde' : 'vermelho';
  const sinal = saldo >= 0 ? '+' : '';

  return (
    `*Saldo de ${now().setLocale('pt-BR').toFormat('MMMM yyyy')}*\n\n` +
    `Entradas: *${brl(entradas)}*\n` +
    `Saidas:   *${brl(saidas)}*\n` +
    `─────────────\n` +
    `Saldo:    *${sinal}${brl(saldo)}*`
  );
}

// ─────────────────────────────────────────────────────────────
// GET_REPORT (geral)
// ─────────────────────────────────────────────────────────────

async function handleGetReport(
  userId: string,
  from: string,
  to: string
): Promise<string> {
  const { rows } = await db.query(
    `SELECT tipo, categoria,
       COALESCE(SUM(valor), 0) AS total,
       COUNT(*) AS qtd
     FROM transactions
     WHERE user_id = $1 AND date BETWEEN $2 AND $3
     GROUP BY tipo, categoria
     ORDER BY tipo, total DESC`,
    [userId, from, to]
  );

  if (!rows.length) return 'Nenhuma transacao encontrada nesse periodo.';

  const entradas = rows.filter(r => r.tipo === 'entrada');
  const saidas = rows.filter(r => r.tipo === 'saida');
  const totalEnt = entradas.reduce((s, r) => s + Number(r.total), 0);
  const totalSai = saidas.reduce((s, r) => s + Number(r.total), 0);

  let msg = `*Resumo ${from} → ${to}*\n\n`;

  if (saidas.length) {
    msg += `*Saidas* (${brl(totalSai)})\n`;
    saidas.slice(0, 5).forEach(r => {
      msg += `  • ${r.categoria}: ${brl(Number(r.total))}\n`;
    });
    if (saidas.length > 5) msg += `  (+ ${saidas.length - 5} categorias)\n`;
    msg += '\n';
  }

  if (entradas.length) {
    msg += `*Entradas* (${brl(totalEnt)})\n`;
    entradas.forEach(r => {
      msg += `  • ${r.categoria}: ${brl(Number(r.total))}\n`;
    });
    msg += '\n';
  }

  const saldo = totalEnt - totalSai;
  const sinal = saldo >= 0 ? '+' : '';
  msg += `Saldo do periodo: *${sinal}${brl(saldo)}*`;
  return msg;
}

// ─────────────────────────────────────────────────────────────
// GET_REPORT_CATEGORY
// ─────────────────────────────────────────────────────────────

async function handleGetReportCategory(
  userId: string,
  keyword: string,
  categoria: string | null,
  from: string,
  to: string
): Promise<string> {
  // Busca por categoria mapeada OU por descrição contendo o termo
  const { rows } = await db.query(
    `SELECT descricao, valor, date, tipo
     FROM transactions
     WHERE user_id = $1
       AND date BETWEEN $2 AND $3
       AND ($4::text IS NULL OR categoria = $4 OR descricao ILIKE '%' || $5 || '%')
     ORDER BY date DESC
     LIMIT 20`,
    [userId, from, to, categoria, keyword]
  );

  if (!rows.length) {
    return `Nenhum lancamento encontrado para "${keyword}" nesse periodo.`;
  }

  const total = rows.reduce((s, r) => s + (r.tipo === 'saida' ? Number(r.valor) : -Number(r.valor)), 0);
  const label = categoria || keyword;

  let msg = `*Gastos com ${label}*\n${from} → ${to}\n\n`;
  rows.slice(0, 8).forEach(r => {
    const d = DateTime.fromJSDate(new Date(r.date)).toFormat('dd/MM');
    msg += `${d} — ${r.descricao} — *${brl(Number(r.valor))}*\n`;
  });
  if (rows.length > 8) msg += `(+ ${rows.length - 8} transacoes)\n`;
  msg += `\nTotal: *${brl(Math.abs(total))}*`;
  return msg;
}

// ─────────────────────────────────────────────────────────────
// ADD_EXPENSE / ADD_INCOME
// ─────────────────────────────────────────────────────────────

async function handleAddTransaction(
  userId: string,
  tipo: 'saida' | 'entrada',
  valor: number,
  descricao: string,
  categoria: string | null,
  date: string
): Promise<string> {
  const cat = categoria || (tipo === 'entrada' ? 'Outros' : 'Outros');
  const dateTs = `${date}T12:00:00-03:00`;

  await db.query(
    `INSERT INTO transactions (user_id, tipo, valor, descricao, categoria, date)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [userId, tipo, valor, descricao, cat, dateTs]
  );

  const emoji = tipo === 'saida' ? 'Saida registrada' : 'Entrada registrada';
  const sinal = tipo === 'saida' ? '-' : '+';

  return (
    `*${emoji}*\n\n` +
    `${sinal} ${brl(valor)} — ${descricao}\n` +
    `Categoria: ${cat}\n` +
    `Data: ${DateTime.fromISO(dateTs).toFormat('dd/MM/yyyy')}`
  );
}

// ─────────────────────────────────────────────────────────────
// LIST_REMINDERS
// ─────────────────────────────────────────────────────────────

async function handleListReminders(userId: string): Promise<string> {
  const today = now().toFormat('yyyy-MM-dd');
  const { rows } = await db.query(
    `SELECT descricao, valor, due_date
     FROM reminders
     WHERE user_id = $1 AND status = 'pending' AND due_date >= $2
     ORDER BY due_date ASC
     LIMIT 10`,
    [userId, today]
  );

  if (!rows.length) return 'Nenhuma conta pendente por agora.';

  let msg = '*Contas a pagar*\n\n';
  rows.forEach(r => {
    const d = DateTime.fromJSDate(new Date(r.due_date)).toFormat('dd/MM');
    const val = r.valor ? ` — ${brl(Number(r.valor))}` : '';
    msg += `${d} — ${r.descricao}${val}\n`;
  });
  return msg.trim();
}

// ─────────────────────────────────────────────────────────────
// ADD_REMINDER
// ─────────────────────────────────────────────────────────────

async function handleAddReminder(
  userId: string,
  descricao: string,
  data: string,
  valor: number | null
): Promise<string> {
  await db.query(
    `INSERT INTO reminders (user_id, descricao, valor, due_date, status)
     VALUES ($1, $2, $3, $4, 'pending')`,
    [userId, descricao, valor || null, data]
  );

  const d = DateTime.fromISO(data).toFormat('dd/MM/yyyy');
  const val = valor ? ` (${brl(valor)})` : '';
  return `Lembrete criado: *${descricao}*${val} para ${d}`;
}

// ─────────────────────────────────────────────────────────────
// GET_BUDGET
// ─────────────────────────────────────────────────────────────

async function handleGetBudget(userId: string): Promise<string> {
  const mes = now().toFormat('yyyy-MM');
  const { rows } = await db.query(
    `SELECT b.categoria, b.valor_limite,
       COALESCE(SUM(CASE WHEN t.tipo='saida' THEN t.valor ELSE 0 END), 0) AS gasto_atual
     FROM budgets b
     LEFT JOIN transactions t ON t.user_id = b.user_id AND t.categoria = b.categoria
       AND to_char(t.date, 'YYYY-MM') = b.mes
     WHERE b.user_id = $1 AND b.mes = $2
     GROUP BY b.id, b.categoria, b.valor_limite
     ORDER BY b.categoria`,
    [userId, mes]
  );

  if (!rows.length) return 'Nenhum orcamento configurado para este mes.';

  let msg = `*Orcamentos — ${mes}*\n\n`;
  rows.forEach(r => {
    const gasto = Number(r.gasto_atual);
    const limite = Number(r.valor_limite);
    const pct = Math.round((gasto / limite) * 100);
    const bar = pct >= 100 ? 'ESTOURADO' : `${pct}%`;
    msg += `${r.categoria}: ${brl(gasto)} / ${brl(limite)} (${bar})\n`;
  });
  return msg.trim();
}

// ─────────────────────────────────────────────────────────────
// DISPATCHER
// ─────────────────────────────────────────────────────────────

export async function executeIntent(
  intent: ClassifiedIntent,
  profile: Profile
): Promise<string | null> {
  const { type, data } = intent;
  const userId = profile.id;

  try {
    switch (type) {
      case 'GET_BALANCE':
        return await handleGetBalance(userId);

      case 'GET_REPORT':
        return await handleGetReport(
          userId,
          data?.from as string,
          data?.to as string
        );

      case 'GET_REPORT_CATEGORY':
        return await handleGetReportCategory(
          userId,
          data?.keyword as string,
          data?.categoria as string | null,
          data?.from as string,
          data?.to as string
        );

      case 'ADD_EXPENSE':
        if (!data?.valor) return null;
        return await handleAddTransaction(
          userId, 'saida',
          data.valor as number,
          data.descricao as string,
          data.categoria as string | null,
          data.date as string
        );

      case 'ADD_INCOME':
        if (!data?.valor) return null;
        return await handleAddTransaction(
          userId, 'entrada',
          data.valor as number,
          data.descricao as string,
          null,
          data.date as string
        );

      case 'LIST_REMINDERS':
        return await handleListReminders(userId);

      case 'ADD_REMINDER':
        if (!data?.descricao || !data?.data) return null;
        return await handleAddReminder(
          userId,
          data.descricao as string,
          data.data as string,
          data.valor as number | null
        );

      case 'GET_BUDGET':
        return await handleGetBudget(userId);

      default:
        return null;
    }
  } catch (err) {
    // Se der erro na execução direta, cai para IA
    return null;
  }
}
