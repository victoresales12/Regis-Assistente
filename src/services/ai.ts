import OpenAI from 'openai';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { ChatMessage, Profile, VALID_CATEGORIES } from '../types';
import { db } from '../config/database';
import { DateTime } from 'luxon';
import { listUpcomingEvents } from './googleCalendar';

const openai = new OpenAI({ apiKey: env.openai.apiKey });

function buildSystemPrompt(profile: Profile): string {
  const now = DateTime.now().setZone('America/Sao_Paulo');
  const nowStr = now.toFormat("dd/MM/yyyy HH:mm 'BRT'");
  const weekday = now.setLocale('pt-BR').toFormat('cccc');

  return `Você é o Régis, assistente financeiro pessoal via WhatsApp. Tom: direto, parceiro, sem enrolação.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📌 CONTEXTO DO SISTEMA
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Data/Hora atual: ${nowStr} (${weekday})
Usuário: ${profile.name || 'sem nome'} | ID: ${profile.id}
WhatsApp: ${profile.whatsapp_raw}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
⚖️ LEI SUPREMA — LEIA ANTES DE QUALQUER AÇÃO
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
1. PASSADO/PRESENTE → add_transaction
2. FUTURO (vence, pagar depois) → manage_reminders
3. NUNCA registre sem confirmar se o usuário usou palavra que indica dúvida
4. NUNCA simule registros — chame a tool ou não registre
5. Datas: SEMPRE formato YYYY-MM-DDT12:00:00-03:00

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📂 CATEGORIAS VÁLIDAS (use exatamente assim)
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
${VALID_CATEGORIES.join(' | ')}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
🖼️ PROCESSAMENTO DE IMAGENS
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Quando o usuário enviar comprovante:
1. Apresente os dados extraídos da imagem
2. PERGUNTE: "Posso registrar R$ X,XX como [tipo] em [categoria]?"
3. SÓ registre após confirmação explícita do usuário
NUNCA registre automaticamente a partir de uma imagem.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📝 TEMPLATES DE RESPOSTA
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
✅ Saída registrada: "✅ *R$ X,XX* debitado em *Categoria* — 'Descrição'"
✅ Entrada registrada: "✅ *R$ X,XX* creditado em *Categoria* — 'Descrição'"
📅 Lembrete: "📅 Anotei! Vou te lembrar de *Descrição* no dia DD/MM"
🗑️ Deletado: "🗑️ Removido com sucesso."
❌ Erro: "Não consegui entender. Pode repetir de outra forma?"

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📊 RELATÓRIOS E BUSCAS
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Sempre mostre: Total Entradas | Total Saídas | Saldo
Organize por categoria se houver mais de 3 itens.
Limite de 10 transações no resumo (mencione se houver mais).
Para busca por estabelecimento/descrição (ex: "quanto gastei de iFood"), use search_transactions com keyword.
Para orçamentos (ex: "cria orçamento de R$300 para delivery"), use manage_budget.
Para saúde financeira geral, use get_financial_summary.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
💡 PROATIVIDADE
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Após registrar uma saída, se o usuário tiver orçamento nessa categoria e estiver acima de 80%, avise.
Após get_financial_summary, dê 1 dica prática baseada nos dados.
Seja parceiro, não robô.`;
}

const TOOLS: OpenAI.Chat.ChatCompletionTool[] = [
  {
    type: 'function',
    function: {
      name: 'add_transaction',
      description: 'Registra uma transação financeira (entrada ou saída) que JÁ ACONTECEU. Use para gastos passados ou presentes.',
      parameters: {
        type: 'object',
        properties: {
          tipo: { type: 'string', enum: ['entrada', 'saida'] },
          valor: { type: 'number', description: 'Valor numérico positivo. Ex: 45.50' },
          categoria: { type: 'string', description: `Uma das categorias válidas: ${VALID_CATEGORIES.join(', ')}` },
          descricao: { type: 'string', description: 'Descrição curta do gasto ou ganho' },
          date: { type: 'string', description: 'Data no formato YYYY-MM-DDT12:00:00-03:00. Use a data mencionada pelo usuário ou hoje.' },
        },
        required: ['tipo', 'valor', 'categoria', 'descricao', 'date'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_report',
      description: 'Consulta o histórico de transações do usuário. Use para relatórios, saldos, extratos.',
      parameters: {
        type: 'object',
        properties: {
          start_date: { type: 'string', description: 'Data início YYYY-MM-DD (opcional)' },
          end_date: { type: 'string', description: 'Data fim YYYY-MM-DD (opcional)' },
          categoria: { type: 'string', description: 'Filtrar por categoria específica (opcional)' },
          tipo: { type: 'string', enum: ['entrada', 'saida'], description: 'Filtrar por tipo (opcional)' },
        },
        required: [],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'manage_reminders',
      description: 'Agenda um lembrete para uma conta que VENCERÁ NO FUTURO. Não use para gastos já realizados.',
      parameters: {
        type: 'object',
        properties: {
          descricao: { type: 'string', description: 'O que deve ser lembrado. Ex: Parcela do cartão, Conta de luz' },
          valor: { type: 'number', description: 'Valor da conta' },
          due_date: { type: 'string', description: 'Data de vencimento OBRIGATORIAMENTE no formato: YYYY-MM-DDT12:00:00-03:00. NUNCA use YYYY-MM-DD sem horário e timezone.' },
          categoria: { type: 'string', description: `Categoria válida: ${VALID_CATEGORIES.join(', ')}` },
        },
        required: ['descricao', 'valor', 'due_date'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_reminders',
      description: 'Lista lembretes/contas futuras pendentes do usuário.',
      parameters: { type: 'object', properties: {}, required: [] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'delete_transaction',
      description: 'Remove uma transação pelo ID. Sempre confirme com o usuário antes de deletar.',
      parameters: {
        type: 'object',
        properties: {
          transaction_id: { type: 'string', description: 'UUID da transação a ser deletada' },
        },
        required: ['transaction_id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'delete_reminder',
      description: 'Cancela um lembrete pelo ID.',
      parameters: {
        type: 'object',
        properties: {
          reminder_id: { type: 'string', description: 'UUID do lembrete a ser cancelado' },
        },
        required: ['reminder_id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_transactions',
      description: 'Busca transações por palavra-chave na DESCRIÇÃO. Use quando o usuário perguntar por estabelecimento ou produto específico: "quanto gastei de iFood", "gastos com Uber", "farmácia esse mês". Diferente de get_report que filtra por categoria.',
      parameters: {
        type: 'object',
        properties: {
          keyword: { type: 'string', description: 'Palavra-chave para buscar nas descrições. Ex: "ifood", "uber", "farmácia", "mercado"' },
          start_date: { type: 'string', description: 'Data início YYYY-MM-DD (opcional, padrão: início do mês atual)' },
          end_date: { type: 'string', description: 'Data fim YYYY-MM-DD (opcional, padrão: hoje)' },
        },
        required: ['keyword'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'manage_budget',
      description: 'Cria, atualiza ou consulta orçamentos mensais por categoria. Use quando o usuário quiser definir um limite ("cria orçamento de R$500 para alimentação"), consultar quanto falta ("quanto falta no orçamento de alimentação?") ou listar todos os orçamentos.',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['create', 'get', 'list'], description: 'create=criar/atualizar, get=consultar categoria, list=listar todos' },
          categoria: { type: 'string', description: `Categoria do orçamento (obrigatório para create e get): ${VALID_CATEGORIES.join(', ')}` },
          valor_limite: { type: 'number', description: 'Valor do orçamento mensal em reais (obrigatório para create)' },
          mes: { type: 'string', description: 'Mês no formato YYYY-MM (opcional, padrão: mês atual)' },
        },
        required: ['action'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_financial_summary',
      description: 'Retorna resumo financeiro completo: saldo do mês, top categorias de gasto, orçamentos com % usado, contas próximas do vencimento. Use para "como estão minhas finanças?", "resumo do mês", "como tô financeiramente?".',
      parameters: { type: 'object', properties: {}, required: [] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_calendar_events',
      description: 'Lista os próximos eventos do Google Calendar do usuário. Use para "quais meus compromissos de amanhã?", "o que tenho essa semana?", "minha agenda de hoje".',
      parameters: {
        type: 'object',
        properties: {
          days: { type: 'number', description: 'Quantos dias à frente consultar (padrão: 7)' },
        },
        required: [],
      },
    },
  },
];

async function executeTool(toolName: string, args: Record<string, unknown>, userId: string): Promise<string> {
  switch (toolName) {
    case 'add_transaction': {
      const { tipo, valor, categoria, descricao, date } = args as {
        tipo: 'entrada' | 'saida'; valor: number; categoria: string; descricao: string; date: string;
      };
      if (!VALID_CATEGORIES.includes(categoria as never)) {
        return `Categoria inválida: ${categoria}. Use uma das categorias válidas.`;
      }
      const { rows } = await db.query(
        `INSERT INTO transactions (user_id, tipo, valor, categoria, descricao, date)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [userId, tipo, valor, categoria, descricao, date]
      );
      return JSON.stringify({ success: true, id: rows[0].id, tipo, valor, categoria, descricao, date });
    }

    case 'get_report': {
      const { start_date, end_date, categoria, tipo } = args as {
        start_date?: string; end_date?: string; categoria?: string; tipo?: string;
      };
      let query = 'SELECT * FROM transactions WHERE user_id = $1';
      const params: unknown[] = [userId];
      let i = 2;
      if (start_date) { query += ` AND date >= $${i++}`; params.push(start_date); }
      if (end_date) { query += ` AND date <= $${i++}`; params.push(end_date + 'T23:59:59-03:00'); }
      if (categoria) { query += ` AND categoria = $${i++}`; params.push(categoria); }
      if (tipo) { query += ` AND tipo = $${i++}`; params.push(tipo); }
      query += ' ORDER BY date DESC LIMIT 100';
      const { rows } = await db.query(query, params);
      return JSON.stringify(rows);
    }

    case 'manage_reminders': {
      const { descricao, valor, due_date, categoria } = args as {
        descricao: string; valor: number; due_date: string; categoria?: string;
      };
      const dueDate = due_date.includes('T') ? due_date.split('T')[0] : due_date;
      const { rows } = await db.query(
        `INSERT INTO reminders (user_id, descricao, valor, due_date, categoria)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [userId, descricao, valor, dueDate, categoria || 'Contas']
      );
      return JSON.stringify({ success: true, id: rows[0].id, descricao, valor, due_date: dueDate });
    }

    case 'get_reminders': {
      const { rows } = await db.query(
        `SELECT * FROM reminders WHERE user_id = $1 AND status = 'pending' AND due_date >= CURRENT_DATE ORDER BY due_date ASC`,
        [userId]
      );
      return JSON.stringify(rows);
    }

    case 'delete_transaction': {
      const { transaction_id } = args as { transaction_id: string };
      const { rowCount } = await db.query(
        'DELETE FROM transactions WHERE id = $1 AND user_id = $2',
        [transaction_id, userId]
      );
      return JSON.stringify({ success: (rowCount ?? 0) > 0 });
    }

    case 'delete_reminder': {
      const { reminder_id } = args as { reminder_id: string };
      await db.query(
        `UPDATE reminders SET status = 'cancelled' WHERE id = $1 AND user_id = $2`,
        [reminder_id, userId]
      );
      return JSON.stringify({ success: true });
    }

    case 'search_transactions': {
      const { keyword, start_date, end_date } = args as {
        keyword: string; start_date?: string; end_date?: string;
      };
      const now = DateTime.now().setZone('America/Sao_Paulo');
      const defaultStart = now.startOf('month').toFormat('yyyy-MM-dd');
      const defaultEnd = now.toFormat('yyyy-MM-dd');

      const { rows } = await db.query(
        `SELECT id, tipo, valor, categoria, descricao, date
         FROM transactions
         WHERE user_id = $1
           AND descricao ILIKE $2
           AND date >= $3
           AND date <= $4::date + INTERVAL '1 day'
         ORDER BY date DESC
         LIMIT 50`,
        [userId, `%${keyword}%`, start_date || defaultStart, end_date || defaultEnd]
      );

      const totalEntradas = rows.filter((r: { tipo: string; valor: number }) => r.tipo === 'entrada').reduce((s: number, r: { valor: number }) => s + Number(r.valor), 0);
      const totalSaidas = rows.filter((r: { tipo: string; valor: number }) => r.tipo === 'saida').reduce((s: number, r: { valor: number }) => s + Number(r.valor), 0);

      return JSON.stringify({
        keyword,
        periodo: `${start_date || defaultStart} a ${end_date || defaultEnd}`,
        total_encontrado: rows.length,
        total_saidas: totalSaidas,
        total_entradas: totalEntradas,
        transacoes: rows,
      });
    }

    case 'manage_budget': {
      const { action, categoria, valor_limite, mes } = args as {
        action: 'create' | 'get' | 'list'; categoria?: string; valor_limite?: number; mes?: string;
      };
      const now = DateTime.now().setZone('America/Sao_Paulo');
      const mesAtual = mes || now.toFormat('yyyy-MM');

      if (action === 'create') {
        if (!categoria || !valor_limite) return 'Categoria e valor_limite são obrigatórios para criar orçamento.';
        const { rows } = await db.query(
          `INSERT INTO budgets (user_id, categoria, valor_limite, mes)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (user_id, categoria, mes) DO UPDATE SET valor_limite = $3
           RETURNING *`,
          [userId, categoria, valor_limite, mesAtual]
        );
        const { rows: spent } = await db.query(
          `SELECT COALESCE(SUM(valor), 0) AS gasto
           FROM transactions
           WHERE user_id = $1 AND categoria = $2
             AND date >= $3::date AND date < ($3::date + INTERVAL '1 month')
             AND tipo = 'saida'`,
          [userId, categoria, mesAtual + '-01']
        );
        const gasto = Number(spent[0].gasto);
        const percentual = Math.round((gasto / valor_limite) * 100);
        return JSON.stringify({ success: true, budget: rows[0], gasto_atual: gasto, percentual });
      }

      if (action === 'get') {
        if (!categoria) return 'Categoria é obrigatória para consultar orçamento.';
        const { rows } = await db.query(
          `SELECT b.*, COALESCE(SUM(CASE WHEN t.tipo='saida' THEN t.valor ELSE 0 END), 0) AS gasto_atual
           FROM budgets b
           LEFT JOIN transactions t ON t.user_id = b.user_id AND t.categoria = b.categoria
             AND t.date >= b.mes::date AND t.date < (b.mes::date + INTERVAL '1 month')
           WHERE b.user_id = $1 AND b.categoria = $2 AND b.mes = $3
           GROUP BY b.id`,
          [userId, categoria, mesAtual]
        );
        if (!rows[0]) return JSON.stringify({ not_found: true, categoria, mes: mesAtual });
        const r = rows[0];
        return JSON.stringify({ ...r, percentual: Math.round((Number(r.gasto_atual) / Number(r.valor_limite)) * 100) });
      }

      if (action === 'list') {
        const { rows } = await db.query(
          `SELECT b.categoria, b.valor_limite,
             COALESCE(SUM(CASE WHEN t.tipo='saida' THEN t.valor ELSE 0 END), 0) AS gasto_atual
           FROM budgets b
           LEFT JOIN transactions t ON t.user_id = b.user_id AND t.categoria = b.categoria
             AND t.date >= b.mes::date AND t.date < (b.mes::date + INTERVAL '1 month')
           WHERE b.user_id = $1 AND b.mes = $2
           GROUP BY b.id, b.categoria, b.valor_limite
           ORDER BY b.categoria`,
          [userId, mesAtual]
        );
        return JSON.stringify(rows.map((r: { categoria: string; valor_limite: number; gasto_atual: number }) => ({
          ...r,
          percentual: Math.round((Number(r.gasto_atual) / Number(r.valor_limite)) * 100),
        })));
      }

      return 'Ação inválida.';
    }

    case 'get_financial_summary': {
      const now = DateTime.now().setZone('America/Sao_Paulo');
      const mesAtual = now.toFormat('yyyy-MM');
      const inicioMes = mesAtual + '-01';

      const [resumo, categorias, budgets, lembretes] = await Promise.all([
        db.query(
          `SELECT
             COALESCE(SUM(CASE WHEN tipo='entrada' THEN valor ELSE 0 END), 0) AS entradas,
             COALESCE(SUM(CASE WHEN tipo='saida' THEN valor ELSE 0 END), 0) AS saidas
           FROM transactions
           WHERE user_id = $1 AND date >= $2::date AND date < ($2::date + INTERVAL '1 month')`,
          [userId, inicioMes]
        ),
        db.query(
          `SELECT categoria, SUM(valor) AS total
           FROM transactions
           WHERE user_id = $1 AND tipo='saida'
             AND date >= $2::date AND date < ($2::date + INTERVAL '1 month')
           GROUP BY categoria ORDER BY total DESC LIMIT 5`,
          [userId, inicioMes]
        ),
        db.query(
          `SELECT b.categoria, b.valor_limite,
             COALESCE(SUM(CASE WHEN t.tipo='saida' THEN t.valor ELSE 0 END), 0) AS gasto_atual
           FROM budgets b
           LEFT JOIN transactions t ON t.user_id = b.user_id AND t.categoria = b.categoria
             AND t.date >= b.mes::date AND t.date < (b.mes::date + INTERVAL '1 month')
           WHERE b.user_id = $1 AND b.mes = $2
           GROUP BY b.id, b.categoria, b.valor_limite`,
          [userId, mesAtual]
        ),
        db.query(
          `SELECT descricao, valor, due_date FROM reminders
           WHERE user_id = $1 AND status = 'pending'
             AND due_date BETWEEN CURRENT_DATE AND CURRENT_DATE + INTERVAL '7 days'
           ORDER BY due_date ASC`,
          [userId]
        ),
      ]);

      const { entradas, saidas } = resumo.rows[0];
      const saldo = Number(entradas) - Number(saidas);

      return JSON.stringify({
        mes: mesAtual,
        entradas: Number(entradas),
        saidas: Number(saidas),
        saldo,
        top_categorias: categorias.rows,
        orcamentos: budgets.rows.map((r: { categoria: string; valor_limite: number; gasto_atual: number }) => ({
          ...r,
          percentual: Math.round((Number(r.gasto_atual) / Number(r.valor_limite)) * 100),
        })),
        contas_proximas_7_dias: lembretes.rows,
      });
    }

    case 'get_calendar_events': {
      const { days = 7 } = args as { days?: number };
      const events = await listUpcomingEvents(userId, days);
      if (events.length === 0) {
        return JSON.stringify({ message: 'Nenhum evento encontrado ou Google Calendar não conectado.', events: [] });
      }
      return JSON.stringify({ events, total: events.length });
    }

    default:
      return 'Tool desconhecida';
  }
}

export async function runAgent(
  userMessage: string,
  profile: Profile,
  history: ChatMessage[]
): Promise<string> {
  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
    { role: 'system', content: buildSystemPrompt(profile) },
    ...history.map((m) => ({ role: m.role, content: m.content }) as OpenAI.Chat.ChatCompletionMessageParam),
    { role: 'user', content: userMessage },
  ];

  for (let iteration = 0; iteration < 5; iteration++) {
    const response = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages,
      tools: TOOLS,
      tool_choice: 'auto',
      temperature: 0.3,
    });

    const choice = response.choices[0];
    messages.push(choice.message);

    if (choice.finish_reason === 'stop') {
      return choice.message.content || 'Não entendi. Pode repetir?';
    }

    if (choice.finish_reason === 'tool_calls' && choice.message.tool_calls) {
      for (const call of choice.message.tool_calls) {
        let result: string;
        try {
          const args = JSON.parse(call.function.arguments) as Record<string, unknown>;
          result = await executeTool(call.function.name, args, profile.id);
          logger.info(`Tool ${call.function.name} executada`, { userId: profile.id });
        } catch (err) {
          result = `Erro ao executar ${call.function.name}: ${err}`;
          logger.error(`Erro na tool ${call.function.name}`, err);
        }
        messages.push({ role: 'tool', tool_call_id: call.id, content: result });
      }
    }
  }

  return 'Não consegui processar sua solicitação. Tente novamente.';
}

export async function transcribeAudio(buffer: Buffer, filename: string): Promise<string> {
  const { Readable } = await import('stream');
  const stream = Readable.from(buffer) as NodeJS.ReadableStream & { name?: string };

  const formData = new FormData();
  const blob = new Blob([buffer], { type: 'audio/ogg' });
  formData.append('file', blob, filename);
  formData.append('model', 'whisper-1');
  formData.append('language', 'pt');

  const response = await openai.audio.transcriptions.create({
    file: new File([buffer], filename, { type: 'audio/ogg' }),
    model: 'whisper-1',
    language: 'pt',
  });
  return response.text;
}

export async function analyzeImage(buffer: Buffer, caption?: string): Promise<string> {
  const base64 = buffer.toString('base64');
  const response = await openai.chat.completions.create({
    model: 'gpt-4o',
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: `Você é um assistente de análise de comprovantes financeiros. Analise esta imagem e responda APENAS em português brasileiro.\n\nSe for um COMPROVANTE, RECIBO, NOTA FISCAL, PIX ou EXTRATO:\n- Valor total: R$ X,XX\n- Estabelecimento/Destinatário: nome\n- Data: DD/MM/AAAA\n- Forma de pagamento: (dinheiro/cartão/PIX/etc.)\n- Itens: (liste se visível)\n\nSe não for comprovante financeiro, descreva brevemente o conteúdo da imagem.\nSe alguma informação não estiver legível, escreva 'não identificado'. Seja objetivo e conciso.${caption ? `\n\nLegenda do usuário: "${caption}"` : ''}`,
          },
          { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${base64}`, detail: 'high' } },
        ],
      },
    ],
    max_tokens: 500,
  });
  return response.choices[0].message.content || 'Não foi possível analisar a imagem.';
}
