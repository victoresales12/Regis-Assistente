-- ============================================================
-- RÉGIS ASSISTENTE — Schema Inicial
-- Execute: psql -U regis_user -d regis_db -f migrations/001_initial_schema.sql
-- ============================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- Profiles (usuários)
CREATE TABLE IF NOT EXISTS profiles (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name            VARCHAR(255),
  email           VARCHAR(255) UNIQUE,
  whatsapp_raw    VARCHAR(30) UNIQUE NOT NULL,
  password_hash   VARCHAR(255),
  status          VARCHAR(20) DEFAULT 'pending'
                  CHECK (status IN ('active', 'pending', 'blocked', 'cancelled')),
  plan            VARCHAR(50) DEFAULT 'monthly',
  data_validade   TIMESTAMPTZ,
  referral_code   VARCHAR(20) UNIQUE,
  referred_by     UUID REFERENCES profiles(id),
  notes           TEXT,
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_profiles_whatsapp ON profiles(whatsapp_raw);
CREATE INDEX IF NOT EXISTS idx_profiles_email ON profiles(email);
CREATE INDEX IF NOT EXISTS idx_profiles_status ON profiles(status);

-- Transactions (lançamentos financeiros)
CREATE TABLE IF NOT EXISTS transactions (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id     UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  tipo        VARCHAR(10) NOT NULL CHECK (tipo IN ('entrada', 'saida')),
  valor       NUMERIC(12, 2) NOT NULL CHECK (valor > 0),
  categoria   VARCHAR(50) NOT NULL,
  descricao   TEXT,
  date        TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_transactions_user_id ON transactions(user_id);
CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(date);
CREATE INDEX IF NOT EXISTS idx_transactions_user_date ON transactions(user_id, date DESC);

-- Reminders (contas futuras)
CREATE TABLE IF NOT EXISTS reminders (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id     UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  descricao   TEXT NOT NULL,
  valor       NUMERIC(12, 2) NOT NULL CHECK (valor > 0),
  due_date    DATE NOT NULL,
  categoria   VARCHAR(50),
  status      VARCHAR(20) DEFAULT 'pending'
              CHECK (status IN ('pending', 'paid', 'cancelled')),
  sent        BOOLEAN DEFAULT FALSE,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reminders_user_id ON reminders(user_id);
CREATE INDEX IF NOT EXISTS idx_reminders_due_date ON reminders(due_date);

-- Sessions (contexto de conversa)
CREATE TABLE IF NOT EXISTS sessions (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  whatsapp    VARCHAR(30) UNIQUE NOT NULL,
  user_id     UUID REFERENCES profiles(id) ON DELETE CASCADE,
  messages    JSONB DEFAULT '[]',
  updated_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sessions_whatsapp ON sessions(whatsapp);
CREATE INDEX IF NOT EXISTS idx_sessions_updated_at ON sessions(updated_at);

-- System Logs (erros, latência)
CREATE TABLE IF NOT EXISTS system_logs (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id     UUID REFERENCES profiles(id) ON DELETE SET NULL,
  type        VARCHAR(50) NOT NULL,
  message     TEXT NOT NULL,
  metadata    JSONB,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_system_logs_type ON system_logs(type);
CREATE INDEX IF NOT EXISTS idx_system_logs_created_at ON system_logs(created_at DESC);

-- App Configs (configurações do sistema via admin panel)
CREATE TABLE IF NOT EXISTS app_configs (
  key         VARCHAR(100) PRIMARY KEY,
  value       TEXT NOT NULL,
  description TEXT,
  updated_at  TIMESTAMPTZ DEFAULT NOW()
);

-- Configs padrão
INSERT INTO app_configs (key, value, description) VALUES
  ('maintenance_mode', 'false', 'Ativar modo manutenção para todos os usuários'),
  ('maintenance_message', '⚠️ Régis em manutenção. Voltamos em breve!', 'Mensagem exibida durante manutenção'),
  ('welcome_message', 'Olá! Bem-vindo ao Régis Assistente! 🎉', 'Mensagem de boas-vindas para novos usuários'),
  ('subscription_days', '31', 'Dias de assinatura por pagamento aprovado'),
  ('ai_model', 'gpt-4o-mini', 'Modelo OpenAI padrão para o agente')
ON CONFLICT (key) DO NOTHING;

-- Limpeza automática de sessões antigas (opcional, via pg_cron se disponível)
-- SELECT cron.schedule('clean-sessions', '0 3 * * *', 'DELETE FROM sessions WHERE updated_at < NOW() - INTERVAL ''2 hours''');
