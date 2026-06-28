-- ============================================================
-- Migração 007: Importação de dados do Supabase
--
-- Este script NÃO cria tabelas. Ele mapeia os dados exportados
-- do Supabase (nomes de colunas antigos) para o novo schema.
--
-- PRÉ-REQUISITO:
--   As tabelas temporárias abaixo precisam ser populadas com
--   o export do Supabase antes de rodar este script.
--
-- COMO USAR:
--   1. No Supabase → SQL Editor, exporte cada tabela:
--      COPY (SELECT * FROM profiles)             TO STDOUT WITH CSV HEADER;
--      COPY (SELECT * FROM transactions)         TO STDOUT WITH CSV HEADER;
--      COPY (SELECT * FROM reminders)            TO STDOUT WITH CSV HEADER;
--      COPY (SELECT * FROM goals)                TO STDOUT WITH CSV HEADER;
--      COPY (SELECT * FROM sales_events)         TO STDOUT WITH CSV HEADER;
--      COPY (SELECT * FROM ticto_subscriptions)  TO STDOUT WITH CSV HEADER;
--      COPY (SELECT * FROM ticto_transactions)   TO STDOUT WITH CSV HEADER;
--      COPY (SELECT * FROM payment_history)      TO STDOUT WITH CSV HEADER;
--      COPY (SELECT * FROM usage_logs)           TO STDOUT WITH CSV HEADER;
--      COPY (SELECT * FROM company_expenses)     TO STDOUT WITH CSV HEADER;
--      COPY (SELECT * FROM admin_users)          TO STDOUT WITH CSV HEADER;
--
--   2. Importe cada CSV para a tabela temporária correspondente:
--      \COPY tmp_profiles             FROM 'profiles.csv'            CSV HEADER;
--      \COPY tmp_transactions         FROM 'transactions.csv'        CSV HEADER;
--      \COPY tmp_reminders            FROM 'reminders.csv'           CSV HEADER;
--      \COPY tmp_goals                FROM 'goals.csv'               CSV HEADER;
--      \COPY tmp_sales_events         FROM 'sales_events.csv'        CSV HEADER;
--      \COPY tmp_ticto_subscriptions  FROM 'ticto_subscriptions.csv' CSV HEADER;
--      \COPY tmp_ticto_transactions   FROM 'ticto_transactions.csv'  CSV HEADER;
--      \COPY tmp_payment_history      FROM 'payment_history.csv'     CSV HEADER;
--      \COPY tmp_usage_logs           FROM 'usage_logs.csv'          CSV HEADER;
--      \COPY tmp_company_expenses     FROM 'company_expenses.csv'    CSV HEADER;
--      \COPY tmp_admin_users          FROM 'admin_users.csv'         CSV HEADER;
--
--   3. Execute este script inteiro:
--      psql -U regis_user -d regis_db -f migrations/007_import_supabase_data.sql
-- ============================================================

BEGIN;

-- ── Tabelas temporárias (espelham o schema do Supabase) ──────

CREATE TEMP TABLE tmp_profiles (
  id                    UUID,
  whatsapp              TEXT,
  name                  TEXT,
  status                TEXT,
  email                 TEXT,
  created_at            TIMESTAMPTZ,
  updated_at            TIMESTAMPTZ,
  data_validade         TIMESTAMPTZ,
  source                TEXT,
  plano                 TEXT,
  endereco              TEXT,
  renda_mensal          NUMERIC,
  veiculo               TEXT,
  patrimonio_acumulado  NUMERIC,
  onboarding_completed  BOOLEAN
);

CREATE TEMP TABLE tmp_transactions (
  id          UUID,
  user_id     UUID,
  tipo        TEXT,
  valor       NUMERIC,
  categoria   TEXT,
  descricao   TEXT,
  created_at  TIMESTAMPTZ,
  date        DATE,
  status      TEXT
);

CREATE TEMP TABLE tmp_reminders (
  id          UUID,
  user_id     UUID,
  description TEXT,
  amount      NUMERIC,
  due_date    TIMESTAMPTZ,
  status      TEXT,
  created_at  TIMESTAMPTZ,
  deleted_at  TIMESTAMPTZ
);

CREATE TEMP TABLE tmp_goals (
  id             UUID,
  user_id        UUID,
  icon           TEXT,
  name           TEXT,
  target_amount  NUMERIC,
  current_amount NUMERIC,
  created_at     TIMESTAMPTZ
);

CREATE TEMP TABLE tmp_sales_events (
  id              UUID,
  customer_email  TEXT,
  status          TEXT,
  gross_value     NUMERIC,
  net_value       NUMERIC,
  created_at      TIMESTAMPTZ,
  transaction_id  TEXT,
  product_name    TEXT,
  payment_method  TEXT,
  event_type      TEXT,
  user_id         UUID
);

CREATE TEMP TABLE tmp_ticto_subscriptions (
  id             TEXT,
  customer_email TEXT,
  customer_name  TEXT,
  status         TEXT,
  amount         NUMERIC,
  updated_at     TIMESTAMPTZ
);

CREATE TEMP TABLE tmp_ticto_transactions (
  id             TEXT,
  customer_email TEXT,
  customer_name  TEXT,
  status         TEXT,
  amount         NUMERIC,
  net_amount     NUMERIC,
  created_at     TIMESTAMPTZ
);

CREATE TEMP TABLE tmp_payment_history (
  id                   UUID,
  user_id              UUID,
  amount               NUMERIC,
  status               TEXT,
  ticto_transaction_id TEXT,
  created_at           TIMESTAMPTZ
);

CREATE TEMP TABLE tmp_usage_logs (
  id           UUID,
  user_id      UUID,
  feature      TEXT,
  cost_credits NUMERIC,
  created_at   TIMESTAMPTZ
);

CREATE TEMP TABLE tmp_company_expenses (
  id           UUID,
  description  TEXT,
  amount       NUMERIC,
  expense_type TEXT,
  expense_date DATE,
  created_at   TIMESTAMPTZ
);

CREATE TEMP TABLE tmp_admin_users (
  id         UUID,
  email      TEXT,
  created_at TIMESTAMPTZ
);

-- ============================================================
-- PONTO DE PARADA: rode os \COPY acima antes de continuar
-- ============================================================

-- ── 1. profiles ───────────────────────────────────────────────
-- Mapeamento: whatsapp → whatsapp_raw | plano → plan
-- Atenção: password_hash fica NULL — usuários receberão
--          senha temporária via WhatsApp (ver seção 8 abaixo)
INSERT INTO profiles (
  id, whatsapp_raw, name, email, status, plan,
  data_validade, source, endereco, renda_mensal, veiculo,
  patrimonio_acumulado, onboarding_completed, created_at, updated_at
)
SELECT
  id,
  whatsapp,
  name,
  email,
  COALESCE(status, 'pending'),
  COALESCE(plano, 'monthly'),
  data_validade,
  COALESCE(source, 'manual'),
  endereco,
  renda_mensal,
  veiculo,
  patrimonio_acumulado,
  COALESCE(onboarding_completed, false),
  COALESCE(created_at, NOW()),
  COALESCE(updated_at, NOW())
FROM tmp_profiles
ON CONFLICT (id) DO UPDATE SET
  name                 = EXCLUDED.name,
  email                = EXCLUDED.email,
  status               = EXCLUDED.status,
  plan                 = EXCLUDED.plan,
  data_validade        = EXCLUDED.data_validade,
  onboarding_completed = EXCLUDED.onboarding_completed;

-- ── 2. transactions ──────────────────────────────────────────
-- date: DATE no Supabase → TIMESTAMPTZ no novo schema
-- Usa 12:00:00-03:00 (meio-dia BRT) como padrão para datas sem hora
INSERT INTO transactions (
  id, user_id, tipo, valor, categoria, descricao,
  date, status, created_at
)
SELECT
  id,
  user_id,
  tipo,
  valor,
  COALESCE(categoria, 'Outros'),
  descricao,
  (date::text || 'T12:00:00-03:00')::timestamptz,
  COALESCE(status, 'active'),
  COALESCE(created_at, NOW())
FROM tmp_transactions
WHERE user_id IN (SELECT id FROM profiles)
ON CONFLICT (id) DO NOTHING;

-- ── 3. reminders ─────────────────────────────────────────────
-- description → descricao | amount → valor
-- status: 'pendente' → 'pending'
INSERT INTO reminders (
  id, user_id, descricao, valor, due_date,
  status, deleted_at, created_at
)
SELECT
  id,
  user_id,
  description,
  amount,
  due_date::date,
  CASE status
    WHEN 'pendente' THEN 'pending'
    WHEN 'pago'     THEN 'paid'
    WHEN 'cancelado' THEN 'cancelled'
    ELSE COALESCE(status, 'pending')
  END,
  deleted_at,
  COALESCE(created_at, NOW())
FROM tmp_reminders
WHERE user_id IN (SELECT id FROM profiles)
ON CONFLICT (id) DO NOTHING;

-- ── 4. goals ─────────────────────────────────────────────────
-- name → nome_objetivo | target_amount → meta_valor | current_amount → saldo
INSERT INTO goals (
  id, user_id, icone, nome_objetivo,
  meta_valor, saldo, created_at
)
SELECT
  id,
  user_id,
  COALESCE(icon, '🎯'),
  name,
  COALESCE(target_amount, 0),
  COALESCE(current_amount, 0),
  COALESCE(created_at, NOW())
FROM tmp_goals
WHERE user_id IN (SELECT id FROM profiles)
ON CONFLICT (id) DO NOTHING;

-- ── 5. sales_events ──────────────────────────────────────────
INSERT INTO sales_events (
  id, customer_email, status, gross_value, net_value,
  transaction_id, product_name, payment_method, event_type,
  user_id, created_at
)
SELECT
  id, customer_email, status, gross_value, net_value,
  transaction_id, product_name, payment_method, event_type,
  user_id, COALESCE(created_at, NOW())
FROM tmp_sales_events
ON CONFLICT (id) DO NOTHING;

-- ── 6. ticto_subscriptions ───────────────────────────────────
INSERT INTO ticto_subscriptions (
  id, customer_email, customer_name, status, amount, updated_at
)
SELECT id, customer_email, customer_name, status, amount, updated_at
FROM tmp_ticto_subscriptions
ON CONFLICT (id) DO NOTHING;

-- ── 7. ticto_transactions ────────────────────────────────────
INSERT INTO ticto_transactions (
  id, customer_email, customer_name, status,
  amount, net_amount, created_at
)
SELECT id, customer_email, customer_name, status,
       amount, net_amount, created_at
FROM tmp_ticto_transactions
ON CONFLICT (id) DO NOTHING;

-- ── 8. payment_history ───────────────────────────────────────
INSERT INTO payment_history (
  id, user_id, amount, status, ticto_transaction_id, created_at
)
SELECT id, user_id, amount, status, ticto_transaction_id,
       COALESCE(created_at, NOW())
FROM tmp_payment_history
ON CONFLICT (id) DO NOTHING;

-- ── 9. usage_logs ────────────────────────────────────────────
INSERT INTO usage_logs (
  id, user_id, feature, cost_credits, created_at
)
SELECT id, user_id, feature, COALESCE(cost_credits, 1),
       COALESCE(created_at, NOW())
FROM tmp_usage_logs
ON CONFLICT (id) DO NOTHING;

-- ── 10. company_expenses ─────────────────────────────────────
INSERT INTO company_expenses (
  id, description, amount, expense_type, expense_date, created_at
)
SELECT id, description, amount,
       COALESCE(expense_type, 'operacional'),
       COALESCE(expense_date, CURRENT_DATE),
       COALESCE(created_at, NOW())
FROM tmp_company_expenses
ON CONFLICT (id) DO NOTHING;

-- ── 11. admin_users ──────────────────────────────────────────
INSERT INTO admin_users (id, email, created_at)
SELECT id, email, COALESCE(created_at, NOW())
FROM tmp_admin_users
ON CONFLICT (email) DO NOTHING;

-- ── 12. Senhas temporárias para usuários migrados ────────────
-- Usuários do Supabase não têm senha no novo banco (usavam Supabase Auth).
-- Este UPDATE gera uma senha temporária = primeiros 8 chars do UUID.
-- O backend deve enviar essa senha via WhatsApp/email no primeiro login.
-- Após o usuário logar, ele deve trocar a senha.
UPDATE profiles
SET password_hash = 'TEMP_' || SUBSTRING(id::text, 1, 8)
WHERE password_hash IS NULL
  AND email IS NOT NULL;

-- ── 13. Verificação de integridade ───────────────────────────
DO $$
DECLARE
  v_profiles     INTEGER;
  v_transactions INTEGER;
  v_reminders    INTEGER;
  v_goals        INTEGER;
BEGIN
  SELECT COUNT(*) INTO v_profiles     FROM profiles;
  SELECT COUNT(*) INTO v_transactions FROM transactions;
  SELECT COUNT(*) INTO v_reminders    FROM reminders;
  SELECT COUNT(*) INTO v_goals        FROM goals;

  RAISE NOTICE '=== Importação concluída ===';
  RAISE NOTICE 'profiles     : %', v_profiles;
  RAISE NOTICE 'transactions : %', v_transactions;
  RAISE NOTICE 'reminders    : %', v_reminders;
  RAISE NOTICE 'goals        : %', v_goals;
  RAISE NOTICE '============================';
END $$;

COMMIT;
