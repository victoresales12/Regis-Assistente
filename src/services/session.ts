import { db } from '../config/database';
import { ChatMessage } from '../types';

const SESSION_WINDOW = 6; // últimos 6 turnos
const SESSION_TTL_HOURS = 2;

export async function getSession(whatsapp: string): Promise<ChatMessage[]> {
  const { rows } = await db.query(
    `SELECT messages FROM sessions
     WHERE whatsapp = $1 AND updated_at > NOW() - INTERVAL '${SESSION_TTL_HOURS} hours'
     LIMIT 1`,
    [whatsapp]
  );
  if (!rows[0]) return [];
  const messages: ChatMessage[] = rows[0].messages || [];
  return messages.slice(-SESSION_WINDOW * 2);
}

export async function saveSession(whatsapp: string, userId: string, messages: ChatMessage[]): Promise<void> {
  const trimmed = messages.slice(-SESSION_WINDOW * 2);
  await db.query(
    `INSERT INTO sessions (whatsapp, user_id, messages, updated_at)
     VALUES ($1, $2, $3, NOW())
     ON CONFLICT (whatsapp) DO UPDATE
     SET messages = $3, user_id = $2, updated_at = NOW()`,
    [whatsapp, userId, JSON.stringify(trimmed)]
  );
}

export async function clearSession(whatsapp: string): Promise<void> {
  await db.query('DELETE FROM sessions WHERE whatsapp = $1', [whatsapp]);
}
