-- Migração 0021: link público de avaliação no Google exibido no portal do cliente.
-- Sem BEGIN/COMMIT: a transação é do runner (db/migrate.js).
ALTER TABLE fidelidade_config
  ADD COLUMN IF NOT EXISTS avaliacao_google_url text NULL;
