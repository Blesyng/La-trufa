# Integração do Ladoces com iFood e 99Food: pesquisa

Data da pesquisa: 19/11/2026.

Aviso de método: os portais oficiais de desenvolvedor do iFood (developer.ifood.com.br, developermercado.ifood.com.br, www.ifood.com.br/docs) e da 99Food (developer-food.99app.com) retornaram HTTP 403 ou página sem texto para leitura automatizada. Por isso, boa parte do que está abaixo vem de buscas, trechos de busca e páginas de terceiros (integradores, blogs, repositórios no GitHub). Cada afirmação traz a URL de origem. Onde a fonte é secundária ou de baixa confiança, isso está escrito. Antes de decidir, confirme os pontos marcados como "a confirmar" diretamente nos portais, logado como parceiro.

---

## 1. iFood

### 1.1 Existe API pública para parceiros?

Sim. O iFood mantém um Portal do Desenvolvedor com documentação de módulos. Fontes:

- Portal do desenvolvedor (página principal): https://developer.ifood.com.br/ (leitura direta bloqueada com 403; trechos obtidos via busca).
- Guia de homologação do módulo de Pedidos (trecho obtido via busca): https://developer.ifood.com.br/en-US/docs/food/guides/modules/order/homologation
- Fluxo da Merchant API (leitura direta bloqueada): https://developer.ifood.com.br/pt-BR/docs/guides/merchant/workflow/
- Guia de notificações da Merchant API (redirecionou para www.ifood.com.br sem conteúdo): https://developermercado.ifood.com.br/docs/guides/merchant-api-notifcation/
- Página "Benefícios da mudança" para a Merchant API: https://cloud.ifoodparceiros.com.br/integracaoapi_loja_parceira

Módulos que aparecem nas fontes: Merchant (lojas, status, pausas, horário de funcionamento), Catálogo, Pedidos, Review, Financeiro, Entrega. Fonte: as URLs acima, via busca e leitura.

Migração de versão: o aviso de cloud.ifoodparceiros.com.br diz que os serviços antigos continuariam funcionando "até 31 de março de 2025" e recomenda migrar para a Merchant API. Esse prazo já passou. Confirme se a API antiga (pos-api) ainda existe. Fonte: https://cloud.ifoodparceiros.com.br/integracaoapi_loja_parceira

### 1.2 Autenticação

- Oficial: não encontrado nas páginas acessíveis. Confirmar no portal logado.
- Fonte secundária, baixa confiança: um cliente Python não oficial (Pyfood) diz que a configuração usa client ID e client secret "emitidos pelo iFood", além de usuário e senha do lojista, e depois faz polling de eventos e busca os detalhes do pedido por ID de referência. Fonte: https://github.com/cleitonleonel/Pyfood. Esse código é de terceiros e não foi verificado contra a documentação oficial.
- Tipos de aplicação (centralizado x distribuído): não encontrado.

### 1.3 Processo e prazo de homologação

Dados das fontes:

- O app precisa estar pronto antes da homologação. Os testes cobrem o app inteiro, não só as chamadas de API. Fonte: trecho do portal obtido via busca (https://developer.ifood.com.br/ e https://developer.ifood.com.br/en-US/docs/food/guides/modules/order/homologation).
- A conta precisa ser CNPJ. CPF não é aceito. Mesma fonte.
- O portal indica homologação em "cerca de uma semana" após a submissão, sem prazo fixo, podendo haver ajustes. Fonte: trecho de busca de https://developer.ifood.com.br/pt-BR/support/faq/ e https://developer.ifood.com.br/. Trate como estimativa do próprio portal, não como garantia.
- Cadastro no portal gera automaticamente uma loja de teste e um app de teste. Mesma fonte.
- CNAE ligado a tecnologia é citado como requisito. Fonte: busca sobre o portal. A confirmar.
- Depois de aprovado, a permissão de cada loja precisa ser aceita no Portal do Parceiro por um usuário gerencial, de preferência "Dono". Fonte: trecho de busca de https://developer.ifood.com.br/pt-BR/support/faq/.
- Módulo de Pedidos: critérios incluem conta CNPJ, código de produção testado no sandbox, loja de teste, e exibição de forma de pagamento, cupons (e quem arca com o custo) e observações de itens. Fonte: https://developer.ifood.com.br/en-US/docs/food/guides/modules/order/homologation (trecho de busca).
- Módulo Financeiro: exige homologação antes de produção, questionário e reunião com a equipe de integração, agendados por "Suporte > Chamados". Também cobra renovação automática de token, rate limiting com backoff e tratamento de erro. Fonte: https://developer.ifood.com.br/en-US/docs/guides/modules/financial/homologation (trecho de busca).
- Projeto de terceiros, de novembro de 2026, descreve um plano de homologação dos módulos Merchant, Catálogo, Review e Financeiro, com o Financeiro exigindo chamado separado. Fonte: https://github.com/nelsonboulangerie/django-shopman/pull/2622. Relato isolado, não oficial.
- Outro projeto relata que as rotas de loja de produção retornam 403 até o módulo Merchant ser homologado. Fonte: https://github.com/goaktech/goak-tech-deliveries-and-ads/pull/31. Relato isolado, não oficial.
- Lista pública de software houses e integradores já homologados existe, segundo a página de homologação. Fonte: https://developer.ifood.com.br/pt-BR/support/faq/ (trecho de busca).
- Quem pode ser integrador: não encontrado de forma explícita. O portal diz que o portal de Groceries/iFood Mercado é para sistemas de lojas desse modelo e White Label, e que a integração de Restaurantes tem fluxo separado ("Homologação de Restaurantes"). Fonte: https://developer.ifood.com.br/pt-BR/support/faq/ (trecho de busca). Confirmar se o Ladoces (confeitaria/doces, que é restaurante/food) entra no fluxo de Restaurantes.

### 1.4 Limites de requisição

- Não encontrado nas páginas acessíveis.
- O guia do Financeiro cita rate limiting com backoff como requisito de homologação, sem números. Fonte: https://developer.ifood.com.br/en-US/docs/guides/modules/financial/homologation (trecho de busca).

### 1.5 Custos e comissões para o desenvolvedor

- Não encontrado. Buscas sobre taxas para software houses não retornaram nada oficial.
- Confirmar no portal ou com a equipe de integração.

### 1.6 Quem pode ser software house integradora

- Há lista pública de integradores homologados. Fonte: https://developer.ifood.com.br/pt-BR/support/faq/ (trecho de busca). A lista em si não foi lida.
- Requisito de CNPJ para a conta de desenvolvedor, e pelo menos o app completo para homologar. Fonte acima.

---

## 2. 99Food (DiDi Food não apareceu nas buscas)

### 2.1 Existe API ou integração para parceiros?

Sim, há indícios fortes:

- A 99Food tem uma plataforma de desenvolvedores: https://developer-food.99app.com/. Leitura direta retornou página sem texto, então o conteúdo não foi verificado. Fonte da existência: resultado de busca.
- Segundo um fornecedor, o processo de integração inclui certificação, criação de um app de teste, depuração e aceitação, e existe ambiente sandbox. Fonte: resultado de busca que cita https://developer-food.99app.com/ (não lido diretamente).
- Vinculação de loja: o gestor cria um link de integração no Portal de Gestão da API, o lojista o acessa para autorizar, e a loja recebe um identificador "AppShopID" sem espaços. Fonte: resultado de busca sobre fornecedores, não verificado no portal oficial.
- Base.com descreve: cria-se a integração com o Shop ID e o ID da empresa (que fica em "Gerenciamento de aplicativo"), depois a conta é autorizada na página de login da 99Food, e isso só precisa ser feito na configuração inicial. Fonte: https://base.com/pt-BR/ajuda/kbc/2-integracoes-brasileiras/99food/ (trecho de busca).
- Central de ajuda da 99: menciona que "a API pode ser customizada pela loja", sem detalhes. Fonte: https://99app.com/99food/restaurantes/guias/como-vincular-minha-loja/ (trecho de busca).

### 2.2 Como virar parceiro integrador

- Não encontrado de forma clara. O caminho provável é pelo suporte da 99Food ou pelo Portal do Estabelecimento Parceiro. Confirmar.

### 2.3 Status no Brasil

- 99Food e Keeta concluíram a adesão ao padrão Open Delivery, segundo notícia de 03/11/2025. A notícia não cita o iFood nem descreve como um integrador acessa o padrão. Fonte: https://www.abcdacomunicacao.com.br/99food-e-keeta-concluem-integracao-ao-open-delivery/
- O Open Delivery é padrão aberto mantido pela Abrasel com desenvolvedores de software de restaurantes, segundo a mesma notícia. Isso é relevante porque sugere uma via de integração padronizada com a 99Food, sem depender de contrato individual. Confirmar a documentação e o processo de acesso ao padrão. Fonte: mesma URL.
- Keeta tem API no padrão Open Delivery, com webhook ou polling para eventos de pedido (PLACED). Fonte: https://api-docs.mykeeta.com/apis/opendelivery (trecho de busca). Não diz nada sobre o iFood.

### 2.4 Alternativas se não houver API pública

- Integração via sistema de gestão que já tem o acordo com a 99Food (ver seção 3). Essa é a alternativa mais realista hoje.
- Lançamento manual de pedidos no tablet ou painel da 99 (sem integração). Plano B.

---

## 3. Integradores e hubs

| Hub / sistema | O que faz com iFood / 99Food | Custo informado | Oferece API para terceiros? |
|---|---|---|---|
| Anota AI | Atendimento e automação para restaurantes. Foi financiada pelo iFood e, segundo a Crunchbase e a Startups, adquirida pelo iFood. Não foi encontrada integração com 99Food. | R$ 178,99/mês no plano anual, segundo Startups. Data não informada, então pode estar desatualizado. | Não encontrado. |
| Saipos | Recebe pedidos da 99Food automaticamente. A integração é solicitada pelo suporte da Saipos. | Planos a partir de R$ 240,79. A página não diz se a integração tem custo extra. Taxas da 99 "devem ser consultadas junto à equipe da 99 Food". | Há link "Seja um parceiro Saipos" com documentação de API de pedidos, mas não se viu relação com a 99Food. Fonte: https://saipos.com/integracoes/99-food |
| CardápioWeb | Módulo de marketplaces inclui a 99Food e faz a integração técnica. Não garante acesso liberado nem substitui os contratos de cada plataforma. | Conflito de fontes: página de ajuda diz R$ 29,99; resultado de busca diz R$ 19,90/mês. Confirmar. | Não encontrado. Fonte: https://ajuda.cardapioweb.com/automacao/integracoes/99-food.md e resultado de busca sobre marketplaces. |
| Alloy | Gerencia pedidos da 99Food no painel. | Não encontrado. | Não encontrado. Fonte: https://www.alloy.al/integracoes/99-food |
| BeeFood | Pedidos entram sem confirmação manual. | Não encontrado. | Não encontrado. Fonte: https://beefood.com.br/sistema-integrado-99food/ |
| ControleNaMão | Pedidos, cancelamentos parciais e reembolsos vão para o sistema. Faz parte dos planos Expansão e Avançado. | Não encontrado (planos sem valor lido). | Não encontrado. Fonte: https://controlenamao.com.br/blog/como-vender-na-99food/ |
| Consumer | Diz ter integração nativa com a 99Food via API. | Não encontrado. | Não encontrado. Fonte: resultado de busca sobre 99Food para restaurantes, https://consumer.com.br/99food-cadastro-restaurante |
| Rcky | API da 99Food envia pedidos ao sistema de gestão. | Não encontrado. | Não encontrado. Fonte: https://rcky.com.br/blog/99food-integracao/ |
| Deliverect | Integração com iFood ou 99Food não confirmada nas buscas. | Não encontrado. Página de preços existe, sem valores lidos. | Integração via contato direto. Fonte: https://www.deliverect.com/api-integrations |
| Base.com | Integra 99Food: importa pedidos e sincroniza preços e quantidades. | Não encontrado para a 99Food. | Não encontrado. Fonte: https://base.com/pt-BR/integracoes/99food/ |

Avaliação: usar um hub em vez de integrar direto faz sentido para ganhar tempo, porque cada um já tem a homologação e o acordo com a plataforma. A dúvida é se o hub oferece API aberta ao Ladoces. Nenhum dos encontrados confirmou isso. Se a API do hub não for aberta, o Ladoces ficaria preso ao hub. Antes de escolher, pedir proposta por escrito com: preço por loja, se existe API para terceiros, o que sincroniza (pedido, cardápio, preço, estoque, status) e quem é o titular da conta na plataforma.

---

## 4. Dados que trafegam e fluxo mínimo (MVP)

Dados que as fontes citam:

- Recebimento de pedido: presente em todos os integradores citados.
- Confirmação e cancelamento (incluindo cancelamento parcial e reembolso): citados por ControleNaMão e Rcky. Para o iFood, o guia de Pedidos menciona eventos; detalhe não verificado.
- Sincronização de cardápio e preços: citada por Base.com (preços e quantidades). Para o iFood, o módulo Catálogo existe; detalhe não verificado.
- Disponibilidade e estoque: citados como "controle de estoque" pela CardápioWeb, sem detalhe de sincronismo. Confirmar.
- Status de preparo e entrega: não encontrado nas fontes.
- Pausa e horário de funcionamento: módulo Merchant, segundo o projeto de terceiros e o trecho de homologação.

Fluxo mínimo sugerido para MVP, a confirmar com a documentação:

1. Loja ativa na plataforma, com vínculo autorizado pelo lojista.
2. Sincronizar catálogo (produtos, preços, opções). Para o Ladoces, isso é o cardápio de doces e encomendas.
3. Receber pedido por webhook ou polling, gravar no banco com o ID externo para não duplicar.
4. Aceitar ou recusar o pedido na tela do Ladoces, ou automaticamente.
5. Atualizar status (em preparo, pronto, saiu para entrega, entregue) e cancelar quando necessário.
6. Pausar a loja quando não houver capacidade.

Para encomenda com data de entrega (caso comum em confeitaria), é preciso confirmar se as plataformas aceitam pedido agendado. Não encontrado.

---

## 5. Riscos e plano B

Riscos:

- Dependência de aprovação: a homologação do iFood exige app pronto, conta CNPJ e loja de teste. Atraso ou reprovação travam tudo. Fonte: seção 1.3.
- Prazo: o portal fala em cerca de uma semana, mas há relatos de ajustes e de atraso em módulos novos. Fontes: seção 1.3 (projetos de terceiros).
- Termos de uso: não lidos. Não encontrado o texto dos termos para integradores. Ler antes de assinar.
- Taxa ao lojista: a 99 não informa taxa de integração. Hubs cobram mensalidade. Taxas de comissão por pedido da própria plataforma existem, mas não foram pesquisadas aqui.
- Mudança de API: houve migração de pos-api para Merchant-API, com prazo já vencido. Fonte: https://cloud.ifoodparceiros.com.br/integracaoapi_loja_parceira. Isso mostra que a API muda.
- Hub pode fechar, mudar preço ou se tornar concorrente (caso Anota AI, comprada pelo iFood, segundo fontes). Fonte: https://startups.com.br/negocios/exclusivo-ifood-compra-a-anota-ai-para-oferecer-atendimento-pelo-whatsapp/
- Pedido por encomenda e controle de estoque podem não existir no modelo das plataformas.

Plano B (sem integração):

- Cardápio próprio online (loja própria) com link de pedido.
- Pedido e acompanhamento pelo WhatsApp, com link de cardápio.
- Pagamento por Pix com QR Code ou chave, sem gateway obrigatório.
- Registro de pedido no próprio sistema, sem sincronização externa.

Esse plano não depende de aprovação de terceiros e pode ser entregue primeiro.

---

## 6. Recomendação final

Ordem sugerida:

1. Loja própria com cardápio e pedido por WhatsApp e Pix. Esforço: baixo. Não depende de nada externo, dá controle do cliente e serve de base para qualquer integração depois.
2. Integração com iFood e 99Food por um hub que já tenha homologação e acordo com as plataformas, desde que ofereça API ou exportação aberta ao Ladoces. Esforço: médio. Antes de fechar, pedir proposta por escrito (ver seção 3).
3. Integração direta com o iFood Merchant API, se o volume justificar. Esforço: alto. Exige CNPJ, app pronto, homologação e manutenção contínua.
4. 99Food direta, via Open Delivery ou portal de parceiros, depois do passo 2 e apenas se confirmada a documentação. Esforço: médio a alto, dependendo do que a 99 publicar.

Pontos a confirmar antes de decidir (não encontrados nas fontes acessíveis):

- Documentação completa de autenticação, tipos de aplicação, webhooks e limites do iFood Merchant API (logado no portal).
- Se o Ladoces entra no fluxo de Restaurantes ou de Groceries do iFood.
- Custos e comissões para software house no iFood e na 99.
- Processo de integrador na 99Food e acesso ao Open Delivery.
- Se o hub escolhido oferece API aberta para o Ladoces.
- Termos de uso para integradores de ambas as plataformas.
