-- Migração 0017: gastos extras da loja (v1.2, onda 2d - Financeiro).
-- Despesas que não vêm de pedido (aluguel do espaço, gás, embalagem avulsa, anúncio...). Entram nos
-- custos do mês do Financeiro. Dinheiro em centavos inteiros; data é o dia do gasto (calendário local).
-- Sem BEGIN/COMMIT: a transação é do runner.

CREATE TABLE gastos_extras (
  id bigserial PRIMARY KEY,
  organization_id bigint NOT NULL REFERENCES organizations(id),
  data date NOT NULL,
  descricao text NOT NULL CHECK (char_length(btrim(descricao)) BETWEEN 1 AND 120),
  categoria text NOT NULL DEFAULT 'outros' CHECK (char_length(categoria) BETWEEN 1 AND 40),
  valor_centavos bigint NOT NULL CHECK (valor_centavos > 0),
  criado_por bigint NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX gastos_extras_org_data_idx ON gastos_extras (organization_id, data DESC, id DESC);
