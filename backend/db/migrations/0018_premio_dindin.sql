-- Migração 0018: grafia da marca no prêmio do cartão fidelidade ("dindin", não "dindim").
ALTER TABLE fidelidade_config ALTER COLUMN descricao_premio SET DEFAULT '1 Dindin Gourmet Grátis';
UPDATE fidelidade_config SET descricao_premio = '1 Dindin Gourmet Grátis' WHERE descricao_premio = '1 Dindim Gourmet Grátis';
