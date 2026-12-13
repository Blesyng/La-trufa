-- Migração 0023: data de produção e de validade em cada produção lançada no freezer.
-- Produções antigas ficam sem data. Sem BEGIN/COMMIT: a transação é do runner (db/migrate.js).
ALTER TABLE stock_movements
  ADD COLUMN fabricado_em date NULL,
  ADD COLUMN validade_em date NULL,
  ADD CONSTRAINT stock_movements_validade_check CHECK (
    (fabricado_em IS NULL AND validade_em IS NULL)
    OR (tipo = 'producao' AND fabricado_em IS NOT NULL AND validade_em IS NOT NULL AND validade_em > fabricado_em)
  );
