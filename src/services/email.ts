import { Resend } from 'resend';
import { env } from '../config/env';
import { logger } from '../config/logger';

const resend = new Resend(env.resend.apiKey);

export async function sendWelcomeEmail(to: string, name: string): Promise<void> {
  if (!env.resend.apiKey) return;
  try {
    await resend.emails.send({
      from: env.resend.from,
      to,
      subject: '🎉 Bem-vindo ao Régis Assistente!',
      html: `
        <div style="font-family:Inter,sans-serif;max-width:560px;margin:0 auto;background:#F8FAFC;padding:40px 24px">
          <div style="background:#0E61C9;border-radius:16px;padding:32px;text-align:center;margin-bottom:24px">
            <h1 style="color:#fff;margin:0;font-size:28px">Olá, ${name || 'seja bem-vindo'}! 👋</h1>
            <p style="color:#B3D4F5;margin:12px 0 0">Seu assistente financeiro está pronto.</p>
          </div>
          <div style="background:#fff;border-radius:16px;padding:32px;box-shadow:0 4px 24px rgba(14,97,201,0.08)">
            <h2 style="color:#0F172A;font-size:20px;margin-top:0">O que o Régis faz por você:</h2>
            <ul style="color:#374151;line-height:2">
              <li>💬 Registre gastos e ganhos pelo WhatsApp</li>
              <li>🎤 Mande um áudio e o Régis entende tudo</li>
              <li>📸 Foto do comprovante? O Régis lê e registra</li>
              <li>📊 Relatórios financeiros na palma da mão</li>
              <li>📅 Lembretes de contas para não perder o prazo</li>
            </ul>
            <a href="https://app.falaregis.com" style="display:inline-block;background:#0E61C9;color:#fff;padding:14px 32px;border-radius:10px;text-decoration:none;font-weight:600;margin-top:16px">
              Acessar Dashboard →
            </a>
          </div>
          <p style="color:#9CA3AF;font-size:12px;text-align:center;margin-top:24px">
            Régis Assistente · falaregis.com
          </p>
        </div>
      `,
    });
  } catch (err) {
    logger.error('Falha ao enviar e-mail de boas-vindas', err);
  }
}

export async function sendPasswordResetEmail(to: string, name: string, tempPassword: string): Promise<void> {
  if (!env.resend.apiKey) return;
  try {
    await resend.emails.send({
      from: env.resend.from,
      to,
      subject: '🔑 Sua nova senha — Régis Assistente',
      html: `
        <div style="font-family:Inter,sans-serif;max-width:560px;margin:0 auto;background:#F8FAFC;padding:40px 24px">
          <div style="background:#fff;border-radius:16px;padding:32px;box-shadow:0 4px 24px rgba(14,97,201,0.08)">
            <h2 style="color:#0F172A;margin-top:0">Redefinição de senha</h2>
            <p style="color:#374151">Olá ${name || ''}! Sua senha temporária é:</p>
            <div style="background:#F1F5F9;border-radius:10px;padding:20px;text-align:center;margin:24px 0">
              <span style="font-size:28px;font-weight:700;color:#0E61C9;letter-spacing:4px">${tempPassword}</span>
            </div>
            <p style="color:#6B7280;font-size:14px">Acesse o dashboard e altere sua senha após o login.</p>
            <a href="https://app.falaregis.com/login" style="display:inline-block;background:#0E61C9;color:#fff;padding:14px 32px;border-radius:10px;text-decoration:none;font-weight:600">
              Fazer Login →
            </a>
          </div>
        </div>
      `,
    });
  } catch (err) {
    logger.error('Falha ao enviar e-mail de reset', err);
  }
}

export async function sendMonthlyReportEmail(to: string, name: string, report: {
  mes: string; entradas: number; saidas: number; saldo: number; topCategoria: string; score: number;
}): Promise<void> {
  if (!env.resend.apiKey) return;
  const fmt = (v: number) => `R$ ${v.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
  try {
    await resend.emails.send({
      from: env.resend.from,
      to,
      subject: `📊 Seu resumo financeiro de ${report.mes} — Régis`,
      html: `
        <div style="font-family:Inter,sans-serif;max-width:560px;margin:0 auto;background:#F8FAFC;padding:40px 24px">
          <div style="background:#0E61C9;border-radius:16px;padding:32px;margin-bottom:24px">
            <h1 style="color:#fff;margin:0;font-size:22px">Resumo de ${report.mes}</h1>
            <p style="color:#B3D4F5;margin:8px 0 0">${name || 'Olá!'}, aqui está o resumo do seu mês.</p>
          </div>
          <div style="display:grid;gap:16px">
            <div style="background:#fff;border-radius:12px;padding:20px;display:flex;justify-content:space-between;align-items:center">
              <span style="color:#374151">✅ Entradas</span>
              <strong style="color:#16A34A;font-size:18px">${fmt(report.entradas)}</strong>
            </div>
            <div style="background:#fff;border-radius:12px;padding:20px;display:flex;justify-content:space-between;align-items:center">
              <span style="color:#374151">💸 Saídas</span>
              <strong style="color:#DC2626;font-size:18px">${fmt(report.saidas)}</strong>
            </div>
            <div style="background:#0E61C9;border-radius:12px;padding:20px;display:flex;justify-content:space-between;align-items:center">
              <span style="color:#B3D4F5">💰 Saldo</span>
              <strong style="color:#fff;font-size:22px">${fmt(report.saldo)}</strong>
            </div>
            <div style="background:#fff;border-radius:12px;padding:20px">
              <p style="margin:0;color:#374151">🏆 Maior gasto: <strong>${report.topCategoria}</strong></p>
              <p style="margin:8px 0 0;color:#374151">💪 Score de saúde: <strong style="color:#0E61C9">${report.score}/100</strong></p>
            </div>
          </div>
          <a href="https://app.falaregis.com" style="display:block;text-align:center;background:#0F172A;color:#fff;padding:16px;border-radius:12px;text-decoration:none;font-weight:600;margin-top:24px">
            Ver relatório completo →
          </a>
        </div>
      `,
    });
  } catch (err) {
    logger.error('Falha ao enviar relatório mensal', err);
  }
}
