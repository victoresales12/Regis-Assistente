import { Router, Request, Response, NextFunction } from 'express';
import bcrypt from 'bcrypt';
import { db } from '../config/database';
import { authenticate, requireAdmin } from '../middleware/auth';
import { AppError } from '../middleware/errorHandler';

const router = Router();
router.use(authenticate, requireAdmin);

// Listar usuários
router.get('/users', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { search, status, limit = '50', offset = '0' } = req.query as Record<string, string>;
    let query = `SELECT id, name, email, whatsapp_raw, status, plan, data_validade, created_at FROM profiles WHERE 1=1`;
    const params: unknown[] = [];
    let i = 1;

    if (search) {
      query += ` AND (name ILIKE $${i} OR email ILIKE $${i} OR whatsapp_raw ILIKE $${i})`;
      params.push(`%${search}%`); i++;
    }
    if (status) { query += ` AND status = $${i++}`; params.push(status); }
    query += ` ORDER BY created_at DESC LIMIT $${i++} OFFSET $${i++}`;
    params.push(parseInt(limit), parseInt(offset));

    const { rows } = await db.query(query, params);
    res.json(rows);
  } catch (err) { next(err); }
});

// Detalhe do usuário
router.get('/users/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const [profile, transactions, reminders] = await Promise.all([
      db.query('SELECT * FROM profiles WHERE id = $1', [req.params.id]),
      db.query('SELECT * FROM transactions WHERE user_id = $1 ORDER BY date DESC LIMIT 50', [req.params.id]),
      db.query('SELECT * FROM reminders WHERE user_id = $1 ORDER BY due_date ASC', [req.params.id]),
    ]);
    if (!profile.rows[0]) throw new AppError('Usuário não encontrado', 404);
    res.json({ profile: profile.rows[0], transactions: transactions.rows, reminders: reminders.rows });
  } catch (err) { next(err); }
});

// Atualizar status/assinatura
router.patch('/users/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { status, data_validade, name, notes } = req.body as Record<string, string>;
    const fields: string[] = [];
    const params: unknown[] = [];
    let i = 1;
    if (status) { fields.push(`status = $${i++}`); params.push(status); }
    if (data_validade) { fields.push(`data_validade = $${i++}`); params.push(data_validade); }
    if (name) { fields.push(`name = $${i++}`); params.push(name); }
    if (notes) { fields.push(`notes = $${i++}`); params.push(notes); }
    if (!fields.length) throw new AppError('Nenhum campo para atualizar', 400);
    fields.push(`updated_at = NOW()`);
    params.push(req.params.id);
    const { rows } = await db.query(
      `UPDATE profiles SET ${fields.join(', ')} WHERE id = $${i} RETURNING *`,
      params
    );
    res.json(rows[0]);
  } catch (err) { next(err); }
});

// Reset de senha manual
router.post('/users/:id/reset-password', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const tempPassword = Math.random().toString(36).slice(-8).toUpperCase();
    const hash = await bcrypt.hash(tempPassword, 10);
    await db.query('UPDATE profiles SET password_hash = $1, updated_at = NOW() WHERE id = $2', [hash, req.params.id]);
    res.json({ temp_password: tempPassword, message: 'Envie essa senha ao usuário por WhatsApp ou e-mail.' });
  } catch (err) { next(err); }
});

// Métricas do painel
router.get('/metrics', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const [users, revenue, logs] = await Promise.all([
      db.query(`SELECT
        COUNT(*) FILTER (WHERE status = 'active') AS active,
        COUNT(*) FILTER (WHERE status = 'pending') AS pending,
        COUNT(*) FILTER (WHERE status = 'blocked') AS blocked,
        COUNT(*) FILTER (WHERE status = 'cancelled') AS cancelled,
        COUNT(*) AS total
        FROM profiles`),
      db.query(`SELECT
        COUNT(*) AS total_transactions,
        SUM(CASE WHEN tipo = 'entrada' THEN valor ELSE 0 END) AS total_entradas,
        SUM(CASE WHEN tipo = 'saida' THEN valor ELSE 0 END) AS total_saidas
        FROM transactions WHERE date >= DATE_TRUNC('month', NOW())`),
      db.query(`SELECT type, COUNT(*) AS count FROM system_logs
        WHERE created_at >= NOW() - INTERVAL '24 hours' GROUP BY type`),
    ]);
    res.json({ users: users.rows[0], revenue: revenue.rows[0], logs_24h: logs.rows });
  } catch (err) { next(err); }
});

// Criar usuário manualmente
router.post('/users', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { name, email, whatsapp_raw, password } = req.body as Record<string, string>;
    if (!whatsapp_raw) throw new AppError('whatsapp_raw é obrigatório', 400);
    const hash = password ? await bcrypt.hash(password, 10) : null;
    const { rows } = await db.query(
      `INSERT INTO profiles (name, email, whatsapp_raw, password_hash, status)
       VALUES ($1,$2,$3,$4,'active') RETURNING id, name, email, whatsapp_raw, status`,
      [name, email, whatsapp_raw, hash]
    );
    res.status(201).json(rows[0]);
  } catch (err) { next(err); }
});

// Soft delete usuário
router.delete('/users/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    await db.query(
      `UPDATE profiles SET status='cancelled', updated_at=NOW() WHERE id=$1`,
      [req.params.id]
    );
    res.json({ message: 'Usuário desativado.' });
  } catch (err) { next(err); }
});

// Transações de usuário (modo suporte)
router.get('/users/:id/transactions', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { limit = '50' } = req.query as Record<string, string>;
    const { rows } = await db.query(
      `SELECT * FROM transactions WHERE user_id=$1 ORDER BY date DESC LIMIT $2`,
      [req.params.id, parseInt(limit)]
    );
    res.json(rows);
  } catch (err) { next(err); }
});

// Deletar transação de qualquer usuário
router.delete('/transactions/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    await db.query('DELETE FROM transactions WHERE id=$1', [req.params.id]);
    res.json({ message: 'Transação removida.' });
  } catch (err) { next(err); }
});

// Logs do sistema
router.get('/logs', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { type, limit = '100' } = req.query as Record<string, string>;
    let query = 'SELECT * FROM system_logs';
    const params: unknown[] = [];
    if (type) { query += ' WHERE type = $1'; params.push(type); }
    query += ` ORDER BY created_at DESC LIMIT ${parseInt(limit)}`;
    const { rows } = await db.query(query, params);
    res.json(rows);
  } catch (err) { next(err); }
});

// App configs
router.get('/configs', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { rows } = await db.query('SELECT * FROM app_configs ORDER BY key');
    res.json(rows);
  } catch (err) { next(err); }
});

router.put('/configs/:key', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { value } = req.body as { value: string };
    const { rows } = await db.query(
      `INSERT INTO app_configs (key, value, updated_at) VALUES ($1, $2, NOW())
       ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = NOW() RETURNING *`,
      [req.params.key, value]
    );
    res.json(rows[0]);
  } catch (err) { next(err); }
});

export default router;
