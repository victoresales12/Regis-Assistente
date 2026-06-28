import { Router, Request, Response, NextFunction } from 'express';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { db } from '../config/database';
import { parseIncomingMessage, sendTextMessage, sendReplyButtons, markAsRead, getMediaUrl, downloadMedia } from '../services/whatsapp';
import { getSession, saveSession } from '../services/session';
import { runAgent, transcribeAudio, analyzeImage } from '../services/ai';
import { classifyIntent } from '../services/intentClassifier';
import { executeIntent } from '../services/intentExecutor';
import { Profile } from '../types';
import { DateTime } from 'luxon';

const router = Router();

// Verificação do webhook Meta
router.get('/whatsapp', (req: Request, res: Response) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === env.meta.verifyToken) {
    res.status(200).send(challenge);
  } else {
    res.sendStatus(403);
  }
});

// Recebe mensagens do WhatsApp
router.post('/whatsapp', async (req: Request, res: Response, next: NextFunction) => {
  res.sendStatus(200); // Responde imediatamente para a Meta não retentar

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body as Record<string, unknown>;
    const msg = parseIncomingMessage(body);
    if (!msg || msg.type === 'unknown') return;

    const { from, messageId, type, profileName } = msg;

    // Marca como lido
    await markAsRead(messageId);

    // Busca usuário
    const { rows } = await db.query(
      'SELECT * FROM profiles WHERE whatsapp_raw = $1 LIMIT 1',
      [from]
    );

    // Usuário não existe → cria
    let profile: Profile;
    if (!rows[0]) {
      const { rows: newRows } = await db.query(
        `INSERT INTO profiles (whatsapp_raw, name, status)
         VALUES ($1, $2, 'pending') RETURNING *`,
        [from, profileName]
      );
      profile = newRows[0] as Profile;
    } else {
      profile = rows[0] as Profile;
    }

    // Verifica assinatura
    const isActive = profile.status === 'active' &&
      (!profile.data_validade || new Date(profile.data_validade) > new Date());

    if (!isActive) {
      await sendTextMessage(from,
        `🔒 *Acesso suspenso — Régis Assistente*\n\nOlá${profile.name ? ', ' + profile.name : ''}! Sua assinatura está inativa ou vencida.\n\nPara continuar usando o Régis, renove aqui:\n👉 https://falaregis.com\n\nDúvidas? Responda esta mensagem! 😊`
      );
      return;
    }

    // Processa o conteúdo da mensagem
    let userMessage = '';

    if (type === 'text') {
      userMessage = msg.text || '';
    } else if (type === 'audio' && msg.audioId) {
      const url = await getMediaUrl(msg.audioId);
      const buffer = await downloadMedia(url);
      userMessage = await transcribeAudio(buffer, `audio_${Date.now()}.ogg`);
      logger.info('Áudio transcrito', { userId: profile.id, text: userMessage });
    } else if (type === 'image' && msg.imageId) {
      const url = await getMediaUrl(msg.imageId);
      const buffer = await downloadMedia(url);
      const imageAnalysis = await analyzeImage(buffer, msg.imageCaption);
      userMessage = `COMPROVANTE EXTRAÍDO: ${imageAnalysis} | LEGENDA DO USUÁRIO: ${msg.imageCaption || 'Nenhuma'}`;
    }

    if (!userMessage) return;

    const history = await getSession(from);
    const start = Date.now();
    let reply: string;
    let resolvedBy: string;

    // Classificação de intenção — tenta resolver sem IA (camadas 1 e 2)
    // Só classifica mensagens de texto puro; áudio/imagem sempre vai para o agente
    if (type === 'text') {
      const intent = classifyIntent(userMessage);

      if (intent.type !== 'AI_AGENT') {
        const directReply = await executeIntent(intent, profile);
        if (directReply) {
          reply = directReply;
          resolvedBy = `intent_l${intent.layer}:${intent.type}`;
        } else {
          // Extração parcial falhou, cai para IA
          reply = await runAgent(userMessage, profile, history);
          resolvedBy = 'ai_agent_fallback';
        }
      } else {
        reply = await runAgent(userMessage, profile, history);
        resolvedBy = 'ai_agent';
      }
    } else {
      // Áudio e imagem sempre usam o agente completo
      reply = await runAgent(userMessage, profile, history);
      resolvedBy = `ai_agent_${type}`;
    }

    const latency = Date.now() - start;

    // Salva sessão
    const newHistory = [
      ...history,
      { role: 'user' as const, content: userMessage, timestamp: new Date().toISOString() },
      { role: 'assistant' as const, content: reply, timestamp: new Date().toISOString() },
    ];
    await saveSession(from, profile.id, newHistory);

    // Envia resposta
    await sendTextMessage(from, reply);

    // Verifica alertas de orçamento após resposta
    await checkBudgetAlerts(from, profile.id);

    // Grava latência (inclui como foi resolvido para monitorar % de economia)
    await db.query(
      `INSERT INTO system_logs (user_id, type, message, metadata) VALUES ($1, 'latency', $2, $3)`,
      [profile.id, resolvedBy, JSON.stringify({ latency_ms: latency, msg_type: type })]
    );

  } catch (err) {
    logger.error('Erro ao processar mensagem WhatsApp', err);
  }
});

async function checkBudgetAlerts(whatsapp: string, userId: string): Promise<void> {
  try {
    const now = DateTime.now().setZone('America/Sao_Paulo');
    const mesAtual = now.toFormat('yyyy-MM');
    const { rows } = await db.query(
      `SELECT b.categoria, b.valor_limite,
         COALESCE(SUM(CASE WHEN t.tipo='saida' THEN t.valor ELSE 0 END), 0) AS gasto_atual,
         b.last_alert_pct
       FROM budgets b
       LEFT JOIN transactions t ON t.user_id = b.user_id AND t.categoria = b.categoria
         AND t.date >= b.mes::date AND t.date < (b.mes::date + INTERVAL '1 month')
       WHERE b.user_id = $1 AND b.mes = $2
       GROUP BY b.id, b.categoria, b.valor_limite, b.last_alert_pct`,
      [userId, mesAtual]
    );

    for (const row of rows) {
      const pct = Math.round((Number(row.gasto_atual) / Number(row.valor_limite)) * 100);
      const lastAlert = row.last_alert_pct || 0;

      if (pct >= 100 && lastAlert < 100) {
        await sendTextMessage(whatsapp,
          `🚨 *Orçamento estourado!*\n\nVocê ultrapassou o limite de *R$ ${Number(row.valor_limite).toFixed(2)}* na categoria *${row.categoria}*.\n\nGasto atual: *R$ ${Number(row.gasto_atual).toFixed(2)}* (${pct}%)\n\n💡 Quer ajustar o orçamento? Me diga o novo valor!`
        );
        await db.query(`UPDATE budgets SET last_alert_pct = 100 WHERE user_id = $1 AND categoria = $2 AND mes = $3`, [userId, row.categoria, mesAtual]);
      } else if (pct >= 80 && lastAlert < 80) {
        await sendTextMessage(whatsapp,
          `⚠️ *Atenção — Orçamento em ${pct}%*\n\nVocê já usou *R$ ${Number(row.gasto_atual).toFixed(2)}* dos *R$ ${Number(row.valor_limite).toFixed(2)}* de ${row.categoria}.\n\nRestam *R$ ${(Number(row.valor_limite) - Number(row.gasto_atual)).toFixed(2)}* até o fim do mês.`
        );
        await db.query(`UPDATE budgets SET last_alert_pct = 80 WHERE user_id = $1 AND categoria = $2 AND mes = $3`, [userId, row.categoria, mesAtual]);
      }
    }
  } catch (err) {
    logger.warn('Erro ao verificar alertas de orçamento', err);
  }
}

// Webhook Ticto (pagamentos)
router.post('/ticto', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const event = req.body as Record<string, unknown>;
    const status = event.status as string;
    const email = ((event.customer as Record<string, unknown>)?.email as string) || '';
    const phone = ((event.customer as Record<string, unknown>)?.phone as string) || '';

    logger.info('Ticto webhook recebido', { status, email });

    let profileQuery = '';
    let profileParam = '';

    if (email) {
      profileQuery = 'SELECT * FROM profiles WHERE email = $1 LIMIT 1';
      profileParam = email;
    } else if (phone) {
      const normalized = phone.replace(/\D/g, '');
      profileQuery = 'SELECT * FROM profiles WHERE whatsapp_raw = $1 LIMIT 1';
      profileParam = normalized;
    }

    if (!profileQuery) { res.sendStatus(200); return; }

    const { rows } = await db.query(profileQuery, [profileParam]);
    if (!rows[0]) { res.sendStatus(200); return; }

    const profile = rows[0] as Profile;

    if (status === 'approved' || status === 'active') {
      const validity = DateTime.now().setZone('America/Sao_Paulo').plus({ days: 31 }).toISO();
      await db.query(
        `UPDATE profiles SET status = 'active', data_validade = $1, updated_at = NOW() WHERE id = $2`,
        [validity, profile.id]
      );
    } else if (status === 'cancelled' || status === 'refunded') {
      await db.query(
        `UPDATE profiles SET status = 'cancelled', updated_at = NOW() WHERE id = $1`,
        [profile.id]
      );
    } else if (status === 'late' || status === 'overdue') {
      await db.query(
        `UPDATE profiles SET status = 'blocked', updated_at = NOW() WHERE id = $1`,
        [profile.id]
      );
    }

    res.sendStatus(200);
  } catch (err) {
    logger.error('Erro no webhook Ticto', err);
    next(err);
  }
});

export default router;
