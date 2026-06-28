import { Router, Request, Response, NextFunction } from 'express';
import { db } from '../config/database';
import { authenticate } from '../middleware/auth';
import { VALID_CATEGORIES } from '../types';

const router = Router();
router.use(authenticate);

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    // Retorna categorias padrão + customizadas do usuário
    const { rows: custom } = await db.query(
      `SELECT nome, icone, cor, true as is_custom FROM categories WHERE user_id=$1 ORDER BY nome`,
      [req.user!.sub]
    );
    const defaults = VALID_CATEGORIES.map(c => ({ nome: c, icone: '📦', cor: '#6B7280', is_custom: false }));
    const all = [...defaults, ...custom];
    res.json({ all, defaults, custom });
  } catch (err) { next(err); }
});

router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { nome, icone, cor } = req.body as { nome: string; icone?: string; cor?: string };
    const { rows } = await db.query(
      `INSERT INTO categories (user_id, nome, icone, cor) VALUES ($1,$2,$3,$4)
       ON CONFLICT (user_id, nome) DO UPDATE SET icone=$3, cor=$4 RETURNING *`,
      [req.user!.sub, nome, icone || '📦', cor || '#6B7280']
    );
    res.status(201).json(rows[0]);
  } catch (err) { next(err); }
});

export default router;
