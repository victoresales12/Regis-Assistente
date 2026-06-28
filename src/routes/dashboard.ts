import { Router, Request, Response, NextFunction } from 'express';
import { db } from '../config/database';
import { authenticate } from '../middleware/auth';

const router = Router();
router.use(authenticate);

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.sub;
    const now = new Date();
    const firstOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();

    const [summary, recent, reminders] = await Promise.all([
      db.query(
        `SELECT
           COALESCE(SUM(CASE WHEN tipo = 'entrada' THEN valor ELSE 0 END), 0) AS total_entradas,
           COALESCE(SUM(CASE WHEN tipo = 'saida' THEN valor ELSE 0 END), 0) AS total_saidas,
           COALESCE(SUM(CASE WHEN tipo = 'entrada' THEN valor ELSE -valor END), 0) AS saldo
         FROM transactions WHERE user_id = $1 AND date >= $2`,
        [userId, firstOfMonth]
      ),
      db.query(
        `SELECT * FROM transactions WHERE user_id = $1 ORDER BY date DESC LIMIT 10`,
        [userId]
      ),
      db.query(
        `SELECT * FROM reminders WHERE user_id = $1 AND status = 'pending' AND due_date >= CURRENT_DATE ORDER BY due_date ASC LIMIT 5`,
        [userId]
      ),
    ]);

    res.json({
      summary: summary.rows[0],
      recent_transactions: recent.rows,
      upcoming_reminders: reminders.rows,
    });
  } catch (err) { next(err); }
});

router.get('/chart', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { rows } = await db.query(
      `SELECT
         DATE_TRUNC('day', date) AS day,
         SUM(CASE WHEN tipo = 'entrada' THEN valor ELSE 0 END) AS entradas,
         SUM(CASE WHEN tipo = 'saida' THEN valor ELSE 0 END) AS saidas
       FROM transactions
       WHERE user_id = $1 AND date >= NOW() - INTERVAL '30 days'
       GROUP BY day ORDER BY day ASC`,
      [req.user!.sub]
    );
    res.json(rows);
  } catch (err) { next(err); }
});

router.get('/categories', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const firstOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();
    const { rows } = await db.query(
      `SELECT categoria, tipo,
         SUM(valor) AS total,
         COUNT(*) AS count
       FROM transactions
       WHERE user_id = $1 AND date >= $2
       GROUP BY categoria, tipo ORDER BY total DESC`,
      [req.user!.sub, firstOfMonth]
    );
    res.json(rows);
  } catch (err) { next(err); }
});

export default router;
