import { db } from '../config/database';
import { sendTextMessage } from '../services/whatsapp';
import { logger } from '../config/logger';
import { DateTime } from 'luxon';

export async function sendDailySummaries(): Promise<void> {
  const now = DateTime.now().setZone('America/Sao_Paulo');
  const today = now.toFormat('yyyy-MM-dd');
  const inicioMes = now.startOf('month').toFormat('yyyy-MM-dd');

  try {
    const { rows: users } = await db.query(
      `SELECT id, whatsapp_raw, name FROM profiles WHERE status = 'active'`
    );

    for (const user of users) {
      try {
        const [resumo, lembretes, anomalia] = await Promise.all([
          db.query(
            `SELECT
               COALESCE(SUM(CASE WHEN tipo='entrada' THEN valor ELSE 0 END), 0) AS entradas,
               COALESCE(SUM(CASE WHEN tipo='saida' THEN valor ELSE 0 END), 0) AS saidas,
               COUNT(*) FILTER (WHERE date::date = $2::date) AS transacoes_hoje
             FROM transactions
             WHERE user_id = $1 AND date >= $3::date`,
            [user.id, today, inicioMes]
          ),
          db.query(
            `SELECT descricao, valor, due_date FROM reminders
             WHERE user_id = $1 AND status = 'pending'
               AND due_date BETWEEN CURRENT_DATE AND CURRENT_DATE + INTERVAL '3 days'
             ORDER BY due_date ASC LIMIT 3`,
            [user.id]
          ),
          // Detecta se gasto de hoje está 50% acima da média diária do mês
          db.query(
            `WITH daily AS (
               SELECT DATE(date) as d, SUM(valor) as total
               FROM transactions
               WHERE user_id = $1 AND tipo='saida' AND date >= $2::date AND date < $3::date
               GROUP BY DATE(date)
             ),
             hoje AS (
               SELECT COALESCE(SUM(valor), 0) as gasto_hoje
               FROM transactions
               WHERE user_id = $1 AND tipo='saida' AND date::date = $3::date
             )
             SELECT
               COALESCE(AVG(d.total), 0) as media_diaria,
               h.gasto_hoje
             FROM hoje h, (SELECT * FROM daily) d
             GROUP BY h.gasto_hoje`,
            [user.id, inicioMes, today]
          ),
        ]);

        const { entradas, saidas, transacoes_hoje } = resumo.rows[0];
        const saldo = Number(entradas) - Number(saidas);
        const saldoEmoji = saldo >= 0 ? '🟢' : '🔴';
        const nome = user.name ? user.name.split(' ')[0] : 'você';

        let msg = `📊 *Resumo do dia — ${now.toFormat("dd/MM")}*\n\n`;
        msg += `Olá, ${nome}! Aqui está seu balanço de hoje:\n\n`;
        msg += `${saldoEmoji} *Saldo do mês:* R$ ${saldo.toFixed(2)}\n`;
        msg += `📈 Entradas: R$ ${Number(entradas).toFixed(2)}\n`;
        msg += `📉 Saídas: R$ ${Number(saidas).toFixed(2)}\n`;

        if (Number(transacoes_hoje) > 0) {
          msg += `\n💳 *Hoje:* ${transacoes_hoje} transaç${Number(transacoes_hoje) === 1 ? 'ão' : 'ões'} registrada${Number(transacoes_hoje) === 1 ? '' : 's'}`;
        } else {
          msg += `\n💤 *Hoje:* Nenhuma transação registrada ainda.`;
        }

        // Anomalia de gasto
        if (anomalia.rows[0]) {
          const { media_diaria, gasto_hoje } = anomalia.rows[0];
          if (Number(media_diaria) > 0 && Number(gasto_hoje) > Number(media_diaria) * 1.5) {
            msg += `\n\n⚠️ *Alerta:* Você gastou R$ ${Number(gasto_hoje).toFixed(2)} hoje — ${Math.round((Number(gasto_hoje) / Number(media_diaria)) * 100)}% acima da sua média diária (R$ ${Number(media_diaria).toFixed(2)}).`;
          }
        }

        // Contas próximas
        if (lembretes.rows.length > 0) {
          msg += `\n\n📅 *Contas próximas:*`;
          for (const l of lembretes.rows) {
            const d = DateTime.fromISO(l.due_date).setLocale('pt-BR');
            const diasRestantes = Math.ceil(d.diff(now, 'days').days);
            const quando = diasRestantes === 0 ? 'hoje' : diasRestantes === 1 ? 'amanhã' : `em ${diasRestantes} dias`;
            msg += `\n• ${l.descricao} — R$ ${Number(l.valor).toFixed(2)} (vence ${quando})`;
          }
        }

        msg += `\n\n_Para registrar algo, é só me mandar uma mensagem!_ 😊`;

        await sendTextMessage(user.whatsapp_raw, msg);
        logger.info('Resumo diário enviado', { userId: user.id });
      } catch (err) {
        logger.error('Erro ao enviar resumo diário', { userId: user.id, err });
      }
    }
  } catch (err) {
    logger.error('Erro no job de resumo diário', err);
  }
}
