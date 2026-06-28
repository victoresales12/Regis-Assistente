import { db } from '../config/database';
import { DateTime } from 'luxon';

export interface HealthScore {
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  label: string;
  breakdown: {
    poupanca: number;       // 0-30 pts: taxa de poupança
    regularidade: number;   // 0-20 pts: registra todo dia?
    contas_dia: number;     // 0-20 pts: contas pagas no prazo
    diversificacao: number; // 0-15 pts: não concentra em 1 categoria
    tendencia: number;      // 0-15 pts: mês melhor que anterior?
  };
  insight: string;
}

export interface CashFlowProjection {
  data: string;
  saldo_previsto: number;
  eventos: { descricao: string; valor: number; tipo: 'entrada' | 'saida'; origem: 'reminder' | 'recurring' }[];
}

export interface SpendingInsight {
  tipo: 'anomalia' | 'tendencia' | 'conquista' | 'alerta';
  titulo: string;
  descricao: string;
  valor?: number;
  categoria?: string;
  icone: string;
}

export async function calcHealthScore(userId: string): Promise<HealthScore> {
  const now = DateTime.now().setZone('America/Sao_Paulo');
  const firstOfMonth = now.startOf('month').toISO()!;
  const firstOfLastMonth = now.minus({ months: 1 }).startOf('month').toISO()!;
  const endOfLastMonth = now.startOf('month').toISO()!;

  const [thisMonth, lastMonth, reminders, activeDays] = await Promise.all([
    db.query(
      `SELECT
         SUM(CASE WHEN tipo='entrada' THEN valor ELSE 0 END) as entradas,
         SUM(CASE WHEN tipo='saida' THEN valor ELSE 0 END) as saidas,
         COUNT(DISTINCT DATE(date)) as dias_ativos
       FROM transactions WHERE user_id=$1 AND date>=$2`,
      [userId, firstOfMonth]
    ),
    db.query(
      `SELECT
         SUM(CASE WHEN tipo='entrada' THEN valor ELSE 0 END) as entradas,
         SUM(CASE WHEN tipo='saida' THEN valor ELSE 0 END) as saidas
       FROM transactions WHERE user_id=$1 AND date>=$2 AND date<$3`,
      [userId, firstOfLastMonth, endOfLastMonth]
    ),
    db.query(
      `SELECT COUNT(*) as total,
         SUM(CASE WHEN status='paid' THEN 1 ELSE 0 END) as pagas
       FROM reminders WHERE user_id=$1 AND due_date >= $2`,
      [userId, now.minus({ months: 1 }).toFormat('yyyy-MM-dd')]
    ),
    db.query(
      `SELECT COUNT(DISTINCT categoria) as cats FROM transactions WHERE user_id=$1 AND date>=$2`,
      [userId, firstOfMonth]
    ),
  ]);

  const cur = thisMonth.rows[0];
  const prev = lastMonth.rows[0];
  const rem = reminders.rows[0];
  const cats = parseInt(activeDays.rows[0]?.cats || '0');

  const entradas = parseFloat(cur?.entradas || '0');
  const saidas = parseFloat(cur?.saidas || '0');
  const diasAtivos = parseInt(cur?.dias_ativos || '0');

  // 1. Taxa de poupança (0-30 pts)
  const taxaPoupanca = entradas > 0 ? ((entradas - saidas) / entradas) * 100 : 0;
  let ptsPoupanca = 0;
  if (taxaPoupanca >= 30) ptsPoupanca = 30;
  else if (taxaPoupanca >= 20) ptsPoupanca = 22;
  else if (taxaPoupanca >= 10) ptsPoupanca = 15;
  else if (taxaPoupanca >= 0) ptsPoupanca = 8;

  // 2. Regularidade (0-20 pts): registros em >15 dias do mês
  const diasDoMes = now.daysInMonth!;
  const fracao = diasAtivos / Math.min(diasDoMes, now.day);
  let ptsRegularidade = Math.round(fracao * 20);
  ptsRegularidade = Math.min(20, ptsRegularidade);

  // 3. Contas pagas no prazo (0-20 pts)
  const totalRem = parseInt(rem?.total || '0');
  const pagasRem = parseInt(rem?.pagas || '0');
  let ptsContas = totalRem > 0 ? Math.round((pagasRem / totalRem) * 20) : 15;

  // 4. Diversificação de categorias (0-15 pts): >3 categorias = bom
  let ptsDiversificacao = 0;
  if (cats >= 5) ptsDiversificacao = 15;
  else if (cats >= 3) ptsDiversificacao = 10;
  else if (cats >= 1) ptsDiversificacao = 5;

  // 5. Tendência (0-15 pts): saldo melhor que mês anterior?
  const saldoAtual = entradas - saidas;
  const saldoAnterior = parseFloat(prev?.entradas || '0') - parseFloat(prev?.saidas || '0');
  let ptsTendencia = 0;
  if (saldoAtual > saldoAnterior) ptsTendencia = 15;
  else if (saldoAtual === saldoAnterior) ptsTendencia = 8;
  else ptsTendencia = 3;

  const score = Math.min(100, ptsPoupanca + ptsRegularidade + ptsContas + ptsDiversificacao + ptsTendencia);

  let grade: HealthScore['grade'] = 'F';
  let label = 'Crítico';
  let insight = 'Comece registrando seus gastos diários para melhorar seu score.';

  if (score >= 85) { grade = 'A'; label = 'Excelente'; insight = 'Parabéns! Suas finanças estão em ótima forma. Continue assim! 🏆'; }
  else if (score >= 70) { grade = 'B'; label = 'Bom'; insight = 'Você está indo bem! Foque em aumentar a taxa de poupança para chegar ao nível A. 💪'; }
  else if (score >= 55) { grade = 'C'; label = 'Regular'; insight = 'Há espaço para melhorar. Tente reduzir gastos em categorias não essenciais. 📉'; }
  else if (score >= 40) { grade = 'D'; label = 'Atenção'; insight = 'Seus gastos estão acima do ideal. Crie um orçamento mensal por categoria. ⚠️'; }

  return {
    score,
    grade,
    label,
    breakdown: {
      poupanca: ptsPoupanca,
      regularidade: ptsRegularidade,
      contas_dia: ptsContas,
      diversificacao: ptsDiversificacao,
      tendencia: ptsTendencia,
    },
    insight,
  };
}

export async function getCashFlowProjection(userId: string): Promise<CashFlowProjection[]> {
  const now = DateTime.now().setZone('America/Sao_Paulo');

  // Busca saldo atual
  const { rows: balanceRows } = await db.query(
    `SELECT
       COALESCE(SUM(CASE WHEN tipo='entrada' THEN valor ELSE -valor END), 0) as saldo
     FROM transactions WHERE user_id=$1`,
    [userId]
  );
  let saldoAtual = parseFloat(balanceRows[0]?.saldo || '0');

  // Reminders dos próximos 30 dias
  const [reminders, recurring] = await Promise.all([
    db.query(
      `SELECT descricao, valor, due_date FROM reminders
       WHERE user_id=$1 AND status='pending' AND due_date BETWEEN $2 AND $3 ORDER BY due_date`,
      [userId, now.toFormat('yyyy-MM-dd'), now.plus({ days: 30 }).toFormat('yyyy-MM-dd')]
    ),
    db.query(
      `SELECT descricao, valor, tipo, next_date, frequencia FROM recurring_transactions
       WHERE user_id=$1 AND active=true AND next_date BETWEEN $2 AND $3 ORDER BY next_date`,
      [userId, now.toFormat('yyyy-MM-dd'), now.plus({ days: 30 }).toFormat('yyyy-MM-dd')]
    ),
  ]);

  // Agrupa por data
  const eventosPorData: Record<string, CashFlowProjection['eventos']> = {};

  for (const r of reminders.rows) {
    const d = r.due_date.toISOString().split('T')[0];
    if (!eventosPorData[d]) eventosPorData[d] = [];
    eventosPorData[d].push({ descricao: r.descricao, valor: parseFloat(r.valor), tipo: 'saida', origem: 'reminder' });
  }

  for (const r of recurring.rows) {
    const d = r.next_date.toISOString().split('T')[0];
    if (!eventosPorData[d]) eventosPorData[d] = [];
    eventosPorData[d].push({ descricao: r.descricao, valor: parseFloat(r.valor), tipo: r.tipo, origem: 'recurring' });
  }

  // Projeta dia a dia
  const projection: CashFlowProjection[] = [];
  for (let i = 0; i <= 30; i++) {
    const dia = now.plus({ days: i }).toFormat('yyyy-MM-dd');
    const eventos = eventosPorData[dia] || [];
    for (const e of eventos) {
      saldoAtual += e.tipo === 'entrada' ? e.valor : -e.valor;
    }
    if (eventos.length > 0 || i === 0 || i === 30) {
      projection.push({ data: dia, saldo_previsto: saldoAtual, eventos });
    }
  }

  return projection;
}

export async function getSpendingInsights(userId: string): Promise<SpendingInsight[]> {
  const now = DateTime.now().setZone('America/Sao_Paulo');
  const firstOfMonth = now.startOf('month').toISO()!;
  const firstOfLastMonth = now.minus({ months: 1 }).startOf('month').toISO()!;
  const endOfLastMonth = now.startOf('month').toISO()!;

  const [thisMonth, lastMonth, topCat, remindersDue] = await Promise.all([
    db.query(
      `SELECT categoria, SUM(valor) as total FROM transactions
       WHERE user_id=$1 AND tipo='saida' AND date>=$2
       GROUP BY categoria ORDER BY total DESC`,
      [userId, firstOfMonth]
    ),
    db.query(
      `SELECT categoria, SUM(valor) as total FROM transactions
       WHERE user_id=$1 AND tipo='saida' AND date>=$2 AND date<$3
       GROUP BY categoria ORDER BY total DESC`,
      [userId, firstOfLastMonth, endOfLastMonth]
    ),
    db.query(
      `SELECT COUNT(*) as count, SUM(valor) as total FROM transactions
       WHERE user_id=$1 AND tipo='saida' AND date>=$2`,
      [userId, firstOfMonth]
    ),
    db.query(
      `SELECT COUNT(*) as count FROM reminders
       WHERE user_id=$1 AND status='pending' AND due_date <= $2`,
      [userId, now.plus({ days: 3 }).toFormat('yyyy-MM-dd')]
    ),
  ]);

  const insights: SpendingInsight[] = [];

  // Anomalia: categoria disparou vs mês anterior
  const thisMap: Record<string, number> = {};
  const lastMap: Record<string, number> = {};
  for (const r of thisMonth.rows) thisMap[r.categoria] = parseFloat(r.total);
  for (const r of lastMonth.rows) lastMap[r.categoria] = parseFloat(r.total);

  for (const [cat, val] of Object.entries(thisMap)) {
    const last = lastMap[cat] || 0;
    if (last > 0 && val > last * 1.5 && val > 100) {
      insights.push({
        tipo: 'anomalia',
        titulo: `Gasto alto em ${cat}`,
        descricao: `Você gastou ${Math.round((val / last - 1) * 100)}% a mais em ${cat} do que no mês passado.`,
        valor: val,
        categoria: cat,
        icone: '⚠️',
      });
    }
  }

  // Conquista: top categoria de gasto diminuiu
  if (lastMonth.rows[0]) {
    const topCatLast = lastMonth.rows[0].categoria;
    const valLast = parseFloat(lastMonth.rows[0].total);
    const valNow = thisMap[topCatLast] || 0;
    if (valNow < valLast * 0.8) {
      insights.push({
        tipo: 'conquista',
        titulo: `Você reduziu gastos em ${topCatLast}!`,
        descricao: `Gastou ${Math.round((1 - valNow / valLast) * 100)}% menos em ${topCatLast} comparado ao mês passado.`,
        categoria: topCatLast,
        icone: '🏆',
      });
    }
  }

  // Alerta: contas vencendo em 3 dias
  const contasUrgentes = parseInt(remindersDue.rows[0]?.count || '0');
  if (contasUrgentes > 0) {
    insights.push({
      tipo: 'alerta',
      titulo: `${contasUrgentes} conta${contasUrgentes > 1 ? 's' : ''} vencendo em breve`,
      descricao: `Você tem ${contasUrgentes} conta${contasUrgentes > 1 ? 's' : ''} com vencimento nos próximos 3 dias.`,
      icone: '📅',
    });
  }

  // Tendência: está no caminho certo?
  const totalSaidasMes = parseFloat(topCat.rows[0]?.total || '0');
  const diasPassados = now.day;
  const diasDoMes = now.daysInMonth!;
  const projecaoMes = diasDoMes > 0 ? (totalSaidasMes / diasPassados) * diasDoMes : 0;

  if (projecaoMes > 0 && lastMonth.rows.length > 0) {
    const totalLastMonth = lastMonth.rows.reduce((a: number, r: { total: string }) => a + parseFloat(r.total), 0);
    if (projecaoMes < totalLastMonth * 0.9) {
      insights.push({
        tipo: 'tendencia',
        titulo: 'No caminho certo!',
        descricao: `Na projeção atual, você vai gastar menos este mês do que no anterior. Continue assim!`,
        icone: '📈',
      });
    }
  }

  return insights.slice(0, 4);
}
