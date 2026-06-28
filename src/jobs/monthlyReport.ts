import { db } from '../config/database';
import { sendTextMessage } from '../services/whatsapp';
// import { sendMonthlyReportEmail } from '../services/email';
import { calcHealthScore } from '../services/finance';
import { logger } from '../config/logger';
import { DateTime } from 'luxon';

export async function sendMonthlyReports(): Promise<void> {
  try {
    const now = DateTime.now().setZone('America/Sao_Paulo');
    const lastMonth = now.minus({ months: 1 });
    const firstOfLastMonth = lastMonth.startOf('month').toISO()!;
    const endOfLastMonth = now.startOf('month').toISO()!;
    const mesNome = lastMonth.setLocale('pt-BR').toFormat('MMMM yyyy');

    const { rows: users } = await db.query(
      `SELECT id, name, email, whatsapp_raw FROM profiles WHERE status='active'`
    );

    for (const user of users) {
      try {
        const [summary, topCat, score] = await Promise.all([
          db.query(
            `SELECT
               SUM(CASE WHEN tipo='entrada' THEN valor ELSE 0 END) as entradas,
               SUM(CASE WHEN tipo='saida' THEN valor ELSE 0 END) as saidas
             FROM transactions WHERE user_id=$1 AND date>=$2 AND date<$3`,
            [user.id, firstOfLastMonth, endOfLastMonth]
          ),
          db.query(
            `SELECT categoria, SUM(valor) as total FROM transactions
             WHERE user_id=$1 AND tipo='saida' AND date>=$2 AND date<$3
             GROUP BY categoria ORDER BY total DESC LIMIT 1`,
            [user.id, firstOfLastMonth, endOfLastMonth]
          ),
          calcHealthScore(user.id),
        ]);

        const entradas = parseFloat(summary.rows[0]?.entradas || '0');
        const saidas = parseFloat(summary.rows[0]?.saidas || '0');
        const saldo = entradas - saidas;
        const topCategoria = topCat.rows[0]?.categoria || 'Nenhuma';

        if (entradas === 0 && saidas === 0) continue;

        const fmt = (v: number) => `R$ ${v.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
        const wppMsg = `📊 *Resumo de ${mesNome}*\n\n` +
          `✅ Entradas: *${fmt(entradas)}*\n` +
          `💸 Saídas: *${fmt(saidas)}*\n` +
          `💰 Saldo: *${fmt(saldo)}*\n` +
          `🏆 Maior gasto: *${topCategoria}*\n` +
          `💪 Score saúde: *${score.score}/100 (${score.grade})*\n\n` +
          `Acesse o dashboard completo: https://app.falaregis.com`;

        await sendTextMessage(user.whatsapp_raw, wppMsg);

        if (user.email) {
          await sendMonthlyReportEmail(user.email, user.name, {
            mes: mesNome, entradas, saidas, saldo, topCategoria, score: score.score,
          });
        }

        logger.info(`Relatório mensal enviado para ${user.whatsapp_raw}`);
      } catch (err) {
        logger.error(`Erro ao enviar relatório para user ${user.id}`, err);
      }
    }
  } catch (err) {
    logger.error('Erro no cron de relatório mensal', err);
  }
}
