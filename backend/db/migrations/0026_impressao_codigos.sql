-- Migração 0026: cada código de etiqueta sabe se já foi impresso, para nunca sair em duas etiquetas.
-- Códigos de lote que já existiam contam como impressos (não dá para saber): a loja pode liberar o lote na tela.
-- Sem BEGIN/COMMIT: a transação é do runner.
ALTER TABLE fidelidade_codigos ADD COLUMN impresso_em timestamptz NULL;
UPDATE fidelidade_codigos SET impresso_em = gerado_em WHERE lote_id IS NOT NULL;
