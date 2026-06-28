import { db } from '../config/database';
import { sendTextMessage } from '../services/whatsapp';
import { logger } from '../config/logger';

export async function sendReminderNotifications(): Promise<void> {
  try {
    const today = new Date().toISOString().split('T')[0];
    const tomorrow = new Date(Date.now() + 86400000).toISOString().split('T')[0];

    const { rows } = await db.query(
      `SELECT r.*, p.whatsapp_raw, p.name, p.status
       FROM reminders r
       JOIN profiles p ON p.id = r.user_id
       WHERE r.due_date IN ($1, $2)
         AND r.status = 'pending'
         AND r.sent = FALSE
         AND p.status = 'active'`,
      [today, tomorrow]
    );

    for (const reminder of rows) {
      try {
        const isToday = reminder.due_date === today;
        const msg = isToday
          ? `📅 *Lembrete — Vence HOJE*\n\n${reminder.descricao}\nValor: *R$ ${Number(reminder.valor).toFixed(2).replace('.', ',')}*\n\nNão esqueça de pagar! 💰`
          : `📅 *Lembrete — Vence amanhã*\n\n${reminder.descricao}\nValor: *R$ ${Number(reminder.valor).toFixed(2).replace('.', ',')}*\n\nFique ligado! 😉`;

        await sendTextMessage(reminder.whatsapp_raw, msg);
        await db.query('UPDATE reminders SET sent = TRUE WHERE id = $1', [reminder.id]);
        logger.info(`Lembrete enviado para ${reminder.whatsapp_raw}`, { reminderId: reminder.id });
      } catch (err) {
        logger.error(`Falha ao enviar lembrete ${reminder.id}`, err);
      }
    }

    logger.info(`Lembretes processados: ${rows.length}`);
  } catch (err) {
    logger.error('Erro no cron de lembretes', err);
  }
}
