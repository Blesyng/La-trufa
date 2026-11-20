# Padrões obrigatórios do La-Doces SaaS

Todo agente lê este arquivo antes de escrever código. O que não cumprir estes padrões não é aceito, mesmo com os testes passando.

## 1. Definição de pronto (DoD) de qualquer tarefa

1. Escopo respeitado: só mexeu nas pastas que são suas (seção 6).
2. Testes novos cobrem o caminho feliz, os erros e os casos de segurança da tarefa. Nada de teste que só confere que a função existe.
3. `cd backend && npm test` (suíte completa) passa. Se mexeu no front: `cd frontend && npx tsc -b && npx eslint . && npx vitest run && npm run build` passam. **Atenção:** `npx tsc --noEmit` NÃO verifica nada neste projeto (o `tsconfig.json` raiz usa referências e tem `files: []`); a checagem de tipos real é `tsc -b`, que também roda dentro do `npm run build`.
4. Nenhum `eslint-disable`, `@ts-ignore`, `any` explícito, `TODO` escondido nem teste pulado (`skip`).
5. Nenhum segredo, senha ou chave no código, nos testes versionados ou nos logs.
6. Relatório final curto e honesto: o que foi feito, o que passou, o que falhou (saída exata) e o que não foi cumprido.
7. O Claude principal revisa e roda a suíte por conta própria antes do commit. Relatório de agente não é prova.

## 2. Segurança (checklist por tarefa)

**Autenticação e autorização**
- Rota de loja: `criarExigeLogin(pool)` + `exigePapel(...)`. Papel e `organization_id` vêm de `req.user` (banco), nunca do corpo, da query ou da URL.
- Todo SQL de negócio filtra por `escopo(req).organizationId`. Registro de outra loja responde **404**, não 403.
- IDs de URL passam por `idDoParametro`. Corpo validado por tipo, tamanho e formato; campo desconhecido é ignorado ou recusado (nunca gravado).
- Nunca confiar em preço, total, desconto, status ou papel vindos do cliente: recalcular no servidor.

**Dados e SQL**
- Somente queries parametrizadas (`$1`). Proibido concatenar entrada do usuário em SQL, inclusive em `ORDER BY` (use lista de colunas permitidas).
- Dinheiro em **centavos inteiros** (`utils/money.js`). Quantidades fracionadas com arredondamento único. Proibido `parseFloat`/`toFixed` para somar dinheiro.
- Mudança de estado (estoque, pagamento, status de pedido) em **transação**, com trava de linha quando houver concorrência, e **idempotente** (repetir a chamada não repete o efeito).
- Estoque e saldo só mudam por registro em tabela de movimentos, nunca por `UPDATE` direto no total.
- Migração nova = arquivo novo `NNNN_nome.sql` (nunca editar migração já aplicada). Sem `BEGIN/COMMIT` dentro do arquivo. Toda tabela de negócio tem `organization_id NOT NULL` com índice.

**Respostas e logs**
- Erro interno devolve `{ error: 'Erro interno' }`; o detalhe vai só para `utils/logger` (que mascara segredos). Nunca `err.message` na resposta.
- Resposta lista campos explicitamente (nunca `SELECT *` direto para o cliente). `senha_hash`, tokens e chaves nunca saem.
- Login e fluxos sensíveis: mensagem única, tempo igualado, limite de tentativas.
- Ações relevantes gravam `activity_logs` (sem dados sensíveis).

**Entradas externas**
- Webhook: validar assinatura HMAC com comparação em tempo constante, rejeitar repetição (idempotência por id do evento), responder rápido.
- Upload: validar tipo real pelo conteúdo, limitar tamanho, renomear, nunca servir da pasta de código.
- Rotas públicas (vitrine): sem dado pessoal, com limite de requisições, sem enumeração de lojas.
- Segredos de integração cifrados em repouso (`utils/encryption.js`); chave só do ambiente.
- Dependência nova: justificar, fixar versão e rodar `npm audit`.

**Frontend**
- Sem `dangerouslySetInnerHTML`/`innerHTML` com dado de usuário. Sem token em `localStorage`/`sessionStorage` (cookie httpOnly).
- Chamadas só pelo `apiClient`. Erros mostram mensagem amigável, nunca stack.

## 3. Layout e experiência (frontend)

**Princípios:** mobile primeiro (confeiteira usa celular na cozinha e no balcão), poucas telas por tarefa, linguagem simples em português do Brasil, sem jargão de contabilidade.

- **Tokens, não cores soltas:** usar apenas as classes do tema em `frontend/src/index.css` (`primary`, `accent`, fundo creme etc.). Proibido criar cor nova inline ou classe Tailwind que não exista no tema (classe "fantasma"). Claro e escuro precisam funcionar.
- **Contraste:** mínimo WCAG AA (4,5:1 para texto). Estado nunca só por cor (ícone ou texto junto).
- **Toque:** alvos de pelo menos 44×44 px, 16 px de margem lateral, sem rolagem horizontal da página, funcionando a partir de 360 px de largura.
- **Quatro estados em toda tela de dados:** carregando (`Skeleton`), vazio (mensagem + ação), erro (mensagem + tentar de novo), sucesso (`Toast`). Nunca tela em branco.
- **Formulários:** `label` visível e associado, erro junto do campo e em texto, `inputMode`/`autoComplete` corretos (`numeric` para quantidades, `decimal` para valores), máscaras de `utils/masks.ts`, botão de salvar desabilitado durante o envio (evita duplo clique), confirmar antes de apagar (`ConfirmContext`).
- **Dinheiro e unidades:** exibir sempre com `utils/format.ts` (R$ 1.234,56; g, kg, ml, L, un), alinhado à direita em tabelas, nunca editar centavos como texto livre.
- **Navegação:** teclado completo (Tab, Enter, Esc nos modais), foco visível, `aria-label` em botões só de ícone, títulos de página únicos.
- **Tabelas viram cartões no celular.** Listas longas paginam.
- **Estrutura de pastas:** `frontend/src/modulos/NOME/` (páginas, componentes, `api.ts`, testes) e componentes realmente compartilhados em `frontend/src/components/`.
- Testar com Testing Library (comportamento, não implementação); toda tela com pelo menos: renderiza os quatro estados, valida formulário, trata erro da API.

## 4. Backend: estrutura e padrões

- **Um módulo por pasta:** `backend/modulos/NOME/` com `index.js` (exporta `{ caminho, criarRotas({ pool, limites }) }`), `servico.js` (regra de negócio, sem Express), `rotas.js`, `*.test.js`. Ver `modulos/_exemplo`. O `index.js` principal carrega sozinho; **não edite o `index.js` da raiz**.
- **Regra de negócio fora da rota:** a rota valida e chama o serviço; o serviço recebe `(cliente|pool, organizationId, dados)` e é testável sem HTTP.
- **Cálculo de preço e custo em módulo puro** (`backend/dominio/`), sem banco, com testes de exemplos numéricos resolvidos.
- **Padrão de resposta:** sucesso `{ ...recurso }` ou `{ items, total }`; erro `{ error: 'mensagem curta' }` com status correto (400 validação, 401, 403, 404, 409 conflito, 429).
- **Migrações:** número reservado por tarefa no plano (evita colisão). Nome em minúsculas com sublinhado.
- **Idioma:** nomes de tabela/coluna e mensagens em português, como já está.

## 5. Testes

- Backend: `node:test` + `npm test` (sobe Postgres descartável, em série). Cada arquivo cria o próprio banco dentro de `TEST_DATABASE_URL`.
- Todo módulo tem **teste de isolamento entre duas lojas** e **teste de papel** (staff/manager/owner).
- Frontend: Vitest + Testing Library. E2E Playwright só na fase G.
- Teste de regra financeira usa exemplo numérico resolvido à mão no próprio teste, com centavos exatos.

## 6. Protocolo de orquestração de agentes

1. **Dono de pasta:** cada tarefa declara as pastas que são suas. Agente que precisa de algo fora delas **relata** em vez de editar.
2. **Paralelismo:** no máximo 4 agentes ao mesmo tempo, sempre em pastas disjuntas e com números de migração diferentes.
3. **Ordem:** só inicia tarefa cujas dependências já foram revisadas e commitadas.
4. **Revisão:** o Claude principal roda a suíte completa, lê o código de segurança e de dinheiro linha a linha, e só então commita (um commit por tarefa).
5. **Tarefa crítica** (dinheiro, autenticação, webhook, estado concorrente): revisão integral do código; se o resultado do agente estiver duvidoso, refazer em vez de remendar.
6. **Sem git, sem produção:** agentes não rodam `git`, não mexem em containers dos outros projetos, não acessam a tv box nem a VM.
7. **Falha:** agente que não consegue cumprir um requisito diz qual e por quê; nunca marca como feito.

## 7. Lições da execução (atualizar a cada onda)

1. **Quantidades e dinheiro têm formatos de entrada diferentes.** Preço chega em reais como texto e passa por `utils/money.js` (`'1.234'` = R$ 1.234, ponto de milhar). Quantidade (insumo, estoque) aceita vírgula ou ponto **decimal** (`'1,5'` e `'1.5'` = 1,5) e **não** aceita separador de milhar. O frontend deve sempre enviar valores já normalizados por `utils/masks.ts`; nunca repassar o texto digitado cru.
2. **Todo teste novo entra em `npm test`.** O runner (`backend/scripts/testar.js`) varre `tests/`, `modulos/` e `dominio/`. Pasta nova de testes exige incluir no runner (um conjunto de 88 testes ficou fora da suíte por isso).
3. **Verifique o git, não só os testes.** O `.gitignore` já escondeu migrações por uma regra `*.sql`. Ao fim de cada onda: clonar o repositório limpo, `npm ci` e `npm test` precisam passar.
4. **Teste de migração não pode depender das migrações futuras:** usar pasta temporária com só a migração em teste.
5. **Pendências carregadas para frente:** carência de inadimplência (F2); fluxo de encerrar loja para dono único (F2); registro de acesso em todas as rotas (G); limite de tentativas na exclusão de conta (G3); pedidos e pagamentos não podem guardar nome nem e-mail (B8).
6. **`tsc --noEmit` sem `-b` não checa tipos** neste repositório (tsconfig com referências). Usar sempre `npx tsc -b`. Por isso afirmações anteriores de "tsc limpo" só valiam por causa do `npm run build`.
7. **Mensagem de erro do servidor nunca vai crua para a tela.** O interceptor do `apiClient` mostra toast global; telas com tratamento próprio (entrada, cadastro) precisam ficar fora dele para não duplicar nem expor texto do servidor.
