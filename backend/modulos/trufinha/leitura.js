'use strict';
/**
 * Ferramentas de LEITURA da Trufinha. Executam direto, sempre com o organization_id da sessão,
 * chamando os serviços dos módulos quando existem. Saída limitada (100 linhas por página) e filtrada por
 * paraOModelo (sem hash, token, segredo). Nunca expõe usuários do sistema nem logs de acesso.
 */
const { regraDeNegocio } = require('../../utils/http');
const { idDoParametro } = require('../../middlewares/tenant');
const insumos = require('../insumos/servico');
const receitas = require('../receitas/servico');
const produtos = require('../produtos/servico');
const clientes = require('../clientes/servico');
const pedidos = require('../pedidos/servico');
const lotes = require('../lotes/servico');
const estoque = require('../estoque/servico');
const relatorios = require('../relatorios/servico');
const calc = require('../relatorios/calculo');
const { MAX_LINHAS } = require('./util');

const str = (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 100) : undefined);
const LIMITE = String(MAX_LINHAS);
const pagina = (a) => String(Number.isSafeInteger(a.pagina) && a.pagina > 0 ? a.pagina : 1);

function idObrigatorio(v, nome = 'id') {
  const id = idDoParametro(v);
  if (id === null) throw regraDeNegocio(`Informe o ${nome} (número inteiro).`);
  return id;
}

const S = { type: 'string' };
const N = { type: 'integer' };
const obj = (properties = {}, required = []) => ({ type: 'object', properties, ...(required.length ? { required } : {}) });

const LEITURAS = {
  listar_insumos: {
    descricao: 'Lista insumos da despensa (ingredientes, embalagens, utensílios) com preço da embalagem em centavos, custo por unidade e saldo de estoque. Use busca por nome.',
    parametros: obj({ busca: S, pagina: N }),
    async executar({ pool, organizationId }, a) {
      const c = insumos.validarConsulta({ q: str(a.busca), limit: LIMITE, page: pagina(a) });
      const r = await insumos.listarInsumos(pool, organizationId, c);
      return { total: r.total, itens: r.items };
    },
  },
  listar_receitas: {
    descricao: 'Lista receitas (nome, categoria, rendimento, custo unitário em centavos). Para ingredientes de uma receita use buscar_receita.',
    parametros: obj({ busca: S, pagina: N }),
    async executar({ pool, organizationId }, a) {
      const c = receitas.validarConsulta({ q: str(a.busca), limit: LIMITE, page: pagina(a) });
      const r = await receitas.listarReceitas(pool, organizationId, c);
      return { total: r.total, itens: r.items };
    },
  },
  buscar_receita: {
    descricao: 'Detalhe de uma receita: ingredientes (com ids de insumo), opções e ficha de custo.',
    parametros: obj({ id: N }, ['id']),
    async executar({ pool, organizationId }, a) {
      const r = await receitas.buscarReceita(pool, organizationId, idObrigatorio(a.id));
      if (!r) throw regraDeNegocio('Receita não encontrada.', 404);
      return r;
    },
  },
  listar_produtos: {
    descricao: 'Lista sabores/produtos vendáveis com preço em centavos, categoria, custo e se estão ativos. Use busca por nome.',
    parametros: obj({ busca: S, pagina: N, incluir_inativos: { type: 'boolean' } }),
    async executar({ pool, organizationId }, a) {
      const c = produtos.validarConsulta({ q: str(a.busca), limit: LIMITE, page: pagina(a), ativo: a.incluir_inativos ? 'todos' : 'true' });
      const r = await produtos.listarProdutos(pool, organizationId, c);
      return { total: r.total, itens: r.items };
    },
  },
  buscar_produto: {
    descricao: 'Detalhe de um sabor/produto pelo id.',
    parametros: obj({ id: N }, ['id']),
    async executar({ pool, organizationId }, a) {
      const r = await produtos.buscarProduto(pool, organizationId, idObrigatorio(a.id));
      if (!r) throw regraDeNegocio('Produto não encontrado.', 404);
      return r;
    },
  },
  listar_pedidos: {
    descricao: 'Lista pedidos e encomendas. Filtros: entrega_de/entrega_ate (ISO com fuso, ex. 2026-12-20T00:00:00-03:00), status (recebido, sinal_pago, em_producao, pronto, entregue, cancelado; pode separar por vírgula), cliente_id, numero.',
    parametros: obj({ entrega_de: S, entrega_ate: S, status: S, cliente_id: N, numero: N, pagina: N }),
    async executar({ pool, organizationId }, a) {
      const q = { limit: LIMITE, page: pagina(a), ordem: 'entrega', direcao: 'asc' };
      if (str(a.entrega_de)) q.entrega_de = a.entrega_de;
      if (str(a.entrega_ate)) q.entrega_ate = a.entrega_ate;
      if (str(a.status)) q.status = a.status.replace(/\s/g, '');
      if (a.cliente_id !== undefined && a.cliente_id !== null) q.customer_id = String(idObrigatorio(a.cliente_id, 'cliente_id'));
      if (a.numero !== undefined && a.numero !== null) q.q = String(a.numero);
      const consulta = pedidos.validarConsulta(q);
      const r = await pedidos.listarPedidos(pool, organizationId, consulta);
      return { total: r.total, itens: r.items };
    },
  },
  buscar_pedido: {
    descricao: 'Detalhe de um pedido/encomenda pelo id (itens, pagamentos, valores).',
    parametros: obj({ id: N }, ['id']),
    async executar({ pool, organizationId, papel }, a) {
      const r = await pedidos.buscarPedido(pool, organizationId, idObrigatorio(a.id), { papel });
      if (!r) throw regraDeNegocio('Pedido não encontrado.', 404);
      return r;
    },
  },
  listar_clientes: {
    descricao: 'Busca clientes por nome, telefone ou e-mail.',
    parametros: obj({ busca: S, pagina: N }),
    async executar({ pool, organizationId }, a) {
      const c = clientes.validarConsulta({ q: str(a.busca), limit: LIMITE, page: pagina(a) });
      const r = await clientes.listarClientes(pool, organizationId, c);
      return { total: r.total, itens: r.items };
    },
  },
  buscar_cliente: {
    descricao: 'Detalhe de um cliente pelo id.',
    parametros: obj({ id: N }, ['id']),
    async executar({ pool, organizationId }, a) {
      const r = await clientes.buscarCliente(pool, organizationId, idObrigatorio(a.id));
      if (!r) throw regraDeNegocio('Cliente não encontrada.', 404);
      return r;
    },
  },
  consultar_fidelidade: {
    descricao: 'Cartão fidelidade (selos) de uma cliente do clube, por nome ou WhatsApp. Só consulta; não altera selos.',
    parametros: obj({ busca: S }, ['busca']),
    async executar({ pool, organizationId }, a) {
      const busca = str(a.busca);
      if (!busca) throw regraDeNegocio('Informe o nome ou WhatsApp.');
      const padrao = `%${busca.replace(/[!%_]/g, '!$&')}%`;
      const { rows } = await pool.query(
        `SELECT nome, whatsapp, selos_atuais, total_selos_historico, total_resgates, ultima_pontuacao_em
           FROM fidelidade_clientes
          WHERE organization_id = $1 AND (nome ILIKE $2 ESCAPE '!' OR whatsapp ILIKE $2 ESCAPE '!')
          ORDER BY nome LIMIT ${MAX_LINHAS}`,
        [organizationId, padrao]
      );
      const cfg = await pool.query(
        'SELECT nome_promocao, selos_necessarios, descricao_premio FROM fidelidade_config WHERE organization_id = $1',
        [organizationId]
      );
      return { regra: cfg.rows[0] || null, cartoes: rows };
    },
  },
  listar_lotes: {
    descricao: 'Lotes de produção do freezer (sabor, código do lote, quantidade, fabricação, validade). Opcional: produto_id.',
    parametros: obj({ produto_id: N }),
    async executar({ pool, organizationId }, a) {
      const produtoId = a.produto_id ? idObrigatorio(a.produto_id, 'produto_id') : null;
      const lista = await lotes.listarLotes(pool, organizationId, produtoId);
      return {
        itens: lista.map((l) => ({
          id: l.id, produto_id: l.product_id ?? l.produto_id, sabor: l.sabor_nome ?? l.sabor, codigo_lote: l.codigo_lote,
          quantidade: l.quantidade, fabricado_em: l.fabricado_em, validade_em: l.validade_em,
          alergenos: l.alergenos, cadastrados: l.cadastrados,
        })),
      };
    },
  },
  listar_gastos: {
    descricao: 'Gastos extras e compras do mês (AAAA-MM; sem mês = mês atual): data, descrição, categoria e valor em centavos, com total.',
    parametros: obj({ mes: S }),
    async executar({ pool, organizationId }, a) {
      let mes = str(a.mes);
      if (!mes) mes = (await pool.query("SELECT to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM') AS mes")).rows[0].mes;
      if (!calc.mesValido(mes)) throw regraDeNegocio('Mês inválido: use AAAA-MM.');
      const { de, ate } = calc.limitesDoMes(mes);
      const total = await pool.query(
        'SELECT count(*)::int AS n, COALESCE(sum(valor_centavos), 0)::bigint AS soma FROM gastos_extras WHERE organization_id = $1 AND data BETWEEN $2::date AND $3::date',
        [organizationId, de, ate]
      );
      const { rows } = await pool.query(
        `SELECT id, data::text AS data, descricao, categoria, valor_centavos, origem_tipo
           FROM gastos_extras WHERE organization_id = $1 AND data BETWEEN $2::date AND $3::date
          ORDER BY data DESC, id DESC LIMIT ${MAX_LINHAS}`,
        [organizationId, de, ate]
      );
      return { mes, quantidade: total.rows[0].n, total_centavos: Number(total.rows[0].soma), itens: rows.map((r) => ({ ...r, valor_centavos: Number(r.valor_centavos) })) };
    },
  },
  resumo_financeiro: {
    descricao: 'Faturamento, custos e lucro de um mês (AAAA-MM; sem mês = atual) e dos meses anteriores. Conta como venda: pedido não cancelado E (entregue OU totalmente pago).',
    parametros: obj({ mes: S, meses: N }),
    async executar({ pool, organizationId }, a) {
      const qtd = a.meses ? Math.min(Math.max(Number(a.meses) || 1, 1), 12) : 1;
      return relatorios.financeiro(pool, organizationId, str(a.mes), String(qtd));
    },
  },
  resumo_do_periodo: {
    descricao: 'Para onde foi o dinheiro entre duas datas (AAAA-MM-DD): faturamento, ingredientes, embalagem, mão de obra, horas de produção, descontos dados, cupom, taxas e repasse da 99, perdas, prêmios, lucro, e ingredientes em reais: comprado, usado e o que ainda há em estoque.',
    parametros: obj({ de: S, ate: S }, ['de', 'ate']),
    async executar({ pool, organizationId }, a) {
      return relatorios.resumoDoPeriodo(pool, organizationId, str(a.de), str(a.ate));
    },
  },
  resumo_do_dia: {
    descricao: 'Painel de um dia (AAAA-MM-DD; sem data = hoje): vendas do dia e do mês, sabor campeão, encomendas próximas, alertas de estoque.',
    parametros: obj({ dia: S }),
    async executar({ pool, organizationId, papel }, a) {
      return relatorios.inicio(pool, organizationId, papel, str(a.dia));
    },
  },
  consultar_estoque: {
    descricao: 'Saldos de estoque: item=insumo (na unidade base, com mínimo) ou item=sabor (unidades prontas no freezer). so_baixos=true traz só os que estão no mínimo ou abaixo.',
    parametros: obj({ item: { type: 'string', enum: ['insumo', 'sabor'] }, busca: S, so_baixos: { type: 'boolean' }, pagina: N }, ['item']),
    async executar({ pool, organizationId }, a) {
      if (a.item !== 'sabor') {
        const r = await estoque.saldos(pool, organizationId, {
          q: str(a.busca) ?? null, abaixoDoMinimo: a.so_baixos ? true : null, page: Number(pagina(a)), limit: MAX_LINHAS,
        });
        return { total: r.total, itens: r.items };
      }
      const termo = (str(a.busca) ?? '').toLowerCase();
      const { items } = await estoque.listarProdutosProntos(pool, organizationId);
      const lista = items.filter((i) => i.nome.toLowerCase().includes(termo) && (!a.so_baixos || i.estoque_baixo));
      const inicio = (Number(pagina(a)) - 1) * MAX_LINHAS;
      return { total: lista.length, itens: lista.slice(inicio, inicio + MAX_LINHAS) };
    },
  },
  listar_acoes_recentes: {
    descricao: 'Últimas ações da Trufinha já executadas (para escolher qual desfazer com desfazer_acao).',
    parametros: obj({}),
    async executar({ pool, organizationId, userId, papel }) {
      const { rows } = await pool.query(
        `SELECT id, ferramenta, resumo, executada_em FROM trufinha_acoes
          WHERE organization_id = $1 AND (user_id = $2 OR $3) AND status = 'executada' AND ferramenta <> 'desfazer_acao'
            AND criada_em > now() - interval '30 days'
          ORDER BY id DESC LIMIT 20`,
        [organizationId, userId, papel === 'owner']
      );
      return { itens: rows };
    },
  },
};

module.exports = { LEITURAS };
