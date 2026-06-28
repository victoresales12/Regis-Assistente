-- ============================================================
-- Migração 003: Conta compartilhada, Multi-conta, Google Calendar,
--               Alertas de orçamento, Convites
-- ============================================================

-- Campo para alerta de orçamento (evitar spam de notificações)
ALTER TABLE budgets ADD COLUMN IF NOT EXISTS last_alert_pct INTEGER DEFAULT 0;

-- Google Calendar OAuth tokens
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS google_access_token TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS google_refresh_token TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS google_token_expiry TIMESTAMPTZ;

-- ============================================================
-- Multi-conta (Pessoal / Negócio / Poupança)
-- ============================================================
CREATE TABLE IF NOT EXISTS accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  name VARCHAR(100) NOT NULL,
  type VARCHAR(20) NOT NULL DEFAULT 'personal'
    CHECK (type IN ('personal', 'business', 'savings', 'investment')),
  icon VARCHAR(10) DEFAULT '💼',
  color VARCHAR(7) DEFAULT '#6366f1',
  is_default BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_accounts_user ON accounts(user_id);

-- Adiciona account_id nas transações (opcional, backward-compatible)
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS account_id UUID REFERENCES accounts(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_transactions_account ON transactions(account_id);

-- ============================================================
-- Conta Compartilhada (família, sócio, contador)
-- ============================================================
CREATE TABLE IF NOT EXISTS shared_access (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role VARCHAR(20) NOT NULL DEFAULT 'viewer'
    CHECK (role IN ('viewer', 'editor')),
  status VARCHAR(20) NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'revoked')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(owner_id, member_id)
);

CREATE INDEX IF NOT EXISTS idx_shared_owner ON shared_access(owner_id);
CREATE INDEX IF NOT EXISTS idx_shared_member ON shared_access(member_id);

-- Convites de acesso compartilhado
CREATE TABLE IF NOT EXISTS shared_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  token VARCHAR(64) UNIQUE NOT NULL,
  role VARCHAR(20) NOT NULL DEFAULT 'viewer',
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(owner_id, role)
);

CREATE INDEX IF NOT EXISTS idx_shared_invites_token ON shared_invites(token);

-- ============================================================
-- Magic link login via WhatsApp
-- ============================================================
CREATE TABLE IF NOT EXISTS whatsapp_login_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  token VARCHAR(64) UNIQUE NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wpp_tokens_token ON whatsapp_login_tokens(token);
CREATE INDEX IF NOT EXISTS idx_wpp_tokens_user ON whatsapp_login_tokens(user_id);

-- ============================================================
-- Cache de eventos Google Calendar nos lembretes
-- ============================================================
ALTER TABLE reminders ADD COLUMN IF NOT EXISTS google_event_id VARCHAR(100);
