import { Router, Request, Response, NextFunction } from 'express';
import { db } from '../config/database';
import { authenticate } from '../middleware/auth';
import { AppError } from '../middleware/errorHandler';
import { VALID_CATEGORIES } from '../types';

const router = Router();
router.use(authenticate);

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { start, end, categoria, tipo, limit = '50', offset = '0' } = req.query as Record<string, string>;
    let query = 'SELECT * FROM transactions WHERE user_id = $1';
    const params: unknown[] = [req.user!.sub];
    let i = 2;

    if (start) { query += ` AND date >= $${i++}`; params.push(start); }
    if (end) { query += ` AND date <= $${i++}`; params.push(end + 'T23:59:59-03:00'); }
    if (categoria) { query += ` AND categoria = $${i++}`; params.push(categoria); }
    if (tipo) { query += ` AND tipo = $${i++}`; params.push(tipo); }

    query += ` ORDER BY date DESC LIMIT $${i++} OFFSET $${i++}`;
    params.push(parseInt(limit), parseInt(offset));

    const { rows } = await db.query(query, params);
    res.json(rows);
  } catch (err) { next(err); }
});

router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { tipo, valor, categoria, descricao, date } = req.body as {
      tipo: string; valor: number; categoria: string; descricao: string; date: string;
    };

    if (!['entrada', 'saida'].includes(tipo)) throw new AppError('tipo inválido', 400);
    if (!valor || valor <= 0) throw new AppError('valor deve ser positivo', 400);
    if (!VALID_CATEGORIES.includes(categoria as never)) throw new AppError(`Categoria inválida: ${categoria}`, 400);
    if (!date) throw new AppError('date é obrigatório', 400);

    const { rows } = await db.query(
      `INSERT INTO transactions (user_id, tipo, valor, categoria, descricao, date)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [req.user!.sub, tipo, valor, categoria, descricao, date]
    );
    res.status(201).json(rows[0]);
  } catch (err) { next(err); }
});

router.patch('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { valor, descricao, categoria, date } = req.body as Record<string, unknown>;
    const fields: string[] = [];
    const params: unknown[] = [];
    let i = 1;
    if (valor !== undefined) { fields.push(`valor = $${i++}`); params.push(parseFloat(valor as string)); }
    if (descricao !== undefined) { fields.push(`descricao = $${i++}`); params.push(descricao); }
    if (categoria !== undefined) { fields.push(`categoria = $${i++}`); params.push(categoria); }
    if (date !== undefined) { fields.push(`date = $${i++}`); params.push(date); }
    if (!fields.length) throw new AppError('Nenhum campo para atualizar', 400);
    params.push(req.params.id, req.user!.sub);
    const { rows } = await db.query(
      `UPDATE transactions SET ${fields.join(', ')} WHERE id = $${i++} AND user_id = $${i} RETURNING *`,
      params
    );
    if (!rows[0]) throw new AppError('Transação não encontrada', 404);
    res.json(rows[0]);
  } catch (err) { next(err); }
});

router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { rowCount } = await db.query(
      'DELETE FROM transactions WHERE id = $1 AND user_id = $2',
      [req.params.id, req.user!.sub]
    );
    if (!rowCount) throw new AppError('Transação não encontrada', 404);
    res.json({ message: 'Removido com sucesso.' });
  } catch (err) { next(err); }
});

export default router;
