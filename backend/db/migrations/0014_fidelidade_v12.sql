-- Migração 0014: Fidelidade v1.2 — token do cliente, código ligado ao pedido, resgate de prêmio,
-- cancelamento de código, motivo de ajuste e limite de tentativas erradas.
-- Sem BEGIN/COMMIT: a transação é do runner.

ALTER TABLE fidelidade_config
  ADD COLUMN IF NOT EXISTS url_publica text NOT NULL DEFAULT 'https://la-truffas.andersonfsantos.com/fidelidade';

-- Token opaco do aparelho: só o hash (sha256) fica guardado. Vinculo opcional com customers.
ALTER TABLE fidelidade_clientes
  ADD COLUMN IF NOT EXISTS token_hash text NULL,
  ADD COLUMN IF NOT EXISTS customer_id bigint NULL REFERENCES customers(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS fidelidade_clientes_token_uq
  ON fidelidade_clientes (token_hash) WHERE token_hash IS NOT NULL;

-- Código pode nascer de uma venda registrada (pedido) e pode ser cancelado.
ALTER TABLE fidelidade_codigos
  ADD COLUMN IF NOT EXISTS pedido_id bigint NULL REFERENCES orders(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cancelado_em timestamptz NULL;

CREATE INDEX IF NOT EXISTS fidelidade_codigos_pedido_idx ON fidelidade_codigos (pedido_id) WHERE pedido_id IS NOT NULL;

ALTER TABLE fidelidade_movimentos
  ADD COLUMN IF NOT EXISTS motivo text NULL;

-- Código de resgate do prêmio (uso único; a Camila dá baixa pelo painel).
CREATE TABLE IF NOT EXISTS fidelidade_resgates (
  id bigserial PRIMARY KEY,
  organization_id bigint NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  cliente_id bigint NOT NULL REFERENCES fidelidade_clientes(id) ON DELETE CASCADE,
  codigo char(6) NOT NULL,
  selos_usados integer NOT NULL CHECK (selos_usados > 0),
  descricao_premio text NOT NULL,
  gerado_em timestamptz NOT NULL DEFAULT now(),
  usado_em timestamptz NULL,
  UNIQUE (organization_id, codigo)
);

CREATE INDEX IF NOT EXISTS fidelidade_resgates_cliente_idx ON fidelidade_resgates (cliente_id, gerado_em DESC);

-- Só tentativas ERRADAS entram aqui (chave = 'ip:...' ou 'wa:...' / 'cli:...').
CREATE TABLE IF NOT EXISTS fidelidade_tentativas (
  id bigserial PRIMARY KEY,
  chave text NOT NULL,
  criada_em timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS fidelidade_tentativas_chave_idx ON fidelidade_tentativas (chave, criada_em DESC);
