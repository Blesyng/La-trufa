# La-Doces SaaS: arquitetura e escopo do MVP

Versão 1 (20/11/2026). Base: as cinco pesquisas em `docs/pesquisa/`. **Pendente de aprovação do Anderson antes de qualquer código.**

## 1. Produto em uma frase

Sistema para confeiteiras, que fazem bolos, doces e dindins, controlarem **custo, produção e vendas** e venderem em **loja física (PDV), loja online própria e delivery (iFood e 99Food)**, com o estoque e o preço sempre coerentes entre os canais.

**Espaço de mercado:** nenhum concorrente brasileiro confirmado junta ficha técnica, preço, produção por encomenda, vitrine com pagamento e baixa automática de insumo. Apps de precificação cobram de R$ 9,90 a R$ 24,90 por mês, ERPs começam em R$ 339 por mês e a Nuvemshop (vitrine) fica na faixa de R$ 164 por mês (valores a confirmar em fonte oficial).

## 2. Princípios

1. **Dono primeiro, loja depois.** O confeiteiro usa o sistema para gerir custo e produção mesmo sem vender online. A loja é um recurso por cima.
2. **Um catálogo, vários canais.** Um produto, uma ficha técnica, um estoque. PDV, vitrine, iFood e 99Food são canais que leem o mesmo cadastro.
3. **Dinheiro sempre em centavos inteiros** (inteiro no banco), nunca em ponto flutuante. Arredondamento definido numa função única.
4. **Isolamento entre lojas por construção**: toda tabela de negócio tem `organization_id` e toda consulta passa por um helper de escopo, com teste de isolamento entre duas organizações.
5. **Integrações são módulos que se plugam.** O sistema funciona inteiro sem iFood e 99Food.
6. **Migrações versionadas.** Nada de `CREATE/ALTER` a cada boot.

## 3. Stack e base de código

Mesma stack do GiraBazar, para reaproveitar código e o seu conhecimento: Express 5 + PostgreSQL no backend, React 19 + TypeScript + Vite + Tailwind v4 no frontend, Vitest e `node:test`, Docker Compose, GitHub Actions.

Reuso (detalhes em `pesquisa/reuso-girabazar.md`): copiar quase igual utilitários, auth, limitadores, motor de planos, 2FA, e-mail, LGPD, design system do front, Dockerfiles e CI. Adaptar vitrine, caixa/PDV, dashboard, etiquetas, cobrança de assinatura. Não levar consignação, marketplace de moedas, fiscal, Melhor Envio, saque/KYC, afiliados.

**Não herdar:** a tabela `clients` do GiraBazar (é consignante), `products` com semântica de brechó, `schema.js` de boot, idempotência por timestamp em `billing.js`, exclusão de conta que só desativa, `emergency-reset` com código mestre.

## 4. Modelo de dados (MVP)

Todas as tabelas de negócio têm `organization_id`. Dinheiro em centavos inteiros.

| Grupo | Tabelas |
|---|---|
| Conta | `organizations`, `users` (papéis: owner, manager, staff; superadmin só em tabela separada da plataforma), `token_blacklist`, `activity_logs`, `access_logs` (Marco Civil), `user_consents`, `legal_documents` |
| Planos | `plans`, `subscriptions`, `subscription_charges` (chave de idempotência estável por cobrança) |
| Insumos | `ingredients` (unidade base, preço da embalagem, tamanho, alérgenos), `ingredient_price_history`, `ingredient_lots` (validade, quantidade) |
| Receita | `recipes` (rendimento em unidades e peso por unidade, tempo, perdas), `recipe_items`, `recipe_options` (tamanho, massa, recheio e cobertura com custo próprio) |
| Produto | `products` (acabado, vinculado a receita, preço, margem mínima, canal publicado), `product_channel_links` (código por canal: loja, PDV, iFood, 99Food) |
| Produção | `production_orders`, `production_lots` (data de fabricação, validade, quantidade), `stock_movements` (livro-razão de estoque: entrada, produção, venda, perda, ajuste), `waste_logs`, `temperature_logs` |
| Vendas | `customers` (quem compra, separado de fornecedor), `orders` (canal, status, sinal, entrega), `order_items` (snapshot de preço e custo), `payments`, `cash_registers`, `expenses` |
| Loja | `storefront_settings`, `delivery_slots` (capacidade diária de produção), `reviews` |
| Integração | `channel_connections` (credenciais cifradas por canal), `channel_events` (fila idempotente de eventos recebidos) |

**Estoque de insumo e de produto acabado só mudam por `stock_movements`.** Isso resolve três bugs do sistema atual: baixa sem conversão de unidade, baixa repetida e sem reversão.

## 5. Regras de negócio herdadas (conferidas no código do La-Doces atual)

```
base(valor, u) = valor × 1000 se u ∈ {kg, L}; valor se u ∈ {g, ml, un}
custoInsumo    = (precoEmbalagem / tamanhoEmbalagemBase) × usadoBase × (1 + perda)
I              = soma dos custoInsumo
MO             = (horas + minutos/60) × valorHora
P              = I + MO
CTP            = P × (1 + indiretos%)
CU             = CTP / rendimento
PV             = CU × (1 + markup%)       // markup sobre o custo
margemReal     = (PV − CU) / PV           // mostrar também
```

Mudanças em relação ao atual: **perda por insumo** (hoje inexiste), **embalagem como item de custo por unidade**, **rótulo de indiretos dinâmico** (hoje fixo em 10%), **preço arredondado a centavo e a "preço redondo" opcional**, **trava de margem mínima** na publicação. Pedido guarda `preço` e `custo` no momento da venda (comportamento correto do atual, mantido).

## 6. Módulos e fases

**Fase A: Fundação (sem produto ainda).** Repo base, migrações, auth, multi-tenant com testes de isolamento, planos, e-mail, LGPD, deploy local e CI.
**Fase B: Custo e produção (o que o dono usa todo dia).** Insumos, fichas técnicas, preço, margem, pedidos de encomenda com sinal, agenda de produção, estoque por movimento, dashboard de lucro por encomenda.
**Fase C: Loja física e loja online.** PDV com caixa, etiqueta de lote e validade, vitrine com link e QR Code, encomenda com Pix, pagamento de sinal.
**Fase D: Delivery.** Primeiro pedido por WhatsApp e Pix (esforço baixo), depois hub homologado com API aberta para iFood e 99Food (esforço médio), integração direta só se o volume justificar.
**Fase E: Conformidade de alimento.** Lote, rastreabilidade, alérgenos, controle de temperatura e registros para fiscalização (requisitos em `pesquisa/dindin-anvisa.md`).
**Fase F: Cobrança da assinatura e lançamento.** Mercado Pago (ou Asaas), trial, planos, painel superadmin, textos legais revisados por advogado.

Diferencial que guia a ordem: **ficha técnica que alimenta o preço da vitrine** (custo muda, preço sugerido muda, dono aprova) e **baixa automática de insumo ao confirmar pedido**.

## 7. Planos (proposta inicial, a validar com confeiteiras reais)

| Plano | Limites | Preço sugerido |
|---|---|---|
| Grátis | até 6 receitas, sem loja online | R$ 0 |
| Essencial | receitas ilimitadas, pedidos, estoque, dashboard | a definir (faixa de R$ 19 a R$ 39) |
| Loja | + vitrine própria, Pix/cartão, QR Code, PDV | a definir (faixa de R$ 49 a R$ 89) |
| Pro | + iFood/99Food via hub, lote e rastreabilidade, multiusuário | a definir |

Faixas baseadas nos concorrentes pesquisados, ainda sem validação com clientes.

## 8. Segurança e conformidade (requisitos obrigatórios)

1. Segredos obrigatórios no boot: o servidor não sobe sem `TOKEN_SECRET`, `DB_PASSWORD` e afins; sem senha padrão.
2. Papel verificado em toda rota de usuário; `role` nunca vem do corpo da requisição; superadmin fora da tabela de lojas.
3. Limite de tentativas de login por IP e por conta; mensagem única de erro.
4. CORS restrito; erros do banco nunca vão para o cliente.
5. Front sem `innerHTML` com dado do usuário (React escapa por padrão); CSP no nginx.
6. IP real nos logs (corrigir o `x-forwarded-for` inteiro), retenção de 6 meses, exclusão real de conta com anonimização (hoje inexistente no GiraBazar).
7. Credenciais de canais (iFood, 99Food, gateway) cifradas em repouso.
8. Backup diário com cópia externa, teste de restauração mensal e alerta quando o backup falhar ou vier vazio.

## 9. Decisões em aberto (precisam do Anderson)

1. **Nome e marca** do produto (La-Doces serve ou prefere outro nome para vender?).
2. **Hospedagem:** nova VM no Google Cloud (recomendado; a tv box não serve para clientes pagantes) ou dividir a do GiraBazar.
3. **Gateway:** Mercado Pago para a assinatura (já no GiraBazar), e para a vitrine Mercado Pago ou Asaas.
4. **Hub de delivery:** escolher depois de confirmar condições com os hubs; a pesquisa não achou custos oficiais de integração.
5. **Primeiras clientes:** quem testa além da Camila (3 a 5 confeiteiras) antes de cobrar.

## 10. Riscos

- Aprovação de iFood, 99Food e hubs fora do nosso controle; o MVP não depende deles.
- Regras sanitárias de dindin com lacunas (validade, transporte, enquadramento): validar com a vigilância sanitária local antes de prometer conformidade.
- Foco dividido com o GiraBazar, que ainda tem pendências graves.
- Preços de concorrentes vieram de trechos de busca; conferir nas páginas oficiais.
