-- Migração 0012: Base de dados para Dindim e Sorvetes (sub-receitas, produção em lote/freezer e categorias)
-- Aditiva e retrocompatível com todas as migrações anteriores.

-- 1. Recipes: categoria, validade, unidade de rendimento (un/g/ml) e flag de calda-base
ALTER TABLE recipes
  ADD COLUMN IF NOT EXISTS categoria text NOT NULL DEFAULT 'Outros',
  ADD COLUMN IF NOT EXISTS validade_dias integer NULL,
  ADD COLUMN IF NOT EXISTS unidade_rendimento text NOT NULL DEFAULT 'un',
  ADD COLUMN IF NOT EXISTS eh_base boolean NOT NULL DEFAULT false;

ALTER TABLE recipes
  DROP CONSTRAINT IF EXISTS recipes_validade_dias_check,
  ADD CONSTRAINT recipes_validade_dias_check CHECK (validade_dias IS NULL OR validade_dias > 0);

ALTER TABLE recipes
  DROP CONSTRAINT IF EXISTS recipes_unidade_rendimento_check,
  ADD CONSTRAINT recipes_unidade_rendimento_check CHECK (unidade_rendimento IN ('un', 'g', 'ml'));

-- 2. Recipe items: suporte opcional a sub-receita (calda-base -> sabores)
ALTER TABLE recipe_items
  ALTER COLUMN ingredient_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS sub_recipe_id bigint NULL REFERENCES recipes(id);

ALTER TABLE recipe_items
  DROP CONSTRAINT IF EXISTS recipe_items_origem_xor_check,
  ADD CONSTRAINT recipe_items_origem_xor_check CHECK (
    (ingredient_id IS NOT NULL AND sub_recipe_id IS NULL)
    OR (ingredient_id IS NULL AND sub_recipe_id IS NOT NULL)
  );

ALTER TABLE recipe_items
  DROP CONSTRAINT IF EXISTS recipe_items_sub_recipe_nao_propria_check,
  ADD CONSTRAINT recipe_items_sub_recipe_nao_propria_check CHECK (
    sub_recipe_id IS NULL OR sub_recipe_id <> recipe_id
  );

-- 3. Products: categoria/linha de produto (Dindim Tradicional, Gourmet, Sorvete, Picolé, etc.)
ALTER TABLE products
  ADD COLUMN IF NOT EXISTS categoria text NOT NULL DEFAULT 'Outros';

-- 4. Ordens de produção em lote (Make-to-Stock)
CREATE TABLE IF NOT EXISTS production_orders (
  id bigserial PRIMARY KEY,
  organization_id bigint NOT NULL REFERENCES organizations(id),
  recipe_id bigint NOT NULL REFERENCES recipes(id),
  codigo_lote text NOT NULL,
  quantidade_prevista numeric(14,3) NOT NULL CHECK (quantidade_prevista > 0),
  quantidade_real numeric(14,3) NULL CHECK (quantidade_real IS NULL OR quantidade_real > 0),
  unidade text NOT NULL DEFAULT 'un' CHECK (unidade IN ('un', 'g', 'ml')),
  status text NOT NULL DEFAULT 'planejada' CHECK (status IN ('planejada', 'em_producao', 'concluida', 'cancelada')),
  fabricado_em timestamptz NULL,
  validade_em timestamptz NULL,
  temperatura_c numeric(5,2) NULL,
  observacoes text NULL,
  criado_por bigint NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  UNIQUE (organization_id, codigo_lote)
);

CREATE INDEX IF NOT EXISTS production_orders_org_status_idx
  ON production_orders (organization_id, status, created_at DESC);

-- 5. Lotes de produto acabado no freezer (PEPS / rastreabilidade)
CREATE TABLE IF NOT EXISTS production_lots (
  id bigserial PRIMARY KEY,
  organization_id bigint NOT NULL REFERENCES organizations(id),
  production_order_id bigint NOT NULL REFERENCES production_orders(id) ON DELETE CASCADE,
  recipe_id bigint NOT NULL REFERENCES recipes(id),
  product_id bigint NULL REFERENCES products(id) ON DELETE SET NULL,
  codigo_lote text NOT NULL,
  quantidade_inicial_milesimos bigint NOT NULL CHECK (quantidade_inicial_milesimos > 0),
  fabricado_em timestamptz NOT NULL,
  validade_em timestamptz NULL,
  ativo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),

  UNIQUE (organization_id, codigo_lote)
);

CREATE INDEX IF NOT EXISTS production_lots_org_validade_idx
  ON production_lots (organization_id, ativo, validade_em ASC);

-- 6. Estoque: liberar movimentação de produto acabado por lote ('produto_lote') além de 'insumo'
ALTER TABLE stock_movements
  DROP CONSTRAINT IF EXISTS stock_movements_item_tipo_check,
  ADD CONSTRAINT stock_movements_item_tipo_check CHECK (item_tipo IN ('insumo', 'produto_lote'));
