import { db } from '../config/database';
import { logger } from '../config/logger';
import { DateTime } from 'luxon';

export async function processRecurringTransactions(): Promise<void> {
  try {
    const today = DateTime.now().setZone('America/Sao_Paulo').toFormat('yyyy-MM-dd');

    const { rows } = await db.query(
      `SELECT * FROM recurring_transactions WHERE active=true AND next_date <= $1`,
      [today]
    );

    for (const rec of rows) {
      try {
        // Cria a transação
        await db.query(
          `INSERT INTO transactions (user_id, tipo, valor, categoria, descricao, date)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [rec.user_id, rec.tipo, rec.valor, rec.categoria, `[Auto] ${rec.descricao}`, rec.next_date]
        );

        // Calcula próxima data
        const current = DateTime.fromJSDate(rec.next_date);
        let next: DateTime;
        switch (rec.frequencia) {
          case 'daily':   next = current.plus({ days: 1 }); break;
          case 'weekly':  next = current.plus({ weeks: 1 }); break;
          case 'monthly': next = current.plus({ months: 1 }); break;
          case 'yearly':  next = current.plus({ years: 1 }); break;
          default:        next = current.plus({ months: 1 });
        }

        // Se tem dia_do_mes definido, ajusta para o dia correto
        if (rec.dia_do_mes && rec.frequencia === 'monthly') {
          next = next.set({ day: Math.min(rec.dia_do_mes, next.daysInMonth!) });
        }

        await db.query(
          `UPDATE recurring_transactions SET next_date=$1 WHERE id=$2`,
          [next.toFormat('yyyy-MM-dd'), rec.id]
        );

        logger.info(`Transação recorrente processada: ${rec.descricao}`, { userId: rec.user_id });
      } catch (err) {
        logger.error(`Erro ao processar recorrência ${rec.id}`, err);
      }
    }

    logger.info(`Recorrências processadas: ${rows.length}`);
  } catch (err) {
    logger.error('Erro no cron de recorrências', err);
  }
}
