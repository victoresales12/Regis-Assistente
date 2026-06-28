import { Router, Request, Response, NextFunction } from 'express';
import { authenticate } from '../middleware/auth';
import { db } from '../config/database';
import { env } from '../config/env';
import {
  getAuthUrl,
  exchangeCodeForTokens,
  listUpcomingEvents,
  createCalendarEvent,
  deleteCalendarEvent,
} from '../services/googleCalendar';
import { AppError } from '../middleware/errorHandler';

const router = Router();
router.use(authenticate);

// Retorna URL para o usuário autorizar o Google Calendar
router.get('/auth-url', (req: Request, res: Response) => {
  const url = getAuthUrl(req.user!.sub);
  res.json({ url });
});

// Callback OAuth do Google
router.get('/callback', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { code, state: userId } = req.query as Record<string, string>;
    if (!code || !userId) throw new AppError('Parâmetros inválidos', 400);

    const tokens = await exchangeCodeForTokens(code);
    const expiry = new Date(tokens.expiry_date).toISOString();

    await db.query(
      `UPDATE profiles SET
         google_access_token = $1,
         google_refresh_token = $2,
         google_token_expiry = $3,
         updated_at = NOW()
       WHERE id = $4`,
      [tokens.access_token, tokens.refresh_token, expiry, userId]
    );

    // Redireciona para o dashboard com sucesso
    res.redirect(`${env.app.dashboardUrl}?google_calendar=connected`);
  } catch (err) {
    next(err);
  }
});

// Status da integração
router.get('/status', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { rows } = await db.query(
      `SELECT google_refresh_token IS NOT NULL AS connected FROM profiles WHERE id = $1`,
      [req.user!.sub]
    );
    res.json({ connected: rows[0]?.connected ?? false });
  } catch (err) { next(err); }
});

// Desconectar Google Calendar
router.delete('/disconnect', async (req: Request, res: Response, next: NextFunction) => {
  try {
    await db.query(
      `UPDATE profiles SET
         google_access_token = NULL,
         google_refresh_token = NULL,
         google_token_expiry = NULL,
         updated_at = NOW()
       WHERE id = $1`,
      [req.user!.sub]
    );
    res.json({ message: 'Google Calendar desconectado.' });
  } catch (err) { next(err); }
});

// Listar eventos dos próximos N dias
router.get('/events', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const days = parseInt((req.query.days as string) || '7');
    const events = await listUpcomingEvents(req.user!.sub, days);
    res.json(events);
  } catch (err) { next(err); }
});

// Criar evento manualmente
router.post('/events', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { title, description, date, all_day } = req.body as {
      title: string; description?: string; date: string; all_day?: boolean;
    };
    if (!title || !date) throw new AppError('title e date são obrigatórios', 400);

    const eventId = await createCalendarEvent(
      req.user!.sub,
      title,
      description || '',
      date,
      all_day !== false
    );

    if (!eventId) throw new AppError('Usuário não conectou o Google Calendar', 400);
    res.status(201).json({ event_id: eventId });
  } catch (err) { next(err); }
});

// Deletar evento
router.delete('/events/:eventId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    await deleteCalendarEvent(req.user!.sub, req.params.eventId);
    res.json({ message: 'Evento removido.' });
  } catch (err) { next(err); }
});

export default router;
