-- Migração 0019: utensílios na despensa, vínculo opcional de compras no financeiro
-- e dados públicos da loja no portal do cliente.
-- Sem BEGIN/COMMIT: a transação é do runner (db/migrate.js).

-- 1. Despensa: aceitar 'utensilio' além de 'ingrediente' e 'embalagem'.
ALTER TABLE ingredients
  DROP CONSTRAINT IF EXISTS ingredients_tipo_check,
  ADD CONSTRAINT ingredients_tipo_check CHECK (tipo IN ('ingrediente', 'embalagem', 'utensilio'));

-- 2. Financeiro: rastreabilidade opcional da origem do lançamento (ex.: compra na despensa).
ALTER TABLE gastos_extras
  ADD COLUMN IF NOT EXISTS origem_tipo text NULL,
  ADD COLUMN IF NOT EXISTS origem_id bigint NULL;

ALTER TABLE gastos_extras
  DROP CONSTRAINT IF EXISTS gastos_extras_origem_tipo_check,
  ADD CONSTRAINT gastos_extras_origem_tipo_check
    CHECK (origem_tipo IS NULL OR char_length(origem_tipo) BETWEEN 1 AND 40);

ALTER TABLE gastos_extras
  DROP CONSTRAINT IF EXISTS gastos_extras_origem_par_check,
  ADD CONSTRAINT gastos_extras_origem_par_check
    CHECK ((origem_tipo IS NULL) = (origem_id IS NULL));

CREATE INDEX IF NOT EXISTS gastos_extras_origem_idx
  ON gastos_extras (organization_id, origem_tipo, origem_id)
  WHERE origem_tipo IS NOT NULL;

-- 3. Portal do cliente: dados públicos da loja configuráveis pela confeiteira.
ALTER TABLE fidelidade_config
  ADD COLUMN IF NOT EXISTS whatsapp_loja text NULL,
  ADD COLUMN IF NOT EXISTS instagram_loja text NULL,
  ADD COLUMN IF NOT EXISTS horario_funcionamento text NULL,
  ADD COLUMN IF NOT EXISTS mensagem_cliente text NULL;

ALTER TABLE fidelidade_config
  DROP CONSTRAINT IF EXISTS fidelidade_config_whatsapp_loja_check,
  ADD CONSTRAINT fidelidade_config_whatsapp_loja_check
    CHECK (whatsapp_loja IS NULL OR whatsapp_loja ~ '^55[0-9]{10,11}$');
