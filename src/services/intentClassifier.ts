/**
 * Classificador de intenção em camadas.
 *
 * Camada 1 — Regex puro (0 tokens, ~0ms):
 *   Cobre ~55% das mensagens: registros diretos, saldo, relatório simples.
 *
 * Camada 2 — Heurística estruturada (~100ms, 0 tokens):
 *   Cobre ~25% restantes: variações de linguagem ainda identificáveis sem IA.
 *
 * Camada 3 — Agente IA (2–4s, ~2k tokens):
 *   Apenas mensagens ambíguas, multi-step ou com análise comparativa (~20%).
 */

import { DateTime } from 'luxon';
import { autoCategorizarDescricao } from './autoCategorize';

// ─────────────────────────────────────────────────────────────
// TIPOS
// ─────────────────────────────────────────────────────────────

export type IntentType =
  | 'ADD_EXPENSE'
  | 'ADD_INCOME'
  | 'GET_BALANCE'
  | 'GET_REPORT'
  | 'GET_REPORT_CATEGORY'
  | 'LIST_REMINDERS'
  | 'ADD_REMINDER'
  | 'GET_BUDGET'
  | 'AI_AGENT'; // fallback

export interface ClassifiedIntent {
  type: IntentType;
  layer: 1 | 2 | 3;
  /** Dados já extraídos, prontos para executar sem chamar IA */
  data?: Record<string, unknown>;
}

// ─────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────

const now = () => DateTime.now().setZone('America/Sao_Paulo');

function parseValor(raw: string): number | null {
  // "R$ 30", "30,50", "30.50", "trinta" → numérico
  const clean = raw.replace(/r\$\s*/i, '').replace(',', '.').trim();
  const n = parseFloat(clean);
  return isNaN(n) || n <= 0 ? null : n;
}

function parseData(raw: string): string {
  // "dia 15", "15/06", "hoje", "ontem", "semana passada"
  const n = now();
  const lower = raw.toLowerCase().trim();

  if (lower === 'hoje' || lower === '') return n.toFormat('yyyy-MM-dd');
  if (lower === 'ontem') return n.minus({ days: 1 }).toFormat('yyyy-MM-dd');
  if (lower.includes('semana passada')) return n.minus({ weeks: 1 }).toFormat('yyyy-MM-dd');

  // "dia 15" ou "15"
  const diaMatch = lower.match(/(?:dia\s+)?(\d{1,2})(?:\/(\d{1,2}))?/);
  if (diaMatch) {
    const dia = parseInt(diaMatch[1]);
    const mes = diaMatch[2] ? parseInt(diaMatch[2]) - 1 : n.month - 1;
    const d = new Date(n.year, mes, dia);
    return DateTime.fromJSDate(d).toFormat('yyyy-MM-dd');
  }

  return n.toFormat('yyyy-MM-dd');
}

function parsePeriod(text: string): { from: string; to: string } {
  const n = now();
  const lower = text.toLowerCase();

  if (lower.includes('semana')) {
    return {
      from: n.startOf('week').toFormat('yyyy-MM-dd'),
      to: n.toFormat('yyyy-MM-dd'),
    };
  }
  if (lower.includes('ano')) {
    return {
      from: n.startOf('year').toFormat('yyyy-MM-dd'),
      to: n.toFormat('yyyy-MM-dd'),
    };
  }
  // padrão: mês atual
  return {
    from: n.startOf('month').toFormat('yyyy-MM-dd'),
    to: n.toFormat('yyyy-MM-dd'),
  };
}

// ─────────────────────────────────────────────────────────────
// CAMADA 1 — REGEX PURO
// ─────────────────────────────────────────────────────────────

const EXPENSE_PATTERNS = [
  // "gastei 30 de almoço", "gastei R$30 no uber", "paguei 50 de gasolina"
  /^(?:gastei?|paguei?|comprei?|saiu?|saída?)\s+(?:r\$\s*)?(\d+[.,]?\d*)\s+(?:de\s+|no\s+|na\s+|em\s+)?(.+?)(?:\s+(?:dia\s+)?(ontem|hoje|\d{1,2}(?:\/\d{1,2})?))?$/i,
  // "almoço 30", "uber 15,50"
  /^(.+?)\s+(?:r\$\s*)?(\d+[.,]?\d*)$/i,
  // "30 de almoço", "R$50 gasolina"
  /^(?:r\$\s*)?(\d+[.,]?\d*)\s+(?:de\s+|no\s+|na\s+|em\s+)?(.+)$/i,
];

const INCOME_PATTERNS = [
  // "recebi 5000 de salário", "entrou 200 de freela"
  /^(?:recebi?|entrou?|ganhei?|entrada?)\s+(?:r\$\s*)?(\d+[.,]?\d*)\s+(?:de\s+|do\s+|da\s+)?(.+?)(?:\s+(ontem|hoje|\d{1,2}(?:\/\d{1,2})?))?$/i,
];

const BALANCE_PATTERNS = [
  /^(?:saldo|quanto\s+(?:eu\s+)?(?:tenho|sobrou?|tem)|meu\s+saldo|ver\s+saldo)[\s?!.]*$/i,
  /^saldo\?*$/i,
];

const REPORT_PATTERNS = [
  /^(?:extrato|relatório|resumo|como\s+(?:eu\s+)?(?:estou|tô)|minhas?\s+(?:gastos?|despesas?|contas?))[\s?!.]*(?:(?:d[eo]s?|d[oa])\s+(?:semana|m[eê]s|ano))?$/i,
  /^ver\s+(?:extrato|relatório|resumo)[\s?!.]*$/i,
];

const REPORT_CATEGORY_PATTERNS = [
  // "quanto gastei de ifood", "gasto com uber esse mês"
  /^quanto\s+(?:eu\s+)?gastei?\s+(?:com\s+|de\s+|n[oa]\s+)?(.+?)(?:\s+(?:esse|este|no)?\s*m[eê]s|\s+essa?\s+semana|\s+(?:n)?esse?\s+ano)?[\s?!.]*$/i,
  /^gasto\s+(?:com\s+|de\s+)?(.+?)(?:\s+(?:esse|este|no)?\s*m[eê]s)?[\s?!.]*$/i,
];

const REMINDER_LIST_PATTERNS = [
  /^(?:minhas?\s+)?(?:contas?\s+)?(?:a\s+pagar|vencendo|vencimentos?|lembretes?|próximas?\s+contas?)[\s?!.]*$/i,
  /^(?:o\s+que\s+)?(?:eu\s+)?preciso\s+pagar[\s?!.]*$/i,
];

const REMINDER_ADD_PATTERNS = [
  // "lembra conta de luz dia 15 de 150", "conta internet 99,90 no dia 20"
  /^(?:lembra(?:r)?(?:\s+de)?|adiciona(?:r)?(?:\s+lembrete)?|agenda(?:r)?)\s+(.+?)\s+(?:n?o?\s*dia\s+(\d{1,2}(?:\/\d{1,2})?)|(\d{1,2}(?:\/\d{1,2})?))\s*(?:(?:de|no\s+valor\s+de|r\$)?\s*(\d+[.,]?\d*))?$/i,
];

const BUDGET_PATTERNS = [
  /^(?:meus?\s+)?or[çc]amentos?[\s?!.]*$/i,
  /^quanto\s+(?:tenho|resta|sobrou?)\s+(?:de\s+)?or[çc]amento[\s?!.]*$/i,
];

// ─────────────────────────────────────────────────────────────
// CAMADA 2 — HEURÍSTICA
// ─────────────────────────────────────────────────────────────

const EXPENSE_KEYWORDS = ['gastei', 'paguei', 'comprei', 'saiu', 'debitou', 'debitei', 'descontou'];
const INCOME_KEYWORDS = ['recebi', 'entrou', 'ganhei', 'depositou', 'caiu na conta', 'transferência recebida'];
const REPORT_KEYWORDS = ['extrato', 'relatório', 'resumo', 'quanto gastei', 'gasto do mês', 'balanço'];
const REMINDER_KEYWORDS = ['lembra', 'lembrar', 'agendar', 'conta vence', 'vence dia', 'pagar dia'];

function extractValorDescricao(text: string): { valor: number | null; descricao: string } {
  // Tenta extrair número e descrição de qualquer ordem
  const valorMatch = text.match(/(?:r\$\s*)?(\d+[.,]?\d+)/i);
  const valor = valorMatch ? parseValor(valorMatch[1]) : null;
  const descricao = text.replace(/(?:r\$\s*)?\d+[.,]?\d*/g, '').replace(/\s+/g, ' ').trim();
  return { valor, descricao: descricao || text };
}

// ─────────────────────────────────────────────────────────────
// CLASSIFICADOR PRINCIPAL
// ─────────────────────────────────────────────────────────────

export function classifyIntent(text: string): ClassifiedIntent {
  const clean = text.trim();
  const lower = clean.toLowerCase();

  // ── CAMADA 1: Regex direto ──────────────────────────────────

  // Saldo
  for (const p of BALANCE_PATTERNS) {
    if (p.test(clean)) return { type: 'GET_BALANCE', layer: 1 };
  }

  // Relatório por categoria
  for (const p of REPORT_CATEGORY_PATTERNS) {
    const m = clean.match(p);
    if (m) {
      const rawTerm = m[1].trim();
      const categoria = autoCategorizarDescricao(rawTerm);
      const period = parsePeriod(lower);
      return {
        type: 'GET_REPORT_CATEGORY',
        layer: 1,
        data: { keyword: rawTerm, categoria, ...period },
      };
    }
  }

  // Relatório geral
  for (const p of REPORT_PATTERNS) {
    if (p.test(clean)) {
      return { type: 'GET_REPORT', layer: 1, data: parsePeriod(lower) };
    }
  }

  // Listar lembretes
  for (const p of REMINDER_LIST_PATTERNS) {
    if (p.test(clean)) return { type: 'LIST_REMINDERS', layer: 1 };
  }

  // Orçamentos
  for (const p of BUDGET_PATTERNS) {
    if (p.test(clean)) return { type: 'GET_BUDGET', layer: 1 };
  }

  // Adicionar lembrete
  for (const p of REMINDER_ADD_PATTERNS) {
    const m = clean.match(p);
    if (m) {
      return {
        type: 'ADD_REMINDER',
        layer: 1,
        data: {
          descricao: m[1].trim(),
          data: parseData(m[2] || m[3] || ''),
          valor: m[4] ? parseValor(m[4]) : null,
        },
      };
    }
  }

  // Despesa — padrão 1: "gastei X de Y"
  const exp1 = clean.match(EXPENSE_PATTERNS[0]);
  if (exp1) {
    const valor = parseValor(exp1[1]);
    if (valor) {
      const descricao = exp1[2].trim();
      const categoria = autoCategorizarDescricao(descricao);
      return {
        type: 'ADD_EXPENSE',
        layer: 1,
        data: { valor, descricao, categoria, date: parseData(exp1[3] || '') },
      };
    }
  }

  // Receita — padrão: "recebi X de Y"
  const inc1 = clean.match(INCOME_PATTERNS[0]);
  if (inc1) {
    const valor = parseValor(inc1[1]);
    if (valor) {
      return {
        type: 'ADD_INCOME',
        layer: 1,
        data: { valor, descricao: inc1[2].trim(), date: parseData(inc1[3] || '') },
      };
    }
  }

  // ── CAMADA 2: Heurística por keywords ──────────────────────

  // Despesa por keyword + tem número na msg
  if (EXPENSE_KEYWORDS.some(k => lower.includes(k))) {
    const { valor, descricao } = extractValorDescricao(clean);
    if (valor) {
      const categoria = autoCategorizarDescricao(descricao);
      return {
        type: 'ADD_EXPENSE',
        layer: 2,
        data: { valor, descricao, categoria, date: now().toFormat('yyyy-MM-dd') },
      };
    }
  }

  if (INCOME_KEYWORDS.some(k => lower.includes(k))) {
    const { valor, descricao } = extractValorDescricao(clean);
    if (valor) {
      return {
        type: 'ADD_INCOME',
        layer: 2,
        data: { valor, descricao, date: now().toFormat('yyyy-MM-dd') },
      };
    }
  }

  if (REPORT_KEYWORDS.some(k => lower.includes(k))) {
    return { type: 'GET_REPORT', layer: 2, data: parsePeriod(lower) };
  }

  if (REMINDER_KEYWORDS.some(k => lower.includes(k))) {
    // Tem número de dia?
    const diaMatch = lower.match(/dia\s+(\d{1,2})/);
    if (diaMatch) {
      const { valor, descricao } = extractValorDescricao(clean);
      return {
        type: 'ADD_REMINDER',
        layer: 2,
        data: { descricao, valor, date: parseData(diaMatch[1]) },
      };
    }
  }

  // Mensagem com apenas número + descrição conhecida → provável despesa
  const exp2 = clean.match(EXPENSE_PATTERNS[2]);
  if (exp2) {
    const valor = parseValor(exp2[1]);
    const rawDesc = exp2[2]?.trim() || '';
    const categoria = rawDesc ? autoCategorizarDescricao(rawDesc) : null;
    // Só intercepta se a categoria for conhecida com alta confiança
    if (valor && categoria) {
      return {
        type: 'ADD_EXPENSE',
        layer: 2,
        data: { valor, descricao: rawDesc, categoria, date: now().toFormat('yyyy-MM-dd') },
      };
    }
  }

  // ── CAMADA 3: IA ────────────────────────────────────────────
  return { type: 'AI_AGENT', layer: 3 };
}
