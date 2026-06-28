-- ============================================================
-- Migração 005: Tabelas presentes no Supabase mas ausentes
--               nas migrations anteriores.
--
-- Inclui também colunas extras do Supabase que não estavam
-- no schema inicial e que precisam existir para a migração
-- de dados funcionar.
-- ============================================================

-- ── admin_users ───────────────────────────────────────────────
-- Suporte a múltiplos admins (hoje o backend usa ADMIN_EMAIL env var,
-- mas a tabela permite escalar para equipe maior no futuro)
CREATE TABLE IF NOT EXISTS admin_users (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email      TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ── company_expenses (custos operacionais manuais) ────────────
-- Registra despesas de infra, ferramentas, etc. para o painel de OPEX
CREATE TABLE IF NOT EXISTS company_expenses (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  description  TEXT NOT NULL,
  amount       NUMERIC(12,2) NOT NULL DEFAULT 0,
  expense_type TEXT NOT NULL DEFAULT 'operacional',
  expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at   TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_company_expenses_date ON company_expenses(expense_date);

-- ── payment_history ───────────────────────────────────────────
-- Log de cada cobrança/renovação por usuário
CREATE TABLE IF NOT EXISTS payment_history (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id               UUID REFERENCES profiles(id) ON DELETE SET NULL,
  amount                NUMERIC(12,2) NOT NULL,
  status                TEXT NOT NULL,
  ticto_transaction_id  TEXT,
  created_at            TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_history_user ON payment_history(user_id);
CREATE INDEX IF NOT EXISTS idx_payment_history_created ON payment_history(created_at DESC);

-- ── sales_events ──────────────────────────────────────────────
-- Eventos brutos recebidos via webhook Ticto (log completo)
CREATE TABLE IF NOT EXISTS sales_events (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_email  TEXT NOT NULL,
  status          TEXT NOT NULL,
  gross_value     NUMERIC(12,2) NOT NULL DEFAULT 0,
  net_value       NUMERIC(12,2) NOT NULL DEFAULT 0,
  transaction_id  TEXT,
  product_name    TEXT,
  payment_method  TEXT,
  event_type      TEXT,
  user_id         UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sales_events_email  ON sales_events(customer_email);
CREATE INDEX IF NOT EXISTS idx_sales_events_user   ON sales_events(user_id);
CREATE INDEX IF NOT EXISTS idx_sales_events_date   ON sales_events(created_at DESC);

-- ── ticto_subscriptions ───────────────────────────────────────
-- Estado atual das assinaturas conforme última atualização da Ticto
CREATE TABLE IF NOT EXISTS ticto_subscriptions (
  id             TEXT PRIMARY KEY,
  customer_email TEXT,
  customer_name  TEXT,
  status         TEXT,
  amount         NUMERIC(12,2),
  updated_at     TIMESTAMPTZ
);

-- ── ticto_transactions ────────────────────────────────────────
-- Transações financeiras brutas da Ticto (nível de fatura)
CREATE TABLE IF NOT EXISTS ticto_transactions (
  id             TEXT PRIMARY KEY,
  customer_email TEXT,
  customer_name  TEXT,
  status         TEXT,
  amount         NUMERIC(12,2),
  net_amount     NUMERIC(12,2),
  created_at     TIMESTAMPTZ
);

-- ── usage_logs ────────────────────────────────────────────────
-- Consumo de IA por usuário (base para as views de BI)
-- Cada chamada ao agente IA gera um registro aqui
CREATE TABLE IF NOT EXISTS usage_logs (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID REFERENCES profiles(id) ON DELETE SET NULL,
  feature      TEXT NOT NULL,
  cost_credits NUMERIC(10,4) DEFAULT 1,
  created_at   TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_usage_logs_user    ON usage_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_usage_logs_created ON usage_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_usage_logs_feature ON usage_logs(feature);

-- ── Colunas extras em profiles que existem no Supabase ───────
-- Dados de perfil financeiro coletados no onboarding
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS source               TEXT DEFAULT 'manual';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS endereco             TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS renda_mensal         NUMERIC(12,2);
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS veiculo              TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS patrimonio_acumulado NUMERIC(12,2);
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS onboarding_completed BOOLEAN DEFAULT FALSE;

-- ── soft delete em reminders (existe no Supabase) ────────────
ALTER TABLE reminders ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

-- ── status em transactions (existe no Supabase) ──────────────
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'active';
