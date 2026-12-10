# Especificação v1.2 — La Truffa Doces: gestão da confeitaria + fidelidade + "a 99 compensa?"

> 30/11/2026 — definida com o Anderson (perguntas e respostas nesta data). Substitui o foco em "loja pública" do plano anterior: **a loja/site NÃO é prioridade agora.**
> Fonte da verdade do visual: `docs/identidade-visual/referencias/*.jpg`. Regras do sistema antigo: `git show legado-v1.1-final:web/la-doces-app.html`.

## 1. Visão (palavras do Anderson)

"Um sistema voltado para a confeitaria: calcular ingredientes, custo gasto, hora de trabalho, quanto cobrar, quanto ganha em cada item; um sistema de fidelidade — a Camila clica num botão e o sistema gera um código único alfanumérico, ela escreve no dindim ou no cartão fidelidade, que tem um QR Code que leva ao link de fidelidade; na primeira vez o cliente digita nome e telefone e a Camila vê o lead e o contato do WhatsApp; ela pode ajustar, controlar e conferir quando alguém comprou ou validou um código, e checar o que o cliente mais gosta. A ideia por ora não é a loja, mas um sistema onde ela organiza o negócio, as vendas pela 99 — ela quer saber se compensa trabalhar com isso. A identidade visual deve ser similar, se não idêntica, às imagens."

## 2. Decisões fechadas (30/11/2026)

| Tema | Decisão |
|---|---|
| Usuária | **Só a Camila, no celular.** Uma loja. Planos/assinatura/equipe escondidos da interface (a estrutura multi-loja continua no backend). Telas mobile-first, alvos de toque ≥ 48 px. |
| Canais de venda | **WhatsApp (entrega própria)** e **99Food**. iFood fora por ora. Sem loja/site público por ora (`/loja` escondida). |
| Produtos | Dindins/geladinhos (Tradicionais, Esquimos, Especiais), Trufas e bombons, Bolos e bolos de pote, Sorvetes e outros. |
| Custos no preço | Ingredientes + hora de trabalho + **embalagem/etiqueta por unidade** + **gás/luz/água (%)** + **taxa de pagamento (%)** + **entrega própria por pedido** (WhatsApp) + **comissão/taxas da 99** (canal 99Food). |
| Código fidelidade | Ao gerar, a Camila **escolhe sabores e quantidades** (a venda fica registrada e ligada ao cliente quando ele digitar o código). 4 caracteres alfanuméricos sem ambiguidade, uso único, **validade 15 dias**. |
| Selo | **1 código = 1 selo** (independe da quantidade). 10 selos = 1 dindin grátis (número de selos e prêmio configuráveis no painel). |
| 99Food | **Cada pedido da 99 é lançado** com canal "99Food". Taxas da 99 configuráveis (comissão %, taxa de pagamento online %, taxa fixa por pedido, mensalidade, cupom/desconto bancado por ela). O sistema compara lucro real por item e por mês: 99 × WhatsApp. |

## 3. Identidade visual — `01-manual-da-marca.jpg` (vale para TODAS as telas)

| Token | Cor | Uso |
|---|---|---|
| vinho | `#7A0019` | principal: cabeçalho, botões primários, títulos |
| coral | `#FF8A76` | secundária: "doces" do logo, destaques suaves |
| creme | `#FFE7D6` | fundo das telas |
| dourado | `#F4A300` | selos, estrelas, traços decorativos, moldura do QR |
| chocolate | `#5A2E1F` | calda escorrendo, textos fortes |

- **Fontes:** Pacifico (logo, títulos de tela, números grandes de destaque) + Montserrat (todo o resto). Auto-hospedadas (`@fontsource/pacifico`, `@fontsource/montserrat`).
- **Logo** "la truffa doces" (círculo de trufas listradas): positiva, negativa (cabeçalho vinho) e monocromática em `frontend/public/marca/`; favicon, ícones do PWA, `theme-color` vinho.
- **Elementos:** calda de chocolate escorrendo no topo das telas (SVG); corações vazados; traços dourados de "brilho"; cards creme/brancos com borda coral clara e cantos grandes; botões vinho em pílula com "›"; selos dourados com ✓.
- **Critério de pronto de toda tela:** screenshot em 390×844 (celular) lado a lado com a referência — mesma paleta, fontes, calda, logo, formato de botões e cards. Telas sem mockup próprio seguem o estilo de `03-cartao-fidelidade-qr.jpg` (é a referência de app).
- Tema escuro derivado da paleta (fundo vinho muito escuro, texto creme). Sem hex literal nas telas: só tokens.

## 4. Módulos

### 4.1 Custos e precificação (Despensa + Receitas) — "quanto cobrar, quanto ganho"
- **Despensa:** ingrediente com preço da embalagem, peso/volume da embalagem (g, kg, ml, L, unidade), estoque atual e mínimo; alerta ⚠️ "Estoque Baixo" (atual ≤ mínimo). **Embalagens** (saquinho, palito, adesivo, caixa) também são itens da despensa, com custo por unidade.
- **Receita:** categoria (§2), ingredientes e quantidades, embalagens por unidade, rendimento (unidades), tempo de trabalho (min), validade, alérgicos.
- **Configurações de custo** (uma vez): valor da hora de trabalho, gás/luz/água (%), taxa de pagamento (%), custo da entrega própria por pedido, margem desejada (%), taxas da 99 (§2).
- **Ficha do produto (o coração do sistema):** custo de ingredientes, de embalagem, de mão de obra e indireto → **custo por unidade**; **preço sugerido no WhatsApp** e **preço sugerido na 99** (o que precisa cobrar na 99 para ganhar o mesmo, já descontada a comissão); preço praticado em cada canal (editável) → **lucro por unidade e margem % em cada canal**, com aviso vermelho se o lucro na 99 ficar baixo ou negativo. Escalonar ×1 ×2 ×3 ×5 ×10 com lista de compras. WhatsApp de orçamento (texto do legado).
- O motor de cálculo já existe no backend (`receitas`, centavos) — estender, não reescrever.

### 4.2 Vendas (Pedidos)
- **Venda rápida** (tela principal do dia a dia): escolhe sabores e quantidades (grade de botões com foto/nome), canal (WhatsApp | 99Food), forma de pagamento → "Registrar venda e gerar código". Mostra o **código grande** (fonte Pacifico, caixas como nas etiquetas) para escrever no dindim, com botão "copiar" e "enviar pelo WhatsApp".
- **Encomendas** (vendas com entrega futura): cliente, data de entrega, itens, status Pendente / Produzindo / Entregue / Pago, sinal/saldo (backend B8b pronto), editar, excluir; WhatsApp "resumo do pedido" e "recibo com sinal de 50%" (textos do legado, §6).
- Venda da 99: preço praticado na 99, e o sistema aplica as taxas configuradas. Campo opcional "nº do pedido na 99".
- Baixa de estoque automática (já existe no backend).

### 4.3 Fidelidade — `03-cartao-fidelidade-qr.jpg`
- **Cliente (celular), 3 telas idênticas ao mockup:**
  1. "Bem-vindo(a) ao Cartão Fidelidade! ♥" — Seu nome, Seu WhatsApp → "Cadastrar e continuar" (só no 1º acesso; o aparelho guarda um token do cliente).
  2. "Digite o código da sua compra" (4 caixas) → "Validar compra"; "Seu progresso": 10 selos dourados ✓, o último com o número; "Faltam N compras para ganhar seu **dindin GRÁTIS!**".
  3. "Parabéns! Você completou 10 compras e ganhou **1 dindin GRÁTIS!**" (presente, confete) → "Resgatar prêmio" → mostra um código de resgate para apresentar.
- **Painel da Camila:**
  - **Leads/Clientes:** nome, WhatsApp (toque abre a conversa), data do cadastro, selos, última compra, total gasto, **sabor favorito**, histórico de compras (data, sabores, canal, valor).
  - **Códigos:** gerados / validados (quando e por quem) / expirados / em aberto, com filtro por dia.
  - **Ajustes:** dar ou tirar selo manualmente (com motivo, registrado no histórico), cancelar código, validar resgate de prêmio pelo código.
  - **Insights:** sabores mais vendidos (geral e por canal), clientes perto do prêmio (8–9 selos), clientes sumidos (sem comprar há 30+ dias) com botão de WhatsApp pronto.
  - **Impressão:** pôster/cartão com **QR vinho com logo no centro (nível H) em moldura dourada** igual ao mockup; etiquetas A4 (12 e 24 por folha) e térmica, na identidade, com 4 caixinhas para escrever o código; download PNG/PDF.
- **Segurança:** consulta pública só com o token do próprio cliente (nunca devolver nome por WhatsApp digitado); 5 tentativas ERRADAS / 15 min por IP e por WhatsApp; loja pública resolvida por slug, não "primeira org ativa".

### 4.4 Relatórios — "a 99 compensa?"
- **Início:** vendas de hoje e do mês, lucro líquido do mês, lucro por hora trabalhada, sabor campeão, códigos validados × gerados, alertas de estoque.
- **Canais (comparativo do mês e por período):** por canal — nº de pedidos, unidades, faturamento, custos de produção, comissão/taxas da 99, entrega própria, **lucro líquido**, **lucro por unidade**, **margem %**; por sabor em cada canal; veredito em linguagem simples ("Na 99 você ganhou R$ 1,10 por dindin; no WhatsApp, R$ 2,40. Para empatar, o dindin na 99 precisaria custar R$ X."); **simulador** (mude comissão/preço e veja o lucro).
- **Financeiro:** faturamento, custos, lucro por mês (gráfico de barras), "💸 Lançar Gasto Extra" (registrar, editar, excluir).

### 4.5 Ferramentas
Instalar app (PWA), conversor de unidades, backup exportar JSON, tema (Claro/Escuro/Alto contraste), sair.

**Menu (barra inferior no celular):** Início · Vender · Encomendas · Financeiro · Mais. A folha "Mais" agrupa o resto: Dia a dia (Fidelidade, Clientes, Relatórios), Produção e custos (Freezer, Despensa, Receitas, Cardápio e preços, Custos e taxas) e Conta (Ferramentas, Equipe, Minha conta). Tema e Sair ficam só em Minha conta.

## 5. Fora do escopo agora
Loja/site público (fica escondido), iFood, IA/Gemini, Pluggy, planos e cobrança visíveis, equipe/ajudante.

## 6. Textos de WhatsApp (iguais ao sistema antigo)
- Orçamento: `*Orçamento: {receita}*` / `---` / Rendimento / Custo Unitário / Preço de Venda / `_Gerado por La Truffa Doces_`
- Resumo do pedido: `*Olá, {cliente}!* 🍬` / "Aqui está o resumo do seu pedido:" / `- Nx item: R$` / Total / Status / Previsão de Entrega ("A combinar" se vazio) / "Agradecemos a preferência!"
- Recibo com sinal de 50%: texto exato em `gerarReciboWhatsApp` de `~/.claude/skills/la-trufa/referencias/la-doces-app-abril-2026.html`.
- Cliente sumido: "Oi, {nome}! Saudade de você por aqui 🍫 Você já tem {selos} selos no Cartão Fidelidade La Truffa — faltam só {faltam} para ganhar seu dindin grátis!"

## 7. Ondas de implementação (orquestradas pela skill `/la-trufa-construir`)
1. **Identidade + casca** (sozinha, é a base): tokens, fontes, logo, ícones, componentes de marca, menu da §4.5, telas de entrada.
2. **Em paralelo**, cada uma no seu módulo: (a) Fidelidade 4.3 + segurança; (b) Custos/Precificação 4.1; (c) Vendas 4.2; (d) Relatórios + Financeiro + Ferramentas 4.4/4.5 (começa depois de (b) e (c) definirem os dados de canal).
3. **Revisão visual** contra as referências, testes completos, PR, deploy (`/la-trufa-deploy`).
