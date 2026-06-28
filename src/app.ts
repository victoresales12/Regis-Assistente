import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { env } from './config/env';
import { errorHandler } from './middleware/errorHandler';
import { requestLogger } from './middleware/requestLogger';

import authRoutes from './routes/auth';
import transactionRoutes from './routes/transactions';
import reminderRoutes from './routes/reminders';
import dashboardRoutes from './routes/dashboard';
import adminRoutes from './routes/admin';
import webhookRoutes from './routes/webhooks';
import goalRoutes from './routes/goals';
import categoryRoutes from './routes/categories';
import insightRoutes from './routes/insights';
import budgetRoutes from './routes/budgets';
import recurringRoutes from './routes/recurring';
import calendarRoutes from './routes/calendar';
import sharedRoutes from './routes/shared';
import accountRoutes from './routes/accounts';
import analyticsRoutes from './routes/analytics';
import exportRoutes from './routes/export';

const app = express();

app.use(helmet());
app.use(cors({
  origin: env.isDev
    ? '*'
    : ['https://app.falaregis.com', 'https://admin.falaregis.com'],
  credentials: true,
}));

// Webhooks precisam do raw body antes do json parser
app.use('/webhook', express.raw({ type: ['application/json', '*/*'] }));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(requestLogger);

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.path === '/health',
});
app.use('/api', limiter);

// Health check
app.get('/health', (_req, res) =>
  res.json({ status: 'ok', timestamp: new Date().toISOString(), version: '1.0.0' })
);

// Rotas da API
app.use('/api/auth', authRoutes);
app.use('/api/transactions', transactionRoutes);
app.use('/api/reminders', reminderRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/goals', goalRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/insights', insightRoutes);
app.use('/api/budgets', budgetRoutes);
app.use('/api/recurring', recurringRoutes);
app.use('/api/calendar', calendarRoutes);
app.use('/api/shared', sharedRoutes);
app.use('/api/accounts', accountRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/export', exportRoutes);
app.use('/api/admin', adminRoutes);

// Webhooks externos (WhatsApp, Ticto)
app.use('/webhook', webhookRoutes);

app.use(errorHandler);

export default app;
