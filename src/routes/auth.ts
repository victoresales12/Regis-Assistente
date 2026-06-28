import { Router, Request, Response, NextFunction } from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { db } from '../config/database';
import { env } from '../config/env';
import { AppError } from '../middleware/errorHandler';
import { authenticate } from '../middleware/auth';
import { Profile } from '../types';
import { sendTextMessage } from '../services/whatsapp';

const router = Router();

router.post('/login', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { email, password } = req.body as { email: string; password: string };
    if (!email || !password) throw new AppError('Email e senha são obrigatórios', 400);

    const { rows } = await db.query('SELECT * FROM profiles WHERE email = $1 LIMIT 1', [email]);
    const profile = rows[0] as Profile | undefined;

    if (!profile || !profile.password_hash) throw new AppError('Credenciais inválidas', 401);

    const valid = await bcrypt.compare(password, profile.password_hash);
    if (!valid) throw new AppError('Credenciais inválidas', 401);

    const isAdmin = email === env.admin.email;
    const token = jwt.sign(
      { sub: profile.id, email: profile.email, role: isAdmin ? 'admin' : 'user' },
      env.jwt.secret,
      { expiresIn: env.jwt.expiresIn } as jwt.SignOptions
    );

    res.json({ token, profile: { id: profile.id, name: profile.name, email: profile.email, status: profile.status } });
  } catch (err) {
    next(err);
  }
});

router.post('/forgot-password', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { email } = req.body as { email: string };
    const { rows } = await db.query('SELECT id FROM profiles WHERE email = $1 LIMIT 1', [email]);
    // Sempre retorna 200 para não expor se e-mail existe
    if (!rows[0]) { res.json({ message: 'Se o e-mail existir, você receberá as instruções.' }); return; }

    const tempPassword = Math.random().toString(36).slice(-8).toUpperCase();
    const hash = await bcrypt.hash(tempPassword, 10);
    await db.query('UPDATE profiles SET password_hash = $1, updated_at = NOW() WHERE id = $2', [hash, rows[0].id]);

    // TODO: Enviar via Resend
    // await sendEmail(email, 'Sua nova senha — Régis', `Sua senha temporária: ${tempPassword}`)

    res.json({ message: 'Se o e-mail existir, você receberá as instruções.' });
  } catch (err) {
    next(err);
  }
});

router.post('/change-password', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { current_password, new_password } = req.body as { current_password: string; new_password: string };
    const { rows } = await db.query('SELECT password_hash FROM profiles WHERE id = $1', [req.user!.sub]);
    const profile = rows[0] as Pick<Profile, 'password_hash'>;

    if (!profile.password_hash) throw new AppError('Senha não definida', 400);
    const valid = await bcrypt.compare(current_password, profile.password_hash);
    if (!valid) throw new AppError('Senha atual incorreta', 400);

    if (new_password.length < 8) throw new AppError('Nova senha deve ter ao menos 8 caracteres', 400);
    const hash = await bcrypt.hash(new_password, 10);
    await db.query('UPDATE profiles SET password_hash = $1, updated_at = NOW() WHERE id = $2', [hash, req.user!.sub]);

    res.json({ message: 'Senha alterada com sucesso.' });
  } catch (err) {
    next(err);
  }
});

router.get('/me', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { rows } = await db.query(
      'SELECT id, name, email, whatsapp_raw, status, plan, data_validade, created_at FROM profiles WHERE id = $1',
      [req.user!.sub]
    );
    res.json(rows[0]);
  } catch (err) { next(err); }
});

// Solicitar login via WhatsApp (magic link)
router.post('/whatsapp-login', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { whatsapp } = req.body as { whatsapp: string };
    if (!whatsapp) throw new AppError('whatsapp é obrigatório', 400);
    const normalized = whatsapp.replace(/\D/g, '');

    const { rows } = await db.query(
      `SELECT id, name FROM profiles WHERE whatsapp_raw = $1 AND status = 'active' LIMIT 1`,
      [normalized]
    );
    // Sempre retorna 200 para não expor existência do número
    if (!rows[0]) {
      res.json({ message: 'Se o número estiver cadastrado, você receberá um link.' });
      return;
    }

    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString(); // 15 min

    await db.query(
      `INSERT INTO whatsapp_login_tokens (user_id, token, expires_at)
       VALUES ($1, $2, $3)`,
      [rows[0].id, token, expiresAt]
    );

    const loginUrl = `${env.app.dashboardUrl}/auth/token?t=${token}`;
    await sendTextMessage(normalized,
      `🔐 *Login Régis*\n\nOlá${rows[0].name ? ', ' + rows[0].name : ''}!\n\nClique no link abaixo para entrar no painel:\n👉 ${loginUrl}\n\n⏰ _Válido por 15 minutos. Não compartilhe este link._`
    );

    res.json({ message: 'Se o número estiver cadastrado, você receberá um link.' });
  } catch (err) { next(err); }
});

// Validar token do magic link
router.post('/token-login', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { token } = req.body as { token: string };
    if (!token) throw new AppError('token é obrigatório', 400);

    const { rows } = await db.query(
      `SELECT wt.user_id, p.email, p.name, p.status
       FROM whatsapp_login_tokens wt
       JOIN profiles p ON p.id = wt.user_id
       WHERE wt.token = $1 AND wt.expires_at > NOW() AND wt.used = false`,
      [token]
    );

    if (!rows[0]) throw new AppError('Link inválido ou expirado', 401);

    await db.query(
      `UPDATE whatsapp_login_tokens SET used = true WHERE token = $1`, [token]
    );

    const isAdmin = rows[0].email === env.admin.email;
    const jwtToken = jwt.sign(
      { sub: rows[0].user_id, email: rows[0].email, role: isAdmin ? 'admin' : 'user' },
      env.jwt.secret,
      { expiresIn: env.jwt.expiresIn } as jwt.SignOptions
    );

    res.json({ token: jwtToken, profile: { id: rows[0].user_id, name: rows[0].name, email: rows[0].email } });
  } catch (err) { next(err); }
});

router.patch('/me', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const allowed = ['name', 'email', 'whatsapp_raw'] as const;
    const fields: string[] = [];
    const params: unknown[] = [];
    let i = 1;
    for (const key of allowed) {
      if (req.body[key] !== undefined) {
        fields.push(`${key} = $${i++}`);
        params.push(req.body[key]);
      }
    }
    if (!fields.length) throw new AppError('Nenhum campo para atualizar', 400);
    fields.push(`updated_at = NOW()`);
    params.push(req.user!.sub);
    const { rows } = await db.query(
      `UPDATE profiles SET ${fields.join(', ')} WHERE id = $${i} RETURNING id, name, email, whatsapp_raw, status`,
      params
    );
    res.json(rows[0]);
  } catch (err) { next(err); }
});

export default router;
