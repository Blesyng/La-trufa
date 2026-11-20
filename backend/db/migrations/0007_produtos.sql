-- Migração 0007: produtos acabados (B6) e preço adicional de opção de bolo (R-048).
--
-- Dinheiro em CENTAVOS inteiros (utils/money.js). Margem mínima em percentual sobre o PREÇO
-- (margem real = (preço - custo) / preço). O custo NÃO é gravado aqui: vem da receita (motor B2)
-- ou do custo manual, calculado a cada leitura com os preços atuais dos insumos.
-- Sem BEGIN/COMMIT: a transação é do runner (db/migrate.js).

CREATE TABLE products (
  id bigserial PRIMARY KEY,
  organization_id bigint NOT NULL REFERENCES organizations(id),
  nome text NOT NULL CHECK (char_length(nome) BETWEEN 1 AND 120),
  descricao text CHECK (descricao IS NULL OR char_length(descricao) <= 1000),
  receita_id bigint REFERENCES recipes(id),
  custo_manual_centavos bigint CHECK (custo_manual_centavos IS NULL OR custo_manual_centavos >= 0),
  preco_centavos bigint NOT NULL CHECK (preco_centavos >= 0),
  margem_minima_percentual numeric(6,2) NOT NULL DEFAULT 0 CHECK (margem_minima_percentual >= 0 AND margem_minima_percentual <= 1000),
  tipo_venda text CHECK (tipo_venda IN ('pronta_entrega', 'encomenda')),
  antecedencia_horas integer NOT NULL DEFAULT 0 CHECK (antecedencia_horas >= 0),
  publicado_loja boolean NOT NULL DEFAULT false,
  publicado_pdv boolean NOT NULL DEFAULT false,
  publicado_delivery boolean NOT NULL DEFAULT false,
  ativo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- Custo tem uma única origem: receita OU custo manual (nunca os dois).
  CONSTRAINT products_custo_origem_unica CHECK (receita_id IS NULL OR custo_manual_centavos IS NULL),
  -- Produto desativado não pode continuar publicado em nenhum canal.
  CONSTRAINT products_inativo_nao_publica CHECK (
    ativo OR (NOT publicado_loja AND NOT publicado_pdv AND NOT publicado_delivery)
  )
);

-- Nome único por loja sem diferenciar maiúsculas (expressão: índice único, como nas tabelas anteriores).
CREATE UNIQUE INDEX products_organization_nome_uq ON products (organization_id, lower(nome));
CREATE INDEX products_organization_id_idx ON products (organization_id);
CREATE INDEX products_receita_id_idx ON products (receita_id);

-- Código do produto em cada canal externo (loja, PDV, iFood, 99Food).
CREATE TABLE product_channel_links (
  id bigserial PRIMARY KEY,
  organization_id bigint NOT NULL REFERENCES organizations(id),
  product_id bigint NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  canal text NOT NULL CHECK (canal IN ('loja', 'pdv', 'ifood', '99food')),
  codigo_externo text NOT NULL CHECK (char_length(codigo_externo) BETWEEN 1 AND 100),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT product_channel_links_canal_codigo_uq UNIQUE (organization_id, canal, codigo_externo),
  CONSTRAINT product_channel_links_produto_canal_uq UNIQUE (product_id, canal)
);

CREATE INDEX product_channel_links_organization_id_idx ON product_channel_links (organization_id);

-- Preço adicional de cada opção de bolo (tamanho, massa, recheio, cobertura). Somado ao preço do
-- produto no pedido (R-048). Quem grava é o módulo receitas; aqui só a coluna existe e é lida.
ALTER TABLE recipe_options
  ADD COLUMN preco_adicional_centavos bigint NOT NULL DEFAULT 0 CHECK (preco_adicional_centavos >= 0);
