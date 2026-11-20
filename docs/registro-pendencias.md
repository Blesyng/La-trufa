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
| R-012 | dívida | 🟡 | `modulos/planos/index.js` | Módulo usa `caminho: '/api/'` (monta o router na raiz de `/api`) porque expõe dois caminhos. O carregador deveria aceitar uma lista de caminhos | onda 3 | aberto |
| R-013 | decisão | 🟠 | planos (A7) | `inadimplente` mantém o plano indefinidamente: falta definir a carência | F2 | decisão pendente |
| R-014 | decisão | 🟠 | LGPD (A9) | Dono único não consegue excluir a conta (409) e não existe fluxo de "encerrar a loja" ou transferir titularidade | F2 | aberto |
| R-015 | decisão | 🟠 | pedidos (B8) | Garantir que pedidos e pagamentos **não guardem nome nem e-mail** do cliente de forma que impeça a anonimização (LGPD) | B8 | aberto |
| R-016 | inconsistência | 🟡 | entrada de dados | Preço aceita `'1.234'` como R$ 1.234 (ponto de milhar); quantidade aceita ponto como decimal (`'1.5'` = 1,5). Dois significados para o mesmo símbolo | B4/B5 | aceito (front envia normalizado) |
| R-017 | dívida | 🟡 | `money.js` / `racional.js` | `money.js` não exporta a leitura exata de decimal; B1 e B2 repetem o parse de quantidade | onda 3 | aberto |
| R-018 | decisão | 🟡 | B2 | Regra criada pelo agente: o preço arredondado nunca fica abaixo do custo (sobe um passo). Não estava na especificação | B3 | **verificar** com o Anderson |
| R-019 | inconsistência | 🟡 | B2 | Embalagem por unidade entra nos insumos e por isso recebe indiretos; confirmar que é o comportamento desejado | B3 | **verificar** |
| R-020 | inconsistência | ⚪ | B1 | Quantidades saem como `number` e custo como texto decimal; preço em centavos inteiros. Três formatos numéricos na mesma resposta | B4 | aceito |
| R-021 | dívida | ⚪ | B1 | `insumoEmUso()` devolve sempre `false` (gancho). Insumo usado numa receita ainda pode ser desativado | B3 | aberto (B3 liga) |
| R-022 | dívida | ⚪ | A9 | `data_subject_requests` só é gravada na exclusão (acesso e portabilidade não registram) | G | aberto |
| R-023 | operação | 🟡 | frontend/public | Faltam favicon e ícones PWA que o manifesto referencia | G6 | aberto |
| R-024 | operação | 🟡 | `docker-compose.yml` | Nunca foi executado de ponta a ponta (build + up + health) | G5 | aberto |
| R-025 | operação | 🟡 | `.github/workflows/tests.yml` | CI roda `npm run test` (agora usa Docker). Não foi executado no GitHub | G5 | **verificar** |
| R-026 | dívida | ⚪ | `npm audit` | 2 avisos moderados no `nodemon` (só desenvolvimento) | G3 | aceito |
| R-027 | dívida | ⚪ | `routes/auth.js` | Hash falso de anti-enumeração fixo em código (custo 12). Se o custo do bcrypt mudar, o tempo deixa de igualar | G3 | aberto |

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
