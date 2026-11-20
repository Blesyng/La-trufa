-- Migração 0009: pedidos (B8a) e as tabelas que o B8b (status, pagamentos, baixa) vai usar.
--
-- Regras de LGPD (R-083): pedido NÃO guarda nome, e-mail, telefone nem endereço de pessoa.
-- Só customer_id e customer_address_id. O nome do cliente é lido na hora da consulta.
-- Dinheiro em CENTAVOS inteiros (bigint). Sem BEGIN/COMMIT: a transação é do runner.
-- Os snapshots (preço, custo, nome do produto) são gravados no momento do pedido e não mudam depois.

-- Contador sequencial de pedidos por loja (numero). Atualizado na mesma transação da criação.
CREATE TABLE order_counters (
  organization_id bigint PRIMARY KEY REFERENCES organizations(id),
  ultimo integer NOT NULL DEFAULT 0 CHECK (ultimo >= 0)
);

CREATE TABLE orders (
  id bigserial PRIMARY KEY,
  organization_id bigint NOT NULL REFERENCES organizations(id),
  numero integer NOT NULL CHECK (numero > 0),
  customer_id bigint NULL,
  customer_address_id bigint NULL REFERENCES customer_addresses(id) ON DELETE SET NULL,
  canal text NOT NULL DEFAULT 'manual'
    CHECK (canal IN ('balcao', 'loja', 'whatsapp', 'ifood', '99food', 'manual')),
  status text NOT NULL DEFAULT 'recebido'
    CHECK (status IN ('recebido', 'sinal_pago', 'em_producao', 'pronto', 'entregue', 'cancelado')),
  tipo_entrega text NOT NULL CHECK (tipo_entrega IN ('retirada', 'entrega')),
  entrega_em timestamptz NULL,
  observacoes text NULL CHECK (observacoes IS NULL OR char_length(observacoes) <= 1000),
  subtotal_centavos bigint NOT NULL CHECK (subtotal_centavos >= 0),
  desconto_centavos bigint NOT NULL DEFAULT 0 CHECK (desconto_centavos >= 0),
  total_centavos bigint NOT NULL CHECK (total_centavos >= 0),
  sinal_percentual numeric(5,2) NOT NULL DEFAULT 0 CHECK (sinal_percentual >= 0 AND sinal_percentual <= 100),
  sinal_exigido_centavos bigint NOT NULL DEFAULT 0 CHECK (sinal_exigido_centavos >= 0),
  pago_centavos bigint NOT NULL DEFAULT 0 CHECK (pago_centavos >= 0),
  custo_total_centavos bigint NOT NULL CHECK (custo_total_centavos >= 0),
  cancelado_motivo text NULL,
  criado_por bigint NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- Número sequencial sem repetição dentro da loja.
  CONSTRAINT orders_organization_numero_uq UNIQUE (organization_id, numero),
  -- Par (id, organization_id) para as FKs compostas dos filhos (garante a mesma loja).
  CONSTRAINT orders_id_organization_uq UNIQUE (id, organization_id),
  -- Cliente da mesma loja (MATCH SIMPLE: sem cliente, nada a conferir).
  CONSTRAINT orders_cliente_fk FOREIGN KEY (customer_id, organization_id)
    REFERENCES customers (id, organization_id),
  CONSTRAINT orders_desconto_ate_subtotal CHECK (desconto_centavos <= subtotal_centavos),
  CONSTRAINT orders_total_coerente CHECK (total_centavos = subtotal_centavos - desconto_centavos)
);

CREATE INDEX orders_organization_id_idx ON orders (organization_id);
CREATE INDEX orders_organization_status_idx ON orders (organization_id, status);
CREATE INDEX orders_organization_entrega_idx ON orders (organization_id, entrega_em);
CREATE INDEX orders_customer_id_idx ON orders (customer_id);

CREATE TABLE order_items (
  id bigserial PRIMARY KEY,
  organization_id bigint NOT NULL REFERENCES organizations(id),
  order_id bigint NOT NULL,
  product_id bigint NULL REFERENCES products(id) ON DELETE SET NULL,
  nome_produto text NOT NULL CHECK (char_length(nome_produto) BETWEEN 1 AND 120),
  quantidade integer NOT NULL CHECK (quantidade BETWEEN 1 AND 999),
  preco_unitario_centavos bigint NOT NULL CHECK (preco_unitario_centavos >= 0),
  custo_unitario_centavos bigint NOT NULL CHECK (custo_unitario_centavos >= 0),
  custo_total_centavos bigint NOT NULL CHECK (custo_total_centavos >= 0),
  total_centavos bigint NOT NULL CHECK (total_centavos >= 0),
  custo_conhecido boolean NOT NULL DEFAULT true,
  tipo_venda text NULL CHECK (tipo_venda IN ('pronta_entrega', 'encomenda')),
  antecedencia_horas integer NOT NULL DEFAULT 0 CHECK (antecedencia_horas >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT order_items_id_organization_uq UNIQUE (id, organization_id),
  CONSTRAINT order_items_pedido_fk FOREIGN KEY (order_id, organization_id)
    REFERENCES orders (id, organization_id) ON DELETE CASCADE
);

CREATE INDEX order_items_organization_id_idx ON order_items (organization_id);
CREATE INDEX order_items_order_id_idx ON order_items (order_id);

-- Opções de bolo do item (snapshot). Uma por grupo no mesmo item.
CREATE TABLE order_item_options (
  id bigserial PRIMARY KEY,
  organization_id bigint NOT NULL REFERENCES organizations(id),
  order_item_id bigint NOT NULL,
  grupo text NOT NULL CHECK (grupo IN ('tamanho', 'massa', 'recheio', 'cobertura')),
  nome text NOT NULL CHECK (char_length(nome) BETWEEN 1 AND 80),
  preco_adicional_centavos bigint NOT NULL DEFAULT 0 CHECK (preco_adicional_centavos >= 0),
  custo_adicional_centavos bigint NOT NULL DEFAULT 0 CHECK (custo_adicional_centavos >= 0),
  CONSTRAINT order_item_options_item_fk FOREIGN KEY (order_item_id, organization_id)
    REFERENCES order_items (id, organization_id) ON DELETE CASCADE,
  CONSTRAINT order_item_options_item_grupo_uq UNIQUE (order_item_id, grupo)
);

CREATE INDEX order_item_options_organization_id_idx ON order_item_options (organization_id);

-- Histórico de status. Nesta etapa só entra a linha inicial ('recebido'); o B8b grava as demais.
CREATE TABLE order_status_history (
  id bigserial PRIMARY KEY,
  organization_id bigint NOT NULL REFERENCES organizations(id),
  order_id bigint NOT NULL,
  de text NULL CHECK (de IS NULL OR de IN ('recebido', 'sinal_pago', 'em_producao', 'pronto', 'entregue', 'cancelado')),
  para text NOT NULL CHECK (para IN ('recebido', 'sinal_pago', 'em_producao', 'pronto', 'entregue', 'cancelado')),
  por bigint NULL REFERENCES users(id),
  motivo text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT order_status_history_pedido_fk FOREIGN KEY (order_id, organization_id)
    REFERENCES orders (id, organization_id) ON DELETE CASCADE
);

CREATE INDEX order_status_history_organization_id_idx ON order_status_history (organization_id);
CREATE INDEX order_status_history_order_id_idx ON order_status_history (order_id);

-- Pagamentos (sinal, saldo, reembolso). Tabela criada aqui; o B8b grava as linhas.
CREATE TABLE payments (
  id bigserial PRIMARY KEY,
  organization_id bigint NOT NULL REFERENCES organizations(id),
  order_id bigint NOT NULL,
  tipo text NOT NULL CHECK (tipo IN ('sinal', 'saldo', 'reembolso')),
  forma text NOT NULL CHECK (forma IN ('pix', 'dinheiro', 'cartao', 'transferencia', 'outro')),
  valor_centavos bigint NOT NULL CHECK (valor_centavos > 0),
  chave_idempotencia text NULL,
  registrado_por bigint NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payments_pedido_fk FOREIGN KEY (order_id, organization_id)
    REFERENCES orders (id, organization_id) ON DELETE CASCADE
);

CREATE INDEX payments_organization_id_idx ON payments (organization_id);
CREATE INDEX payments_order_id_idx ON payments (order_id);
-- Repetir a mesma chave na mesma loja não grava de novo (idempotência).
CREATE UNIQUE INDEX payments_organization_chave_uq
  ON payments (organization_id, chave_idempotencia)
  WHERE chave_idempotencia IS NOT NULL;
