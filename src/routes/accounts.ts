import { Router, Request, Response, NextFunction } from 'express';
import { authenticate } from '../middleware/auth';
import { db } from '../config/database';
import { AppError } from '../middleware/errorHandler';

// Multi-conta: usuário pode ter conta "Pessoal" e "Negócio" separadas
const router = Router();
router.use(authenticate);

// Listar contas do usuário
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { rows } = await db.query(
      `SELECT a.*,
         (SELECT COALESCE(SUM(CASE WHEN tipo='entrada' THEN valor ELSE -valor END), 0)
          FROM transactions WHERE account_id = a.id) AS saldo
       FROM accounts a WHERE a.user_id = $1 ORDER BY a.is_default DESC, a.name ASC`,
      [req.user!.sub]
    );
    res.json(rows);
  } catch (err) { next(err); }
});

// Criar nova conta
router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { name, type = 'personal', icon, color } = req.body as {
      name: string; type?: string; icon?: string; color?: string;
    };
    if (!name) throw new AppError('name é obrigatório', 400);
    if (!['personal', 'business', 'savings', 'investment'].includes(type)) {
      throw new AppError('type inválido', 400);
    }

    // Primeira conta vira padrão automaticamente
    const { rows: existing } = await db.query(
      `SELECT COUNT(*) AS total FROM accounts WHERE user_id = $1`, [req.user!.sub]
    );
    const isDefault = Number(existing[0].total) === 0;

    const { rows } = await db.query(
      `INSERT INTO accounts (user_id, name, type, icon, color, is_default)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [req.user!.sub, name, type, icon || '💼', color || '#6366f1', isDefault]
    );
    res.status(201).json(rows[0]);
  } catch (err) { next(err); }
});

// Definir conta padrão
router.patch('/:id/default', async (req: Request, res: Response, next: NextFunction) => {
  try {
    // Remove padrão de todas as outras
    await db.query(`UPDATE accounts SET is_default = false WHERE user_id = $1`, [req.user!.sub]);
    const { rows } = await db.query(
      `UPDATE accounts SET is_default = true WHERE id = $1 AND user_id = $2 RETURNING *`,
      [req.params.id, req.user!.sub]
    );
    if (!rows[0]) throw new AppError('Conta não encontrada', 404);
    res.json(rows[0]);
  } catch (err) { next(err); }
});

// Atualizar conta
router.patch('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { name, icon, color } = req.body as Record<string, string>;
    const fields: string[] = [];
    const params: unknown[] = [];
    let i = 1;
    if (name) { fields.push(`name = $${i++}`); params.push(name); }
    if (icon) { fields.push(`icon = $${i++}`); params.push(icon); }
    if (color) { fields.push(`color = $${i++}`); params.push(color); }
    if (!fields.length) throw new AppError('Nenhum campo para atualizar', 400);
    params.push(req.params.id, req.user!.sub);
    const { rows } = await db.query(
      `UPDATE accounts SET ${fields.join(', ')} WHERE id = $${i++} AND user_id = $${i} RETURNING *`,
      params
    );
    if (!rows[0]) throw new AppError('Conta não encontrada', 404);
    res.json(rows[0]);
  } catch (err) { next(err); }
});

// Deletar conta (só se não tiver transações)
router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { rows: txns } = await db.query(
      `SELECT COUNT(*) AS total FROM transactions WHERE account_id = $1`, [req.params.id]
    );
    if (Number(txns[0].total) > 0) {
      throw new AppError('Não é possível excluir uma conta com transações. Mova as transações primeiro.', 400);
    }
    const { rowCount } = await db.query(
      `DELETE FROM accounts WHERE id = $1 AND user_id = $2 AND is_default = false`,
      [req.params.id, req.user!.sub]
    );
    if (!rowCount) throw new AppError('Conta não encontrada ou é a conta padrão', 404);
    res.json({ message: 'Conta removida.' });
  } catch (err) { next(err); }
});

export default router;
