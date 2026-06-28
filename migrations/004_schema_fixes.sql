-- ============================================================
-- Migração 004: Correções de inconsistências de schema
--
-- Problemas corrigidos:
-- 1. budgets.mes/ano (INTEGER separados) → mes VARCHAR(7) 'yyyy-MM'
--    O agente IA e os webhooks sempre usaram o formato 'yyyy-MM'.
--    A rota /api/budgets usava INTEGER separado. Unificamos em VARCHAR.
-- 2. budgets.limite → renomeado para valor_limite (consistência com ai.ts)
-- 3. reminders.valor → nullable (lembrete sem valor é válido)
-- 4. app_configs → seeds dos campos usados pelo painel ADM
-- ============================================================

-- ── 1 & 2. Budgets: migrar mes/ano para formato yyyy-MM e renomear coluna ──

-- Adiciona a nova coluna unificada
ALTER TABLE budgets ADD COLUMN IF NOT EXISTS mes_ref VARCHAR(7);

-- Preenche a partir dos dados existentes (ex: 2026-06)
UPDATE budgets
SET mes_ref = LPAD(ano::text, 4, '0') || '-' || LPAD(mes::text, 2, '0')
WHERE mes_ref IS NULL AND ano IS NOT NULL AND mes IS NOT NULL;

-- Renomeia limite → valor_limite
ALTER TABLE budgets RENAME COLUMN limite TO valor_limite;

-- Remove colunas antigas (após confirmar que mes_ref está populado)
ALTER TABLE budgets DROP COLUMN IF EXISTS mes;
ALTER TABLE budgets DROP COLUMN IF EXISTS ano;

-- Renomeia mes_ref → mes
ALTER TABLE budgets RENAME COLUMN mes_ref TO mes;

-- NOT NULL e constraint de formato
ALTER TABLE budgets ALTER COLUMN mes SET NOT NULL;
ALTER TABLE budgets ADD CONSTRAINT budgets_mes_format CHECK (mes ~ '^\d{4}-\d{2}$');

-- Recria o índice UNIQUE com a nova chave
ALTER TABLE budgets DROP CONSTRAINT IF EXISTS budgets_user_id_categoria_mes_ano_key;
ALTER TABLE budgets ADD CONSTRAINT budgets_user_categoria_mes_key UNIQUE (user_id, categoria, mes);

CREATE INDEX IF NOT EXISTS idx_budgets_mes ON budgets(mes);

-- ── 3. Reminders: valor opcional ──────────────────────────────────────────

-- Remove constraint NOT NULL do valor (lembrete pode não ter valor definido)
ALTER TABLE reminders ALTER COLUMN valor DROP NOT NULL;
ALTER TABLE reminders DROP CONSTRAINT IF EXISTS reminders_valor_check;
-- Recria check apenas para quando valor for informado
ALTER TABLE reminders ADD CONSTRAINT reminders_valor_positivo
  CHECK (valor IS NULL OR valor > 0);

-- ── 4. App Configs: seeds dos campos do painel ADM ────────────────────────

INSERT INTO app_configs (key, value, description) VALUES
  ('billing_message',      'Olá {{nome}}, sua assinatura vence em breve. Renove em falaregis.com', 'Mensagem de cobrança enviada antes do vencimento'),
  ('daily_summary_enabled','true',  'Habilitar envio do resumo diário às 20h'),
  ('reminder_enabled',     'true',  'Habilitar envio de lembretes de vencimento às 8h')
ON CONFLICT (key) DO NOTHING;
