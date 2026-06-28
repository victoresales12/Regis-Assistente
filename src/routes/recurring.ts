import { Router, Request, Response, NextFunction } from 'express';
import { db } from '../config/database';
import { authenticate } from '../middleware/auth';
import { AppError } from '../middleware/errorHandler';
import { VALID_CATEGORIES } from '../types';
import { DateTime } from 'luxon';

const router = Router();
router.use(authenticate);

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { rows } = await db.query(
      `SELECT * FROM recurring_transactions WHERE user_id=$1 AND active=true ORDER BY next_date`,
      [req.user!.sub]
    );
    res.json(rows);
  } catch (err) { next(err); }
});

router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { tipo, valor, categoria, descricao, frequencia, dia_do_mes, start_date } = req.body as {
      tipo: string; valor: number; categoria: string; descricao: string;
      frequencia: string; dia_do_mes?: number; start_date?: string;
    };

    if (!['entrada', 'saida'].includes(tipo)) throw new AppError('tipo inválido', 400);
    if (!VALID_CATEGORIES.includes(categoria as never)) throw new AppError('categoria inválida', 400);
    if (!['daily', 'weekly', 'monthly', 'yearly'].includes(frequencia)) throw new AppError('frequencia inválida', 400);

    const nextDate = start_date || DateTime.now().setZone('America/Sao_Paulo').toFormat('yyyy-MM-dd');

    const { rows } = await db.query(
      `INSERT INTO recurring_transactions (user_id, tipo, valor, categoria, descricao, frequencia, dia_do_mes, next_date)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [req.user!.sub, tipo, valor, categoria, descricao, frequencia, dia_do_mes || null, nextDate]
    );
    res.status(201).json(rows[0]);
  } catch (err) { next(err); }
});

router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    await db.query(
      `UPDATE recurring_transactions SET active=false WHERE id=$1 AND user_id=$2`,
      [req.params.id, req.user!.sub]
    );
    res.json({ message: 'Recorrência desativada.' });
  } catch (err) { next(err); }
});

export default router;
