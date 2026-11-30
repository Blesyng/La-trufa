-- Migração 0015: custos e taxas, embalagens na despensa e preço por canal (v1.2, onda 2b).
--
-- 1. ingredients.tipo: 'ingrediente' ou 'embalagem' (saquinho, palito, adesivo, caixa). Embalagem
--    entra na receita com a quantidade POR UNIDADE produzida (o custo é multiplicado pelo rendimento).
-- 2. products.preco_99food_centavos: preço praticado na 99Food. NULL = usar preco_centavos.
--    products.foto: foto opcional (data URL reduzida no celular, até ~300 KB).
-- 3. cost_settings: uma linha por loja com os custos e as taxas. Percentuais em PONTOS-BASE
--    inteiros (100 bp = 1%), dinheiro em centavos. Sem linha = loja ainda não configurou.
--
-- Sem BEGIN/COMMIT: a transação é do runner (db/migrate.js).

ALTER TABLE ingredients
  ADD COLUMN tipo text NOT NULL DEFAULT 'ingrediente'
    CONSTRAINT ingredients_tipo_check CHECK (tipo IN ('ingrediente', 'embalagem'));

ALTER TABLE products
  ADD COLUMN preco_99food_centavos bigint
    CONSTRAINT products_preco_99food_check CHECK (preco_99food_centavos IS NULL OR preco_99food_centavos >= 0),
  ADD COLUMN foto text
    CONSTRAINT products_foto_tamanho_check CHECK (foto IS NULL OR char_length(foto) <= 400000);

CREATE TABLE cost_settings (
  organization_id bigint PRIMARY KEY REFERENCES organizations(id),
  valor_hora_centavos bigint NOT NULL DEFAULT 0 CHECK (valor_hora_centavos >= 0),
  gas_luz_agua_bp integer NOT NULL DEFAULT 0 CHECK (gas_luz_agua_bp BETWEEN 0 AND 10000),
  taxa_pagamento_bp integer NOT NULL DEFAULT 0 CHECK (taxa_pagamento_bp BETWEEN 0 AND 10000),
  entrega_propria_centavos bigint NOT NULL DEFAULT 0 CHECK (entrega_propria_centavos >= 0),
  unidades_por_pedido integer NOT NULL DEFAULT 1 CHECK (unidades_por_pedido BETWEEN 1 AND 1000),
  margem_desejada_bp integer NOT NULL DEFAULT 3000 CHECK (margem_desejada_bp BETWEEN 0 AND 9900),
  comissao_99_bp integer NOT NULL DEFAULT 0 CHECK (comissao_99_bp BETWEEN 0 AND 10000),
  taxa_pagamento_99_bp integer NOT NULL DEFAULT 0 CHECK (taxa_pagamento_99_bp BETWEEN 0 AND 10000),
  taxa_fixa_99_centavos bigint NOT NULL DEFAULT 0 CHECK (taxa_fixa_99_centavos >= 0),
  mensalidade_99_centavos bigint NOT NULL DEFAULT 0 CHECK (mensalidade_99_centavos >= 0),
  cupom_99_bp integer NOT NULL DEFAULT 0 CHECK (cupom_99_bp BETWEEN 0 AND 10000),
  updated_at timestamptz NOT NULL DEFAULT now()
);
