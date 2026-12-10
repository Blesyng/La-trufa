-- Migração 0020: estoque de dindins/produtos prontos (livro-razão imutável em stock_movements)
-- e estoque mínimo opcional por produto.
-- Sem BEGIN/COMMIT: a transação é do runner (db/migrate.js).

ALTER TABLE stock_movements
  DROP CONSTRAINT IF EXISTS stock_movements_item_tipo_check,
  ADD CONSTRAINT stock_movements_item_tipo_check
    CHECK (item_tipo IN ('insumo', 'produto_lote', 'produto'));

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS estoque_minimo integer NOT NULL DEFAULT 0;

ALTER TABLE products
  DROP CONSTRAINT IF EXISTS products_estoque_minimo_check,
  ADD CONSTRAINT products_estoque_minimo_check
    CHECK (estoque_minimo >= 0);
