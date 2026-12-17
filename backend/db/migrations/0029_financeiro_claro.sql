-- Migração 0029: financeiro que não muda depois (taxas, mão de obra e desconto guardados na venda).
--
-- orders.taxas_venda: taxas em vigor no dia da venda (pontos-base e centavos). NULL = venda antiga ou loja
--   sem "Custos e taxas": o relatório usa as taxas atuais e avisa que é estimativa.
-- orders.cupom_99_centavos: cupom bancado pela loja NAQUELE pedido da 99. NULL = não informado (usa o % da configuração).
-- order_items: preço de tabela do dia (a diferença para o cobrado é o desconto) e as partes do custo.
--   NULL = venda antiga: as partes são estimadas pela receita atual.
-- stock_movements.minutos_producao: tempo real da produção. NULL = tempo da receita.
-- repasses_99: depósitos da 99 informados pela loja, para conferir com o valor calculado.
-- Sem BEGIN/COMMIT: a transação é do runner.
ALTER TABLE orders
  ADD COLUMN taxas_venda jsonb NULL,
  ADD COLUMN cupom_99_centavos bigint NULL CHECK (cupom_99_centavos >= 0);

ALTER TABLE order_items
  ADD COLUMN preco_tabela_centavos bigint NULL CHECK (preco_tabela_centavos >= 0),
  ADD COLUMN embalagem_centavos bigint NULL CHECK (embalagem_centavos >= 0),
  ADD COLUMN mao_obra_centavos bigint NULL CHECK (mao_obra_centavos >= 0),
  ADD COLUMN indireto_centavos bigint NULL CHECK (indireto_centavos >= 0),
  ADD COLUMN minutos_trabalho numeric(12,3) NULL CHECK (minutos_trabalho >= 0);

ALTER TABLE stock_movements
  ADD COLUMN minutos_producao integer NULL
    CHECK (minutos_producao IS NULL OR (tipo = 'producao' AND minutos_producao BETWEEN 1 AND 6000));

CREATE TABLE repasses_99 (
  id bigserial PRIMARY KEY,
  organization_id bigint NOT NULL REFERENCES organizations(id),
  data date NOT NULL,
  valor_centavos bigint NOT NULL CHECK (valor_centavos > 0),
  criado_por bigint NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX repasses_99_org_data_idx ON repasses_99 (organization_id, data DESC, id DESC);
