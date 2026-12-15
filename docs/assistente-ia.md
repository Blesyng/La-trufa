# Assistente com IA

Preenche cadastros (insumo, receita, sabor, gasto) e encomendas a partir de texto ou voz.
Rotas: `POST /api/ia/preencher` (texto), `POST /api/ia/preencher-audio?tipo=...` (voz), `GET /api/ia/status`.
Acesso: apenas owner e manager; limite de 20 chamadas por minuto por usuário.

## Como ligar
1. Crie a chave no Google AI Studio (aistudio.google.com, "Get API key").
2. Na box, acrescente `GEMINI_API_KEY=<a chave>` ao `~/la-trufa/.env` (é desse arquivo que o
   `docker-compose.yml` lê as variáveis; ele tem permissão 600 e nunca deve ser impresso).
   `GEMINI_MODEL` é opcional: vazio usa o padrão do código.
3. Recrie o backend para ele ler a variável nova (um `docker restart` NÃO lê):
   `cd ~/la-trufa && docker compose -f docker-compose.yml -f docker-compose.tvbox.yml up -d backend`
4. Confira: feche e abra o app (o status fica guardado durante a sessão); o assistente passa a mostrar
   o botão "Falar". Logado, `GET /api/ia/status` mostra `configurado: true` e `voz: true`.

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
