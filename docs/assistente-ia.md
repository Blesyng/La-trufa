# Assistente com IA

Preenche cadastros (insumo, receita, sabor, gasto) e encomendas a partir de texto ou voz.
Rotas: `POST /api/ia/preencher` (texto), `POST /api/ia/preencher-audio?tipo=...` (voz), `GET /api/ia/status`.
Acesso: apenas owner e manager; limite de 20 chamadas por minuto por usuário.

## Como ligar
1. No `.env` do backend na box, defina `GEMINI_API_KEY` (e, se quiser trocar o modelo, `GEMINI_MODEL`).
2. Reinicie o backend. `GET /api/ia/status` passa a mostrar `configurado: true` e `voz: true`.

Sem a chave: texto cai no parser local (encomenda volta vazia, com aviso) e a voz responde 503. O áudio não tem fallback local.

## Modelo
Padrão: `gemini-3.5-flash-lite` (chaves novas não acessam o `gemini-2.5-flash-lite`). `GEMINI_MODEL` sobrescreve.

## O que vai ao Google
- O texto digitado ou o áudio gravado (até 1 MB, cerca de 1 minuto; o áudio fica só em memória, nunca é gravado nem logado).
- Nomes de insumos, receitas e sabores ativos da loja, para casar itens.
- Nunca a lista de clientes: o cliente da encomenda é casado no servidor (telefone exato ou nome único).

## Custo aproximado
Áudio custa cerca de 32 tokens por segundo (1 minuto = ~1.900 tokens), mais o texto do prompt. Por uso, centavos ou menos; confira a tabela de preços atual do Google.

## Privacidade do plano
No plano grátis do Google o conteúdo enviado pode ser usado para melhorar os produtos deles; no plano pago não. Para dados de clientes e pedidos reais, prefira o plano pago.
