-- Migração 0027: todo cartão fidelidade passa a ter cadastro em Clientes (a tela Clientes virou a ficha única).
-- Cartões anteriores à 0014 podem estar sem vínculo. Só acrescenta. Sem BEGIN/COMMIT: a transação é do runner.
INSERT INTO customers (organization_id, nome, telefone)
SELECT f.organization_id, btrim(f.nome), f.whatsapp FROM fidelidade_clientes f
 WHERE f.customer_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM customers c WHERE c.organization_id = f.organization_id
                    AND c.telefone = f.whatsapp AND c.anonimizado_em IS NULL);

UPDATE fidelidade_clientes f SET customer_id = c.id
  FROM customers c
 WHERE f.customer_id IS NULL AND c.organization_id = f.organization_id
   AND c.telefone = f.whatsapp AND c.anonimizado_em IS NULL;

CREATE INDEX IF NOT EXISTS fidelidade_clientes_customer_idx ON fidelidade_clientes (customer_id) WHERE customer_id IS NOT NULL;
