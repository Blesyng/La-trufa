-- Migração 0025: tabela nutricional. Só acrescenta. Sem BEGIN/COMMIT: a transação é do runner.
--
-- ingredients.nutricao: valores do RÓTULO digitados pela loja, por 100 g (ou 100 ml, se o item é em ml),
-- e peso_unidade_g para item contado por unidade. NULL = usa a tabela de referência pelo nome.
-- lotes_producao.nutricao: tabela calculada na produção (cópia, como ingredientes e alérgenos).
ALTER TABLE ingredients ADD COLUMN nutricao jsonb NULL;
ALTER TABLE lotes_producao ADD COLUMN nutricao jsonb NULL;
