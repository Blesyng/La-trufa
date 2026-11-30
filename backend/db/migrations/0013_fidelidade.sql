-- Migração 0013: Cartão Fidelidade Digital + QR Code Fixo + Código Único de 4 Dígitos

CREATE TABLE IF NOT EXISTS fidelidade_config (
  id bigserial PRIMARY KEY,
  organization_id bigint NOT NULL UNIQUE REFERENCES organizations(id) ON DELETE CASCADE,
  nome_promocao text NOT NULL DEFAULT 'Clube La Truffa',
  selos_necessarios integer NOT NULL DEFAULT 10 CHECK (selos_necessarios > 0 AND selos_necessarios <= 100),
  descricao_premio text NOT NULL DEFAULT '1 Dindim Gourmet Grátis',
  validade_codigo_dias integer NOT NULL DEFAULT 15 CHECK (validade_codigo_dias > 0 AND validade_codigo_dias <= 365),
  ativo boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS fidelidade_clientes (
  id bigserial PRIMARY KEY,
  organization_id bigint NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  nome text NOT NULL CHECK (length(btrim(nome)) BETWEEN 2 AND 120),
  whatsapp text NOT NULL CHECK (whatsapp ~ '^55[0-9]{10,11}$'),
  selos_atuais integer NOT NULL DEFAULT 0 CHECK (selos_atuais >= 0),
  total_selos_historico integer NOT NULL DEFAULT 0 CHECK (total_selos_historico >= 0),
  total_resgates integer NOT NULL DEFAULT 0 CHECK (total_resgates >= 0),
  ultima_pontuacao_em timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),

  UNIQUE (organization_id, whatsapp)
);

CREATE INDEX IF NOT EXISTS fidelidade_clientes_org_selos_idx
  ON fidelidade_clientes (organization_id, selos_atuais DESC, ultima_pontuacao_em DESC);

CREATE TABLE IF NOT EXISTS fidelidade_codigos (
  id bigserial PRIMARY KEY,
  organization_id bigint NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  codigo char(4) NOT NULL,
  gerado_em timestamptz NOT NULL DEFAULT now(),
  expira_em timestamptz NOT NULL,
  usado_em timestamptz NULL,
  usado_por_cliente_id bigint NULL REFERENCES fidelidade_clientes(id) ON DELETE SET NULL,
  observacao text NULL,

  UNIQUE (organization_id, codigo)
);

CREATE INDEX IF NOT EXISTS fidelidade_codigos_org_status_idx
  ON fidelidade_codigos (organization_id, usado_em, expira_em DESC);

CREATE TABLE IF NOT EXISTS fidelidade_movimentos (
  id bigserial PRIMARY KEY,
  organization_id bigint NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  cliente_id bigint NOT NULL REFERENCES fidelidade_clientes(id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('ganho', 'resgate', 'ajuste')),
  quantidade integer NOT NULL CHECK (quantidade <> 0),
  codigo_id bigint NULL REFERENCES fidelidade_codigos(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS fidelidade_movimentos_cliente_idx
  ON fidelidade_movimentos (cliente_id, created_at DESC);
