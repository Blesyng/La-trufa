# Plano de execução do La-Doces SaaS

Base: `docs/arquitetura.md` (o quê) + `docs/padroes.md` (como) + `docs/pesquisa/` (por quê).
Cada item abaixo é um **pacote de trabalho (PT)** entregue por um agente, revisado e commitado pelo Claude principal.

**Legenda:** `dep` = depende de · `mig` = número da migração reservado · `pastas` = o que o agente pode editar · **Aceite** = o que precisa estar verdadeiro para dar como pronto. Todo PT também cumpre a DoD, a segurança e o layout de `padroes.md`.

## Mapa das fases

| Fase | Objetivo | PTs |
|---|---|---|
| **A** Fundação | Conta, planos, e-mail, LGPD, telas de entrada | A1–A6 prontos; A7–A11 |
| **B** Custo e produção | O que a confeiteira usa todo dia | B1–B13 |
| **C** Loja física e online | PDV, etiqueta, vitrine, Pix | C1–C7 |
| **D** Delivery | WhatsApp, canais, hub iFood/99Food | D1–D4 |
| **E** Conformidade de alimento | Lote, alérgenos, rótulo, temperatura | E1–E6 |
| **F** Cobrança e lançamento | Assinatura, painel, textos legais | F1–F5 |
| **G** Pré-lançamento | Segurança, deploy, e2e, piloto | G1–G9 |
| **P0** Produção atual | Dados da Camila a salvo | P0.1–P0.3 |

## Ondas de execução (ordem real)

| Onda | PTs em paralelo (pastas disjuntas) | Pré-requisito |
|---|---|---|
| **1** | A7, A9, B1, B2 | estrutura modular pronta ✔ |
| **2** | A8, B3 (precisa B1+B2), B7 | A7; B1, B2 |
| **3** | A10, A11, B6 | A8; A7 |
| **4** | B4, B5, B8, B10 | A11; B3 |
| **5** | B9, B11, B12, B13 | B8, B10 |
| **6** | C1, C3, C4, C7 | B6, B10 |
| **7** | C2, C5, C6, D1 | C1, C4 |
| **8** | D2, E1, E2, F1 | C6 |
| **9** | D3, E3, E4, F2 | D2, E1 |
| **10** | E5, E6, F3, F4, F5 | E1, F2 |
| **11** | G1–G9 (em grupos) | tudo acima |

Regra: no máximo 4 agentes por onda. Uma onda só começa quando a anterior foi revisada e commitada.

---

## Fase A: Fundação

**A1–A6 (prontos):** esqueleto, utilitários, base do frontend, migrações, autenticação, isolamento entre lojas e superadmin separado. 170 testes.

### A7 · Motor de planos
- **dep:** nenhuma · **mig:** `0002_planos` · **pastas:** `backend/modulos/planos/`, `backend/utils/planFeatures.js`
- **Entrega:** tabelas `plans` (nome, preço em centavos, limites) e `subscriptions` (organização, plano, status, trial); lista de recursos do La-Doces (`receitas_ilimitadas`, `loja_online`, `pdv`, `delivery_hub`, `lote_rastreabilidade`, `multiusuario`); serviço `atribuirPlanoInicial(cliente, organizationId)` (plano Grátis, trial de 14 dias do plano Loja); middleware `exigeRecurso(nome)` que devolve **402** com mensagem clara; `GET /api/planos` (público, só nome/preço/recursos) e `GET /api/assinatura` (da própria loja); semeadura dos 4 planos via migração de dados (sem senha, sem segredo).
- **Aceite:** limite de receitas aplicado por `contarLimite`; trial expira sozinho (calculado na consulta, sem job); loja A não vê assinatura da B; recurso bloqueado nunca vaza dado; testes de isolamento e papel.

### A8 · Cadastro com confirmação de e-mail e recuperação de senha
- **dep:** A7 · **mig:** `0004_cadastro` · **pastas:** `backend/modulos/cadastro/`, `backend/servicos/email/`
- **Entrega:** `POST /api/cadastro` (cria organização + dono em **uma transação**, chama `atribuirPlanoInicial`, envia e-mail de confirmação); `POST /api/cadastro/confirmar` (token de uso único, 24 h, guardado como hash); `POST /api/senha/esqueci` e `/redefinir` (resposta idêntica exista o e-mail ou não; código de 6 dígitos com hash, 15 min, 5 tentativas; redefinir revoga sessões); serviço de e-mail com transporte SMTP (nodemailer), template base com marca, fila simples com tentativa e `email_log`; limites de taxa por IP e por e-mail.
- **Aceite:** não cria loja duplicada com e-mail igual (sem diferenciar caixa) e não revela se o e-mail existe; token reutilizado ou expirado é recusado; senha mínima de 10 caracteres; login só após confirmar o e-mail; e-mails de teste capturados sem envio real.

### A9 · LGPD e Marco Civil
- **dep:** nenhuma · **mig:** `0003_lgpd` · **pastas:** `backend/modulos/lgpd/`, `backend/jobs/retencao.js`
- **Entrega:** `legal_documents` (já existe) com leitura pública do documento vigente; aceite versionado em `user_consents` (append-only); middleware de registro de acesso (`access_logs` com IP real, sem o `x-forwarded-for` inteiro); job de retenção em lotes (apaga `access_logs` com mais de 6 meses e `token_blacklist` expirada); **exclusão real de conta** (anonimiza nome/e-mail do usuário, mantém pedidos e financeiro sem dado pessoal, revoga sessões); exportação dos dados do titular em JSON; pedido do titular registrado.
- **Aceite:** teste prova que, após excluir, nenhum dado pessoal permanece e o financeiro continua coerente; retenção apaga só o antigo; consentimento não pode ser editado.

### A10 · Telas de entrada (frontend)
- **dep:** A8 · **pastas:** `frontend/src/modulos/entrada/`
- **Entrega:** Login, Cadastro, Confirmar e-mail, Esqueci a senha, Redefinir; layout de página de entrada com a marca; todos os quatro estados, validação, mensagens amigáveis.
- **Aceite:** testes de cada fluxo; acessível por teclado; sem token no navegador; responsivo a partir de 360 px.

### A11 · Casca do aplicativo (frontend)
- **dep:** A7, A10 · **pastas:** `frontend/src/modulos/casca/`, `frontend/src/components/` (somente itens novos), `frontend/src/App.tsx`
- **Entrega:** layout com menu (lateral no PC, inferior no celular), rotas protegidas, descoberta automática de `frontend/src/modulos/*/rotas.tsx` (`import.meta.glob`), `RecursoBloqueado` e `PlanUpgradeModal` ligados ao 402, página "Minha conta" e "Equipe" (usa `/api/team`), tema claro/escuro, cookie banner.
- **Aceite:** outro módulo aparece no menu só criando a pasta e o `rotas.tsx`; item sem permissão não aparece; testes de rota protegida.

---

## Fase B: Custo e produção

### B1 · Insumos
- **dep:** nenhuma · **mig:** `0005_insumos` · **pastas:** `backend/modulos/insumos/`
- **Entrega:** `ingredients` (nome, unidade base g/ml/un, tamanho e preço da embalagem em centavos, alérgenos, estoque mínimo), `ingredient_price_history` (gravado em toda mudança de preço); CRUD com paginação e busca; resposta traz `custo_por_unidade_base`.
- **Aceite:** conversão kg→g e L→ml correta; nome único por loja; não apaga insumo em uso (409); isolamento e papel testados.

### B2 · Motor de custo e preço (puro)
- **dep:** A2 (`money.js`) · **pastas:** `backend/dominio/precificacao/`
- **Entrega:** funções puras em **centavos inteiros**: `custoInsumo`, `custoReceita`, `precoSugerido`, `margemReal`, `markup`, `arredondarPreco`, conversão de unidades (g, kg, ml, L, un; **sem** misturar massa com volume: lança erro), perda por insumo, embalagem por unidade, rateio de indiretos. Fórmula de `arquitetura.md` seção 5.
- **Aceite:** o exemplo "Trufa de Maracujá" do doc de regras reproduzido **em centavos**; casos de borda (rendimento 0, perda 100%, quantidade fracionada); sem `parseFloat`; testes em lote com propriedades (custo nunca negativo, margem monotônica).

### B3 · Receitas e fichas técnicas
- **dep:** B1, B2 · **mig:** `0006_receitas` · **pastas:** `backend/modulos/receitas/`
- **Entrega:** `recipes` (rendimento em unidades e peso por unidade, tempo, valor da hora, indiretos %, markup %), `recipe_items` (insumo, quantidade, unidade, perda %), `recipe_options` (tamanho/massa/recheio/cobertura com custo próprio); `GET /api/receitas/:id` devolve a **ficha calculada** pelo motor B2; histórico de custo quando um insumo muda de preço (alerta de margem defasada).
- **Aceite:** gravação transacional; receita não usa insumo de outra loja; limite do plano Grátis (6 receitas) aplicado; cálculo bate com B2; duplicar receita.

### B4 · Insumos (frontend) · **dep:** A11, B1 · **pastas:** `frontend/src/modulos/insumos/`
- Lista com busca, cadastro/edição, alerta de preço alterado, estoque mínimo; mobile como cartões.

### B5 · Receitas e ficha técnica (frontend) · **dep:** A11, B3 · **pastas:** `frontend/src/modulos/receitas/`
- Editor de ficha com **preço e margem ao vivo** (chama o cálculo do servidor, com debounce), seleção de insumo com unidade, opções de bolo, aviso quando margem fica abaixo do mínimo.

### B6 · Produtos
- **dep:** B3 · **mig:** `0007_produtos` · **pastas:** `backend/modulos/produtos/`
- **Entrega:** `products` (acabado, ligado a uma receita, nome, preço em centavos, margem mínima, ativo, visibilidade por canal: loja/PDV/delivery); **trava de margem mínima**: não publica com preço abaixo; sugestão de preço quando o custo muda (a loja aprova, não é automático); `product_channel_links` (código por canal).
- **Aceite:** preço nunca vem do cliente na venda; produto de outra loja → 404; trava testada nos dois lados do limite.

### B7 · Clientes (quem compra)
- **dep:** nenhuma · **mig:** `0008_clientes` · **pastas:** `backend/modulos/clientes/`
- **Entrega:** `customers` (nome, telefone normalizado, e-mail opcional, endereços, observações, aniversário), busca, importação CSV, **separada de fornecedor**; exclusão = anonimização (LGPD).
- **Aceite:** telefone único por loja; CSV com limite de tamanho e linhas inválidas reportadas; isolamento.

### B8 · Encomendas e pedidos
- **dep:** B6, B7 · **mig:** `0009_pedidos` · **pastas:** `backend/modulos/pedidos/`
- **Entrega:** `orders` (canal, cliente, status, data/hora de entrega ou retirada, endereço, observações, sinal), `order_items` com **snapshot de preço e custo** no momento do pedido (preço recalculado no servidor), opções de bolo e foto de referência (upload validado); máquina de estados (recebido → sinal pago → em produção → pronto → entregue / cancelado) com transições válidas apenas; histórico de status; `payments` (sinal e saldo).
- **Aceite:** transição inválida → 409; total calculado só no servidor; alterar a receita depois não muda o pedido; cancelar devolve o estoque (via B10) uma única vez; concorrência testada.

### B9 · Agenda de produção
- **dep:** B8 · **mig:** `0010_agenda` · **pastas:** `backend/modulos/agenda/`
- **Entrega:** `delivery_slots` (capacidade diária em unidades/pedidos, antecedência mínima, dias fechados); verifica se o pedido cabe antes de aceitar; visão de "o que produzir hoje/amanhã" agregada por receita e lista de compras de insumos.
- **Aceite:** pedido acima da capacidade recusado (409) com mensagem; capacidade contada sob trava (sem corrida); lista de compras bate com as fichas.

### B10 · Estoque por movimentações
- **dep:** B1 · **mig:** `0011_estoque` · **pastas:** `backend/modulos/estoque/`
- **Entrega:** `stock_movements` (entrada, produção, venda, perda, ajuste, estorno; sempre positivo com tipo; livro-razão imutável); saldo = soma dos movimentos; baixa de insumos a partir da ficha com **conversão de unidade**; chave de idempotência por (origem, id) para nunca baixar duas vezes; bloqueia saldo negativo (configurável por loja); alerta de estoque mínimo.
- **Aceite:** repetir a baixa não duplica; estorno desfaz uma vez; unidade convertida corretamente; concorrência com 2 baixas simultâneas testada.

### B11 · Dashboard de lucro
- **dep:** B8, B10 · **pastas:** `backend/modulos/dashboard/`
- **Entrega:** faturamento, custo (CMV pelos snapshots), lucro, margem real, lucro por encomenda e por hora, produto destaque, custos fixos rateados, comparativo do mês; período validado; consultas com índice.
- **Aceite:** números batem com os pedidos de teste calculados à mão; pedido sem entrega não some; soma em centavos exatos.

### B12 · Frontend de encomendas, agenda, estoque e painel
- **dep:** B8, B9, B10, B11, A11 · **pastas:** `frontend/src/modulos/{pedidos,agenda,estoque,painel}/`
- Quadro de encomendas por status, nova encomenda em passos curtos (cliente → itens → entrega → sinal), calendário de produção, lista de compras, painel com explicação clicável de cada número ("de onde vem").

### B13 · Migração dos dados da La-Doces v1.1 (Camila)
- **dep:** B3, B7, B8 · **pastas:** `backend/scripts/importar-ladoces-v11.js`
- **Entrega:** importa o backup JSON/SQL da v1.1 para a loja da Camila (insumos, receitas, clientes, pedidos), convertendo reais em centavos e unidades; **modo simulação** que só relata; relatório de linhas ignoradas e motivo; idempotente (rodar duas vezes não duplica).
- **Aceite:** testado com um dump real **copiado** (nunca a produção); totais antes e depois conferem.

---

## Fase C: Loja física e online

### C1 · PDV e caixa · **dep:** B6, B10 · **mig:** `0012_pdv` · **pastas:** `backend/modulos/pdv/`
- `cash_registers` (abertura, sangria, suprimento, fechamento com diferença), `sales` e itens, formas de pagamento, baixa de estoque, desconto com limite por papel, cancelamento com motivo e estorno; `expenses` (despesas avulsas e fixas).
- **Aceite:** caixa fechado não vende; fechamento = soma dos movimentos; venda idempotente (chave do cliente); estorno único.

### C2 · PDV (frontend) · **dep:** C1, A11 · **pastas:** `frontend/src/modulos/pdv/`
- Tela de balcão rápida, grandes alvos de toque, busca por nome/código, atalhos de teclado, funciona com leitor de código, abertura/fechamento de caixa, recibo para imprimir.

### C3 · Etiquetas · **dep:** B6 · **pastas:** `frontend/src/modulos/etiquetas/`
- Etiqueta de produto (nome, preço, validade, lote quando existir) para impressão térmica e A4; pré-visualização; sem campo obrigatório faltando.

### C4 · Vitrine pública (backend) · **dep:** B6, B9 · **mig:** `0013_vitrine` · **pastas:** `backend/modulos/vitrine/`
- `storefront_settings` (slug, nome, logo, cores permitidas, horários, aviso de resultado "pode variar da foto", política de sinal), catálogo público por slug (só produtos publicados e dados não sensíveis), disponibilidade de datas pela agenda, criação de pedido público com validação e **preço recalculado no servidor**; limite de requisições; slug reservado/validado; cache curto.
- **Aceite:** nenhuma rota pública revela dados de cliente, custo, margem ou outras lojas; loja inativa ou sem o recurso `loja_online` → 404; pedido público respeita capacidade da agenda.

### C5 · Vitrine (frontend público) · **dep:** C4 · **pastas:** `frontend/src/modulos/vitrine/`
- Cardápio responsivo com a marca da loja, carrinho, escolha de tamanho/recheio, data de entrega, foto de referência, resumo antes de pagar (CDC: fornecedor identificado, preço, prazo, direito de arrependimento quando aplicável), página de acompanhamento do pedido, SEO básico e Open Graph.

### C6 · Pagamento do sinal e do pedido · **dep:** C4 · **mig:** `0014_pagamentos` · **pastas:** `backend/modulos/pagamentos/`
- Interface de provedor (`criarCobrancaPix`, `consultar`, `estornar`) com adaptador Mercado Pago e um **adaptador falso para testes**; webhook com **assinatura HMAC**, comparação em tempo constante, idempotência por id de evento e reconciliação por consulta; credenciais da loja **cifradas** em repouso; conexão OAuth da loja; erro após cobrança aprovada **nunca** deixa pedido órfão (fila de reconciliação com alerta).
- **Aceite:** webhook repetido não paga duas vezes; assinatura inválida → 401 sem efeito; valor pago diferente do pedido → pedido em "divergência"; teste do cenário "cobrança aprovada + falha ao gravar".

### C7 · Links, QR Code e compartilhamento · **dep:** C4 · **pastas:** `backend/modulos/vitrine/qr.js`, `frontend/src/modulos/vitrine/`
- Link da loja, QR Code para imprimir, mensagem pronta de WhatsApp; sem dado pessoal no link.

---

## Fase D: Delivery

### D1 · Pedido por WhatsApp · **dep:** C4 · **pastas:** `backend/modulos/whatsapp/`
- Resumo do pedido em texto e link `wa.me` pronto; confirmação e cobrança de sinal por mensagem; modelos de mensagem editáveis; **sem** API oficial no MVP (só link).

### D2 · Abstração de canais · **dep:** C6 · **mig:** `0015_canais` · **pastas:** `backend/modulos/canais/`
- `channel_connections` (credenciais cifradas), `channel_events` (fila idempotente), `product_channel_links`; interface de conector (`receberPedidos`, `confirmar`, `cancelar`, `sincronizarCardapio`, `sincronizarDisponibilidade`); pedido de canal externo entra como pedido normal (B8) com baixa de estoque e snapshot; **conector falso** para testes.
- **Aceite:** evento repetido não duplica pedido; produto sem vínculo de código vai para fila de pendências (não perde o pedido); credencial nunca em log.

### D3 · Conector de hub iFood/99Food · **dep:** D2 · **pastas:** `backend/modulos/canais/conectores/`
- Adaptador para o hub escolhido (a decidir após confirmação de condições com os hubs), recebimento de pedidos por polling/webhook, confirmação, status, sincronização de cardápio e pausa por falta de estoque. **Não implementar antes de ter acesso e documentação oficiais.**

### D4 · Frontend de canais e pendências · **dep:** D2, A11 · **pastas:** `frontend/src/modulos/canais/`
- Conectar canal, ver pedidos externos, resolver vínculos de produtos pendentes, pausar canal.

---

## Fase E: Conformidade de alimento (base em `pesquisa/dindin-anvisa.md`)

- **E1 · Lotes de produção** · dep: B10 · mig `0016_lotes` · pasta `backend/modulos/lotes/`: ordem de produção, lote automático, data de fabricação, validade calculada por receita, quantidade por lote, PEPS (primeiro que vence, primeiro que sai), baixa por lote.
- **E2 · Alérgenos e texto de rótulo** · dep: B1, B3 · pasta `backend/modulos/rotulos/`: alérgenos herdados dos insumos, "Contém / Pode conter", ingredientes em ordem decrescente de quantidade.
- **E3 · Etiqueta de rótulo** · dep: E1, E2 · pasta `frontend/src/modulos/etiquetas/rotulo/`: campos obrigatórios, **bloqueia impressão se faltar campo**, aviso "confirme com a vigilância sanitária".
- **E4 · Controle de temperatura** · dep: nenhuma · mig `0017_temperatura` · pasta `backend/modulos/temperatura/`: leituras de freezer e caixa térmica, faixa configurável, alerta fora da faixa.
- **E5 · Rastreabilidade e recolhimento** · dep: E1 · pasta `backend/modulos/rastreio/`: do insumo ao lote e ao pedido de cada cliente; consulta "quem recebeu o lote X".
- **E6 · Registros exportáveis** · dep: E1, E4 · pasta `backend/modulos/registros/`: produção, limpeza e temperatura por período em PDF/CSV para fiscalização, com responsável identificado.
- **Aceite geral:** nenhuma afirmação de conformidade legal na interface; textos marcados como apoio, não como garantia.

---

## Fase F: Cobrança e lançamento

- **F1 · Limites e upgrade** · dep: A7 · aplica os limites de verdade em cada módulo (receitas, usuários, canais), tela de planos e de upgrade, bloqueio com explicação.
- **F2 · Cobrança da assinatura** · dep: C6, A7 · mig `0018_cobranca` · pasta `backend/modulos/cobranca/`: assinatura recorrente no Mercado Pago, **chave de idempotência estável por cobrança** (não por timestamp, defeito conhecido do GiraBazar), webhook com HMAC, ciclo de vida (trial, ativa, inadimplente com carência, cancelada), downgrade seguro, nota/recibo por e-mail.
- **F3 · Painel do superadmin (frontend)** · dep: A6, F2 · pasta `frontend/src/modulos/plataforma/`: lojas, planos, assinaturas, pausar loja, métricas só agregadas, trilha de auditoria.
- **F4 · E-mails de ciclo de vida** · dep: A8, F2: boas-vindas, trial acabando, pagamento recusado, recibo.
- **F5 · Textos legais** · dep: A9: Termos de Uso, Política de Privacidade, DPA, política de cookies e de cobrança, escritos em português claro e **revisados por advogado antes de publicar**.

---

## Fase G: Pré-lançamento

- **G1 · 2FA e proteção do painel do superadmin:** 2FA por e-mail e por app, restrição por IP ou Cloudflare Access, sessão curta.
- **G2 · Cabeçalhos e CSRF:** CSP e demais cabeçalhos no nginx, verificação de `Origin`, `Secure` e `SameSite` revisados, CORS fechado.
- **G3 · Auditoria de segurança independente:** varredura OWASP Top 10 de todo o código (injeção, autorização quebrada, exposição de dados, SSRF em webhooks/upload, dependências com `npm audit`), relatório com prova e correção.
- **G4 · Backup e resiliência:** backup diário cifrado com **cópia externa**, teste de restauração mensal automatizado, alerta quando falhar ou vier vazio, `health` com checagem do banco.
- **G5 · Infra e deploy:** VM no Google Cloud, compose de produção, Cloudflare Tunnel, CI/CD com build e testes, deploy com rollback, segredos fora do repositório, observabilidade (logs e alertas).
- **G6 · Marca e PWA:** nome e logotipo definitivos, ícones, favicon, manifesto, tela offline, instalação no celular.
- **G7 · Testes ponta a ponta (Playwright):** cadastro → primeiro produto → encomenda → pagamento → baixa de estoque, em celular e PC.
- **G8 · Desempenho e acessibilidade:** Lighthouse acima de 90, WCAG AA, índices do banco revisados, limite de memória no servidor.
- **G9 · Piloto:** 3 a 5 confeiteiras reais (Camila inclusa), coleta de feedback, ajuste de planos e preços antes de cobrar.

---

## Fase P0: Dados atuais da Camila (em paralelo, feito pelo Claude principal)

- **P0.1** Backup externo com alerta da v1.1 na tv box (destino a decidir com o Anderson).
- **P0.2** Dump verificado e guardado fora da box antes de qualquer migração.
- **P0.3** Migração para o sistema novo via B13, em simulação primeiro e só depois de verificada.

---

## Riscos e travas de decisão

| Item | Trava |
|---|---|
| D3 (iFood/99Food) | Só implementar com documentação e acesso oficiais; MVP não depende disso |
| C6/F2 (dinheiro) | Revisão integral linha a linha; adaptador falso nos testes; nunca testar com cartão real |
| E (alimento) | Sem prometer conformidade legal; validar com a vigilância sanitária local |
| F5 (legal) | Advogado revisa antes de publicar |
| G5 (deploy) | Só após G3 sem achados críticos |
| Preços dos planos | Só definir depois do piloto (G9) |
