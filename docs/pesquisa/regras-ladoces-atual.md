# Regras de negócio do La-Doces (sistema atual)

Documento de levantamento somente leitura, para servir de especificação do sistema novo.

Arquivos analisados:
- Front: `/home/anderson/trabalho/la-trufa/web/la-doces-app.html` (3260 linhas, lógica em JavaScript nas linhas 1558 a 3258)
- API: `/home/anderson/trabalho/la-trufa/web/server.js` (649 linhas)

Convenção: "L" seguido de número é a linha do arquivo. Quando o arquivo não é indicado, a referência é ao HTML. Onde a conclusão é dedução (e não leitura literal do código), está marcada como **[inferência]**, e deve ser confirmada com um teste antes de virar requisito.

---

## 0. Visão geral da arquitetura

- Front de uma página só, com abas (L770 a L802). Não há framework; o estado é mantido em variáveis globais JavaScript (L1610 a L1616) e espelhado no `localStorage` com prefixo `appTrufas_`.
- Persistência em duas camadas:
  - `localStorage` é a fonte de leitura imediata.
  - Sincronização com o servidor via `/api/store/:key`. Cada `localStorage.setItem` de chaves monitoradas é interceptado (L2280 a L2289) e envia o documento inteiro ao servidor (POST), sem debounce e sem tratamento de erro visível.
- Autenticação: JWT com validade de 24 h (server L236-241), guardado em `localStorage` (L2138). Cabeçalho `Authorization` recebe o token puro, sem `Bearer` (server L192; front L2208).
- Multi-tenant: cada linha tem `tenant_id`, e o middleware `authenticate` (server L191-210) confere se a loja está ativa em cada requisição.

Chaves do `localStorage` e onde são gravadas:

| Chave localStorage | Conteúdo | Enviada ao servidor como | Linhas |
|---|---|---|---|
| `appTrufas_token`, `_username`, `_role`, `_tenant` | sessão | nunca | L2138-2141 |
| `appTrufas_livroReceitas` | objeto `{ nomeReceita: receita }` | `store/livroReceitas` | L2587, L2623, L2286 |
| `appTrufas_pedidos` | array de pedidos | `store/pedidos` | L2860, L2964, L2286 |
| `appTrufas_gastos` | array de gastos avulsos | `store/gastos` | L2980, L2986 |
| `appTrufas_config` | configurações globais | `store/config` | L2511, L2287 |
| `appTrufas_prepH`, `prepM`, `valorHora`, `custosIndiretosPct`, `rendimento`, `margem` | cópias soltas das configurações | não | L2496-2501 |
| `appTrufas_tema` | tema escolhido | não | L2293 |

---

## 1. Modelo de dados atual

### 1.1 Servidor (PostgreSQL), tabelas criadas em `initDb`

| Tabela | Colunas principais | Chaves e relações | Linhas |
|---|---|---|---|
| `tenants` | id SERIAL, name TEXT UNIQUE, active BOOLEAN, created_at | PK id | server L50-55 |
| `users` | id, tenant_id FK tenants (CASCADE), **username TEXT UNIQUE (global, não por loja)**, password (bcrypt), role TEXT default `'user'`, created_at | username único em todo o banco | server L69-78 |
| `store` | tenant_id FK, key TEXT, value JSONB | PK (tenant_id, key). Armazena pedidos, gastos, receitas e config como JSON | server L93-99 |
| `clients` | id, tenant_id FK, name NOT NULL, phone, birthday DATE, address, notes, updated_at | sem UNIQUE; sem coluna de edição (não há rota PUT) | server L102-112 |
| `ingredients` (despensa) | id, tenant_id FK, name NOT NULL, price DECIMAL(10,2), package_size DECIMAL(10,2), unit TEXT, min_stock DECIMAL(10,2) default 0, current_stock DECIMAL(10,2) default 0, updated_at | UNIQUE (tenant_id, name) | server L115-127 |
| `price_history` | id, ingredient_id FK ingredients (CASCADE), price, package_size, recorded_at | sem tenant_id (isolamento só via FK); sem rota de leitura | server L130-136 |
| `recipes` | id, tenant_id FK, name, category default `'Outros'`, prep_time INTEGER (minutos), hourly_rate, indirect_cost_pct default 10, profit_margin default **100**, allergens TEXT, calories, shelf_life_days default 7, updated_at | UNIQUE (tenant_id, name) | server L139-154 |
| `recipe_items` | id, recipe_id FK (CASCADE), ingredient_id FK ingredients (**sem ON DELETE**), amount DECIMAL(10,2), unit, price_at_time DECIMAL(10,2), package_size_at_time DECIMAL(10,2) | | server L157-165 |

Relações: tenants 1-N users, clients, ingredients, recipes, store. ingredients 1-N price_history. recipes 1-N recipe_items N-1 ingredients.

**Achado central:** existem DUAS modelagens de receita.
- A modelagem relacional (`recipes` + `recipe_items`, rotas em server L426-516) não é usada pelo front. O front não chama `/api/recipes` em nenhum ponto.
- O front grava a receita como JSON dentro de `store` com a chave `livroReceitas` (L2213, L2286).
- Resultado: a tabela `recipes` fica vazia para o La-Doces, e qualquer migração precisa escolher uma fonte de verdade.

**Pedidos, gastos e configurações não têm tabela própria.** Ficam em `store` como JSON. Não há integridade referencial alguma entre pedido, cliente e receita (ver 4.4).

### 1.2 Entidades no front (estado em memória e JSON)

**Receita** (objeto em `livroReceitas[nome]`, montado em L2573-2585):
- `categoria` (uma das 6 opções fixas, L902-907)
- `ingredientes`: lista de itens `{ id, nome, precoEmb, pesoEmb, unidade, qtdUsada, unidadeUsada, custoReal, pantryId }` (montado em L2392)
- `prepH`, `prepM` (strings do select), `valorHora`, `custosIndiretosPct`, `rendimento`, `margemLucro` (snapshot da configuração no momento do salvamento)
- `alergicos` (texto livre), `calorias`, `validade` (dias)

**Pedido** (L2859):
- `id` (Date.now()), `cliente` (**nome do cliente como texto**), `dataEntrega` (texto `AAAA-MM-DD`, opcional), `itens`, `totalVenda`, `totalCusto`, `status` (`Pendente` | `Produzindo` | `Entregue` | `Pago`, L2872-2891), `dataCriacao` (ISO)

**Item do pedido** (L2830): `{ id, receita, qtd, precoUnitario, custoUnitario, subtotalVenda, subtotalCusto }`. **Atenção: o nome do produto fica em `receita`**, mas parte do código lê `nome` (ver lacuna 8.1).

**Gasto avulso** (L2979): `{ id, descricao, data, valor }`

**Cliente** (server L334-367 e front L1800): `id, name, phone, birthday, address, notes`. No front, o cliente é referenciado pelo nome, não pelo id.

**Ingrediente da despensa** (server): `id, name, price, package_size, unit, min_stock, current_stock`.

### 1.3 Configurações globais (`config`)

Campos (L2503-2510): `prepH`, `prepM`, `valorHora`, `custosIndiretosPct` (default 10), `rendimento`, `margem`. São os campos do bloco de precificação da aba Receitas (L1000-1031). Carregados do servidor em L2223-2235, e no início também de `localStorage` em L2332-2337.

---

## 2. Cálculo do custo de ingrediente por receita

### 2.1 Entrada

Para cada linha de ingrediente da receita, o usuário informa:
- preço da embalagem (`ingPreco`, L936) em R$
- peso ou volume da embalagem (`ingPeso`, L941) com unidade (`ingUnidade`, L942-948: g, kg, ml, L, un)
- quantidade usada na receita (`ingUsado`, L959) com unidade (`ingUnidadeUsada`, L960-966: g, kg, ml, L, un)

Atalho: a despensa preenche esses campos (L2054-2065) e guarda `pantryId` no dataset (L2062).

### 2.2 Conversão para unidade base

Função `converterParaUnidadeBase` (L2358-2361):

```
base(valor, u) = valor × 1000   se u ∈ {kg, L}
base(valor, u) = valor          se u ∈ {g, ml, un}
```

Unidades base: g para massa, ml para volume, un para contagem. kg vira g e L vira ml. Não há conversão entre massa e volume, nem entre contagem e massa.

### 2.3 Fórmula do custo real

Em L2387-2389 (e refeita em L2081 e L2431):

```
pesoBase  = base(pesoEmb, unidade)
usadoBase = base(qtdUsada, unidadeUsada)
custoReal = (precoEmb / pesoBase) × usadoBase
```

Exemplo resolvido:
- Chocolate: embalagem 1 kg (1000 g), R$ 50,00; usado 400 g. `pesoBase = 1000`, `usadoBase = 400`. `custoReal = 50 / 1000 × 400 = R$ 20,00`.
- Creme de leite: lata 300 g, R$ 9,00; usado 150 g. `custoReal = 9 / 300 × 150 = R$ 4,50`.
- Leite: pacote 1 L, R$ 6,00; usado 200 ml. `pesoBase = 1000`, `usadoBase = 200`. `custoReal = 6 / 1000 × 200 = R$ 1,20`.

### 2.4 Rendimento e perdas

- **Não há perda por ingrediente** (descascar, aparas, quebra, evaporação). O custo é exatamente proporcional à quantidade usada.
- **Rendimento** da receita é um número de unidades finais (`rendimento`, L1025-1026), não um peso. Não existe rendimento em kg, nem "lote" com peso de massa.
- O custo unitário divide o custo total de produção pelo rendimento (L2522).

### 2.5 Problemas de unidade e validação

- Unidades de famílias diferentes são aceitas sem aviso. Exemplo: embalagem em `un` (ovos, 12 un, R$ 15,00) com uso em `g` (60 g de ovo). `pesoBase = 12`, `usadoBase = 60`, `custoReal = 15/12 × 60 = R$ 75,00`. Valor sem sentido, e silencioso (L2358-2361, L2389).
- `sugerirUnidade` (L2363-2372) escolhe a unidade pelo nome do ingrediente (palavras "leite", "chocolate", "ovo" etc.) e sobrescreve os dois selects a cada tecla digitada (L2339). Pode trocar uma escolha manual.
- Validação da linha de receita (L2382): só checa `isNaN` em preço, uso, e `peso <= 0`. **Preço negativo e uso negativo ou zero são aceitos.** Uso negativo gera custo negativo.
- Validação da despensa (L1942): só checa `isNaN`. **Peso zero é aceito**, e o custo vira divisão por zero (`Infinity`) em L2079, L2389 (após o `if` de L2382 o zero é barrado só na receita) e L2422.

---

## 3. Precificação

### 3.1 Fórmulas

Sejam:
- `I` = soma dos `custoReal` de todos os ingredientes (L2488, L2797)
- `h` = horas de preparo, `m` = minutos de preparo (selects, L1004-1011)
- `V` = valor da hora (L1018)
- `p` = custos indiretos em % (L1022, padrão 10)
- `R` = rendimento em unidades (L1026)
- `g` = margem de lucro em % (L1030)

Fórmulas, na ordem em que o código calcula (L2514-2530; mesma lógica em L2800-2813 para receitas salvas):

```
T_h   = h + m / 60                      (horas de preparo, L2514)
MO    = T_h × V                         (mão de obra, L2515)
P     = I + MO                          (custo parcial, L2516)
IND   = P × p / 100                     (custos indiretos, L2519)
CTP   = P + IND                         (custo total de produção, L2521)
CU    = CTP / R          se R > 0, senão 0      (custo unitário, L2522)
PV    = CU × (1 + g / 100)  se R > 0, senão 0  (preço de venda sugerido, L2523)
```

Observações:
- A **margem é markup sobre o custo**, não margem sobre o preço. Com `g = 100%`, o preço dobra o custo. A margem real sobre o preço é `(PV - CU) / PV`, que dá 50% nesse caso.
- Os indiretos são aplicados sobre `I + MO` (não só sobre insumos).
- O rótulo da linha de indiretos está fixo em "10%" (L1055), mesmo quando o campo muda.
- Não há arredondamento para centavos nem preço "redondo" (ex.: R$ 4,00 em vez de R$ 4,14). Ver 8.6.

### 3.2 Exemplo numérico resolvido

Receita "Trufa de Maracujá" (exemplo ilustrativo):

| Item | Cálculo | Valor |
|---|---|---|
| Chocolate (1 kg R$ 50, usa 400 g) | 50/1000 × 400 | R$ 20,00 |
| Creme de leite (300 g R$ 9, usa 150 g) | 9/300 × 150 | R$ 4,50 |
| **I (insumos)** | 20,00 + 4,50 | **R$ 24,50** |
| Preparo 1 h 30 min, V = R$ 15/h | T_h = 1,5; MO = 1,5 × 15 | R$ 22,50 |
| **P (parcial)** | 24,50 + 22,50 | **R$ 47,00** |
| Indiretos 10% | 47 × 10% | R$ 4,70 |
| **CTP (produção)** | 47,00 + 4,70 | **R$ 51,70** |
| Rendimento R = 25 | CU = 51,70 / 25 | R$ 2,068 (exibe R$ 2,07) |
| Margem g = 100% | PV = 2,068 × 2 | R$ 4,136 (exibe R$ 4,14) |
| Pedido de 10 unidades | subtotalVenda = 4,136 × 10; subtotalCusto = 2,068 × 10 | R$ 41,36; R$ 20,68 |

### 3.3 Mão de obra no pedido e no dashboard

- No pedido, o custo unitário já inclui mão de obra e indiretos, porque vem de `calcularPrecosReceita` (L2793-2815). Assim, `totalCusto` do pedido já desconta a mão de obra.
- No dashboard, a mão de obra é recalculada à parte (L1679-1681) só para exibição. Não é subtraída de novo (ver seção 6).

### 3.4 Snapshot

- Ao salvar, a receita guarda os valores de preço e configuração do momento (L2573-2585).
- Ao carregar, usa os valores da receita, e se não existirem usa o `localStorage` global (L2800-2805). Receitas antigas sem esses campos herdam a configuração atual, o que muda o preço retroativamente.
- O pedido guarda `precoUnitario` e `custoUnitario` no momento da inclusão (L2830). Alterar a receita depois não muda pedidos já feitos. Isso é correto e deve ser mantido.

---

## 4. Pedidos (encomendas)

### 4.1 Campos e fluxo

- Cliente: select com nomes da lista de clientes (L1419, L1887-1897). **O valor gravado é o nome.**
- Data de entrega: campo `date` (L1425). **Não é obrigatória** (L2851-2856 não valida).
- Itens: receita (select categorizado, L1431), quantidade (L1438), "Preço Sugerido (Un.)" é o `PV` da receita (L2817-2823).
- Adicionar item (L2825-2832): exige receita e quantidade > 0. Não valida rendimento nem preço (ver 8.8).
- Os itens do pedido em montagem vivem só em memória (`itensPedidoAtual`, L1616). Recarregar a página perde o rascunho (L2861).
- Salvar (L2850-2865): exige cliente e pelo menos um item. Soma `totalVenda` e `totalCusto` com ponto flutuante (L2857-2858). Status inicial `Pendente`.

### 4.2 Status

Quatro estados (L2872-2891), mudança livre por select, sem regra de transição:

| Status | Cor | Efeito colateral |
|---|---|---|
| Pendente | âmbar | nenhum |
| Produzindo | azul | nenhum (o comentário de L2958 diz que baixa estoque, mas o código não faz, ver 8.3) |
| Entregue | violeta | nenhum |
| Pago | verde | **baixa de estoque** (L2960-2961) e entra no faturamento |

Regras de faturamento: só pedidos `Pago` entram em faturamento, custo e contagem (L1644, L2996).

### 4.3 Recibo e cobrança

- **Não existe recibo.** Nenhuma geração de documento, número sequencial ou impressão.
- **Não existe cobrança formal.** Não há valor de sinal, forma de pagamento, data de pagamento, chave Pix, vencimento ou parcelamento.
- Envio por WhatsApp (L2670-2692): monta um texto com cliente, itens (`qtd x nome: subtotal`), total, status e previsão de entrega, e abre `api.whatsapp.com/send`. O telefone vem do cadastro do cliente, com `55` fixo na frente (L2675, L2690). Não há validação de telefone.
- O botão de WhatsApp fica na linha do pedido (L2897). Não há envio automático.

### 4.4 Relação com clientes e receitas

- Pedido guarda o **nome** do cliente. Se o nome for editado (não há edição de cliente, mas o nome pode ser repetido porque `clients` não tem UNIQUE), o histórico se perde ou se mistura.
- Excluir cliente não apaga pedidos (L1822-1823, aviso no próprio confirm). Os pedidos continuam com o nome órfão.
- Excluir pedido (L2970-2972): **não devolve estoque** se o pedido já tinha sido pago.

---

## 5. Clientes e despensa

### 5.1 Clientes (CRM)

- Cadastro: nome obrigatório (L1795). Telefone, data de aniversário, endereço e observações são opcionais.
- Não há edição (não existe rota PUT/PATCH em server.js). Só criar, listar e excluir.
- Busca por nome ou contato (L1740-1755).
- Histórico: lista os pedidos com o mesmo nome (L1867-1879), exibido em `alert`.
- Aniversário é gravado e exibido como dia/mês, mas não gera nenhum aviso ou uso.
- Endereço é gravado e não é usado em lugar nenhum.

### 5.2 Despensa

Campos (L1290-1316): nome, preço da embalagem, peso ou volume com unidade, **estoque atual**, **estoque mínimo**.

Regras:
- **Chave é o nome**, único por loja (server L125). Salvar um nome já existente **sobrescreve preço, embalagem, unidade, estoque atual e estoque mínimo** (server L386-387, `ON CONFLICT ... DO UPDATE`). Estoque em branco vira `0` (front L1939-1940), então um novo cadastro de nome repetido zera o estoque sem aviso.
- Editar (L2029-2040) preenche o formulário; salvar com o mesmo nome atualiza. Trocar o nome cria um item novo e o antigo continua existindo.
- Excluir (server L402-410): remove o item. O front não avisa se o item está em alguma receita, e a receita guarda `pantryId` apontando para um id que deixou de existir.

**Alerta de estoque baixo**:
- Critério: `estoque_atual <= estoque_minimo` (L1715, L2006). O `<=` faz com que um item com estoque 0 e mínimo 0 (valor padrão quando o campo fica em branco) seja tratado como em falta.
- Aparece em três lugares: linha da tabela com fundo vermelho e ⚠️ (L2009-2010), card da Home com os 3 primeiros (L1726-1736) e badge com a quantidade no ícone da aba (L1721-1723).

**Histórico de preço**:
- Cada gravação na despensa insere uma linha em `price_history` (server L391-394), **mesmo se o preço não mudou**.
- Não existe rota de leitura e o front não exibe histórico. A tabela só acumula.

**Entrada de estoque**: não existe. O estoque só diminui automaticamente (pagamento de pedido) e não há registro de compra. Para repor, é preciso editar o item e digitar o novo total (ver seção 4.2 e 8.9).

**Sincronização de preço com a despensa**:
- Receita guarda o preço do momento. Botão "Sincronizar Preços" (L1066) chama `sincronizarPrecosComDespensa` (definida duas vezes: L2067 e L2407, a segunda prevalece). Só atualiza ingredientes com `pantryId`. Ingredientes digitados à mão nunca sincronizam.
- Aviso visual de preço divergente (L2459-2465), com ⚠️ no preço.

---

## 6. Dashboard

Todas as métricas usam o mês escolhido em `filtroMesAno` (L1496, padrão mês atual L2341-2345), e só consideram pedidos com `status = Pago` e `dataEntrega` no mês (L1643-1644). Gastos avulsos entram pela `data` (L1654).

| Métrica | Cálculo | Onde | Observação |
|---|---|---|---|
| Pedidos concluídos | nº de pedidos pagos no mês | L1647 | |
| Clientes atendidos | nº de nomes distintos entre pedidos pagos | L1648-1649 | agrupa por nome |
| Faturamento | Σ `totalVenda` dos pagos | L1652 | |
| Custos (exibido como "Custo de Insumos" na Home) | Σ `totalCusto` dos pagos + Σ gastos avulsos | L1653-1659 | rótulo diz "insumos", mas inclui mão de obra e indiretos |
| Lucro líquido | faturamento - (Σ totalCusto + Σ gastos) | L1657 | |
| Tempo produzido | Σ por item: `((h×60 + m) × qtd / rendimento)` minutos | L1669-1677 | rendimento ausente vira 1 (ver 8.12) |
| Mão de obra (Home) | Σ por item: `(minutos/60) × valorHora` | L1679-1681 | só exibição |
| Lucro por hora real | `lucroLiquido / (tempoTotalMinutos / 60)`, 0 se tempo = 0 | L1696 | usa lucro líquido, que já inclui gastos avulsos |
| Top Doce | nome com maior Σ (`subtotalVenda - subtotalCusto`) entre itens pagos | L1684-1708 | empate fica com o primeiro |
| Alertas de estoque | itens com `estoque <= mínimo` | L1715-1736 | |

Gráficos:
- Financeiro: barras Faturamento, Custos e Lucro (lucro truncado em zero por `Math.max`, L3034).
- Análise de vendas (aba Receitas): pizza com vendidos e não vendidos (L2786).

**Achado crítico:** como o item do pedido guarda o nome em `receita` (L2830) e o dashboard lê `item.nome` (L1669, L1684), **tempo produzido, mão de obra e Top Doce ficam sempre em zero**. Ver 8.1.

---

## 7. Configurações, temas, backup

### 7.1 Configurações globais

Os campos de precificação (L1000-1031) são globais e persistidos em `config` (ver 1.3). Eles também são copiados para cada receita salva (L2573-2585). Não há tela específica de configurações; os campos ficam na aba Receitas.

Fluxo de gravação: qualquer tecla em um desses campos chama `calcularValores`, que grava o `localStorage` e dispara um POST para `/api/store/config` (L2511, L2284-2287). **Sem debounce.** Uma digitação de 4 caracteres gera vários POST.

### 7.2 Temas

- Três temas: `light` (claro), `dark` (escuro, "Cinza") e `black` (alto contraste) (L1264-1269). Definidos por variáveis CSS em `:root`, `[data-theme="dark"]` e `[data-theme="black"]` (L82-187).
- Gravado só em `localStorage` (`appTrufas_tema`, L2293). Não vai ao servidor, então não acompanha o usuário entre dispositivos.
- Ao trocar o tema, a análise de vendas e o gráfico financeiro são redesenhados (L2294-2295).

### 7.3 Backup JSON

- Exportar (L3046-3050): gera `backup-la-doces.json` com `livroReceitas`, `pedidos`, `gastos` e data ISO. **Não inclui despensa, clientes, configurações nem tema.**
- Importar (L3052-3066): só age se o arquivo tiver `livroReceitas` (truthy). Substitui receitas, pedidos e gastos **sem confirmação**, grava no `localStorage` (o que dispara o POST ao servidor) e recarrega a página. Não há `try/catch` em `JSON.parse` (L3056), então um arquivo inválido falha em silêncio.
- Os ids de ingrediente gravados nas receitas (`pantryId`) são ids do banco do servidor. Em outra instalação esses ids não correspondem à despensa, e o vínculo quebra.

### 7.4 Compartilhamento e ferramentas

- Conversor de unidades (L1227-1245, L2629-2642): kg, g, L, ml. Só converte multiplicando ou dividindo por 1000.
- QR Code de produto (L2694-2730): monta uma URL pública `la-trufa.andersonfsantos.com/produto` com nome, alergênicos, calorias, validade (dias) e a **data de geração** (não de fabricação). A biblioteca vem do CDN (L10).
- Orçamento por WhatsApp (L2651-2668): envia rendimento, **custo unitário** e preço de venda. Ver 8.19.

### 7.5 Multi-usuário (SaaS)

- Super admin (role `superadmin`): vê aba SaaS (L798, L2147), gerencia lojas e usuários de qualquer loja (server L525-640).
- Admin da loja (role `admin`) e usuário comum (`user`): mesmo acesso às abas da loja. Não há diferença de permissão entre `admin` e `user` nas rotas de loja (server L262-299).
- Criar loja (server L560-587) cria o primeiro usuário com role `admin`.
- Login por usuário e senha (server L215-259). Loja inativa bloqueia o login, exceto superadmin (L229), mas todas as requisições seguintes do superadmin são bloqueadas pelo middleware (server L200-203).

---

## 8. Lacunas e bugs de regra

Ordem por gravidade. Linhas de servidor com o prefixo "server".

### 8.1 CRÍTICO. Nome do produto no pedido: `receita` x `nome`
- Gravação: L2830 usa `receita: receitaNome`.
- Leitura como `nome`: L1669 (tempo, mão de obra), L1684-1685 (Top Doce), L2677 (WhatsApp), L2910 (detalhes), L2917 (baixa de estoque).
- Efeito: `getReceitaData(undefined)` retorna nulo, então **tempo produzido, mão de obra e Top Doce são sempre zero, e a baixa de estoque nunca acontece**. WhatsApp e detalhes mostram "undefined". A tela de itens (L2845) usa `receita` corretamente, por isso o erro não aparece ali.

### 8.2 CRÍTICO. Baixa de estoque sem conversão de unidade
- L2924-2934: `consumoTotal = qtdUsada × qtd / rendimento` é enviado na unidade de **uso** da receita, e o servidor subtrai na unidade de **embalagem** da despensa (server L417). Não há conversão.
- Exemplo (depois de corrigir 8.1): receita usa 400 g de chocolate, despensa guarda em kg com estoque 2 kg. Pedido de 25 unidades, rendimento 25: `consumoTotal = 400 × 25 / 25 = 400`. Estoque vira `2 - 400 = -398 kg`.
- Também não há checagem de estoque negativo (server L412-419).

### 8.3 ALTO. Baixa de estoque não idempotente e não reversível
- L2960: baixa ao mudar para `Pago` a partir de qualquer status diferente. Fluxo `Pago → Entregue → Pago` baixa duas vezes.
- Mudar de `Pago` para outro status não devolve estoque (L2952-2968).
- Excluir pedido pago não devolve estoque (L2970-2972).
- O comentário em L2958 fala em baixa ao marcar `Produzindo`, mas o código só baixa em `Pago`.
- Baixa só afeta ingredientes com `pantryId` (L2922). Ingredientes digitados à mão ficam sem controle.

### 8.4 ALTO. Permissão: qualquer usuário cria superadmin
- server L274-286: `POST /api/users` aceita `role` do corpo sem validar. `role || 'user'` aceita `superadmin`.
- server L262-299: rotas de usuário da loja não exigem papel `admin`.
- Efeito: um usuário comum cria um superadmin e obtém acesso a `/api/admin/*` (server L525-640), que não filtra por loja. Pode pausar qualquer loja (L594) e apagar qualquer usuário (L635).

### 8.5 ALTO. `showToast` não está definida
- Chamada em L2156 (sucesso de login) e L2163 (erro de conexão). Não há definição em nenhum trecho do arquivo.
- Efeito: após login bem-sucedido, a linha de `showToast` lança exceção **antes** de `carregarDadosDoBanco()` (L2157). Os dados só carregam ao recarregar a página. O `catch` chama `showToast` de novo e lança outra exceção.

### 8.6 ALTO. Dinheiro em ponto flutuante, sem arredondamento
- Somas e preços em `number` JavaScript sem arredondar a centavos: custo real (L2389), preço de venda (L2523, L2813), subtotais (L2830), totais (L2857-2858, L1652-1653).
- Banco usa `DECIMAL(10,2)` (server L119-120, L161-164), mas o front trabalha com precisão total. Os valores gravados no JSON diferem dos valores do banco.
- Exibição com `toLocaleString` pode mostrar 1 centavo a menos ou a mais que a soma dos itens exibidos.
- **Não há arredondamento comercial** (ex.: preço final arredondado para R$ 4,15 ou 4,20).

### 8.7 ALTO. Pedidos sem data de entrega somem do dashboard
- L1643 e L2995 filtram por `dataEntrega`. Pedido pago sem data não entra em mês nenhum.
- L2851-2856 não exige a data. Ver também a regra de faturamento pelo mês da entrega, e não pelo mês do pagamento (não existe data de pagamento).

### 8.8 ALTO. Rendimento zero ou vazio
- L2522-2523 e L2812-2813: `rendimento = 0` faz custo unitário e preço de venda virarem `R$ 0,00`, sem aviso. Um pedido com esse item é salvo com preço zero (L2828 valida só quantidade).
- L1673 e L2924: rendimento ausente vira `1`. Tempo proporcional fica superestimado (cada unidade leva o lote inteiro) e a baixa de estoque consome a receita inteira por unidade.

### 8.9 ALTO. Despensa: cadastro repetido zera estoque
- server L386-387: upsert por nome sobrescreve `current_stock` e `min_stock`. Front envia 0 quando o campo está vazio (L1939-1940).
- Não há tela de entrada de estoque. Não há registro de compra nem histórico de estoque.

### 8.10 MÉDIO. Validações ausentes
- Preço negativo na receita e na despensa (L2382, L1942).
- Uso negativo ou zero na receita (L2382).
- Peso zero na despensa (L1942): leva a `Infinity` em L2079, L2422.
- Gasto avulso negativo (L2978): **reduz** a despesa e aumenta o lucro.
- Estoque negativo (server L412-419).
- Data de entrega opcional (L2851).
- Telefone sem formato. DDI `55` fixo (L2666, L2690).
- Senha sem tamanho mínimo (server L277, L572, L617).
- Quantidade vendida maior que o rendimento aceita (L2777-2779). Vendidos maior que produzidos gera "não vendidos" zero e lucro sem limite.

### 8.11 MÉDIO. Unidades incompatíveis aceitas em silêncio
- Ver 2.5. Mistura de `un` com `g`, `ml` ou `kg`. Sem alerta.

### 8.12 MÉDIO. Hora mostrada como "60m"
- L1691-1692: `minsTotal = Math.round(tempo % 60)` pode dar 60. Exemplo: 59,6 minutos mostra "0h 60m".

### 8.13 MÉDIO. Rótulo fixo "10%" nos custos indiretos
- L1055 mostra "10%" fixo, enquanto o valor real é o campo `custosIndiretosPct` (L1022).

### 8.14 MÉDIO. Auto-save cria receitas com nomes parciais
- L2104-2115: depois de 2 segundos sem digitar, `salvarReceita` grava com o nome atual do campo. Digitar "Trufa de Mar" e pausar cria uma receita com esse nome. Trocar de receita sem limpar o nome cria cópia.
- Cada salvamento automático mostra "Receita salva!" (L2588).
- Sobrescreve sem confirmação receita de mesmo nome (L2573).

### 8.15 MÉDIO. Editar ingrediente perde o vínculo com a despensa
- `editarIngrediente` (L2473-2485) não restaura `pantryId`. Ao re-adicionar, o ingrediente fica sem vínculo, e o estoque e a sincronização de preço deixam de funcionar para ele, sem aviso.

### 8.16 MÉDIO. Exclusão de item da despensa deixa vínculo órfão
- server L402-410 não verifica uso em receitas. O front guarda `pantryId` nas receitas e não limpa. A baixa de estoque e a sincronização falham em silêncio.
- Em `recipe_items` a FK não tem ON DELETE (server L160). Esse caminho não é usado pelo front, mas se for usado a exclusão dá erro 500 com a mensagem crua do banco (server L405-408).

### 8.17 MÉDIO. Sincronização com despensa marca tudo como alterado [inferência]
- node-postgres devolve `DECIMAL`/`NUMERIC` como texto por padrão, e o servidor não configura parser de tipos. Assim `price` e `package_size` chegam como string (ex.: `"50.00"`).
- Comparações como `precoAntigo !== precoNovo` (L2421) e `ingPantry.price !== ing.precoEmb` (L2462) comparam número com texto, então sempre dão diferente. Efeito provável: aviso ⚠️ em todo ingrediente vinculado e contagem de "alterações" sempre positiva.
- Confirmar com teste antes de corrigir.

### 8.18 MÉDIO. Sincronização de estado sem controle de conflito e indicador falso
- Cada gravação envia o documento inteiro (pedidos, receitas, gastos, config) com POST e sem versão (L2264-2289). Último a gravar vence, entre abas e dispositivos.
- Erros de sincronização são ignorados (L2275).
- O indicador "Sincronizado" é texto fixo (L807). Nada atualiza esse texto.
- Ao falhar o servidor, o app cai para `localStorage` em silêncio (L2246-2261). Depois o dado diverge do servidor.

### 8.19 MÉDIO. Orçamento para cliente expõe custo
- L2661 inclui "Custo Unitário" na mensagem enviada ao cliente. Provavelmente não é a intenção de quem precifica. Confirmar com o dono do negócio.

### 8.20 MÉDIO. Segurança: XSS e token
- Dados do usuário são inseridos em HTML com template string e `innerHTML` sem escape: nome de cliente (L1853), cliente de pedido (L2882), nome de ingrediente (L1731, L2010, L2467), nome de loja (L3101).
- Nome de loja dentro de `onclick` entre aspas simples (L3109): nome com apóstrofo quebra o script.
- Token em `localStorage` (L2138) é legível por qualquer script injetado.
- Usuário é único **globalmente** (server L72). Duas lojas não podem ter o mesmo login.
- Login diferencia "usuário não encontrado" de "senha incorreta" (server L251, L254), o que permite descobrir usuários.
- Senha padrão do superadmin é `admin123` se a variável de ambiente não existir (server L83).
- Sem limite de tentativas de login.
- Sem `Bearer` no cabeçalho (server L192). Padrão não quebra nada, mas é fora da convenção.

### 8.21 BAIXO. Cliente sem UNIQUE e sem edição
- server L102-111: nomes repetidos permitidos. Pedidos guardam o nome (4.4). Sem rota de edição.

### 8.22 BAIXO. Itens de pedido em montagem não persistem
- L1616, L2861: recarregar a página perde os itens do pedido em montagem.

### 8.23 BAIXO. Campo "Custos de Insumos" no dashboard
- L1659 e L1693: rótulo diz insumos, valor inclui mão de obra e indiretos e gastos avulsos. Duas linhas se sobrepõem na Home.

### 8.24 BAIXO. Gráfico de análise com cor CSS não resolvida [inferência]
- L2786 passa a string `'var(--cor-destaque)'` como cor de canvas. Chart.js não resolve variável CSS nesse ponto. Provável cor incorreta na pizza. Confirmar visualmente.

### 8.25 BAIXO. Função duplicada
- `sincronizarPrecosComDespensa` declarada em L2067 e L2407. A primeira é código morto. Usa `ing.nome` e comparação por nome.

### 8.26 BAIXO. Lucro negativo escondido no gráfico
- L3034: `Math.max(0, lucro)` mostra barra zero em vez do prejuízo. O cartão de lucro mostra o valor correto (L3010-3013).

### 8.27 BAIXO. Duas fontes de configuração
- `config` no servidor e chaves soltas no `localStorage` (L2496-2501 e L2332-2337). Se divergirem, a tela mostra um valor e o servidor guarda outro.
- Início da aplicação: `atualizarInterface` (L2348) chama `calcularValores`, que grava o `config` local no servidor (L2287). Isso pode sobrescrever o `config` do servidor antes de o GET de `carregarDadosDoBanco` (L2223) completar. **Risco de corrida, a confirmar.**

### 8.28 BAIXO. Servidor: restrições e padrões divergentes
- `profit_margin` tem padrão 100 no banco (server L147), e o front deixa o campo vazio (L1030).
- `DECIMAL(10,2)` em `recipe_items.amount` (server L161) trunca quantidades com mais de duas casas (ex.: 0,333 kg vira 0,33).
- Estoque com passo 0,1 no front (L1312, L1316) e duas casas no banco. Tudo bem agora, mas sem regra clara.
- `/api/store/:key` aceita qualquer chave e qualquer JSON, até 10 MB (server L42, L302-331). Sem cota por loja.
- Recipes relacional: se o ingrediente não existir, o item é descartado sem erro (server L486-494).

---

## 9. Funcionalidades que um confeiteiro esperaria e NÃO existem

| Funcionalidade | Situação atual | Observação |
|---|---|---|
| Rendimento por lote em peso (kg) | Não existe. Rendimento só em unidades (L1025) | Confeiteiro costuma calcular por massa total e dividir por peça |
| Perdas e quebras por ingrediente | Não existe | Casca, aparas, evaporação, quebra no molde |
| Fichas técnicas imprimíveis | Não existe. Só QR com dados básicos (L2694) | Ficha com passo a passo, modo de preparo e custo |
| Embalagem e rótulo | Não existe custo de embalagem nem de etiqueta | Caixa, fita, saquinho entram no custo por unidade |
| Rótulo de alérgenos estruturado | Só texto livre (L1039) | A norma de rotulagem exige declaração de alérgenos; verificar a exigência vigente antes de implementar |
| Data de fabricação e lote | Não existe. QR usa data de geração (L2707) | Validade deveria ser data calculada: fabricação + dias |
| Sazonalidade e datas comemorativas | Não existe | Ovos de Páscoa, Natal, Dia das Mães |
| Kits e combos | Não existe | Pedido com kit de vários produtos e preço de kit |
| Produção planejada a partir dos pedidos | Não existe. Escalonar é manual (L1071-1088) | Somar pedidos pagos e pendentes por receita e gerar lista de produção |
| Lista de compras por embalagem | Mostra quantidade na unidade de uso (L2753-2757) | Não calcula quantas embalagens comprar nem compara com o estoque |
| Entrada de estoque por compra | Não existe | Só baixa automática. Compra exige editar o total à mão (8.9) |
| Histórico de preço visível | Gravado no banco, sem tela (server L130-136, L391-394) | Permite ver a inflação de insumos |
| Custos fixos rateados | Parcial: % sobre a produção (L2519) | Aluguel, energia, internet, MEI, rateados pela produção do mês |
| Pró-labore e salário-hora calculado | Não existe. Valor da hora digitado (L1018) | Calculado a partir de salário desejado e horas disponíveis |
| Taxas de cartão, impostos e frete | Não existe | Taxa de maquininha e Simples/MEI afetam o preço |
| Arredondamento e preço "redondo" | Não existe (8.6) | Sugerir R$ 4,15 ou R$ 4,20 |
| Forma de pagamento, sinal e parcelas | Não existe (4.3) | Pix, dinheiro, cartão, sinal de 50% na encomenda |
| Recibo e nota | Não existe (4.3) | Número sequencial e recibo imprimível |
| Relatórios exportáveis (CSV, PDF) | Não existe. Só backup JSON (L3046) | Exportar vendas, custos, estoque |
| Aniversário de cliente com ação | Campo existe, sem uso (L1369) | Lembrete e cupom |
| Múltiplos preços por canal | Não existe | Venda direta, iFood, revenda |
| Entrega e agenda | Só data de entrega (L1425) | Agenda do dia, rota, endereço usado (o endereço é gravado e não é usado, L1372) |
| Permissões diferentes para admin e usuário | Não existe (server L262-299) | Usuário comum não deveria criar usuários |

---

## 10. Pontos que o sistema novo deve preservar

Regras que estão certas e devem ser mantidas:
- Custo unitário proporcional à quantidade usada, com conversão kg/g e L/ml (2.2 e 2.3).
- Snapshot de preço no pedido: alterar a receita não muda pedidos já feitos (3.4).
- Isolamento por loja em todas as tabelas com `tenant_id` e checagem de loja ativa em cada requisição (server L200-203).
- Confirmação antes de excluir receita, pedido, cliente e ingrediente (L1823, L1977, L2621, L2971).
- Alerta de estoque baixo com badge e card na Home (L1715-1736).

---

## 11. Próximos passos sugeridos para a especificação

1. Corrigir ou descartar a modelagem duplicada de receita e decidir uma fonte de verdade.
2. Definir unidades canônicas no banco (g, ml, un) e converter só na entrada.
3. Definir regra de baixa de estoque com transição de status explícita e reversão.
4. Definir se margem é markup ou margem sobre preço, e qual preço é arredondado.
5. Definir faturamento por data de pagamento ou de entrega, e o que acontece sem data.
6. Corrigir permissão de criação de usuário (8.4) antes de qualquer migração.
7. Testar as duas inferências marcadas (8.17 e 8.24) antes de tratá-las como fato.
