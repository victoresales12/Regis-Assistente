import { Router, Request, Response, NextFunction } from 'express';
import { db } from '../config/database';
import { authenticate } from '../middleware/auth';
import { AppError } from '../middleware/errorHandler';

const router = Router();
router.use(authenticate);

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { status = 'pending' } = req.query as { status?: string };
    const { rows } = await db.query(
      `SELECT * FROM reminders WHERE user_id = $1 AND status = $2 ORDER BY due_date ASC`,
      [req.user!.sub, status]
    );
    res.json(rows);
  } catch (err) { next(err); }
});

router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { descricao, valor, due_date, categoria } = req.body as {
      descricao: string; valor: number; due_date: string; categoria?: string;
    };
    if (!descricao || !valor || !due_date) throw new AppError('descricao, valor e due_date são obrigatórios', 400);

    const dateOnly = due_date.includes('T') ? due_date.split('T')[0] : due_date;

    const { rows } = await db.query(
      `INSERT INTO reminders (user_id, descricao, valor, due_date, categoria) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [req.user!.sub, descricao, valor, dateOnly, categoria || 'Contas']
    );
    res.status(201).json(rows[0]);
  } catch (err) { next(err); }
});

router.patch('/:id/status', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { status } = req.body as { status: string };
    if (!['paid', 'cancelled', 'pending'].includes(status)) throw new AppError('Status inválido', 400);

    const { rows } = await db.query(
      `UPDATE reminders SET status = $1 WHERE id = $2 AND user_id = $3 RETURNING *`,
      [status, req.params.id, req.user!.sub]
    );
    if (!rows[0]) throw new AppError('Lembrete não encontrado', 404);
    res.json(rows[0]);
  } catch (err) { next(err); }
});

router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    await db.query(
      `UPDATE reminders SET status = 'cancelled' WHERE id = $1 AND user_id = $2`,
      [req.params.id, req.user!.sub]
    );
    res.json({ message: 'Lembrete cancelado.' });
  } catch (err) { next(err); }
});

export default router;
