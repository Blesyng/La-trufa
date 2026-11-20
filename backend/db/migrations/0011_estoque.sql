-- Migração 0011: estoque por movimentações (livro-razão imutável).
--
-- O saldo de um item é a SOMA de delta_milesimos dos movimentos dele. Não existe coluna de
-- saldo: nada é "atualizado". Movimento não sofre UPDATE nem DELETE (trigger abaixo).
-- Correção = novo movimento (ajuste) ou estorno (movimento que anula outro, uma única vez).
--
-- delta_milesimos: quantidade com sinal, em milésimos da UNIDADE BASE do item
-- (1500 = 1,500 g; -200000 = baixa de 200 g). Os sinais são exigidos pelo CHECK.
--
-- item_tipo: hoje só 'insumo'. Para aceitar 'produto' depois, uma migração nova troca o
-- CHECK stock_movements_item_tipo_check (sem reescrever os dados).
--
-- Sem BEGIN/COMMIT: o runner abre a transação.

CREATE TABLE stock_movements (
  id bigserial PRIMARY KEY,
  organization_id bigint NOT NULL REFERENCES organizations(id),
  item_tipo text NOT NULL DEFAULT 'insumo',
  item_id bigint NOT NULL,
  tipo text NOT NULL,
  delta_milesimos bigint NOT NULL,
  origem_tipo text NULL,
  origem_id bigint NULL,
  estorna_id bigint NULL REFERENCES stock_movements(id),
  motivo text NULL,
  criado_por bigint NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT stock_movements_item_tipo_check CHECK (item_tipo IN ('insumo')),
  CONSTRAINT stock_movements_tipo_check CHECK (
    tipo IN ('entrada', 'producao', 'venda', 'consumo', 'perda', 'ajuste', 'estorno')
  ),
  CONSTRAINT stock_movements_delta_nao_zero CHECK (delta_milesimos <> 0),
  -- Sinal do tipo: entrada, produção e estorno aumentam; venda, consumo e perda diminuem.
  -- Ajuste pode ir para cima ou para baixo.
  CONSTRAINT stock_movements_sinal_por_tipo CHECK (
    (tipo IN ('entrada', 'producao', 'estorno') AND delta_milesimos > 0)
    OR (tipo IN ('venda', 'consumo', 'perda') AND delta_milesimos < 0)
    OR tipo = 'ajuste'
  ),
  -- Ajuste exige motivo (texto não vazio).
  CONSTRAINT stock_movements_ajuste_motivo CHECK (
    tipo <> 'ajuste' OR (motivo IS NOT NULL AND length(btrim(motivo)) > 0)
  ),
  -- Origem: tipo e id vêm juntos ou não vêm. Estorno não tem origem própria: aponta para o movimento.
  CONSTRAINT stock_movements_origem_par CHECK ((origem_tipo IS NULL) = (origem_id IS NULL)),
  CONSTRAINT stock_movements_origem_tipo_tamanho CHECK (
    origem_tipo IS NULL OR length(origem_tipo) BETWEEN 1 AND 40
  ),
  CONSTRAINT stock_movements_estorno_aponta CHECK (
    (tipo = 'estorno') = (estorna_id IS NOT NULL)
  ),
  CONSTRAINT stock_movements_estorno_sem_origem CHECK (
    tipo <> 'estorno' OR origem_tipo IS NULL
  )
);

CREATE INDEX stock_movements_organization_id_idx ON stock_movements (organization_id);
-- Saldo e extrato de um item: soma e leitura ordenada por item.
CREATE INDEX stock_movements_item_idx ON stock_movements (organization_id, item_tipo, item_id, id);

-- Mesmo efeito não se repete: uma origem (ex.: um pedido) baixa cada item uma vez por tipo.
-- Este índice também é a trava de idempotência da baixa.
CREATE UNIQUE INDEX stock_movements_origem_uq
  ON stock_movements (organization_id, origem_tipo, origem_id, item_tipo, item_id, tipo)
  WHERE origem_tipo IS NOT NULL;

-- Um movimento só é estornado UMA vez.
CREATE UNIQUE INDEX stock_movements_estorna_uq
  ON stock_movements (estorna_id)
  WHERE estorna_id IS NOT NULL;

CREATE FUNCTION stock_movements_bloqueia_alteracao() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'stock_movements é imutável: UPDATE e DELETE não são permitidos';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER stock_movements_imutavel
  BEFORE UPDATE OR DELETE ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION stock_movements_bloqueia_alteracao();

-- Configuração de estoque por loja. Sem linha = padrão (saldo negativo recusado).
CREATE TABLE stock_settings (
  organization_id bigint PRIMARY KEY REFERENCES organizations(id),
  permite_negativo boolean NOT NULL DEFAULT false
);
