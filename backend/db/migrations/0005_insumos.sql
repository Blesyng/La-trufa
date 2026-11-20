-- Migração 0005: insumos (ingredientes de confeitaria) e histórico de preço.
--
-- O banco guarda sempre a UNIDADE BASE: g (massa), ml (volume) ou un (contagem).
-- Tamanho e estoque mínimo ficam na unidade base (1 kg = 1000 g); a conversão de kg/L
-- acontece na aplicação. Preço em centavos inteiros (utils/money.js).
-- Alérgenos: lista fechada validada na aplicação, não no banco.

CREATE TABLE ingredients (
  id bigserial PRIMARY KEY,
  organization_id bigint NOT NULL REFERENCES organizations(id),
  nome text NOT NULL,
  unidade_base text NOT NULL CHECK (unidade_base IN ('g', 'ml', 'un')),
  tamanho_embalagem_base numeric(14,3) NOT NULL CHECK (tamanho_embalagem_base > 0),
  preco_embalagem_centavos bigint NOT NULL CHECK (preco_embalagem_centavos >= 0),
  alergenos text[] NOT NULL DEFAULT '{}',
  estoque_minimo_base numeric(14,3) NOT NULL DEFAULT 0 CHECK (estoque_minimo_base >= 0),
  ativo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Nome único por loja sem diferenciar maiúsculas. Restrição de tabela não aceita expressão,
-- por isso é índice único (equivalente a UNIQUE (organization_id, lower(nome))).
CREATE UNIQUE INDEX ingredients_organization_nome_uq ON ingredients (organization_id, lower(nome));
CREATE INDEX ingredients_organization_id_idx ON ingredients (organization_id);

-- Uma linha a cada mudança de preço ou de tamanho da embalagem (e na criação).
-- Os valores gravados são os NOVOS, válidos a partir de alterado_em.
CREATE TABLE ingredient_price_history (
  id bigserial PRIMARY KEY,
  organization_id bigint NOT NULL REFERENCES organizations(id),
  ingredient_id bigint NOT NULL REFERENCES ingredients(id),
  preco_embalagem_centavos bigint NOT NULL CHECK (preco_embalagem_centavos >= 0),
  tamanho_embalagem_base numeric(14,3) NOT NULL CHECK (tamanho_embalagem_base > 0),
  alterado_em timestamptz NOT NULL DEFAULT now(),
  alterado_por bigint REFERENCES users(id)
);

CREATE INDEX ingredient_price_history_organization_id_idx ON ingredient_price_history (organization_id);
CREATE INDEX ingredient_price_history_ingredient_id_idx ON ingredient_price_history (ingredient_id, alterado_em);
