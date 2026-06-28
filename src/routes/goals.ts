import { Router, Request, Response, NextFunction } from 'express';
import { db } from '../config/database';
import { authenticate } from '../middleware/auth';
import { AppError } from '../middleware/errorHandler';

const router = Router();
router.use(authenticate);

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { rows } = await db.query(
      `SELECT * FROM goals WHERE user_id=$1 AND status='active' ORDER BY created_at ASC`,
      [req.user!.sub]
    );
    res.json(rows);
  } catch (err) { next(err); }
});

router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { nome_objetivo, icone, meta_valor } = req.body as { nome_objetivo: string; icone?: string; meta_valor: number };
    if (!nome_objetivo || !meta_valor) throw new AppError('nome_objetivo e meta_valor são obrigatórios', 400);
    const { rows } = await db.query(
      `INSERT INTO goals (user_id, nome_objetivo, icone, meta_valor) VALUES ($1,$2,$3,$4) RETURNING *`,
      [req.user!.sub, nome_objetivo, icone || '🎯', meta_valor]
    );
    res.status(201).json(rows[0]);
  } catch (err) { next(err); }
});

router.post('/:id/deposit', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { valor } = req.body as { valor: number };
    if (!valor || valor <= 0) throw new AppError('valor deve ser positivo', 400);

    const { rows: goal } = await db.query(
      'SELECT * FROM goals WHERE id=$1 AND user_id=$2', [req.params.id, req.user!.sub]
    );
    if (!goal[0]) throw new AppError('Meta não encontrada', 404);

    const novoSaldo = parseFloat(goal[0].saldo) + valor;
    const status = novoSaldo >= parseFloat(goal[0].meta_valor) ? 'completed' : 'active';

    const { rows } = await db.query(
      `UPDATE goals SET saldo=$1, status=$2, updated_at=NOW() WHERE id=$3 RETURNING *`,
      [novoSaldo, status, req.params.id]
    );

    // Registra como transação de saída (reserva)
    await db.query(
      `INSERT INTO transactions (user_id, tipo, valor, categoria, descricao, date)
       VALUES ($1,'saida',$2,'Extras',$3,NOW())`,
      [req.user!.sub, valor, `Depósito na meta: ${goal[0].nome_objetivo}`]
    );

    res.json(rows[0]);
  } catch (err) { next(err); }
});

router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    await db.query(
      `UPDATE goals SET status='cancelled', updated_at=NOW() WHERE id=$1 AND user_id=$2`,
      [req.params.id, req.user!.sub]
    );
    res.json({ message: 'Meta removida.' });
  } catch (err) { next(err); }
});

export default router;
