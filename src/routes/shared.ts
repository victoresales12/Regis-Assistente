import { Router, Request, Response, NextFunction } from 'express';
import { authenticate } from '../middleware/auth';
import { db } from '../config/database';
import { AppError } from '../middleware/errorHandler';
import crypto from 'crypto';

const router = Router();
router.use(authenticate);

// Listar membros com acesso à minha conta
router.get('/members', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { rows } = await db.query(
      `SELECT sa.id, sa.role, sa.created_at,
         p.name AS member_name, p.email AS member_email, p.whatsapp_raw
       FROM shared_access sa
       JOIN profiles p ON p.id = sa.member_id
       WHERE sa.owner_id = $1 AND sa.status = 'active'
       ORDER BY sa.created_at DESC`,
      [req.user!.sub]
    );
    res.json(rows);
  } catch (err) { next(err); }
});

// Contas às quais tenho acesso (como membro)
router.get('/access', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { rows } = await db.query(
      `SELECT sa.id, sa.role, sa.owner_id,
         p.name AS owner_name, p.email AS owner_email
       FROM shared_access sa
       JOIN profiles p ON p.id = sa.owner_id
       WHERE sa.member_id = $1 AND sa.status = 'active'`,
      [req.user!.sub]
    );
    res.json(rows);
  } catch (err) { next(err); }
});

// Gerar convite de acesso
router.post('/invite', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { role = 'viewer' } = req.body as { role?: string };
    if (!['viewer', 'editor'].includes(role)) throw new AppError('role deve ser viewer ou editor', 400);

    const token = crypto.randomBytes(24).toString('hex');
    const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(); // 48h

    await db.query(
      `INSERT INTO shared_invites (owner_id, token, role, expires_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (owner_id, role) DO UPDATE SET token = $2, expires_at = $4`,
      [req.user!.sub, token, role, expiresAt]
    );

    res.json({
      invite_url: `${process.env.APP_DASHBOARD_URL || 'https://app.falaregis.com'}/join?token=${token}`,
      expires_in: '48 horas',
      role,
    });
  } catch (err) { next(err); }
});

// Aceitar convite
router.post('/join', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { token } = req.body as { token: string };
    if (!token) throw new AppError('token é obrigatório', 400);

    const { rows } = await db.query(
      `SELECT * FROM shared_invites WHERE token = $1 AND expires_at > NOW()`,
      [token]
    );
    if (!rows[0]) throw new AppError('Convite inválido ou expirado', 400);

    const invite = rows[0];
    if (invite.owner_id === req.user!.sub) throw new AppError('Você não pode se convidar', 400);

    // Verifica se já é membro
    const { rows: existing } = await db.query(
      `SELECT id FROM shared_access WHERE owner_id = $1 AND member_id = $2`,
      [invite.owner_id, req.user!.sub]
    );
    if (existing[0]) throw new AppError('Você já tem acesso a esta conta', 409);

    await db.query(
      `INSERT INTO shared_access (owner_id, member_id, role, status)
       VALUES ($1, $2, $3, 'active')`,
      [invite.owner_id, req.user!.sub, invite.role]
    );

    // Invalida convite após uso
    await db.query(`DELETE FROM shared_invites WHERE token = $1`, [token]);

    res.json({ message: 'Acesso concedido com sucesso!', role: invite.role });
  } catch (err) { next(err); }
});

// Remover membro
router.delete('/members/:memberId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { rowCount } = await db.query(
      `UPDATE shared_access SET status = 'revoked'
       WHERE owner_id = $1 AND member_id = $2`,
      [req.user!.sub, req.params.memberId]
    );
    if (!rowCount) throw new AppError('Membro não encontrado', 404);
    res.json({ message: 'Acesso revogado.' });
  } catch (err) { next(err); }
});

// Sair de uma conta compartilhada
router.delete('/access/:ownerId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    await db.query(
      `UPDATE shared_access SET status = 'revoked'
       WHERE owner_id = $1 AND member_id = $2`,
      [req.params.ownerId, req.user!.sub]
    );
    res.json({ message: 'Você saiu da conta compartilhada.' });
  } catch (err) { next(err); }
});

export default router;
