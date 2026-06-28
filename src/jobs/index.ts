import cron from 'node-cron';
import { logger } from '../config/logger';
import { sendReminderNotifications } from './reminders';
import { processRecurringTransactions } from './recurringTransactions';
import { sendMonthlyReports } from './monthlyReport';
import { sendDailySummaries } from './dailySummary';

export function startCronJobs(): void {
  // Lembretes diários: 08h BRT
  cron.schedule('0 8 * * *', async () => {
    logger.info('Cron: lembretes diários');
    await sendReminderNotifications();
  }, { timezone: 'America/Sao_Paulo' });

  // Transações recorrentes: todo dia às 07h BRT
  cron.schedule('0 7 * * *', async () => {
    logger.info('Cron: transações recorrentes');
    await processRecurringTransactions();
  }, { timezone: 'America/Sao_Paulo' });

  // Relatório mensal: dia 1 às 09h BRT
  cron.schedule('0 9 1 * *', async () => {
    logger.info('Cron: relatório mensal');
    await sendMonthlyReports();
  }, { timezone: 'America/Sao_Paulo' });

  // Resumo diário às 20h BRT
  cron.schedule('0 20 * * *', async () => {
    logger.info('Cron: resumo diário 20h');
    await sendDailySummaries();
  }, { timezone: 'America/Sao_Paulo' });

  // Limpeza de sessões antigas: toda madrugada às 03h
  cron.schedule('0 3 * * *', async () => {
    const { db } = await import('../config/database');
    await db.query(`DELETE FROM sessions WHERE updated_at < NOW() - INTERVAL '2 hours'`);
    logger.info('Cron: sessões antigas limpas');
  }, { timezone: 'America/Sao_Paulo' });

  // Reset de alertas de orçamento: dia 1 de cada mês (novo mês, novos alertas)
  cron.schedule('0 0 1 * *', async () => {
    const { db } = await import('../config/database');
    await db.query(`UPDATE budgets SET last_alert_pct = 0`);
    logger.info('Cron: alertas de orçamento resetados');
  }, { timezone: 'America/Sao_Paulo' });

  logger.info('✅ Cron jobs iniciados (lembretes, recorrências, relatório mensal, resumo diário, limpeza)');
}
