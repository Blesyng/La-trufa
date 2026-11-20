-- Migração 0008: clientes (quem compra da confeitaria) e endereços de entrega.
--
-- Cliente NÃO é fornecedor: são tabelas separadas, sem relação com insumos.
-- Telefone guardado normalizado: '55' + DDD + número (somente dígitos), validado na aplicação
-- (modulos/clientes/servico.js) e confirmado aqui por CHECK de formato.
-- Exclusão = anonimização (LGPD): o CHECK abaixo garante que um cliente anonimizado não
-- guarda nenhum dado pessoal, mesmo que um bug tente gravar um.

CREATE TABLE customers (
  id bigserial PRIMARY KEY,
  organization_id bigint NOT NULL REFERENCES organizations(id),
  nome text NOT NULL,
  telefone text NULL CHECK (telefone IS NULL OR telefone ~ '^55[0-9]{10,11}$'),
  email text NULL,
  data_nascimento date NULL,
  observacoes text NULL,
  aceita_marketing boolean NOT NULL DEFAULT false,
  anonimizado_em timestamptz NULL,
  ativo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- Cliente anonimizado: sem dado pessoal, inativo e sem marketing.
  CONSTRAINT customers_anonimizado_sem_dados CHECK (
    anonimizado_em IS NULL
    OR (telefone IS NULL AND email IS NULL AND data_nascimento IS NULL AND observacoes IS NULL
        AND aceita_marketing = false AND ativo = false)
  ),
  -- Par (id, organization_id) para a FK composta dos endereços (garante a mesma loja).
  CONSTRAINT customers_id_organization_uq UNIQUE (id, organization_id)
);

CREATE INDEX customers_organization_id_idx ON customers (organization_id);

-- Telefone único por loja entre clientes NÃO anonimizados. Anonimizar libera o número.
CREATE UNIQUE INDEX customers_organization_telefone_uq
  ON customers (organization_id, telefone)
  WHERE telefone IS NOT NULL AND anonimizado_em IS NULL;

CREATE TABLE customer_addresses (
  id bigserial PRIMARY KEY,
  organization_id bigint NOT NULL REFERENCES organizations(id),
  customer_id bigint NOT NULL,
  apelido text NULL,
  logradouro text NOT NULL,
  numero text NULL,
  complemento text NULL,
  bairro text NULL,
  cidade text NULL,
  uf char(2) NULL CHECK (uf IN (
    'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG',
    'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'
  )),
  cep char(8) NULL CHECK (cep ~ '^[0-9]{8}$'),
  principal boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- A FK composta impede endereço de uma loja apontando para cliente de outra.
  CONSTRAINT customer_addresses_cliente_fk
    FOREIGN KEY (customer_id, organization_id)
    REFERENCES customers (id, organization_id) ON DELETE CASCADE
);

CREATE INDEX customer_addresses_organization_id_idx ON customer_addresses (organization_id);
CREATE INDEX customer_addresses_customer_id_idx ON customer_addresses (customer_id);

-- No máximo um endereço principal por cliente.
CREATE UNIQUE INDEX customer_addresses_principal_uq
  ON customer_addresses (customer_id)
  WHERE principal;
