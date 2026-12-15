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

## Trufinha (assistente global, `/api/trufinha`)
Conversa em texto ou áudio, lê os dados da loja e **propõe** criações e alterações. Nada é gravado até a
usuária confirmar; tudo que foi confirmado pode ser desfeito. Usa a mesma chave e o mesmo modelo do
assistente de preenchimento (`GEMINI_API_KEY`, `GEMINI_MODEL`), mas com *function calling*: até 6 chamadas
de ferramenta por mensagem. Só owner e manager (staff 403); limite de ~20 mensagens por minuto.

**Rotas:** `GET /status`, `POST /mensagem`, `POST /mensagem-audio` (mesmos mimes e limite de 1 MB do
`/api/ia/preencher-audio`; o áudio é transcrito num primeiro passo e só a transcrição é guardada),
`GET /conversas`, `GET|DELETE /conversas/:id`, `POST /acoes/:id/confirmar|recusar|desfazer`, `GET /acoes?status=`.
Sem a chave: 503 "A Trufinha ainda não foi ligada: falta a chave do Gemini."

**Leitura (executa direto, sempre com o `organization_id` da sessão):** insumos, receitas (com ingredientes e
custo), sabores/produtos, pedidos e encomendas, clientes, fidelidade (só consulta), lotes do freezer, gastos,
resumo financeiro e painel do dia (mesma regra de "venda que conta": não cancelada E entregue OU totalmente
paga). Máximo de 50 linhas por consulta. Nunca vai ao modelo: hash de senha, tokens, segredos, usuários do
sistema, logs de acesso/LGPD (filtro por nome de campo em `modulos/trufinha/util.js`).

**Escrita (whitelist, sempre proposta):** criar/alterar insumo, receita (com ingredientes), sabor/produto,
cliente e gasto; criar encomenda; alterar encomenda não paga e não entregue (data, observação, desconto).
Ficam **fora**: cancelar pedido, pagamentos e reembolsos, selos/códigos/resgates, apagar de forma definitiva,
usuários, plano e segurança; a Trufinha explica e indica a tela. Dinheiro sempre em centavos inteiros.

**Fluxo:** a ferramenta grava uma linha em `trufinha_acoes` (`proposta`, com `detalhes` antes/depois e snapshot
`antes`). A proposta vale 30 minutos (depois, confirmar responde 409 "Proposta expirada"). Confirmar roda os
serviços dos módulos numa única transação (os BEGIN/COMMIT internos viram *savepoints*, ver `tx.js`),
grava `antes` e `efeito` e marca `executada`; se falhar, nada fica gravado e a ação vira `falhou`.

**Desfazer:** restaura o snapshot (alterações) ou remove o que foi criado. Recusa com 409 e motivo claro se o
cadastro foi alterado depois ou já é usado por outros registros (ex.: insumo usado numa receita criada depois).
Encomenda criada não é apagada: o desfazer a cancela. Vale pelo botão (`/acoes/:id/desfazer`) ou pela
ferramenta `desfazer_acao`, que também passa por confirmação.

**Histórico e retenção:** conversas, mensagens e ações são apagadas após 30 dias (`retencao.js`: no boot e a
cada 6 h, sem horário fixo). Ações executadas antigas perdem o desfazer. Migration `0028_trufinha.sql`.
Logs guardam só metadados (ferramenta, status, duração), nunca o texto da cliente nem os dados.

**Privacidade:** o Google recebe a conversa e o resultado das consultas (nomes, preços, pedidos e clientes
consultados), então vale o mesmo aviso do plano pago acima.
