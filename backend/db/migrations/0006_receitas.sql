-- Migração 0006: receitas e fichas técnicas (B3).
--
-- Dinheiro em CENTAVOS inteiros (utils/money.js). Quantidades em numeric com 3 casas, na unidade
-- informada pelo cliente (g, kg, ml, L, un); a conversão para a unidade base acontece na aplicação
-- (dominio/precificacao). Percentuais em numeric com 2 casas.
-- custo_unitario_ultimo_centavos é o custo calculado na última gravação (base do alerta custo_mudou).
-- Sem BEGIN/COMMIT: a transação é do runner (db/migrate.js).

CREATE TABLE recipes (
  id bigserial PRIMARY KEY,
  organization_id bigint NOT NULL REFERENCES organizations(id),
  nome text NOT NULL CHECK (char_length(nome) BETWEEN 1 AND 120),
  rendimento_unidades numeric(12,3) NOT NULL CHECK (rendimento_unidades > 0),
  peso_por_unidade_g numeric(12,3) CHECK (peso_por_unidade_g IS NULL OR peso_por_unidade_g > 0),
  horas smallint NOT NULL DEFAULT 0 CHECK (horas >= 0),
  minutos smallint NOT NULL DEFAULT 0 CHECK (minutos BETWEEN 0 AND 59),
  valor_hora_centavos bigint NOT NULL DEFAULT 0 CHECK (valor_hora_centavos >= 0),
  indiretos_percentual numeric(6,2) NOT NULL DEFAULT 0 CHECK (indiretos_percentual BETWEEN 0 AND 1000),
  markup_percentual numeric(7,2) NOT NULL DEFAULT 0 CHECK (markup_percentual >= 0),
  embalagem_por_unidade_centavos bigint NOT NULL DEFAULT 0 CHECK (embalagem_por_unidade_centavos >= 0),
  custo_unitario_ultimo_centavos bigint CHECK (custo_unitario_ultimo_centavos IS NULL OR custo_unitario_ultimo_centavos >= 0),
  ativo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Nome único por loja sem diferenciar maiúsculas (expressão: índice único, não restrição de tabela).
CREATE UNIQUE INDEX recipes_organization_nome_uq ON recipes (organization_id, lower(nome));
CREATE INDEX recipes_organization_id_idx ON recipes (organization_id);

CREATE TABLE recipe_items (
  id bigserial PRIMARY KEY,
  organization_id bigint NOT NULL REFERENCES organizations(id),
  recipe_id bigint NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  ingredient_id bigint NOT NULL REFERENCES ingredients(id),
  quantidade numeric(14,3) NOT NULL CHECK (quantidade > 0),
  unidade text NOT NULL CHECK (unidade IN ('g', 'kg', 'ml', 'L', 'un')),
  perda_percentual numeric(5,2) NOT NULL DEFAULT 0 CHECK (perda_percentual >= 0 AND perda_percentual <= 99.99),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX recipe_items_organization_id_idx ON recipe_items (organization_id);
CREATE INDEX recipe_items_recipe_id_idx ON recipe_items (recipe_id);
-- Usado pelo gancho insumoEmUso (desativar insumo em uso).
CREATE INDEX recipe_items_ingredient_id_idx ON recipe_items (ingredient_id);

CREATE TABLE recipe_options (
  id bigserial PRIMARY KEY,
  organization_id bigint NOT NULL REFERENCES organizations(id),
  recipe_id bigint NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  grupo text NOT NULL CHECK (grupo IN ('tamanho', 'massa', 'recheio', 'cobertura')),
  nome text NOT NULL CHECK (char_length(nome) BETWEEN 1 AND 80),
  custo_adicional_centavos bigint NOT NULL DEFAULT 0 CHECK (custo_adicional_centavos >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX recipe_options_organization_id_idx ON recipe_options (organization_id);
-- Nome único por grupo dentro da receita, sem diferenciar maiúsculas. Também cobre a busca por recipe_id.
CREATE UNIQUE INDEX recipe_options_recipe_grupo_nome_uq ON recipe_options (recipe_id, grupo, lower(nome));
