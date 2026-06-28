-- ============================================================
-- Migração 006: Views de BI do painel administrativo
--
-- Recriam as views que existiam no Supabase, adaptadas para
-- o novo schema PostgreSQL (nomes de colunas atualizados).
-- ============================================================

-- ── vw_monthly_revenue ────────────────────────────────────────
-- Receita bruta e líquida por mês, baseada nos eventos de venda
CREATE OR REPLACE VIEW vw_monthly_revenue AS
SELECT
  date_trunc('month', created_at) AS month,
  SUM(gross_value)                AS total_gross_revenue,
  SUM(net_value)                  AS total_net_revenue,
  COUNT(*)                        AS total_sales
FROM sales_events
WHERE status IN ('approved', 'paid', 'completed')
GROUP BY date_trunc('month', created_at)
ORDER BY month DESC;

-- ── vw_monthly_opex ───────────────────────────────────────────
-- Custos operacionais por mês
CREATE OR REPLACE VIEW vw_monthly_opex AS
SELECT
  date_trunc('month', expense_date::timestamptz) AS month,
  SUM(amount)                                    AS total_opex
FROM company_expenses
GROUP BY date_trunc('month', expense_date::timestamptz)
ORDER BY month DESC;

-- ── vw_unit_economics ────────────────────────────────────────
-- MRR, OPEX e usuários ativos do mês corrente (linha única)
CREATE OR REPLACE VIEW vw_unit_economics AS
SELECT
  (
    SELECT COUNT(*)
    FROM profiles
    WHERE status = 'active'
      AND (data_validade IS NULL OR data_validade > NOW())
  )                                               AS total_active_users,
  COALESCE((
    SELECT SUM(net_value)
    FROM sales_events
    WHERE status IN ('approved', 'paid', 'completed')
      AND date_trunc('month', created_at) = date_trunc('month', NOW())
  ), 0)                                           AS current_month_revenue,
  COALESCE((
    SELECT SUM(amount)
    FROM company_expenses
    WHERE date_trunc('month', expense_date::timestamptz) = date_trunc('month', NOW())
  ), 0)                                           AS current_month_opex;

-- ── vw_ia_consumption (por usuário) ──────────────────────────
-- Consumo de IA agrupado por usuário e tipo de recurso
CREATE OR REPLACE VIEW vw_ia_consumption AS
SELECT
  user_id,
  feature                  AS resource_type,
  COUNT(*)                 AS total_requests,
  SUM(cost_credits)        AS total_tokens
FROM usage_logs
GROUP BY user_id, feature;

-- ── vw_global_ia_consumption (total) ─────────────────────────
-- Consumo de IA global sem filtro de usuário
CREATE OR REPLACE VIEW vw_global_ia_consumption AS
SELECT
  feature                  AS resource_type,
  COUNT(*)                 AS total_requests,
  SUM(cost_credits)        AS total_tokens
FROM usage_logs
GROUP BY feature;

-- ── vw_usage_stats ───────────────────────────────────────────
-- Usuários ativos e total de requisições por mês
CREATE OR REPLACE VIEW vw_usage_stats AS
SELECT
  date_trunc('month', created_at)::date AS month_ref,
  COUNT(DISTINCT user_id)               AS active_users,
  COUNT(*)                              AS total_requests
FROM usage_logs
GROUP BY date_trunc('month', created_at)
ORDER BY month_ref DESC;
