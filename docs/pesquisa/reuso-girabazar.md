# Reuso do GiraBazar no SaaS La-Doces (confeitaria)

Inventário de leitura estática feito em 19/11/2026. Nada foi modificado no repositório GiraBazar, nenhum servidor ou teste foi executado e o git não foi usado.

- Código analisado: `/home/anderson/trabalho/girabazar/remote-bazar` (árvore principal: `backend/`, `frontend/`, infra na raiz).
- Caminhos abaixo são relativos a `remote-bazar/`. Linhas são aproximadas (`wc -l`).
- Fora de escopo, conforme pedido: consignação, sacolinha, marketplace de moedas, fiscal e Melhor Envio. Aparecem aqui só quando tocam uma área pedida.

## 0. Observações gerais antes do inventário

1. **Existem duas árvores de código.** Além da principal, há quatro worktrees em `.claude/worktrees/` (ex.: `agent-a114b26489800344d`). Essa cópia está reorganizada em subpastas (`routes/admin/`, `routes/auth/`, `routes/loja/`, `routes/vitrine/`, `routes/pagamentos/`) e tem módulos que a principal não tem (`services/eventService.js`, `middlewares/auditoriaEventos.js`, `services/contaLojista.js`, `services/exclusaoEmLote.js`, `db/monitoringSchema.js`). Não consegui confirmar qual é a referência sem usar git. Antes de extrair, é preciso decidir qual árvore vale. Os módulos de monitoramento e auditoria da worktree são relevantes para a área 8 (LGPD). Não os auditei a fundo.
2. **`backend/dist/` é build antigo** e não deve ser usado como fonte.
3. **Os testes do backend usam `node:test`** (`node --test tests/`, 64 arquivos). Não usam Vitest. O frontend usa Vitest + jsdom + Testing Library (47 arquivos de teste unitário e 21 specs Playwright).
4. **Não há camada de componentes base.** O único componente de `ui/` é `Skeleton.tsx`. As telas repetem classes Tailwind. Isso é uma dívida a não copiar.
5. **O schema é um script de bootstrap.** `backend/db/schema.js` (1438 linhas) roda `CREATE TABLE IF NOT EXISTS` e `ALTER ... IF NOT EXISTS` a cada start, e também faz seeds. Já existe um padrão de migrações versionadas em `backend/db/migrations/` (001 e 002, SQL puro). Esse padrão é o que deve ser usado no SaaS.
6. **Segredos presentes na árvore:** `.env` na raiz, `backend/.env` e `backend/.env.bak-testgira-20260812-015918`. O `.gitignore` cobre `.env*`, mas nenhum desses arquivos deve ser copiado para o novo projeto.

---

## 1. Autenticação

Login, JWT (access + refresh), 2FA, recuperação de senha, cadastro e Google.

| Arquivo | Linhas | O que faz | Esforço |
|---|---|---|---|
| `backend/routes/auth.js` | 990 | Cadastro (`/register`, L118), login (L403), login Google (L478), logout com blacklist (L567), refresh (L610), `/me` e `/session` (L741/765), login do consignado (L791, não levar). | Médio |
| `backend/middlewares/auth.js` | 341 | `authenticateToken` (cookie `bazar_token` ou header Bearer, blacklist em memória, checagem de namespace), `authorizeRole`, `gatekeeperReaceiteTermosLojista` (exige reaceite de termos em escrita), `exigeSenhaPropria` (só consignado). | Médio |
| `backend/utils/helpers.js` | 178 | `issueSessionTokens`: access de 1 dia no cookie httpOnly `bazar_token` e refresh de 30 dias no cookie `bazar_refresh` com path `/api/auth`. Também `recordLog` e validadores de senha. | Baixo (copiar) |
| `backend/routes/auth-2fa.js` | 243 | 2FA TOTP com `otplib`: gerar, verificar, login-verify, desativar, dispositivos confiáveis. Tem também `emergency-reset` com `MASTER_RECOVERY_CODE` (L207) e aviso por Telegram no login. | Médio |
| `backend/services/trustedDevices.js` | 161 | Dispositivos confiáveis do 2FA, com expiração e limpeza periódica. | Baixo (copiar) |
| `backend/routes/auth-profile.js` | 487 | Troca de senha, exportação de dados (L70), pedido de exclusão (L106), troca de e-mail e telefone, vincular/desvincular Google, recuperação de senha com código de 6 dígitos válido por 15 min (`forgot-password` L183, `verify-reset-code` L314, `reset-password` L373). | Médio |
| `backend/utils/googleAuth.js` | 31 | Valida `id_token` do Google via tokeninfo, com checagem de `aud` e `email_verified`. Falha fechado. | Baixo (copiar) |
| `backend/middlewares/limiters.js` | 152 | Rate limits por loja (usuário logado) e por IP (anônimo), limite de recuperação de senha (10 por janela) e de 2FA (20). | Baixo (copiar) |
| `backend/index.js` | 398 | Montagem do helmet, CORS (whitelist `girabazar.com`), `trust proxy`, `loginLimiter` (50 por 15 min) e ordem dos routers. | Baixo (adaptar nomes e origens) |
| `backend/services/presence.js` | 169 | Marca "online" com throttle de 60 s. Chamado por `authenticateToken` em todo request. | Opcional (não é necessário no MVP) |
| `backend/services/payoutDevices.js` | 147 | `registrarAcesso` (device token). É chamado em todo request por `authenticateToken`, mas serve ao saque. | Não levar (acoplado a saque) |
| `frontend/src/pages/Login.tsx` | 288 | Login por usuário ou e-mail, 2FA e botão Google. | Baixo (adaptar) |
| `frontend/src/pages/Register.tsx` | 454 | Cadastro da loja com aceite de termos. Não há etapa de confirmação de e-mail. | Médio (adaptar) |
| `frontend/src/pages/ForgotPassword.tsx` (+ `.test.tsx` 128) | 319 | Fluxo de recuperação por código. | Baixo (copiar) |
| `frontend/src/context/AuthContext.tsx` | 126 | Reconstrói a sessão com `GET /api/auth/me`. O JS nunca lê o JWT. | Baixo (copiar) |
| `frontend/src/services/apiClient.ts` | 130 | Axios com `withCredentials`, interceptor de 401 que tenta `/refresh` e cabeçalho do aparelho. | Baixo (copiar; remover o cabeçalho de aparelho) |
| `frontend/src/services/api/auth.ts` (+ `.test.ts` 194) | 169 | Chamadas tipadas de autenticação. | Baixo (copiar) |
| `frontend/src/components/settings/DispositivosConfiaveis.tsx` | 158 | Lista e revoga dispositivos confiáveis do 2FA. | Baixo (copiar) |
| `frontend/src/utils/googleToken.ts` (22), `frontend/src/utils/session.ts` (20) | 42 | Decodificação do credential do Google e utilitário de sessão. | Baixo (copiar) |

**Dependências:** `auth.js` usa `helpers`, `middlewares/auth`, `consentService` (aceite), `emailService` (boas-vindas e reset), `telegramService` e `trustedDevices`. Todo request passa por `authenticateToken`, que chama `presence` e `payoutDevices`.

**Lacuna:** não existe confirmação de e-mail no cadastro. Foi verificado por busca: não há `email_verified`, código de verificação nem tela para isso, exceto a checagem de `email_verified` no login Google. Precisa ser criado do zero: tabela de tokens, envio, e bloqueio de login até confirmar.

**Esforço geral: médio.** Cerca de 80% pode ser reaproveitado. O trabalho está em tirar o acoplamento com consignado, comprador e saque, e em criar a confirmação de e-mail.

---

## 2. Multi-tenant

Isolamento por `organization_id`, middlewares, papéis e superadmin.

| Arquivo | Linhas | O que faz | Esforço |
|---|---|---|---|
| `backend/middlewares/auth.js` (ver área 1) | — | O JWT carrega `organization_id`. `ROLES_USUARIO = [superadmin, admin, gerente, vendedor]`. `authorizeRole` faz o controle de papel. | Baixo (copiar) |
| Padrão `WHERE organization_id = $1` com `req.user.organization_id` | — | Aparece em 27 arquivos de rota. Os mais densos são `routes/sales.js` (44 ocorrências), `routes/products.js` (44), `routes/store.js` (35), `routes/clients.js` (35), `routes/billing.js` (25) e `routes/payouts.js` (25). Não há RLS no Postgres. O isolamento depende de cada query. | Médio (copiar o padrão e auditar cada query) |
| `backend/routes/store.js` | 847 | Equipe (`/api/users`, criar e remover), dados da organização, branding, niche, onboarding, configurações e dashboard. Usa `equipeDaLoja = authorizeRole([superadmin, admin, gerente, vendedor])`. | Médio (adaptar) |
| `backend/routes/admin.js` | 905 | Painel do superadmin: listar e criar organizações, `impersonate` (L227), estatísticas, online, logs de gateway. | Médio (adaptar) |
| `backend/middlewares/planGate.js` | 118 | `requireRecurso(chave)`: bloqueia recurso fora do plano. Superadmin nunca é bloqueado (ver área 3). | Baixo (copiar) |
| `backend/middlewares/cashRegister.js` | 61 | Exige caixa aberto para vender. | Baixo (adaptar, se o PDV usar caixa) |
| `backend/db/schema.js` (`organizations`, `users`) e `backend/db/premiumSchema.js` (`user_organizations`) | — | `users.organization_id` com um papel por usuário. `user_organizations` é usado só por transferência de estoque (multi-loja). | `users` e `organizations`: Baixo. `user_organizations`: não levar |

**Pontos de atenção:**
- O superadmin é uma linha em `users` com `role='superadmin'`, criada no boot em uma organização chamada `slug='default'`. O SaaS deve separar a plataforma do tenant (ex.: papel de plataforma fora da tabela de tenant).
- Vários modelos aceitam que "dono" e "loja" sejam a mesma pessoa. A tela `/api/auth/request-account-deletion` só desativa a organização (`is_active=false`), não apaga dados.

**Esforço geral: médio.** O padrão é simples, mas cada rota precisa de auditoria. Recomendo criar um teste de isolamento por tenant (uma organização não lê nem escreve dados de outra).

---

## 3. Planos, assinatura, trial e limites por recurso

| Arquivo | Linhas | O que faz | Esforço |
|---|---|---|---|
| `backend/utils/planFeatures.js` | 311 | `RECURSOS_SPEC`: allowlist única de recursos (limites `max_produtos`, `max_usuarios`, `ia_creditos_mensais` e módulos on/off). Gera validação, defaults, snapshot e painel. Os módulos são de bazar (`modulo_consignado`, `modulo_fiscal`, `modulo_multi_loja`, `modulo_cupons`, `marketplace`). | Baixo: o mecanismo copia, a lista muda |
| `backend/middlewares/planGate.js` | 118 | `requireRecurso` e `bloqueadoPorPlano`. Contrato de 403 com `upgrade_required`, `recurso_label` e `planos_com_recurso`. | Baixo (copiar quase igual) |
| `backend/utils/subscriptionContract.js` | 569 | Único escritor de `subscriptions`. Congela preço, ciclo, fidelidade e `recursos_snapshot` no momento da contratação. Tem `migrarAssinaturaParaPlano`, multa de fidelidade e `responderErroContrato`. | Médio (adaptar; tem trial e promoção de bazar) |
| `backend/utils/billingCycles.js` | 157 | Mensal, semestral e anual, com desconto e vencimento por `addMonths`. | Baixo (copiar quase igual) |
| `backend/routes/planos.js` | 145 | `GET /api/public/plans` e `GET /api/admin/plan-features-spec`. | Baixo (copiar) |
| `backend/routes/billing-admin.js` | 1112 | CRUD de planos, impacto de mudança, assinaturas, plano manual, promoções de cadastro, disparo do ciclo de cobrança e saúde do Mercado Pago. | Alto pelo tamanho. Extrair só o CRUD de planos e de assinaturas |
| `backend/jobs/billingLifecycle.js` | 338 | Lembrete 3 dias antes do vencimento e suspensão 3 dias depois. Deduplicação atômica por ciclo. Não roda em modo gratuito. | Médio (adaptar) |
| `backend/utils/signupPromotions.js` (116) e `routes/billing-admin.js` (promoções) | 116 | Promoção de cadastro com vagas e meses grátis. | Não levar no MVP |
| `backend/utils/payment-helpers.js` | 47 | Credenciais do Mercado Pago por ambiente. | Baixo (copiar, se a cobrança usar MP) |
| `backend/db/schema.js` (`plans`, `subscriptions`, `platform_payments`) e `backend/db/premiumSchema.js` (`plan_benefits`) | — | Tabelas de plano e assinatura. O seed de `plans` (L226) cria 4 planos de bazar com preços próprios. | Estrutura: Baixo. Seed: não levar |
| `frontend/src/pages/PublicPlanos.tsx` | 247 | Página pública de planos. | Médio (adaptar) |
| `frontend/src/admin/pages/AdminPlans.tsx` | 825 | Editor de planos do superadmin. | Médio (adaptar) |
| `frontend/src/admin/components/PlanTransitionDialog.tsx` | 313 | Diálogo de troca de plano com efeito. | Médio (copiar com adaptação) |
| `frontend/src/hooks/useRecursos.tsx` | 261 | Contexto com recursos do plano, `RECURSOS_LABELS` e `NICHOS` (específicos de bazar). | Baixo (copiar a parte genérica, trocar as listas) |
| `frontend/src/components/RecursoBloqueado.tsx` (205), `frontend/src/components/PlanUpgradeModal.tsx` (79) | 284 | Tela de cadeado com CTA para o plano. | Baixo (copiar) |
| `frontend/src/services/api/planos.ts` (58), `frontend/src/services/api/billing.ts` (46) | 104 | Chamadas de planos e de cobrança. | Baixo (copiar) |
| `frontend/src/admin/pages/AdminSignupPromotions.tsx` | 427 | Campanhas de cadastro. | Não levar no MVP |

**Dependências:** `planGate` depende de `planFeatures`. `subscriptionContract` depende de `billingCycles`, `planFeatures` e `money`. `billingLifecycle` depende de `subscriptionContract`, `emailService` e `emailLog`.

**Esforço geral: médio.** O motor de recurso por plano é um dos pontos mais reutilizáveis. A lista de recursos e os preços precisam ser trocados.

---

## 4. Pagamentos de assinatura e da vitrine

Há dois fluxos diferentes e não devem ser misturados:
- **Assinatura da plataforma** (lojista paga o SaaS): Mercado Pago, com preapproval, Pix e cartão salvo.
- **Vitrine** (cliente final paga a loja): Mercado Pago Marketplace (OAuth por loja, split) e subconta Asaas.

| Arquivo | Linhas | O que faz | Esforço |
|---|---|---|---|
| `backend/routes/billing.js` | 886 | Assinatura: criar pagamento Pix (L87), trocar de plano, `subscribe-card`, cartão salvo, vencimento, histórico. Webhook de pagamentos em `/api/public/webhooks/payments` (L457). | Médio (copiar o fluxo e recortar o que é bazar) |
| `backend/utils/mercadoPagoWebhook.js` | 50 | Valida `x-signature` (HMAC-SHA256 com `timingSafeEqual`). Em produção, sem `MP_WEBHOOK_SECRET`, recusa. Fora de produção, aceita com aviso. | Baixo (copiar) |
| `backend/services/mpCardVault.js` | 53 | Cofre do cartão salvo no Mercado Pago. | Baixo (copiar) |
| `backend/utils/billingCycles.js` e `subscriptionContract.js` | — | Ver área 3. | — |
| `backend/services/gatewayVitrine.js` | 67 | Decide o gateway de cada loja com três travas: toggle da plataforma, conta conectada e recurso `marketplace` no plano. Versão em lote, sem N+1. | Médio (copiar a ideia) |
| `backend/routes/mercadopago-marketplace.js` | 278 | OAuth do Mercado Pago por loja (`connect-url`, `callback`), `disconnect`, parcelamento e webhook do marketplace com HMAC. | Alto (específico da vitrine) |
| `backend/services/mercadopagoMarketplace.js` | 455 | Pagamentos com split (`application_fee`), tokens por loja. | Alto (específico) |
| `backend/services/asaasAccounts.js` (394) e `backend/services/asaasCards.js` (219) | 613 | Subconta Asaas da loja e cartão. | Alto. Só se o SaaS for receber de clientes finais por Asaas |
| `backend/routes/storefront.js` | 454 | Checkout público da vitrine com Pix, reserva de estoque e polling de status com processamento idempotente do pedido. | Médio (adaptar; serve para encomenda online) |
| `backend/routes/marketplace.js` | 1480 | Carrinho multi-loja, checkout, pedidos, cancelamento e envio (Melhor Envio). | Alto. Não levar o multi-loja. Aproveitar só pedido e status |
| `backend/jobs/paymentReconciliation.js` | 241 | Confere no MP se o dinheiro de pedidos pagos entrou na conta da loja, a cada 5 min. | Médio (copiar se houver recebimento de loja) |
| `backend/services/refundService.js` (197) e `backend/routes/refunds.js` (82) | 279 | Estorno e solicitação de reembolso. | Médio (adaptar) |
| `backend/services/payoutService.js` (684), `backend/routes/payouts.js` (550), `backend/db/payoutsSchema.js` (505), `backend/services/payoutCrypto.js` (74), `backend/services/payoutAudit.js` (267), `backend/services/payoutDevices.js` (147) | ~2227 | Saque do lojista: KYC, conta bancária, código de confirmação, log imutável e trava de aparelho. | Alto. Não levar no MVP |
| `backend/utils/money.js` | 108 | Arredondamento em centavos (`round2`, `floor2`, `ratearEmCentavos`). | Baixo (copiar) |
| `backend/services/coinsCheckout.js` (66), `backend/routes/marketplace-coins.js` (125) | 191 | Moedas Gira. | Não levar |
| `frontend/src/pages/Recebimento.tsx` (765), `frontend/src/admin/components/PainelRecebimentoLoja.tsx` (332), `frontend/src/services/api/payouts.ts` (153) | 1250 | Tela de recebimento e saque do lojista. | Não levar no MVP |
| `frontend/src/services/api/mercadopago.ts` (66) | 66 | Cliente do checkout MP. | Médio (adaptar) |
| `frontend/src/pages/storefront/MarketplaceCart.tsx` | 1120 | Carrinho e checkout multi-loja. | Alto. Não levar como está |
| `frontend/src/admin/pages/AdminGatewayLogs.tsx` | 137 | Visualiza `gateway_logs`. | Baixo (copiar) |

**Problemas que não devem ser copiados:**
- `backend/routes/billing.js` L102 usa `idempotencyKey: \`GIRA-${Date.now()}\``. A chave muda a cada chamada, então não protege contra repetição. A chave tem que ser estável por operação (ex.: id da cobrança).
- A idempotência do webhook depende de checagens manuais (`gateway_logs`, status "já pago"). Vale rever e usar `UNIQUE` no id externo do pagamento.

**Esforço geral:** assinatura, médio. Vitrine com cobrança própria, alto. Saque, alto e fora do MVP.

---

## 5. E-mails transacionais

| Arquivo | Linhas | O que faz | Esforço |
|---|---|---|---|
| `backend/services/emailService.js` | 932 | Envio por SMTP com `nodemailer` (não há Resend no código). Configuração em `global_settings` com cache de 60 s, transporter em pool por conta SMTP, fechamento de transporter antigo. Templates escritos dentro de cada função: boas-vindas, reset de senha, lembrete de cobrança, troca de plano, venda de peça, mensagens de consignado. | Médio. O transporte copia. Os templates são de bazar e precisam ser reescritos |
| `backend/utils/emailLayout.js` | 166 | Layout HTML comum a todos os e-mails (identidade visual, rodapé). | Baixo a médio (copiar e trocar a marca) |
| `backend/utils/emailLog.js` | 52 | Liga e desliga cada tipo de e-mail por `global_settings`. Registra o envio. | Baixo (copiar) |
| `backend/routes/email-admin.js` | 280 | Estatísticas, log, toggles e campanhas de e-mail do superadmin. | Médio (adaptar) |
| `backend/utils/supportContact.js` | 88 | Número de suporte (WhatsApp) usado no rodapé. | Baixo (adaptar) |
| `backend/services/telegramService.js` (40), `backend/services/whatsappService.js` (197), `backend/services/notifications.js` (249) | 486 | Alertas por Telegram e WhatsApp. | Não levar no MVP. WhatsApp pode servir depois para pedidos |
| `backend/tests/emailService.test.js` (601), `backend/tests/emailLog.test.js` (245) | 846 | Testes de envio e log. | Baixo (copiar o padrão) |
| `frontend/src/admin/pages/AdminEmailCenter.tsx` | 664 | Central de e-mails do superadmin. | Médio (adaptar) |
| `frontend/src/pages/Campaigns.tsx` | 207 | Campanhas de marketing para clientes. | Não levar no MVP |

**Lacuna:** não há e-mail de confirmação de cadastro (ver área 1). Esse fluxo precisa ser criado usando o mesmo transporte.

**Esforço geral: baixo a médio.** O transporte e o controle de envio podem ser copiados. Os templates devem ser escritos de novo.

---

## 6. Vitrine e loja pública

Para La-Doces, a vitrine serve como catálogo de produtos, encomenda online e página da confeitaria.

| Arquivo | Linhas | O que faz | Esforço |
|---|---|---|---|
| `backend/routes/public.js` | 1611 | Catálogo público (`/api/public/catalog/:slug`), página de produto, descoberta de lojas, `sitemap.xml`, `feed.xml`, cartão de loja em PNG (`store-card`), `/v/:slug` (SSR), FAQ, depoimentos e geocodificação. | Alto por tamanho e por conteúdo de bazar. Aproveitar: catálogo, sitemap, feed e store-card |
| `backend/routes/storefront.js` | 454 | Checkout público com Pix, reserva de estoque, status e pedidos (ver área 4). | Médio |
| `backend/routes/landing.js` | 164 | CMS da landing: depoimentos e FAQ com visibilidade. | Baixo (copiar a estrutura) |
| `backend/routes/buyer.js` | 767 | Cadastro e login do comprador, endereços, pedidos, `export-data` e exclusão de conta com anonimização de pedidos (L737). | Médio (copiar; cuidado com o acoplamento) |
| `backend/services/buyerDeviceAuth.js` | 224 | Verificação de aparelho do comprador por código no WhatsApp. | Médio (adaptar ou deixar de fora no MVP) |
| `backend/routes/buyer-tickets.js` | 259 | Chamados do comprador com a loja. | Médio (adaptar) |
| `backend/routes/reviews.js` (161) e `backend/services/reviewService.js` (232) | 393 | Avaliações de loja e de produto, com resposta, denúncia e moderação. | Médio (adaptar) |
| `backend/services/orderReceipt.js` | 201 | Comprovante do pedido. | Médio (adaptar; útil para encomenda) |
| `backend/services/geocode.js` | 103 | Geocodificação de endereço. | Baixo (copiar se houver entrega) |
| `backend/routes/coupons.js` (114) e `backend/utils/coupons.js` (54) | 168 | Cupons com limite de uso, consumo atômico na venda e gate `modulo_cupons`. | Baixo (copiar) |
| `backend/utils/documentos.js` | 116 | Validação de CPF e CNPJ. | Baixo (copiar) |
| `frontend/src/pages/PublicCatalog.tsx` | 746 | Vitrine da loja. | Médio (adaptar) |
| `frontend/src/pages/ProductPage.tsx` | 202 | Página de um produto. | Baixo (adaptar) |
| `frontend/src/components/storefront/RodapePublico.tsx` (63), `BuyerHeaderMenu.tsx` (101), `VoltarParaVitrine.tsx` (26), `AddedToCartCard.tsx` (73) | 263 | Rodapé, menu e cartão de "adicionado ao carrinho". | Baixo (copiar) |
| `frontend/src/pages/storefront/MarketplaceCart.tsx` | 1120 | Carrinho e checkout. | Alto. Não levar como está |
| `frontend/src/pages/StorefrontOrders.tsx` (361), `frontend/src/pages/storefront/LojaPedidosOnline.tsx` (226) | 587 | Pedidos online do lojista. | Médio (adaptar) |
| `frontend/src/pages/storefront/LojaChamados.tsx` (146), `LojaAvaliacoes.tsx` (174), `LojaClientes.tsx` (92), `LojaEstoqueVitrine.tsx` (73) | 485 | Telas de chamados, avaliações, clientes e estoque da vitrine. | Baixo a médio |
| `frontend/src/components/StoreReviews.tsx` (271), `frontend/src/components/ReviewForm.tsx` (297) | 568 | Avaliações na vitrine. | Médio (adaptar) |
| `frontend/src/components/settings/BannerCropper.tsx` | 264 | Recorte de banner da loja. | Baixo (copiar) |
| `frontend/src/pages/LandingPage.tsx` (1029) e `frontend/src/pages/landing/*` | ~1400 | Landing de marketing do bazar. | Não levar o conteúdo. Reaproveitar a estrutura de `LandingHero`, `LandingFeatures`, `LandingStats` e `TestimonialsCarousel` (123) |
| `frontend/src/hooks/useInfiniteScroll.ts` (28), `useDebouncedValue.ts` (20), `useScrollHide.ts` (27) | 75 | Hooks utilitários, com testes. | Baixo (copiar) |
| `frontend/src/utils/share.ts` | 121 | Compartilhamento (link, WhatsApp). | Baixo (copiar) |
| `frontend/src/pages/Marketplace.tsx` (398), `frontend/src/pages/storefront/ExploreMarketplace.tsx` (382) | 780 | Marketplace e descoberta de lojas. | Não levar |

**Esforço geral: médio.** O catálogo, o SSR, o sitemap e o cartão de loja valem a pena. O checkout multi-loja não.

---

## 7. Clientes (CRM), caixa, vendas/PDV, despesas e dashboard

A leitura de custo e produção precisa de cuidado: no código atual, `clients` é o fornecedor (consignante), não o cliente que compra. Ver risco 1 na seção (d).

| Arquivo | Linhas | O que faz | Esforço |
|---|---|---|---|
| `backend/routes/clients.js` | 942 | CRUD de `clients`, histórico de vendas, pagamentos, importação CSV e aceite de contrato de consignado. Também tem login do portal. | Alto (acoplado a consignado). Copiar só paginação, busca, importação e CSV |
| `backend/routes/sales.js` | 1328 | PDV: venda com itens, desconto, formas de pagamento, Pix (`/sales/pix/charge`), devoluções, despesas (`/api/expenses`), relatórios CSV e XLSX. Também chama consignado, fiscal, cupom e fidelidade. | Alto. Extrair venda, itens, baixa de estoque, despesas e relatórios |
| `backend/services/cashRegisterService.js` | 435 | Abertura de caixa, sangria, suprimento e fechamento cego com diferença. | Médio (copiar quase igual, se houver balcão) |
| `backend/routes/cash-register.js` | 153 | Rotas do caixa. | Baixo (copiar) |
| `frontend/src/components/sales/CashRegisterPanel.tsx` (630), `frontend/src/pages/CashRegisterHistory.tsx` (504), `frontend/src/components/settings/CashRegisterMode.tsx` (160) | 1294 | Painel do caixa, histórico de turnos e modo de caixa. | Médio (copiar com adaptação) |
| `backend/services/dashboardMetrics.js` | 209 | "Fonte única" das métricas financeiras: faturamento, despesas, lucro líquido e margem. Tem comissão e consignado. | Médio. A parte de faturamento, despesa e margem copia. Trocar comissão por custo de insumos (CMV) |
| `backend/routes/store.js` (`GET /api/dashboard`, `/api/reports/financial/csv`) | — | Dashboard e relatório financeiro. | Médio (adaptar) |
| `frontend/src/pages/Dashboard.tsx` | 543 | Painel do lojista. | Médio (adaptar) |
| `frontend/src/components/ProfitBreakdownModal.tsx` (236), `MonthlyTrendChart.tsx` (149), `SalesTrendChart.tsx` (81) | 466 | Detalhamento de lucro e gráficos de tendência. | Baixo a médio (copiar) |
| `backend/routes/employees.js` (80), `backend/jobs/employeeExpensesJob.js` (58), `frontend/src/pages/Employees.tsx` (208) | 346 | Folha: funcionário com salário que gera despesa mensal sozinha, com UNIQUE parcial para não duplicar. | Baixo (copiar). Útil para custo de mão de obra |
| `frontend/src/pages/Expenses.tsx` | 181 | Despesas manuais. | Baixo (copiar) |
| `backend/routes/products.js` | 919 | Estoque: CRUD, status, galeria, importação, descrição por IA (Gemini, `/api/ai/generate-product`) e remoção de fundo (Pixian, `/api/ai/remove-background`). | Alto no modelo (campos de brechó: `type`, `size`, `gender`, `audience`, `is_consigned`, `client_id`, `qr_code_id`, `commission_*`). Copiar a estrutura de CRUD e importação |
| `frontend/src/pages/ProductForm.tsx` (1044), `frontend/src/pages/ProductList.tsx` (732) | 1776 | Formulário e lista de produtos. | Alto (adaptar; campos de brechó) |
| `backend/utils/spreadsheet.js` (86), `frontend/src/components/ImportModal.tsx` (163) | 249 | Leitura de planilha (XLSX e CSV) e modal de importação. | Baixo (copiar). Serve para importar insumos e receitas |
| `backend/utils/money.js` | 108 | Centavos e arredondamento. | Baixo (copiar) |
| `backend/routes/coupons.js` (ver área 6) | — | Cupons de desconto. | Baixo (copiar) |
| `frontend/src/pages/Sales.tsx` | 1204 | Tela do PDV. | Alto (adaptar) |
| `frontend/src/pages/Gestao.tsx` | 339 | Relatórios. | Médio (adaptar) |
| `frontend/src/pages/Labels.tsx` (164), `frontend/src/pages/LabelsBulk.tsx` (215), `frontend/src/utils/labelPrint.ts` (251) | 630 | Etiquetas com QR code. | Médio. Pode virar etiqueta de lote e validade |
| `frontend/src/pages/ClientList.tsx` | 1176 | Lista de clientes e fornecedores. | Alto (separar a tela do cliente da tela do fornecedor) |
| `backend/services/loyaltyService.js` (987), `backend/routes/loyalty.js` (177) | 1164 | Cashback do comprador. | Não levar no MVP |
| `backend/services/consignmentService.js`, `backend/jobs/consignmentJob.js`, `backend/services/markdownService.js`, `backend/services/stockTransferService.js`, `backend/services/fiscalService.js` | — | Consignação, depreciação, transferência e fiscal. | Não levar |

**Esforço geral: alto.** O miolo (venda, caixa, despesa, métricas) é reutilizável. A entidade de produto e a entidade de cliente precisam ser redesenhadas.

---

## 8. LGPD, Marco Civil, termos e jurídico

| Arquivo | Linhas | O que faz | Esforço |
|---|---|---|---|
| `backend/routes/legal.js` | 268 | Leitura pública dos documentos vigentes, aceites por tipo e CRUD de documentos versionados com publicação (só superadmin). | Baixo (copiar; trocar `TIPOS_VALIDOS`) |
| `backend/services/consentService.js` | 137 | `DOCUMENT_VERSIONS`, `registrarConsentimento`, `hashDocumento` e `ipDoRequest`. A tabela `user_consents` é append-only por trigger. | Baixo (copiar). Corrigir `ipDoRequest`, que devolve o `x-forwarded-for` inteiro |
| `backend/db/schema.js` (`user_consents`, ~L545 com trigger) e `backend/db/premiumSchema.js` (`legal_documents`, ~L533) | — | Tabelas de consentimento e de documentos legais. | Baixo (copiar) |
| `backend/db/legalDocumentsSeed.js` | 212 | Textos de termos e política do bazar. | Não levar. Reescrever com `juridico-documentos-redator` |
| `backend/routes/auth.js` (`/api/auth/legal-versions`, L108) e `backend/routes/auth.js` (`/terms/reaccept`, L380) | — | Versões vigentes e reaceite. | Baixo (copiar) |
| `backend/routes/auth-profile.js` (`/export-data` L70, `/request-account-deletion` L106) | — | Exportação de dados e pedido de exclusão. A exclusão só desativa a organização, não apaga. | Médio (adaptar; implementar exclusão e anonimização de verdade) |
| `backend/routes/buyer.js` (`/export-data` e `DELETE /api/buyer/account`, L737) | — | Exportação e exclusão do comprador, com anonimização de pedidos. | Médio (copiar a lógica) |
| `backend/utils/documentos.js` | 116 | Validação de CPF e CNPJ. | Baixo (copiar) |
| `backend/utils/encryption.js` (50) e `backend/utils/settingsSecrets.js` (78) | 128 | AES-256-GCM para segredos de integração e proteção de chaves de configuração. | Baixo (copiar) |
| `backend/utils/helpers.js` (`recordLog`) | — | Registro simples em `activity_logs`. | Baixo (copiar) |
| `backend/utils/logger.js` | 53 | Winston com nível configurável. | Baixo (copiar) |
| `backend/services/presence.js` (169) | 169 | Presença e atividade. | Opcional |
| Árvore `.claude/worktrees/.../backend/services/eventService.js` (991), `middlewares/auditoriaEventos.js` (122), `db/monitoringSchema.js` (99) | 1212 | Registro de alterações sensíveis por usuário e loja. Não auditado a fundo. | Verificar antes de decidir |
| `frontend/src/pages/Terms.tsx` (198), `frontend/src/pages/PrivacyPolicy.tsx` (226), `frontend/src/pages/ReturnPolicy.tsx` (141), `frontend/src/components/LegalDocument.tsx` (228) | 793 | Telas dos documentos. | Baixo (copiar a estrutura) |
| `frontend/src/components/ReaceiteTermosModal.tsx` (124), `frontend/src/components/CookieBanner.tsx` (195) | 319 | Reaceite e consentimento de cookies. | Baixo (copiar) |
| `frontend/src/services/api/legal.ts` (143) e `frontend/src/admin/pages/AdminLegal.tsx` (734) | 877 | Cliente e painel de documentos. | Baixo a médio (copiar) |

**Lacunas em relação à lei (não existem na árvore principal):**
- Registro de acesso com IP real e retenção de 6 meses (Marco Civil, art. 15). O `ipDoRequest` usa o `x-forwarded-for` inteiro, não o IP real. Precisa de tabela própria e job de retenção.
- Job de retenção e anonimização por tabela.
- Exclusão real de conta do lojista.

**Esforço geral: médio.** A estrutura de consentimento e de documentos versionados pode ser copiada. As lacunas de registro e retenção são alto esforço e não existem como código reutilizável na árvore principal.

---

## 9. Testes e infraestrutura

### 9.1 Testes

| Arquivo | Linhas | O que faz | Esforço |
|---|---|---|---|
| `backend/tests/*.test.js` | 64 arquivos | Testes com `node:test` e `assert` nativo. Sem pasta de helpers ou fixtures: os mocks são feitos dentro de cada arquivo. Os de maior valor para copiar: `money.test.js` (93), `encryption.test.js` (127), `consentService.test.js` (321), `planFeatures.test.js` (551), `billingCycles.test.js` (644), `subscriptionContract.test.js` (571), `trustedDevices.test.js` (142), `authTwoFactorBinding.test.js` (325), `mercadoPagoWebhook.test.js` (168). | Baixo (copiar o padrão) |
| `frontend/vitest.config.ts` (15), `frontend/src/test/setup.ts` (37) | 52 | Vitest com jsdom, Testing Library e mock de `IntersectionObserver`. | Baixo (copiar quase igual) |
| `frontend/src/**/*.test.*` | 47 arquivos | Testes de hooks, serviços, utils e páginas. | Baixo (copiar o padrão) |
| `frontend/e2e/*.spec.ts` (21), `frontend/e2e/helpers.ts` (158), `frontend/e2e/fixtures.ts` (25), `frontend/playwright.config.ts` (19) | 223 | Playwright. Os helpers usam login `gerente/gerente`, `vendedor/vendedor` e a loja `novoestilo`. | Médio (trocar credenciais e dados) |
| `frontend/TESTING.md` (39) | 39 | Como rodar os testes. | Baixo (copiar e atualizar) |

### 9.2 CI

| Arquivo | Linhas | O que faz | Esforço |
|---|---|---|---|
| `.github/workflows/tests.yml` | 48 | Em todo PR: `npm ci` e testes do backend (`npm run test`) e do frontend (`npm run test:run`), com Node 20. | Baixo (copiar quase igual) |
| `.github/workflows/build-and-deploy.yml` | 166 | Em push na `main`: calcula versão (`VERSION` + `run_number`), roda os testes, builda backend e frontend e publica no GHCR (`ghcr.io/blesyng/girabazar-*`). O deploy é feito pelo Watchtower, sem SSH. | Baixo a médio (trocar nomes de imagem, incluir staging) |

### 9.3 Docker, compose, nginx e operação

| Arquivo | Linhas | O que faz | Esforço |
|---|---|---|---|
| `backend/Dockerfile` | 38 | `node:20-alpine`, fontes (`fontconfig` e `ttf-dejavu`) para renderizar card, `npm ci --omit=dev`, usuário `node`, pastas `uploads` e `private/kyc`. | Baixo (copiar; remover `private/kyc` e ajustar a porta: `EXPOSE 3003` não bate com `PORT=3004` do compose) |
| `backend/Dockerfile.host` (5), `backend/.dockerignore` (10) | 15 | Variante de build no host e ignore. | Baixo (copiar o `.dockerignore`) |
| `frontend/Dockerfile` | 36 | Build multi-stage Vite e nginx. Passa `VITE_*` como ARG. Tem `VITE_STRIPE_PUBLIC_KEY` sem uso. | Baixo (copiar e limpar) |
| `frontend/Dockerfile.local` (11), `frontend/.dockerignore` (10) | 21 | Build local. | Baixo (copiar) |
| `frontend/nginx.conf` | 351 | Gzip, cache por tipo (`/assets/` imutável, `sw.js` e `index.html` sem cache), proxies para `/api/`, `/v/`, `/loja/`, `/uploads/`, rotas SPA e `X-Robots-Tag`. Tem rotas de bazar (`/para-brechos`, `/planos`). | Médio (copiar a estrutura e reescrever as rotas) |
| `docker-compose.yml` (135) | 135 | `bazar-db` (`postgres:15-alpine`), `bazar-backend` (porta 3004, healthcheck `wget /api/health`) e `bazar-frontend`. Limites de memória e rede. | Baixo (copiar e renomear) |
| `docker-compose.prod.yml` (114), `docker-compose.staging.yml` (116), `docker-compose.watchtower.yml` (41) | 271 | Variantes de produção e staging, e atualização automática das imagens. | Baixo (copiar) |
| `backend/index.js` (rota `GET /api/health`, versão por `APP_VERSION`) | — | Health check. | Baixo (copiar) |
| `VERSION` (6 bytes), `VERSIONING.md` (29) | 29 | Versionamento MAJOR.MINOR.PATCH.BUILD. | Baixo (copiar) |
| `cloudflared-config.yml` (35), `deploy-frontend.sh` (30), `restore.sh` (66), `backup.sh` (139) | 270 | Túnel Cloudflare, deploy do frontend, restauração e backup. Têm caminhos e nomes de bazar. | Baixo a médio (adaptar) |

**Esforço geral da infraestrutura: baixo.** O maior trabalho é trocar nomes e portas, e não copiar `.env`.

---

## 10. Design system do frontend

| Arquivo | Linhas | O que faz | Esforço |
|---|---|---|---|
| `frontend/src/index.css` | 105 | Tokens no `@theme` do Tailwind v4: `--color-background`, `--color-surface`, `--color-text-main`, `--color-text-muted`, `--color-border-subtle`, raios `--radius-button` (1rem), `--radius-card` (2rem) e `--radius-modal` (2.5rem). Variáveis em `:root` e temas `[data-theme='dark']` e `[data-theme='black']`. Classe `.skeleton`, scrollbar fina e foco visível. | Baixo (copiar; trocar a cor de acento) |
| `frontend/src/index.css` (`--accent-pink`) | — | Acento `#db2777` definido só em `:root`, fora do `@theme`. Por isso não existe utilitário `text-accent-pink`. | Corrigir ao copiar |
| `frontend/src/hooks/useTheme.ts` (45) e `useTheme.test.tsx` (250) | 295 | Temas `light`, `dark`, `black` e `system`. | Baixo (copiar) |
| `frontend/src/components/Modal.tsx` | 87 | Modal base. | Baixo (copiar) |
| `frontend/src/components/ui/Skeleton.tsx` | 34 | Esqueleto de lista e de tela. | Baixo (copiar) |
| `frontend/src/context/ToastContext.tsx` (135), `frontend/src/context/ConfirmContext.tsx` (100) | 235 | Toast e diálogo de confirmação com `useConfirm`. | Baixo (copiar) |
| `frontend/src/components/settings/SettingsCard.tsx` (128), `frontend/src/components/settings/SettingsPanel.tsx` (49) | 177 | Cartões de configuração. | Baixo (copiar) |
| `frontend/src/components/PriceTag.tsx` | 53 | Exibição de preço. | Baixo (adaptar) |
| `frontend/src/components/Layout.tsx` | 968 | Menu lateral com grupos, recursos bloqueados por plano e destaque por nicho. Os itens são de bazar (Consignação, Fornecedores, Etiqueta em massa, Gira Store). | Médio. Copiar a estrutura de grupos e o campo `recurso` por item. Reescrever os itens |
| `frontend/src/components/EntryMenu.tsx` | 137 | Menu de entrada. | Baixo (adaptar) |
| `frontend/src/admin/AdminLayout.tsx` | 145 | Layout do superadmin. | Baixo (copiar) |
| `frontend/src/components/OnboardingChecklist.tsx` (124), `frontend/src/components/HelpTutorials.tsx` (189), `frontend/src/components/FeaturesModal.tsx` (222) | 535 | Onboarding, tutoriais e modal de recursos. | Médio (adaptar) |
| `frontend/src/components/UpdatePrompt.tsx` (104), `frontend/src/hooks/usePWA.ts` (46) | 150 | Aviso de nova versão e PWA. | Baixo (copiar) |
| `frontend/src/components/ReportBugButton.tsx` (264) | 264 | Botão "reportar erro" com envio ao backend. | Baixo (copiar) |
| `frontend/src/utils/format.ts` (49), `frontend/src/utils/masks.ts` (48), `frontend/src/utils/validacao.ts` (63), `frontend/src/utils/apiError.ts` (22) | 182 | Formatação de moeda e data, máscaras, validadores e erro de API. Todos com teste. | Baixo (copiar) |
| `frontend/src/App.tsx` | 318 | Roteamento com `lazyWithRetry`, `RouteErrorBoundary`, `ProtectedRoute` e rotas por papel. | Baixo (copiar a estrutura; trocar as rotas) |
| `frontend/src/utils/host.ts` | 139 | Detecta o papel pelo host (`girabazar.com`, `erp.`, `app.`, subdomínio de loja). | Não levar. Ou adaptar para o domínio do La-Doces |
| `frontend/index.html` (157) | 157 | Meta tags, favicon e fontes. | Baixo (adaptar) |

**Ponto de atenção:** não há componentes base (`Button`, `Input`, `Card`). Para o SaaS, criar esses componentes desde o início, usando os tokens do `index.css`.

**Esforço geral: baixo** para os tokens e utilitários. **Médio** para o layout, que precisa de novos itens de menu.

---

## (a) Copiar quase igual

- `backend/utils/helpers.js` (sessão, cookies e recordLog), `backend/utils/money.js`, `backend/utils/logger.js`, `backend/utils/encryption.js`, `backend/utils/documentos.js`, `backend/utils/googleAuth.js`, `backend/utils/mercadoPagoWebhook.js`, `backend/utils/billingCycles.js`, `backend/utils/planFeatures.js` (só o mecanismo).
- `backend/middlewares/planGate.js`, `backend/middlewares/limiters.js`.
- `backend/services/trustedDevices.js`, `backend/services/consentService.js` (com a correção do IP), `backend/services/emailLog.js` e `backend/utils/emailLog.js`, `backend/utils/emailLayout.js` (trocar marca).
- `backend/routes/legal.js`, `backend/routes/planos.js`.
- `backend/services/cashRegisterService.js` e `backend/routes/cash-register.js`, se houver balcão.
- `backend/routes/employees.js` e `backend/jobs/employeeExpensesJob.js`.
- `backend/routes/coupons.js` e `backend/utils/coupons.js`.
- Testes: padrão de `backend/tests/` (`node:test`) e de `frontend/src/**/*.test.*` (Vitest), `frontend/vitest.config.ts`, `frontend/src/test/setup.ts`, `.github/workflows/tests.yml`.
- Frontend: `frontend/src/index.css` (com acento corrigido), `hooks/useTheme.ts`, `components/Modal.tsx`, `components/ui/Skeleton.tsx`, `context/ToastContext.tsx`, `context/ConfirmContext.tsx`, `context/AuthContext.tsx`, `services/apiClient.ts`, `services/api/auth.ts`, `utils/format.ts`, `utils/masks.ts`, `utils/validacao.ts`, `utils/apiError.ts`, `components/settings/SettingsCard.tsx`, `components/RecursoBloqueado.tsx`, `components/PlanUpgradeModal.tsx`, `components/UpdatePrompt.tsx`, `hooks/usePWA.ts`, `components/ReportBugButton.tsx`, `components/CookieBanner.tsx`, `components/ReaceiteTermosModal.tsx`.
- Infra: `backend/Dockerfile`, `backend/.dockerignore`, `frontend/Dockerfile`, `frontend/nginx.conf` (estrutura), `docker-compose.yml`, `docker-compose.watchtower.yml`, `VERSIONING.md`, `backend/index.js` (`/api/health`).

## (b) Adaptar

- Auth: `backend/routes/auth.js` (remover consignado e saque, incluir confirmação de e-mail), `backend/middlewares/auth.js` (remover `exigeSenhaPropria` e `registrarAcesso`), `backend/routes/auth-2fa.js` (trocar Telegram por e-mail; repensar `MASTER_RECOVERY_CODE`), `backend/routes/auth-profile.js` (exclusão de verdade).
- Planos: `backend/utils/subscriptionContract.js`, `backend/routes/billing-admin.js` (só CRUD de planos e assinaturas), `backend/jobs/billingLifecycle.js`, `backend/utils/planFeatures.js` (lista de recursos), `frontend/src/admin/pages/AdminPlans.tsx`, `frontend/src/admin/components/PlanTransitionDialog.tsx`, `frontend/src/pages/PublicPlanos.tsx`, `frontend/src/hooks/useRecursos.tsx`.
- Pagamento de assinatura: `backend/routes/billing.js` (recortar, corrigir `idempotencyKey`, chave estável por cobrança).
- E-mail: `backend/services/emailService.js` (manter o transporte, reescrever os templates), `backend/routes/email-admin.js`, `backend/utils/supportContact.js`, `frontend/src/admin/pages/AdminEmailCenter.tsx`.
- Vitrine: `backend/routes/public.js` (catálogo, sitemap, feed, store-card), `backend/routes/storefront.js` (checkout Pix como encomenda), `backend/routes/buyer.js`, `backend/routes/reviews.js`, `backend/services/reviewService.js`, `backend/services/orderReceipt.js`, `backend/routes/landing.js`, `frontend/src/pages/PublicCatalog.tsx`, `frontend/src/pages/ProductPage.tsx`, `frontend/src/components/storefront/*`, `frontend/src/pages/StorefrontOrders.tsx`, `frontend/src/pages/storefront/LojaPedidosOnline.tsx`, `frontend/src/components/StoreReviews.tsx`, `frontend/src/components/ReviewForm.tsx`, `frontend/src/components/settings/BannerCropper.tsx`.
- Operação: `backend/routes/store.js` (equipe, dados da organização, configurações), `backend/routes/admin.js` (superadmin, sem `impersonate` até ter regra clara), `backend/services/dashboardMetrics.js` (custo de insumos no lugar de comissão), `frontend/src/pages/Dashboard.tsx`, `frontend/src/components/ProfitBreakdownModal.tsx`, `frontend/src/components/MonthlyTrendChart.tsx`, `frontend/src/components/SalesTrendChart.tsx`.
- Caixa e PDV: `backend/routes/sales.js` (venda, itens, baixa de estoque, despesas), `frontend/src/pages/Sales.tsx`, `frontend/src/components/sales/CashRegisterPanel.tsx`, `frontend/src/pages/CashRegisterHistory.tsx`, `frontend/src/components/settings/CashRegisterMode.tsx`.
- Cadastros: `backend/routes/clients.js` (CRUD, importação, CSV; sem consignado), `frontend/src/pages/ClientList.tsx`, `backend/routes/products.js` (CRUD com modelo novo de produto), `frontend/src/pages/ProductForm.tsx`, `frontend/src/pages/ProductList.tsx`, `backend/utils/spreadsheet.js`, `frontend/src/components/ImportModal.tsx`.
- Etiquetas: `frontend/src/pages/Labels.tsx`, `frontend/src/pages/LabelsBulk.tsx`, `frontend/src/utils/labelPrint.ts` (etiqueta de lote e validade).
- Legal: `backend/services/consentService.js`, `backend/db/premiumSchema.js` (`legal_documents`), `frontend/src/pages/Terms.tsx`, `frontend/src/pages/PrivacyPolicy.tsx`, `frontend/src/components/LegalDocument.tsx`, `frontend/src/services/api/legal.ts`, `frontend/src/admin/pages/AdminLegal.tsx`.
- Infra: `docker-compose.yml`, `docker-compose.prod.yml`, `docker-compose.staging.yml`, `.github/workflows/build-and-deploy.yml`, `cloudflared-config.yml`, `backup.sh`, `restore.sh`, `deploy-frontend.sh`.
- Frontend: `frontend/src/components/Layout.tsx` (estrutura de grupos e `recurso`), `frontend/src/App.tsx`, `frontend/src/components/EntryMenu.tsx`, `frontend/src/components/OnboardingChecklist.tsx`, `frontend/src/components/HelpTutorials.tsx`, `frontend/src/components/FeaturesModal.tsx`, `frontend/src/components/PriceTag.tsx`, `frontend/src/utils/host.ts` (ou remover).
- Testes e2e: `frontend/e2e/helpers.ts` e `frontend/e2e/fixtures.ts` (trocar credenciais e loja).

## (c) Não levar

- Consignação: `backend/services/consignmentService.js`, `backend/jobs/consignmentJob.js`, `backend/routes/consignment.js`, `backend/routes/markdown.js`, `backend/services/markdownService.js`, `backend/jobs/markdownJob.js`, `frontend/src/pages/ConsignmentControl.tsx`, `frontend/src/pages/ConsignorDashboard.tsx`, `frontend/src/pages/ConsignorLogin.tsx`, `frontend/src/pages/ConsignorWithdrawal.tsx`, `frontend/src/pages/ConsignorPasswordRecovery.tsx`, `frontend/src/components/consignor/ReturnRequestButton.tsx`, `frontend/src/utils/consignorAuth.ts`, `frontend/src/utils/consignment.ts`, `backend/utils/senhaConsignado.js`.
- Sacolinha e marketplace de moedas: `backend/routes/marketplace-coins.js`, `backend/services/coinsCheckout.js`, `backend/routes/marketplace.js` (multi-loja), `frontend/src/pages/Marketplace.tsx`, `frontend/src/pages/storefront/ExploreMarketplace.tsx`, `frontend/src/pages/storefront/MarketplaceCart.tsx`, `frontend/src/admin/pages/AdminMarketplace.tsx`.
- Fiscal: `backend/routes/fiscal.js`, `backend/services/fiscalService.js`, `backend/services/fiscal/*`, `backend/jobs/fiscalQueue.js`, `frontend/src/pages/FiscalDocuments.tsx`, `frontend/src/components/settings/FiscalSettings.tsx`.
- Melhor Envio: `backend/routes/melhorenvio.js`, `backend/services/melhorEnvioOAuth.js`, `backend/services/shipping.js`, `frontend/src/services/api/melhorEnvio.ts`.
- Saque e KYC: `backend/routes/payouts.js`, `backend/services/payoutService.js`, `backend/db/payoutsSchema.js`, `backend/services/payoutCrypto.js`, `backend/services/payoutAudit.js`, `backend/services/payoutDevices.js`, `frontend/src/pages/Recebimento.tsx`, `frontend/src/admin/components/PainelRecebimentoLoja.tsx`.
- Transferência de estoque: `backend/routes/stock-transfers.js`, `backend/services/stockTransferService.js`, `frontend/src/pages/StockTransfers.tsx`.
- Cashback e fidelidade: `backend/services/loyaltyService.js`, `backend/routes/loyalty.js`, `frontend/src/components/buyer/WalletCard.tsx`, `frontend/src/components/checkout/CashbackRedeem.tsx`.
- Afiliados e indicação: não aparecem na árvore principal, mas aparecem na worktree (`routes/vitrine/affiliates.js`, `services/affiliate*.js`). Não levar.
- Meta (Facebook e Instagram) e sincronização de catálogo: `backend/routes/meta.js`, `backend/services/metaGraphService.js`, `backend/jobs/metaSyncQueue.js`, `backend/utils/metaSync.js`, `frontend/src/services/api/meta.ts`.
- IA de descrição e remoção de fundo: `backend/routes/products.js` (rotas `/api/ai/*`, `/api/products/upload-photo`). Só recuperar se houver decisão de produto.
- Planilhas e textos de bazar: `backend/db/legalDocumentsSeed.js`, seeds de depoimentos e FAQ em `backend/db/schema.js` (L405 e seguintes), `frontend/src/pages/LandingPage.tsx` (conteúdo), `frontend/src/pages/landing/landingContent.ts`.
- Seeds e acessos de teste: bloco `SEED_TEST_USERS` em `backend/db/schema.js` (gerente, vendedor, consignador de teste).
- Telegram e WhatsApp de alerta: `backend/services/telegramService.js`, `backend/services/whatsappService.js` (no MVP).
- Dados e artefatos: `backend/dist/`, `nao_necessarios/`, `frontend/test-results/`, `backend/.env*`, `.env`, `backend/uploads/`, `backend/db/normalize-phones-cpf.sql` (é correção de dados do bazar).
- Presença "online" (`backend/services/presence.js`), `backend/routes/admin.js` (`/api/admin/online`) e `frontend/src/admin/components/OnlineAgora.tsx` (opcional, sem prioridade).
- Campanhas de cadastro: `backend/utils/signupPromotions.js`, `frontend/src/admin/pages/AdminSignupPromotions.tsx`.
- Não copiar `backend/routes/auth-2fa.js` L207 (`emergency-reset` com `MASTER_RECOVERY_CODE`) sem redesenhar.

## (d) Riscos de acoplamento

1. **`clients` é o fornecedor, não o cliente.** A tabela `clients` guarda consignante, senha do portal, saldo, comissão padrão e contrato. É referenciada por `products.client_id`, `sales`, consignado e saque. Se o La-Doces reutilizar essa tabela como "cliente" de CRM, herda a semântica de consignação. Recomendo criar `customers` (cliente que compra) e manter fornecedores/insumos separados.
2. **`products` tem semântica de brechó e o schema é um script de boot.** Os campos `type`, `size`, `gender`, `audience`, `is_consigned`, `commission_*`, `qr_code_id` e os status (`available`, `sold`, `expired`, `donated`, `pending_return`, `in_transit`) estão espalhados por `sales.js`, `products.js`, `dashboardMetrics.js`, `markdownService.js` e pelas telas. `backend/db/schema.js` (1438 linhas) roda `CREATE/ALTER` a cada start, faz seeds (planos de bazar, depoimentos, FAQ, superadmin, usuários de teste) e chama `process.exit` sem env. Copiar o arquivo copia o bazar inteiro. Usar migrações versionadas (padrão de `backend/db/migrations/`).
3. **Planos, recursos e pagamentos misturados.** `RECURSOS_SPEC` lista módulos de bazar (consignado, fiscal, multi-loja, cupons, moedas Gira com Gemini e Pixian, marketplace). `subscriptions` e a vitrine dependem de Mercado Pago e Asaas. O `index.js` monta todos os routers e jobs de uma vez, com `setInterval`, e o cache de blacklist do JWT assume uma única instância. Antes de copiar o `index.js`, separar módulos por feature e decidir o que entra no MVP.

Outros riscos a corrigir antes de copiar: `authenticateToken` chama `registrarAtividade` e `registrarAcesso` (saque) em todo request; `ipDoRequest` grava o `x-forwarded-for` inteiro; `billing.js` L102 usa `idempotencyKey` por timestamp; a exclusão de conta do lojista só desativa a loja; `backend/Dockerfile` expõe 3003 e o compose usa 3004; `frontend/src/index.css` tem `--accent-pink` fora do `@theme`; `GIRA`/"GiraBazar" aparecem hardcoded em 2FA (issuer e aviso de Telegram) e na whitelist de CORS em `backend/index.js`.

## (e) Proposta de ordem de extração (15 passos)

1. Criar o repositório base com `backend/` e `frontend/` vazios, `docker-compose.yml`, Dockerfiles, `nginx.conf` (estrutura), `.github/workflows/tests.yml` e `VERSIONING.md`, sem `.env` e sem deploy de bazar.
2. Copiar os utilitários puros: `utils/money.js`, `utils/logger.js`, `utils/http.js`, `utils/encryption.js`, `utils/documentos.js`, e no frontend `utils/format.ts`, `masks.ts`, `validacao.ts`, `apiError.ts`, com seus testes.
3. Montar o sistema de migrações versionadas (padrão de `backend/db/migrations/`) e criar o schema mínimo: `organizations`, `users` (com papel e `organization_id`), `token_blacklist`, `activity_logs`, `user_consents` (append-only) e `legal_documents`.
4. Copiar a autenticação do lojista: `middlewares/auth.js` (sem consignado e saque), `routes/auth.js` (login, refresh, logout, me), `utils/helpers.js` (cookies e tokens), `middlewares/limiters.js` e os testes de auth.
5. Copiar 2FA e dispositivos confiáveis (`routes/auth-2fa.js` sem o `emergency-reset` do bazar, `services/trustedDevices.js`), trocando o Telegram por e-mail.
6. Criar a confirmação de e-mail no cadastro (novo) e o transporte de e-mail (`services/emailService.js` só com SMTP, `utils/emailLayout.js`, `utils/emailLog.js`), e recuperação de senha por código (`routes/auth-profile.js`).
7. Estabelecer o isolamento multi-tenant: helper de escopo por `req.user.organization_id`, testes de isolamento entre duas organizações e copiar `routes/store.js` (equipe e configurações) e `routes/admin.js` (superadmin, sem `impersonate` por enquanto).
8. Copiar a base do frontend: `index.css` (com acento no `@theme`), `useTheme`, `Modal`, `ToastContext`, `ConfirmContext`, `Skeleton`, `AuthContext`, `apiClient.ts`, `App.tsx` (estrutura), e as telas de login, cadastro e recuperação.
9. Copiar o motor de planos: `utils/billingCycles.js`, `utils/planFeatures.js` (com a lista de recursos do La-Doces), `middlewares/planGate.js`, `utils/subscriptionContract.js`, `routes/planos.js`, e no frontend `RecursoBloqueado`, `PlanUpgradeModal` e `useRecursos`.
10. Cobrança da assinatura do lojista com Mercado Pago: recortar `routes/billing.js` (preapproval, Pix e webhook com HMAC), corrigir a idempotência, copiar `jobs/billingLifecycle.js` e o CRUD de planos de `billing-admin.js`.
11. Legal e LGPD: copiar `routes/legal.js`, `services/consentService.js` (corrigir o IP), `ReaceiteTermosModal`, `CookieBanner`, telas de documentos. Escrever os textos com o redator. Implementar exclusão real de conta e o registro de acesso com retenção, que não existem no GiraBazar.
12. Modelar o domínio de confeitaria do zero: `products` (insumos e produtos acabados, receita e custo) e `customers` (cliente que compra, separado de fornecedor). Usar `ProductForm` e `ProductList` como referência de tela, não de modelo.
13. PDV, caixa, despesas e métricas: recortar `routes/sales.js` (venda, itens, baixa de estoque, despesas), `cashRegisterService.js`, `employees` (folha como despesa), `dashboardMetrics.js` (com CMV no lugar de comissão) e as telas de Dashboard, Sales e caixa.
14. Vitrine de encomenda: `routes/public.js` (catálogo, sitemap, feed, store-card), `routes/storefront.js` (checkout com Pix como encomenda), `routes/buyer.js` e `reviews`, somente depois que a cobrança do lojista estiver estável.
15. Pagamentos da vitrine (Mercado Pago Marketplace ou Asaas), conciliação e estorno, e saque com KYC: por último, só se houver decisão de receber de clientes finais pela plataforma. Saque e KYC ficam fora do MVP.

---

**Resumo de cobertura:** leitura estática dos arquivos principais de backend e frontend citados acima, com contagem de linhas via `wc -l`. Não executei testes nem servidores, não rodei o git e não analisei a fundo a worktree `.claude/worktrees/` (apenas listei seus arquivos).
