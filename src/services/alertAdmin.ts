/**
 * Alertas críticos para admins via WhatsApp.
 *
 * Substitui o Sentry para notificação de erros em produção.
 * Erros são sempre gravados em system_logs; este serviço adiciona
 * notificação em tempo real para os números configurados em ADMIN_WHATSAPP.
 *
 * Configurar no .env:
 *   ADMIN_WHATSAPP=5531999999999,5531888888888
 *   ALERT_MIN_LEVEL=error   (error | warn | all)
 */

import { sendTextMessage } from './whatsapp';
import { db } from '../config/database';
import { logger } from '../config/logger';
import { DateTime } from 'luxon';

const BR = 'America/Sao_Paulo';

// Cooldown: evita flood de alertas para o mesmo tipo de erro
// Chave: `${tipo}:${mensagem_hash}` → timestamp do último alerta
const cooldownMap = new Map<string, number>();
const COOLDOWN_MS = 5 * 60 * 1000; // 5 minutos entre alertas idênticos

type AlertLevel = 'error' | 'warn' | 'info';

function getAdminNumbers(): string[] {
  const raw = process.env.ADMIN_WHATSAPP || '';
  return raw.split(',').map(n => n.trim()).filter(Boolean);
}

function getMinLevel(): AlertLevel {
  const level = (process.env.ALERT_MIN_LEVEL || 'error') as AlertLevel;
  return ['error', 'warn', 'info'].includes(level) ? level : 'error';
}

function shouldAlert(level: AlertLevel): boolean {
  const min = getMinLevel();
  const priority = { error: 3, warn: 2, info: 1 };
  return priority[level] >= priority[min];
}

function hashMessage(msg: string): string {
  // Hash simples para agrupar erros idênticos
  let h = 0;
  for (let i = 0; i < Math.min(msg.length, 100); i++) {
    h = (h << 5) - h + msg.charCodeAt(i);
    h |= 0;
  }
  return h.toString(16);
}

function formatAlert(level: AlertLevel, context: string, detail: string, extra?: string): string {
  const icon = level === 'error' ? 'ERRO CRITICO' : level === 'warn' ? 'AVISO' : 'INFO';
  const ts = DateTime.now().setZone(BR).toFormat('dd/MM HH:mm:ss');

  let msg = `*[Regis] ${icon}*\n`;
  msg += `Hora: ${ts}\n`;
  msg += `Contexto: ${context}\n`;
  msg += `Detalhe: ${detail}`;
  if (extra) msg += `\n${extra}`;
  return msg;
}

async function sendAlertToAdmins(level: AlertLevel, context: string, detail: string, extra?: string): Promise<void> {
  if (!shouldAlert(level)) return;

  const admins = getAdminNumbers();
  if (!admins.length) return;

  // Cooldown — evita spam se o mesmo erro se repetir
  const key = `${context}:${hashMessage(detail)}`;
  const last = cooldownMap.get(key) || 0;
  if (Date.now() - last < COOLDOWN_MS) return;
  cooldownMap.set(key, Date.now());

  const message = formatAlert(level, context, detail, extra);

  // Envia para todos os admins em paralelo, sem await bloqueante
  Promise.allSettled(admins.map(number => sendTextMessage(number, message)))
    .catch(() => {}); // falha silenciosa — alerta nunca pode derrubar o app
}

// ─────────────────────────────────────────────────────────────
// API PÚBLICA
// ─────────────────────────────────────────────────────────────

export async function alertError(context: string, err: unknown, userId?: string): Promise<void> {
  const msg = err instanceof Error ? err.message : String(err);
  const stack = err instanceof Error ? (err.stack?.split('\n')[1]?.trim() || '') : '';
  const extra = userId ? `Usuario: ${userId}` : undefined;

  // Grava no banco sempre
  try {
    await db.query(
      `INSERT INTO system_logs (user_id, type, message, metadata)
       VALUES ($1, 'error', $2, $3)`,
      [userId || null, `[${context}] ${msg}`, JSON.stringify({ stack, context })]
    );
  } catch {
    logger.error('Falha ao gravar log de erro no banco', { context, msg });
  }

  // Notifica via WhatsApp
  await sendAlertToAdmins('error', context, msg, extra);
}

export async function alertWarn(context: string, message: string, meta?: Record<string, unknown>): Promise<void> {
  try {
    await db.query(
      `INSERT INTO system_logs (user_id, type, message, metadata)
       VALUES (NULL, 'warn', $1, $2)`,
      [`[${context}] ${message}`, JSON.stringify(meta || {})]
    );
  } catch { /* não propaga */ }

  await sendAlertToAdmins('warn', context, message);
}

/**
 * Captura exceções não tratadas (process-level).
 * Chamar uma vez no server.ts após inicializar o app.
 */
export function setupGlobalErrorHandlers(): void {
  process.on('uncaughtException', async (err) => {
    logger.error('uncaughtException', err);
    await alertError('uncaughtException', err);
    // Não encerra o processo — PM2 reinicia se necessário
  });

  process.on('unhandledRejection', async (reason) => {
    logger.error('unhandledRejection', reason);
    await alertError('unhandledRejection', reason);
  });

  logger.info('Handlers de erro global configurados');
}
