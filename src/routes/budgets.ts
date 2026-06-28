import { Router, Request, Response, NextFunction } from 'express';
import { db } from '../config/database';
import { authenticate } from '../middleware/auth';
import { AppError } from '../middleware/errorHandler';
import { DateTime } from 'luxon';

const router = Router();
router.use(authenticate);

function mesRef(mes?: number, ano?: number): string {
  // Retorna formato 'yyyy-MM' — padrão usado em todo o backend
  const now = DateTime.now().setZone('America/Sao_Paulo');
  const m = mes ?? now.month;
  const a = ano ?? now.year;
  return `${a}-${String(m).padStart(2, '0')}`;
}

// Lista budgets do mês + progresso real de gastos
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const mes = parseInt(req.query.mes as string) || undefined;
    const ano = parseInt(req.query.ano as string) || undefined;
    const ref = mesRef(mes, ano);

    const { rows } = await db.query(
      `SELECT b.*,
         COALESCE(t.gasto, 0) AS gasto_atual,
         ROUND(COALESCE(t.gasto, 0) / b.valor_limite * 100, 1) AS percentual
       FROM budgets b
       LEFT JOIN (
         SELECT categoria, SUM(valor) AS gasto
         FROM transactions
         WHERE user_id = $1 AND tipo = 'saida'
           AND to_char(date, 'YYYY-MM') = $2
         GROUP BY categoria
       ) t ON t.categoria = b.categoria
       WHERE b.user_id = $1 AND b.mes = $2
       ORDER BY percentual DESC NULLS LAST`,
      [req.user!.sub, ref]
    );
    res.json(rows);
  } catch (err) { next(err); }
});

router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { categoria, valor_limite, mes, ano } = req.body as {
      categoria: string; valor_limite: number; mes?: number; ano?: number;
    };
    if (!categoria || !valor_limite) throw new AppError('categoria e valor_limite sao obrigatorios', 400);

    const ref = mesRef(mes, ano);
    const { rows } = await db.query(
      `INSERT INTO budgets (user_id, categoria, valor_limite, mes)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, categoria, mes)
       DO UPDATE SET valor_limite = $3
       RETURNING *`,
      [req.user!.sub, categoria, valor_limite, ref]
    );
    res.status(201).json(rows[0]);
  } catch (err) { next(err); }
});

router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    await db.query('DELETE FROM budgets WHERE id = $1 AND user_id = $2', [req.params.id, req.user!.sub]);
    res.json({ message: 'Budget removido.' });
  } catch (err) { next(err); }
});

export default router;
