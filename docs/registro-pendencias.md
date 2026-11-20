# Registro de erros, bugs, inconsistências e pendências

Atualizado a cada onda. **Regra:** achou algo que não dá para resolver na hora? Registre aqui com o pacote de origem, e o pacote de destino que vai corrigir. Antes de fechar uma fase, todos os itens dela precisam estar `corrigido` ou `aceito` (com justificativa).

**Gravidade:** 🔴 crítica (segurança, dinheiro, perda de dado) · 🟠 alta · 🟡 média · ⚪ baixa
**Status:** `aberto` · `corrigido` (com commit) · `aceito` (decisão consciente) · `verificar`
**Tipo:** bug · inconsistência · segurança · dívida técnica · decisão pendente · operação

## A. Produto novo (ladoces-saas)

| ID | Tipo | Grav. | Onde | Descrição | Destino | Status |
|---|---|---|---|---|---|---|
| R-001 | bug | 🔴 | `.gitignore` | Regra `*.sql` escondia todas as migrações do git (a 0001 nunca foi commitada). Clone novo não teria o banco | onda 1 | **corrigido** (`7292e50`) |
| R-002 | bug | 🟠 | `scripts/testar.js` | Runner não varria `dominio/`: 88 testes do B2 ficavam fora do `npm test` | onda 1 | **corrigido** (`5d7ea7f`) |
| R-003 | bug | 🟠 | `tests/db/migrate.test.js` | Asserções assumiam só a migração 0001; quebravam a cada migração nova | onda 1 | **corrigido** (`5d7ea7f`) |
| R-004 | bug | 🟠 | `frontend/src/services/apiClient.ts` | URL padrão da API apontava para `localhost:3000` (backend roda na 3100) e fora do mesmo domínio os cookies não vão | onda 2 | **corrigido** (agora `/api`, via proxy) |
| R-005 | segurança | 🟠 | rota `/api/lgpd/exclusao` | Sem limite de tentativas (exige sessão e senha; risco baixo, mas permite adivinhar a senha com sessão sequestrada) | G3 | aberto |
| R-006 | segurança | 🟠 | painel do superadmin | Sem 2FA nem restrição de IP/Cloudflare Access | G1 | aberto |
| R-007 | segurança | 🟠 | todas as rotas com cookie | Sem verificação de `Origin` (hoje depende só de SameSite=Lax + JSON). Necessária quando loja e painel ficarem em subdomínios diferentes | G2 | aberto |
| R-008 | segurança | 🟡 | `middlewares/limiters.js` | Bloqueio por e-mail (5 falhas / 15 min) permite que um terceiro trave o login de outra pessoa de propósito. Alternativa: atraso progressivo | decisão | decisão pendente |
| R-009 | segurança | 🟠 | Marco Civil | Só o login grava `access_logs`. Falta registro de acesso das demais rotas (obrigação legal de 6 meses) | G | aberto |
| R-010 | segurança | 🟡 | deploy | `TRUST_PROXY` precisa ser ajustado atrás do Cloudflare/nginx (hoje recusa `true`; exige número de saltos). Sem isso o IP real vira o do proxy | G5 | aberto |
| R-011 | segurança | ⚪ | `utils/encryption.js` | O sal do scrypt (`ladoces-encryption-salt`) não pode mudar depois que existirem dados cifrados | G5 | aceito (documentar) |
| R-012 | dívida | 🟡 | `modulos/planos/index.js` | Módulo usa `caminho: '/api/'` (monta o router na raiz de `/api`) porque expõe dois caminhos. O carregador deveria aceitar uma lista de caminhos | onda 3 | aberto (adiado: o carregador aceitar lista de caminhos) |
| R-013 | decisão | 🟠 | planos (A7) | `inadimplente` mantém o plano indefinidamente: falta definir a carência | F2 | decisão pendente |
| R-014 | decisão | 🟠 | LGPD (A9) | Dono único não consegue excluir a conta (409) e não existe fluxo de "encerrar a loja" ou transferir titularidade | F2 | aberto |
| R-015 | decisão | 🟠 | pedidos (B8) | Pedidos e pagamentos **não guardam nome nem e-mail** do cliente | B8 | **corrigido** (B8a: só `customer_id`/`customer_address_id`; teste consulta o banco direto) |
| R-016 | inconsistência | 🟠 | entrada de dados | Preço aceita `'1.234'` como R$ 1.234 (ponto de milhar); quantidade aceita ponto como decimal (`'1.5'` = 1,5). `"1.500"` virava 1,5 (1000× menor) **sem aviso** | B4/B5 | **aceito** (backend usa ponto decimal por contrato, testes dependem disso; a interface bloqueia `1.500`) |
| R-017 | dívida | 🟡 | `money.js` / `racional.js` | `money.js` não exporta a leitura exata de decimal; B1 e B2 repetem o parse de quantidade | onda 3 | parcial (T1): `utils/quantidade.js` criado; o parse decimal de `racional.js` e `money.js` segue separado |
| R-018 | decisão | 🟡 | B2 | Regra criada pelo agente: o preço arredondado nunca fica abaixo do custo (sobe um passo). Não estava na especificação | B3 | **verificar** com o Anderson |
| R-019 | inconsistência | 🟡 | B2 | Embalagem por unidade entra nos insumos e por isso recebe indiretos; confirmar que é o comportamento desejado | B3 | **verificar** |
| R-020 | inconsistência | ⚪ | B1 | Quantidades saem como `number` e custo como texto decimal; preço em centavos inteiros. Três formatos numéricos na mesma resposta | B4 | aceito |
| R-021 | dívida | ⚪ | B1 | `insumoEmUso()` devolvia sempre `false` (gancho): insumo usado numa receita podia ser desativado | B3 | **corrigido** (B3; receita desativada ou de outra loja não bloqueia) |
| R-022 | dívida | ⚪ | A9 | `data_subject_requests` só é gravada na exclusão (acesso e portabilidade não registram) | G | aberto |
| R-023 | operação | 🟡 | frontend/public | Faltam favicon e ícones PWA que o manifesto referencia | G6 | aberto |
| R-024 | operação | 🟡 | `docker-compose.yml` | Nunca foi executado de ponta a ponta (build + up + health) | G5 | aberto |
| R-025 | operação | 🟡 | `.github/workflows/tests.yml` | CI roda `npm run test` (agora usa Docker). Não foi executado no GitHub | G5 | **verificar** |
| R-026 | dívida | ⚪ | `npm audit` | 2 avisos moderados no `nodemon` (só desenvolvimento) | G3 | aceito |
| R-027 | dívida | ⚪ | `routes/auth.js` | Hash falso de anti-enumeração fixo em código (custo 12). Se o custo do bcrypt mudar, o tempo deixa de igualar | G3 | aberto |
| R-028 | decisão | 🟡 | B10 estoque | `abaixo_do_minimo` usa `<` (saldo igual ao mínimo NÃO alerta); o doc de regras sugeria `<=`. Para a confeiteira o natural é alertar ao chegar no mínimo | B12 | **verificar** com o Anderson |
| R-029 | inconsistência | 🟡 | B10 estoque | Ajuste exige o campo `sentido` (acrescimo/reducao), que não estava na especificação | B12 | aceito (documentar na tela) |
| R-030 | decisão | 🟠 | B10 → B8 | `baixarInsumos`/`estornarOrigem` recebem o `cliente` e **não abrem transação**: o pedido (B8) precisa chamar dentro do seu próprio BEGIN/COMMIT, senão pode baixar sem gravar o pedido | B8 | aberto (critério de aceite do B8) |
| R-031 | decisão | 🟡 | B10 estoque | Origem estornada não pode ser baixada de novo com a mesma origem: pedido reaberto precisa de origem nova (ex.: id do pedido + versão) | B8 | aberto |
| R-032 | dívida | ⚪ | B10 / B1 | `milesimosDeTexto` e `formatarMilesimos` duplicados em estoque e insumos; junto com R-017 vale extrair para `utils/` | onda 3 | parcial (T1): helpers extraídos para `utils/quantidade.js`; `escaparLike` ainda duplicado (R-080) |
| R-033 | dívida | ⚪ | B10 estoque | Baixa automática não grava `activity_logs` (só rotas manuais); a trilha é o próprio livro-razão | — | aceito |
| R-034 | inconsistência | 🟠 | B2 `fichaCompleta` / B3 | `fichaCompleta` lança erro com preço zero (receita de insumos gratuitos). O B3 contornou remontando o cálculo com as funções do motor: **dois pipelines** que podem divergir | onda 3 | **corrigido** (T1): `custoExatoReceita` única; `fichaCompleta` com preço zero devolve margem nula |
| R-035 | decisão | 🟠 | B3 | Opções de bolo (`recipe_options`: tamanho, massa, recheio, cobertura) **não entram no custo** nem na ficha, porque o B2 não modela opção | B6/B8 | aberto |
| R-036 | decisão | 🟡 | B3 | Insumo inativo bloqueia receita nova e cópia, mas é mantido no PUT se já era item da receita | B5 | aceito |
| R-037 | dívida | ⚪ | `modulos/insumos/rotas.js:28` | Comentário obsoleto ("hoje devolve false") | onda 3 | **corrigido** (T1) |
| R-038 | bug | 🟠 | `index.js` + B7 | `express.json` global limita o corpo a 100 KB: a importação de clientes por JSON (`{csv}`) falha acima disso; o limite de 1 MB só vale para `text/csv` | onda 3 | **corrigido** (T1): 1 MB só em `/api/clientes/importar` (ver R-078) |
| R-039 | decisão | 🟡 | B7 | DELETE de endereço só owner/manager; exportação com `;` e BOM UTF-8 (Excel brasileiro); DELETE de cliente já anonimizado responde 200 (idempotente); DDD 11–99 e celular exige 9 após o DDD | B12 | aceito (confirmar) |
| R-040 | decisão | 🟡 | `routes/team.js` | Membro criado pela equipe nasce com e-mail **confirmado** (o dono se responsabiliza). O ideal é um fluxo de **convite por e-mail** (a pessoa define a própria senha e confirma). O dono hoje define a senha de outra pessoa | F4 | aberto |
| R-041 | bug | 🔴 | A8 × `team.js` | Depois do A8, membro criado pela equipe não conseguia entrar (login exige e-mail confirmado) | onda 2 | **corrigido** (teste `equipe.test.js`) |
| R-042 | dívida | 🟠 | A8 e-mail | Sem fila com retentativa: o envio é disparado depois do COMMIT, sem retry. Falha de SMTP perde o e-mail de confirmação (existe `reenviar`) | F4 | aberto |
| R-043 | dívida | 🟠 | limites de taxa | Limitadores de login, cadastro e catálogo são **em memória por processo**: não valem com mais de uma instância nem sobrevivem a reinício | G5 | aberto (usar Redis ou Postgres) |
| R-044 | inconsistência | ⚪ | A8 | Rotas de senha ficaram em `/api/cadastro/senha/*`, o plano dizia `/api/senha/*`. O frontend (A10) segue as rotas reais | A10 | aceito |
| R-045 | inconsistência | ⚪ | A8 | `iat` do JWT tem resolução de 1 s: login no mesmo segundo da troca de senha é recusado por cerca de 1 s | — | aceito |
| R-046 | operação | 🟠 | migração 0004 | Confirma contas existentes (backfill) e, pelo `DEFAULT now()`, **revoga as sessões atuais**: todos relogam uma vez. Só afeta o deploy inicial | G5 | aceito (avisar no deploy) |
| R-047 | operação | 🟡 | produção | Sem `SMTP_*` e `APP_URL` configurados em produção, todo envio vira `falhou` no `email_log` e ninguém confirma o cadastro | G5 | aberto: checar no boot em produção |
| R-048 | decisão | 🟠 | opções de bolo (R-035) | **Decidido (a confirmar):** opção de bolo soma `custo_adicional_centavos` ao custo e `preco_adicional_centavos` ao preço; o preço da linha do pedido = preço do produto + soma das opções, com snapshot de ambos. A coluna `preco_adicional_centavos` entra na migração 0007 do B6 | B6/B8 | decidido (confirmar) |
| R-049 | decisão | 🟡 | estoque mínimo (R-028) | **Decidido (a confirmar):** alertar quando o saldo for **menor ou igual** ao mínimo (confeiteira quer o aviso ao chegar nele) | B12 | decidido (confirmar) |
| R-050 | dívida | 🟡 | A10 cadastro | O aceite de Termos/Privacidade no cadastro é só uma caixa na tela; o registro em `user_consents` exige sessão (`/api/lgpd/consentimentos`), então é gravado no primeiro login | A11 | aberto |
| R-051 | bug | 🟠 | processo | `npx tsc --noEmit` não checa nada no frontend (tsconfig raiz com `files: []`); "tsc limpo" só valia pelo `npm run build`. Padrão corrigido para `tsc -b` | onda 3 | **corrigido** (`docs/padroes.md`) |
| R-052 | bug | 🟠 | `apiClient.ts` | Resquícios do GiraBazar (403 `upgrade_required`, `terms_reacceptance_required`) e toast com a mensagem crua do servidor em todo erro (duplicava o alerta das telas) | onda 3 | **corrigido**: 402 sem toast, 4xx tratados pela tela, toast só para rede e 5xx; 401 de login e exclusão não desconectam (testes novos) |
| R-053 | inconsistência | 🟡 | tema | Não havia cor de erro: telas usavam `bg-accent` (rosa) para erro | onda 3 | **corrigido** (token `danger` nos 3 temas, contraste AA) |
| R-054 | operação | 🟠 | frontend | Nenhuma tela havia sido vista em navegador real | onda 3/G7 | **parcialmente corrigido** (20/11): login a 360 px, casca a 360 px (claro) e a 1280 px (escuro), Equipe, login real com Enter e sessão após recarregar. **Falta:** cadastro, esqueci/redefinir, Minha conta (diálogos), adicionar pessoa, tema preto, claro em desktop |
| R-055 | inconsistência | 🟡 | A10 × A11 | `LayoutEntrada` já renderiza `<main>`; a casca não pode envolver as telas de entrada em outro `<main>` | onda 3 | verificar na revisão |
| R-056 | bug | 🟠 | B3 × B6 | A coluna `recipe_options.preco_adicional_centavos` (criada pela 0007) **não pode ser editada por ninguém**: o módulo de receitas (dono da tabela) não a conhece. Sem isso, opção de bolo não tem preço | refator T1 | **corrigido** (T1): preço adicional das opções editável em receitas |
| R-057 | decisão | 🟠 | B6 | A trava só atua na escrita: produto publicado que cai abaixo da margem porque o custo subiu **continua publicado** (aparece em `abaixo_da_margem` e `/sugestoes`). **Decidido (confirmar):** só alertar, nunca despublicar sozinho (esconder produto da vitrine sem aviso é pior que vender com margem menor) | C4/B12 | decidido (confirmar) |
| R-058 | inconsistência | 🟠 | B6 | Terceiro cálculo de custo (`produtos/servico.js`) repete os passos do motor: **R-034 agora são três pipelines** (B2, B3, B6). B8 criaria o quarto | refator T1 | **corrigido** (T1): `servicos/custo` é o único cálculo; produtos e receitas o usam |
| R-059 | decisão | 🟠 | B6 | Custo adicional das opções de bolo não entra no custo do produto; a faixa min/max do preço assume uma opção por grupo | B8 | aberto (snapshot do pedido inclui) |
| R-060 | decisão | 🟡 | B6 | "Sugestão alta demais" = mais que o dobro do preço atual (409); `aplicar-sugestao` aceita `preco_sugerido_centavos` como inteiro (exceção a "dinheiro em texto", só para conferir igualdade); margem mínima ≥ 100% é recusada; canal no DELETE vai no corpo `{canal}` | B12 | aceito (confirmar) |
| R-061 | inconsistência | 🟡 | B6 | Sugestão usa o markup puro: se ficar abaixo da margem mínima, aplicar dá 422, então **não existe sugestão** que respeite a margem nesses casos | B12 | aberto |
| R-062 | dívida | 🟡 | B6 | Lista e `/sugestoes` recalculam o custo a cada leitura, sem limite de itens em `/sugestoes` | G8 | aberto |
| R-063 | bug | 🟠 | `apiClient` × exclusão de conta | Senha errada na exclusão (401) disparava `auth_change` e **desconectava a pessoa** antes da mensagem | onda 3 | **corrigido** (teste do A11 que documentava o erro foi invertido) |
| R-064 | bug | 🟠 | `ConfirmContext` | Enter confirmava em qualquer lugar da janela, inclusive com foco num campo (risco em ação destrutiva) | onda 3 | **corrigido** (Enter só no botão focado; em ação de perigo o foco inicial é o Cancelar) |
| R-065 | bug | 🟡 | `AuthContext.logout` | Redirecionava para `/login` (a entrada é `/entrar`) | onda 3 | **corrigido** |
| R-066 | inconsistência | 🟡 | `services/api/auth.ts` | `exportMyData` (`/auth/export-data`) e `requestAccountDeletion` (`/auth/request-account-deletion`) apontam para endpoints que **não existem** (os reais são `/api/lgpd/*`). Código morto herdado | onda 3 | aberto: remover |
| R-067 | decisão | 🟠 | A9 × A11 | **Não há seed de `legal_documents`** nas migrações (só em teste): em produção o aceite de Termos nunca é gravado e `/api/lgpd/documentos/*` responde 404. Nomes reais dos documentos: `termos_uso` e `politica_privacidade` (os links das telas de entrada dizem `/termos` e `/privacidade`) | F5 | aberto |
| R-068 | dívida | ⚪ | A10 × A11 | Duas implementações de "caminho interno seguro" para o redirecionamento (`entrada` e `casca/seguranca.ts`) | onda 3 | aberto: unificar |
| R-069 | operação | 🟡 | A11 | Cookie banner do plano não foi feito (hoje só há cookies essenciais de sessão, então não é obrigatório) | G | aceito (revisar com o advogado) |
| R-070 | bug | 🟡 | casca | Título da aba não acompanhava a navegação (ficava "Entrar · La-Doces" depois do login); requisito de título único por página não cumprido | onda 3 | **corrigido** (`useTituloPagina`, campo `titulo` opcional em `RotaModulo`) |
| R-071 | bug | 🟡 | Equipe | Botão "Desativar" aparecia para o próprio usuário, e o backend recusa (409) | onda 3 | **corrigido** (escondido para "você") |
| R-072 | inconsistência | 🟡 | `FaixaPlano` | A faixa de teste grátis ocupa a largura toda em rosa vivo (cor de destaque) nos dois temas: chama mais atenção que o conteúdo | G8 | aberto: suavizar |
| R-073 | dívida | ⚪ | AuthContext | Em visita anônima o front chama `/auth/session` (duas vezes em modo dev por causa do StrictMode) e depois `/auth/refresh`: 3 requisições 401 antes de mostrar o login | G8 | aberto |
| R-074 | bug | 🟠 | `components/Modal.tsx` | O efeito dependia de `onClose`: com `onClose` inline (como a Equipe faz) o foco **voltava ao botão que abriu o modal e ao primeiro campo a cada renderização** (digitar no 2º campo pulava o foco) | onda 4 | **corrigido** (`onClose` por ref; teste que falha na versão antiga) |
| R-075 | dívida | 🟡 | `utils/masks.ts` | Máscara monetária e normalizador de quantidade só existiam dentro de insumos | B5 | **corrigido** (B5: `utils/entradaNumerica.ts` e `utils/format.ts`)  |
| R-076 | verificar | ⚪ | B4 | Nos testes o esqueleto da lista some do DOM logo após aparecer (possível remontagem na casca, talvez ligado ao R-073) | B4 | verificar no navegador |
| R-077 | operação | 🟠 | B4 | Tela de insumos ainda não vista em navegador real (360 px, 3 temas, foco, rolagem horizontal) | onda 4 | aberto |
| R-078 | segurança | 🟡 | `index.js` | O parser de 1 MB de `/api/clientes/importar` roda **antes da autenticação**: um anônimo pode enviar 1 MB para essa rota (sem limite de taxa) | G3 | aberto: autenticar antes de ler o corpo grande |
| R-079 | inconsistência | ⚪ | receitas/opções | Entrada de preço adicional é `preco_adicional` (texto em reais); saída é `preco_adicional_centavos` (número). Chaves diferentes na ida e na volta | B5 | aceito (padrão de `custo_adicional_centavos`) |
| R-080 | dívida | ⚪ | insumos/estoque | `escaparLike` ainda duplicado | — | aberto |
| R-081 | dívida | ⚪ | produtos | Calcula a cadeia de custo duas vezes (`custoExatoReceita` + `fichaCompleta`): puro e barato, mas redundante | G8 | aberto |
| R-082 | bug | 🟠 | testes do frontend | Testes **instáveis**: falhavam de forma intermitente com a CPU ocupada (clone limpo logo depois da suíte do backend), porque `findBy*` espera só 1 s por padrão. Mascaram falhas reais | onda 4 | **corrigido** (`asyncUtilTimeout` 5 s, `testTimeout` 20 s; 6 execuções, 4 sob carga, 449/449) |
| R-083 | decisão | 🟠 | B7 × B8 (LGPD) | Pedidos **não podem copiar nome, e-mail ou endereço do cliente**: guardar só `customer_id` e `customer_address_id` (ON DELETE SET NULL). Retirada para venda sem cliente (balcão); entrega exige cliente com endereço | B8a | decidido |
| R-084 | decisão | 🟡 | B8 | Pedido tem itens **imutáveis** depois de criado (para corrigir, cancela e refaz); PATCH só altera entrega, observações e desconto enquanto `recebido` | B8a | decidido (confirmar) |
| R-085 | decisão | 🟠 | permissões de dados | O `GET` de pedidos expõe **custo e lucro a todos os papéis** (como produtos e receitas). Muitas donas não querem que a equipe veja margem | B8b | **decidido (confirmar):** em pedidos só owner/manager veem custo e lucro (B8b); estender a produtos e receitas numa passada própria |
| R-086 | decisão | 🟡 | B8a | Antecedência de encomenda vale a MAIOR entre todos os itens (inclusive pronta entrega); cliente anonimizado é recusado também em retirada; staff com qualquer campo `desconto` (até "0") recebe 403; produto sem custo conhecido grava custo 0 (e `custo_conhecido:false`) | B8b | aceito (confirmar) |
| R-087 | dívida | 🟡 | módulos | `emTransacao` e `registrarAtividade` estão duplicados em produtos, receitas, clientes e pedidos | refator | aberto: utilitário compartilhado |
| R-088 | bug | 🟠 | `apiClient` × prévia | Cancelar a chamada em voo (AbortController, ao digitar rápido) caía no ramo de rede e mostrava toast falso "Erro de conexão" | onda 5 | **corrigido** (`axios.isCancel`; teste novo) |
| R-089 | bug | 🟡 | B5 × B3 | A tela de receitas não mostrava o "lucro por unidade" porque a API não o devolvia | onda 5 | **corrigido** (`lucro_por_unidade_centavos` vem do motor; a tela só exibe) |
| R-090 | bug | 🟡 | B5 | O aviso de "dados não salvos" cobre só os botões da tela: o roteador é `BrowserRouter` (sem `useBlocker`) e o menu da casca não passa pelo aviso | B12/G8 | aberto: migrar para roteador de dados (`createBrowserRouter`) |
| R-091 | dívida | ⚪ | insumos/receitas | `useMediaQuery` e `useAtrasado` duplicados em `ganchos.ts` dos dois módulos | refator | aberto: mover para `utils/` |
| R-092 | inconsistência | 🟡 | B5 | "Custo unitário" na lista de receitas é o **último custo gravado**, não o atual (o alerta `custo_mudou` sinaliza a diferença) | B12 | aberto: rotular como "custo na última gravação" |
| R-093 | inconsistência | ⚪ | B5 | A prévia com 429 (limite do B3b) cai na mensagem genérica: falta texto próprio ("muitas consultas, aguarde") | B12 | aberto |
| R-094 | operação | 🟠 | B5 | Tela de receitas ainda não vista em navegador real (360 px, 3 temas, rolagem horizontal) | onda 5 | aberto: checagem visual |

## B. Sistema legado (la-trufa v1.1 e instância de teste)

Bugs achados no código antigo. **Não serão corrigidos lá**; a regra vai para o sistema novo. Listados porque a v1.1 ainda está em uso pela Camila.

| ID | Tipo | Grav. | Onde | Descrição | Destino | Status |
|---|---|---|---|---|---|---|
| L-001 | bug | 🔴 | server.js do multi-tenant local (`POST /api/users`) | Qualquer usuário cria `superadmin` pelo corpo; rotas `/api/admin/*` só olham o papel. **Presente na instância de teste pública** (`ladoces-teste.andersonfsantos.com`); a v1.1 da box não tem esse código | desligar o teste | **aberto: recomendo derrubar a instância de teste** |
| L-002 | bug | 🟠 | `la-doces-app.html` L2830 vs L1669… | Pedido grava o nome em `receita` e o resto lê `nome`: tempo, mão de obra e "Top Doce" sempre zerados; baixa de estoque nunca acontece | B2/B10 | corrigido no novo (design) |
| L-003 | bug | 🟠 | baixa de estoque (legado) | Sem conversão de unidade, sem checagem de negativo, repete a baixa Pago→Entregue→Pago | B10 | corrigido no novo (design) |
| L-004 | bug | 🟠 | `showToast` não definida | Quebra o carregamento depois do login no front antigo | — | só legado |
| L-005 | bug | 🟠 | dinheiro em ponto flutuante | Sem arredondamento de centavos no legado | B2 | corrigido no novo |
| L-006 | bug | 🟡 | pedidos sem data de entrega | Somem do dashboard | B11 | corrigir no novo |
| L-007 | operação | 🔴 | backup da v1.1 | Gerou arquivos de 0 bytes de junho a agosto; script corrigido em 19/11, mas **sem cópia fora da box** e aviso por Telegram desativado | P0.1 | aberto |
| L-008 | operação | 🟠 | DNS | Registro `ladoces-teste.andersonfsantos.com.girabazar.com` criado por engano na zona `girabazar.com` (precisa apagar no painel Cloudflare) | Anderson | aberto |
| L-009 | segurança | 🟠 | v1.1 na box | Senha do `admin` desconhecida pelo sistema e usuário `camila` criado com senha gerada (compartilhada no chat) | P0 | aberto: trocar a senha |
| L-010 | operação | 🟡 | v1.1 na box | Código roda de bind mount do repositório da box (git sujo, `telegram-agent.js` desativado) | P0 | aberto |
| L-011 | operação | 🟡 | tv box | Disco com 3,4 GB livres (76% usado) | P0 | aberto |
