-- ============================================================
-- RÉGIS — Features adicionais: Goals, Categories, Budgets,
-- Recurring Transactions, Insights cache
-- ============================================================

-- Goals (metas / reservas)
CREATE TABLE IF NOT EXISTS goals (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id       UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  nome_objetivo TEXT NOT NULL,
  icone         VARCHAR(10) DEFAULT '🎯',
  meta_valor    NUMERIC(12,2) NOT NULL CHECK (meta_valor > 0),
  saldo         NUMERIC(12,2) DEFAULT 0 CHECK (saldo >= 0),
  status        VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active', 'completed', 'cancelled')),
  created_at    TIMESTAMPTZ DEFAULT NOW(),
  updated_at    TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_goals_user_id ON goals(user_id);

-- Categories (categorias customizadas por usuário)
CREATE TABLE IF NOT EXISTS categories (
  id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id    UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  nome       VARCHAR(50) NOT NULL,
  icone      VARCHAR(10) DEFAULT '📦',
  cor        VARCHAR(7)  DEFAULT '#6B7280',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (user_id, nome)
);
CREATE INDEX IF NOT EXISTS idx_categories_user_id ON categories(user_id);

-- Budgets (metas de gasto mensal por categoria)
CREATE TABLE IF NOT EXISTS budgets (
  id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id    UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  categoria  VARCHAR(50) NOT NULL,
  limite     NUMERIC(12,2) NOT NULL CHECK (limite > 0),
  mes        INTEGER NOT NULL CHECK (mes BETWEEN 1 AND 12),
  ano        INTEGER NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (user_id, categoria, mes, ano)
);
CREATE INDEX IF NOT EXISTS idx_budgets_user_id ON budgets(user_id);

-- Recurring Transactions (transações recorrentes)
CREATE TABLE IF NOT EXISTS recurring_transactions (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id       UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  tipo          VARCHAR(10) NOT NULL CHECK (tipo IN ('entrada', 'saida')),
  valor         NUMERIC(12,2) NOT NULL CHECK (valor > 0),
  categoria     VARCHAR(50) NOT NULL,
  descricao     TEXT NOT NULL,
  frequencia    VARCHAR(20) NOT NULL CHECK (frequencia IN ('daily', 'weekly', 'monthly', 'yearly')),
  dia_do_mes    INTEGER,  -- 1-31 para monthly
  next_date     DATE NOT NULL,
  active        BOOLEAN DEFAULT TRUE,
  created_at    TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_recurring_user_id ON recurring_transactions(user_id);

-- Insights cache (insights gerados pela IA, cacheados por usuário/mês)
CREATE TABLE IF NOT EXISTS insights_cache (
  id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id    UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  mes        INTEGER NOT NULL,
  ano        INTEGER NOT NULL,
  insights   JSONB NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (user_id, mes, ano)
);
CREATE INDEX IF NOT EXISTS idx_insights_user_id ON insights_cache(user_id);

-- Financial health score history
CREATE TABLE IF NOT EXISTS health_scores (
  id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id    UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  score      INTEGER NOT NULL CHECK (score BETWEEN 0 AND 100),
  breakdown  JSONB,
  mes        INTEGER NOT NULL,
  ano        INTEGER NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (user_id, mes, ano)
);
CREATE INDEX IF NOT EXISTS idx_health_scores_user_id ON health_scores(user_id);
