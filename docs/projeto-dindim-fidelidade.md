# Projeto La-Doces — Dindim, Sorvetes & Cartão Fidelidade (Uso Individual)

> **Data:** 30/11/2026 | **Modo:** Uso individual (single-tenant por enquanto) | **Operação:** 100% Delivery  
> **Escopo fechado:** Foco em **dindim (geladinho gourmet) e sorvetes**, **sem** integração com iFood/99Food, com **Cartão Fidelidade Digital + QR Code Fixo + Código Único de 4 Dígitos** como prioridade #1 para captura de leads e preparação da futura loja virtual.  
> **Identidade Visual Oficial:** **La Truffa Doces** (*"Uma identidade feita para adoçar momentos."*) — paleta `#7A0019` (vinho), `#FFE7D6` (creme), `#FF8A76` (coral), `#F4A300` (dourado), `#5A2E1F` (chocolate), tipografia `Georgia` + `Montserrat`. Detalhes em [docs/identidade-visual/README.md](./identidade-visual/README.md).

---

## Visão Geral da Arquitetura

```mermaid
flowchart LR
  CLI["Cliente (Celular)"] -->|1. Lê QR Code fixo da embalagem| PUB["Página Pública /fidelidade"]
  PUB -->|2. 1º acesso: Nome + WhatsApp + Código 4 dígitos| API["Backend Express 5"]
  VEND["Vendedora (Esposa)"] -->|Gera código 4 dígitos / Vê Leads / Valida Prêmio| PAINEL["Painel Admin"]
  PAINEL --> API
  API --> PG["PostgreSQL 15"]
  API -->|Etapa 3| AI["Gemini 2.5 Flash-Lite + Web Search"]
  API -->|Etapa 3 opcional| PLG["Pluggy (Meu Pluggy / Sandbox)"]
```

---

## Etapa 1 (Prioridade Imediata): Cartão Fidelidade Digital + QR Code Fixo + Código de 4 Dígitos

> **Objetivo:** Ficar pronto **agora** para a vendedora já imprimir o QR Code fixo nas embalagens/adesivos, gerar códigos de 4 dígitos na hora da venda e começar a capturar leads (WhatsApp) desde o primeiro dindim vendido.

### 1.1 Como funciona na prática
1. **QR Code Fixo Único:**
   - O sistema gera **1 único QR Code** apontando para a URL pública da promoção (ex.: `https://seudominio.com/fidelidade`).
   - Esse QR Code nunca muda: você baixa em PNG/SVG no painel e manda imprimir nos adesivos/embalagens de dindim e sorvete.
2. **Na hora da venda (Vendedora / Esposa):**
   - No celular, ela abre o painel e toca em **"Gerar Código"** (pode gerar 1 na hora ou um lote de 10/20 códigos para o dia).
   - O sistema gera um código curto de **4 caracteres alfanuméricos** usando alfabeto legível sem ambiguidade (`23456789ABCDEFGHJKMNPQRSTUVWXYZ` — sem `0, O, 1, I, L`, 31 caracteres = **923.521 combinações**).
   - Ela escreve o código de 4 dígitos (ex.: `K7M9`) na embalagem do dindim/sorvete.
3. **Na casa do cliente (1º acesso e próximos):**
   - O cliente escaneia o QR Code fixo da embalagem.
   - **No 1º acesso no aparelho:** a tela pede **Nome** e **WhatsApp (DDD + número)** para participar da promoção e salva a sessão localmente no navegador.
   - Ele digita o **código de 4 dígitos** da embalagem e toca em **"Pontuar"**.
   - O sistema valida o código, marca como usado, credita **+1 selo** no cartão digital do cliente e mostra o progresso (ex.: `3 / 10 selos — faltam 7 para ganhar 1 dindim grátis!`).
4. **Acesso aos Leads e Resgate (Vendedora):**
   - A vendedora vê a lista completa de **leads capturados** (Nome, WhatsApp com botão direto para abrir conversa, total de selos, total de compras, data da última pontuação) — base pronta para divulgar sabores e lançar a futura loja virtual.
   - Quando o cliente completa o cartão (ex.: 10/10), o sistema gera um **cupom de resgate** para ele informar no próximo pedido de delivery, e a vendedora dá baixa no painel.

### 1.2 Segurança Anti-Fraude (obrigatória para código de 4 dígitos)
* **Uso único atômico:** `UPDATE fidelidade_codigos SET usado_em = NOW(), usado_por_cliente_id = $1 WHERE codigo = $2 AND usado_em IS NULL AND expira_em > NOW() RETURNING *`. Nunca pode ser usado duas vezes.
* **Expiração:** códigos não usados expiram em **15 dias** (configurável).
* **Rate limit rigoroso:** máximo **5 tentativas erradas a cada 15 minutos** por IP e por WhatsApp (impede chute/força bruta de 4 dígitos).
* **Normalização de WhatsApp:** padronizado para `55 + DDD + 9 dígitos` (evita duplicidade de cadastro do mesmo cliente).

### 1.3 Modelo de Dados da Etapa 1 (Migração `0013_fidelidade.sql`)
* **`fidelidade_config`**: `id`, `nome_promocao`, `selos_necessarios` (ex.: `10`), `descricao_premio` (ex.: `"1 Dindim Gourmet Grátis"`), `validade_codigo_dias` (`15`), `ativo`, `updated_at`.
* **`fidelidade_clientes` (Leads)**: `id`, `nome`, `whatsapp` (`UNIQUE`), `selos_atuais`, `total_selos_historico`, `total_resgates`, `ultima_pontuacao_em`, `created_at`.
* **`fidelidade_codigos`**: `id`, `codigo` (`UNIQUE`, 4 chars), `gerado_em`, `expira_em`, `usado_em`, `usado_por_cliente_id` (`FK fidelidade_clientes`), `observacao` (opcional: ex. sabor/pedido).
* **`fidelidade_movimentos`**: `id`, `cliente_id`, `tipo` (`'ganho' | 'resgate' | 'ajuste'`), `quantidade`, `codigo_id`, `created_at`.

### 1.4 Telas da Etapa 1
1. **`/fidelidade` (Pública — Mobile-first):**
   - Cadastro rápido no 1º acesso (Nome + WhatsApp) → campo grande para digitar o código de 4 dígitos → cartão visual com os selos preenchidos + botão para falar no WhatsApp.
2. **`/painel/fidelidade` (Vendedora):**
   - Botão **"Gerar Código (4 dígitos)"** + opção de gerar lote rápido.
   - **Gerador e Impressor de Etiquetas/Adesivos com Identidade Visual La Truffa Doces:**
     - Arte pronta na paleta oficial (`#7A0019` vinho, `#FFE7D6` creme, `#F4A300` dourado, `Georgia` + `Montserrat`) com **logo da La Truffa Doces**, **QR Code fixo** em alto contraste, chamada curta (*"Escaneie, digite o código e junte selos!"*) e **4 caixinhas `[ _ ] [ _ ] [ _ ] [ _ ]`** para a vendedora escrever à caneta o código único na embalagem.
     - Impressão direta pelo navegador (`@media print`) em **Folha A4 (grade com 12 ou 24 etiquetas)** ou **Etiqueta individual/térmica**, além de download em **PNG**.
   - **Lista de Leads** (busca, filtro por quem está perto de completar o cartão, botão direto de WhatsApp, botão de dar baixa no prêmio).

---

## Etapa 2: Operação de Dindim e Sorvetes (Produção, Freezer e Pedidos)

> **Base já iniciada:** na branch `feat/dindim-sorvetes-base` já foi criada a migração `0012_gelados_base.sql` com categorias, `eh_base`/`sub_recipe_id`, `production_orders`, `production_lots` e `'produto_lote'` em `stock_movements`.

1. **Insumos e Calda-Base (Sub-receitas):**
   - Cadastrar insumos compartilhados (leite, leite condensado, creme de leite, liga neutra, saquinhos, potes, palitos, etiquetas).
   - Criar receita-base (`eh_base = true`) e derivar os sabores usando `sub_recipe_id`, recalculando custo de todos os sabores automaticamente quando o insumo mudar.
2. **Produção em Lote (Make-to-Stock) + Freezer (PEPS):**
   - Tela de **Ordem de Produção**: ao produzir um lote (ex.: 50 dindins de Maracujá ou 10 L de Sorvete), o sistema baixa os **insumos** da despensa e dá entrada no **lote pronto do freezer** com data de fabricação e validade.
   - Registro de **perdas** (dindin estourado, derretimento, vencido).
3. **Pedidos 100% Delivery:**
   - Venda rápida (sem burocracia), seleção de sabores com baixa automática do lote mais antigo no freezer (**PEPS**), taxa de entrega separada, formas de pagamento (Pix, dinheiro/troco, cartão, fiado) e envio do resumo pelo WhatsApp.
   - **Sorvete de massa:** suporte futuro na venda por peso fracionado (`g`/`kg`) além de unidade (`un`).

---

## Etapa 3: Financeiro + Assistente de IA + Pluggy (Opcional)

1. **Financeiro:**
   - Fluxo de caixa diário/mensal, despesas categorizadas (energia do freezer, embalagens, gás, entregas) e lucro real por sabor.
2. **Assistente de IA (`Gemini 2.5 Flash-Lite` Paid Tier 1):**
   - Custo estimado de **~US$ 0,31 por 1.000 interações** + **5.000 buscas/mês grátis** no Google Search Grounding (sem usar dados para treino).
   - Funções: responder dúvidas financeiras ("qual sabor deu mais lucro este mês?"), sugerir ajustes de receita/preço e pesquisar preços médios de insumos na web com cache no PostgreSQL.
3. **Pluggy (Uso Pessoal / Sandbox):**
   - Conectar apenas sua conta pessoal (**Meu Pluggy** grátis ou **Sandbox**) para conciliar entradas de Pix e saídas de insumos, mantendo tokens cifrados com `AES-256-GCM + scrypt`.

---

## Etapa 4: Saída da TV Box + Futura Loja Virtual

1. **Saída da TV Box:**
   - Resgatar um dump verificado do banco atual da Camila na TV box.
   - Rodar o sistema novo em ambiente estável (VPS/VM fora da TV box) com `scripts/backup-db.sh` diário e cópia externa.
2. **Futura Loja Virtual:**
   - Usar a **base de leads (WhatsApp)** capturada na Etapa 1 para divulgar o cardápio online próprio (`/loja`) com estoque em tempo real do freezer, sem depender de taxas de iFood/99Food.

---

## Checklist de Aprovação (para iniciar a Etapa 1)
Antes de eu gerar o código da **Etapa 1**, confirme apenas:
1. **Quantos selos** o cliente precisa juntar para ganhar o prêmio? *(sugestão: `10`)*
2. **Qual será o prêmio** exibido no cartão? *(sugestão: `"1 Dindim Gourmet Grátis"`)*
3. **Validade do código de 4 dígitos** após gerado? *(sugestão: `15 dias`)*
