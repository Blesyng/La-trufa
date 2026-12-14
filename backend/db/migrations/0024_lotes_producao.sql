-- Migração 0024: lote de produção com etiquetas. Cada unidade do lote recebe um código de fidelidade
-- próprio (fidelidade_codigos.lote_id): ao cadastrar o código, sabe-se sabor, lote e cliente.
-- Ingredientes e alérgenos são uma cópia do momento da produção (a receita pode mudar depois).
-- token identifica o lote na página pública do QR. Sem BEGIN/COMMIT: a transação é do runner.
CREATE TABLE lotes_producao (
  id bigserial PRIMARY KEY,
  organization_id bigint NOT NULL REFERENCES organizations(id),
  movimento_id bigint NOT NULL UNIQUE REFERENCES stock_movements(id),
  product_id bigint NOT NULL REFERENCES products(id),
  sabor_nome text NOT NULL,
  codigo_lote text NOT NULL,
  token text NOT NULL UNIQUE,
  quantidade integer NOT NULL CHECK (quantidade > 0),
  fabricado_em date NOT NULL,
  validade_em date NOT NULL CHECK (validade_em > fabricado_em),
  ingredientes jsonb NOT NULL DEFAULT '[]'::jsonb,
  alergenos text[] NOT NULL DEFAULT '{}',
  criado_por bigint NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, codigo_lote)
);

CREATE INDEX lotes_producao_org_idx ON lotes_producao (organization_id, id DESC);

ALTER TABLE fidelidade_codigos
  ADD COLUMN lote_id bigint NULL REFERENCES lotes_producao(id) ON DELETE SET NULL;

CREATE INDEX fidelidade_codigos_lote_idx ON fidelidade_codigos (lote_id) WHERE lote_id IS NOT NULL;
CREATE INDEX fidelidade_codigos_cliente_idx ON fidelidade_codigos (usado_por_cliente_id) WHERE usado_por_cliente_id IS NOT NULL;

-- Onde nasce o código do selo: 'venda' = um código por venda, escrito à mão na etiqueta (como sempre foi);
-- 'unidade' = cada etiqueta do lote sai com o seu e a venda não gera código. A loja escolhe em Ajustes.
ALTER TABLE fidelidade_config
  ADD COLUMN codigo_por text NOT NULL DEFAULT 'venda' CHECK (codigo_por IN ('venda', 'unidade'));
