-- Migração 0016: nº do pedido no app de origem (ex.: pedido da 99Food) na venda rápida.
-- Só texto livre opcional; o preço praticado por item continua no snapshot de order_items
-- (preco_unitario_centavos), então não há coluna nova para preço. Sem BEGIN/COMMIT: a transação é do runner.

ALTER TABLE orders
  ADD COLUMN codigo_externo text NULL
    CHECK (codigo_externo IS NULL OR char_length(codigo_externo) BETWEEN 1 AND 60);
