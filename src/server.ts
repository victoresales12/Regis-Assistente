import app from './app';
import { env } from './config/env';
import { logger } from './config/logger';
import { testConnection } from './config/database';
import { startCronJobs } from './jobs';
import { setupGlobalErrorHandlers } from './services/alertAdmin';

async function bootstrap() {
  try {
    // Captura uncaughtException e unhandledRejection → alerta admins via WhatsApp
    setupGlobalErrorHandlers();

    await testConnection();

    startCronJobs();

    app.listen(env.port, () => {
      logger.info(`Regis Backend rodando na porta ${env.port} [${env.nodeEnv}]`);
    });
  } catch (err) {
    logger.error('Falha ao iniciar servidor', err);
    process.exit(1);
  }
}

bootstrap();
