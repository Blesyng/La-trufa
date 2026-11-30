# Plano Técnico e de Viabilidade: La-Doces (`ladoces-saas`) — Dindim, Sorvetes, IA, Pluggy e Delivery

> **Data:** 30/11/2026 | **Branch:** `feat/dindim-sorvetes-base`

---

## 1. Tabela de Viabilidade (2026)

| Frente | O que é grátis / viável já | O que tem custo ou burocracia | Recomendação |
| :--- | :--- | :--- | :--- |
| **IA + Pesquisa Web** | **Gemini 2.5 Flash-Lite Paid Tier 1** inclui **5.000 buscas/mês grátis** no Google Search Grounding; Groq Free (30 RPM / 1k–2k RPD) para testes sem busca web. | **Free Tier do Gemini e `:free` do OpenRouter podem usar dados para treino** (inviável para dados financeiros/LGPD). No Paid Tier 1, `2.5 Flash-Lite` custa **~US$ 0,31 / 1.000 interações** e buscas excedentes **+US$ 14 / 1.000** (ou **+US$ 1 / 1.000** via OpenRouter Parallel Turbo). | Usar **Gemini `2.5 Flash-Lite` (Paid Tier 1)** + cache global de preços de insumos por `produto:UF` no PostgreSQL (TTL 48–72h) + confirmação em 2 fases para mutações. |
| **Pluggy (Open Finance)** | **Sandbox** grátis sem prazo (até 100 `items` simulados) e **Meu Pluggy** grátis para contas pessoais próprias (proibido revender/terceiros). | **Produção Dados (Data API):** a partir de **R$ 2.500/mês** (trial 15 dias grátis, até ~500 conexões). **Produção Pagamentos (ITP):** a partir de **R$ 500/mês** + centavos/Pix. | Desenvolver e validar no **Sandbox** (e/ou **Meu Pluggy** só para uso próprio interno) com cifragem `AES-256-GCM + scrypt`, webhook HMAC e conciliação `POSTED`. Só contratar Data API quando houver base pagante que cubra R$ 2.500/mês. |
| **iFood** | **R$ 0 de licença** e **sem volume mínimo** de pedidos. Sandbox liberado na hora. Suporta webhook, polling (30s) e preço por canal (`contextModifiers`). | Exige **CNPJ com CNAE de TI** para o app comercial e **homologação obrigatória** (~1 semana) com UI funcional ponta a ponta (não aceita cURL isolado). | Integrar **direto pela API oficial** quando o CNPJ de TI estiver pronto, estruturando o adaptador já no padrão Open Delivery. |
| **99Food** | Padrão **Open Delivery** (`open-platform`), suporta webhooks, polling e `serviceType` (`DELIVERY`, `TAKEOUT`, `INDOOR`). | Acesso para novos integradores é **restrito/burocrático** (validação comercial + liberação manual com suporte `api-suporte@99app.com`). | Se a liberação travar, usar **hub intermediário** (ex.: **HubDelivery** a partir de **R$ 49/mês** por loja até 600 pedidos, ou **Cardápio Web** ~R$ 200–300/mês) ou fluxo semi-automático no MVP. |

---

## 2. Arquitetura Recomendada

```mermaid
flowchart LR
  UI["React 19 + Vite (PWA)"] -->|HTTPS /api| API["Express 5 (ladoces-saas)"]
  API -->|SQL + Transações| PG["PostgreSQL 15"]
  API -->|Backup diário| BKP["pg_dump .sql.gz (externo)"]

  API -->|Function Calling + Cota| AI["Gemini 2.5 Flash-Lite (Paid Tier 1)"]
  AI -->|Search Grounding c/ Cache PG| WEB["Google Search"]

  API -->|OAuth / Connect Token| PLG["Pluggy Open Finance"]
  PLG -->|Webhook HMAC-SHA256| API

  API -->|Catalog + Orders| IFOOD["iFood API Oficial"]
  API -->|Open Delivery / Hub| HUB["99Food / HubDelivery"]
```

---

## 3. Detalhamento Técnico das Frentes

### 3.1 Assistente de IA + Pesquisa Web (`Gemini 2.5 Flash-Lite`)
- **Isolamento multi-tenant:** `organization_id` e `user_id` nunca vão no schema da tool; são injetados pelo middleware JWT do Express 5.
- **Two-Phase Commit para mutações:** o LLM nunca altera `recipes`/`recipe_items` diretamente. A tool `propose_recipe_change` grava um rascunho em `ai_pending_actions` (TTL 10 min) com o impacto calculado no servidor (custo antigo vs. novo, margem), e só um `POST /api/ai/actions/:actionId/confirm` do usuário aplica a transação.
- **Tools iniciais:**
  - `read_only`: `get_financial_summary`, `get_ingredient_alerts`, `get_recipe_details`, `search_ingredient_prices_web` (consulta `ingredient_price_cache` por `produto:UF` antes de chamar Search Grounding sem dados da loja).
  - `requires_confirmation`: `propose_recipe_change`.
- **Controle de custo:** rate limit em memória por minuto + cota mensal atômica no PostgreSQL (`store_ai_quotas`).

### 3.2 Integração Bancária (`Pluggy Open Finance`)
- **Segurança:** `clientId`, `clientSecret` e `whsec_...` ficam apenas no `.env`. Tokens/segredos por loja (se houver) são cifrados com `AES-256-GCM + scrypt` + `AAD = organization_id`.
- **Webhook Express 5:** rota registrada com `express.raw({ type: 'application/json' })` **antes** do `express.json()` global, validando `X-Pluggy-Signature` (`t`, `v1` HMAC-SHA256) com janela de 5 min e `crypto.timingSafeEqual`.
- **Idempotência:** deduplicação de entrega (`pluggy_webhook_events.event_id`) + `UNIQUE (organization_id, pluggy_transaction_id)` em `bank_transactions`.
- **Conciliação:** exibir `PENDING` apenas como previsão de caixa; **só conciliar definitivamente quando `status === 'POSTED'`** (Pix por txid ou valor + CPF/CNPJ ±24h; cartão por lote líquido da adquirente; despesas por CNPJ do fornecedor/plano de contas).

### 3.3 Delivery (`iFood` + `99Food`)
- **iFood:** API oficial gratuita (Catalog API v2.0 + Orders v1.0) com preço por canal via `contextModifiers`.
- **99Food:** tentar liberação no `open-platform.99app.com`; se travar, conectar via **HubDelivery** (R$ 49/mês até 600 pedidos) recebendo pedidos padronizados via webhook único.
- **Preço por canal:** a tabela de *markup* por canal (balcão, vitrine, atacado, iFood, 99Food) fica no `ladoces-saas` antes de publicar nos marketplaces.

---

## 4. Plano em Fases (Executável e Verificável)

### Fase 1 — Fundação Segura & Base de Dindim/Sorvetes (em andamento nesta branch)
- **Concluído localmente:**
  - `backend/index.js`: `migrar(pool)` automático no boot, `pool.on('error')`, `/api/health` testando `SELECT 1`.
  - `docker-compose.yml` + cookies: `TRUST_PROXY=1` e `COOKIE_SECURE` configurável.
  - `scripts/backup-db.sh`: dump `pg_dump` seguro validando arquivo > 0 bytes antes de rotacionar.
  - `backend/db/migrations/0012_gelados_base.sql`: categorias em `recipes`/`products`, `validade_dias`, `unidade_rendimento` (`un`/`g`/`ml`), `eh_base` + `sub_recipe_id` em `recipe_items`, `production_orders`, `production_lots` e `stock_movements.item_tipo` aceitando `'produto_lote'`.
- **Próximo passo da Fase 1:** resgatar dump da TV box, validar `0012_gelados_base.sql` nos testes do backend e implementar endpoints/UI de **ordens de produção e estoque por lote no freezer (PEPS)**.

### Fase 2 — Operação Gelados + IA Assistente
- Venda fracionada por peso (`order_items.quantidade_milesimos` para sorvete de massa), kits/combos sortidos, preços por canal/atacado e registro de perdas/temperatura (ANVISA).
- Módulo `ai` com Gemini `2.5 Flash-Lite`, cache de preços de insumos e confirmação em 2 fases.

### Fase 3 — Conciliação Bancária (Pluggy) + Delivery (iFood / 99Food)
- Conector Pluggy (Sandbox → Meu Pluggy/Produção) com conciliação automática `POSTED`.
- Adaptador Open Delivery para iFood oficial + HubDelivery/99Food com baixa automática de lote no freezer.

---

## 5. Decisões que dependem do Anderson
1. **Resgate da TV box:** autorizar o comando SSH/dump para tirar os dados atuais da Camila da TV box antes de qualquer mudança lá.
2. **CNPJ para iFood:** você já possui CNPJ com CNAE de tecnologia para cadastrar o app comercial no portal do iFood?
3. **Pluggy no início:** para começar sem pagar R$ 2.500/mês, quer validar primeiro no **Sandbox + Meu Pluggy** (uso próprio) antes de abrir para clientes pagantes?
