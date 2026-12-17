import { describe, it, expect } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { USUARIO_ATENDENTE } from '../casca/auxiliaresTeste';
import { chamadasDe, insumo, paginaDe, prepararTela, sessaoLogada, ultimaChamadaDe } from './auxiliaresTeste';
import { rotas } from './rotas';

const FARINHA = insumo({ id: 1, nome: 'Farinha de trigo', saldo_base: 2000, estoque_baixo: false });
const LEITE = insumo({
  id: 2,
  nome: 'Leite condensado',
  alergenos: ['leite'],
  saldo_base: 1000,
  estoque_minimo_base: 1500,
  estoque_baixo: true,
});
const SACO = insumo({
  id: 3,
  nome: 'Saquinho para dindin',
  tipo: 'embalagem',
  unidade_base: 'un',
  tamanho_embalagem_base: 100,
  preco_embalagem_centavos: 1200,
  custo_por_unidade_base: '12.0000',
  alergenos: [],
  estoque_minimo_base: 0,
  saldo_base: 200,
});
const ESPATULA = insumo({
  id: 4,
  nome: 'Espátula de silicone',
  tipo: 'utensilio',
  unidade_base: 'un',
  tamanho_embalagem_base: 1,
  preco_embalagem_centavos: 2800,
  custo_por_unidade_base: '2800.0000',
  alergenos: [],
  estoque_minimo_base: 0,
  saldo_base: 2,
});

const DINDIN_NINHO = {
  id: 10,
  nome: 'Dindin Ninho com Nutella',
  categoria: 'Gourmet',
  preco_centavos: 800,
  preco_99food_centavos: 1100,
  foto: null,
  recipe_id: 7,
  estoque_minimo: 15,
  saldo_unidades: 12,
  estoque_baixo: true,
  validade_dias: 45,
  lotes: [{ quantidade: 12, fabricado_em: '2020-01-01', validade_em: '2020-02-15' }],
};
const DINDIN_MORANGO = {
  id: 11,
  nome: 'Dindin Morango',
  categoria: 'Clássico',
  preco_centavos: 600,
  preco_99food_centavos: null,
  foto: null,
  recipe_id: null,
  estoque_minimo: 0,
  saldo_unidades: 25,
  estoque_baixo: false,
};

describe('Despensa (antiga tela de Insumos)', () => {
  it('registra a rota /despensa no menu com o rótulo Despensa e mantém /insumos como redirecionamento', () => {
    const despensa = rotas.find((r) => r.caminho === '/despensa');
    expect(despensa?.menu?.rotulo).toBe('Despensa');
    const antiga = rotas.find((r) => r.caminho === '/insumos');
    expect(antiga).toBeDefined();
    expect(antiga?.menu).toBeUndefined();
  });

  it('mostra cartões com preço, custo por unidade, estoque e o alerta "Estoque Baixo" (atual <= mínimo)', async () => {
    prepararTela({ ...sessaoLogada(), 'GET /insumos': paginaDe([FARINHA, LEITE, SACO, ESPATULA]) });
    const leite = await screen.findByRole('article', { name: 'Leite condensado' });
    expect(within(leite).getByText('Estoque baixo')).toBeInTheDocument();
    expect(within(leite).getByText(/mín\. 1,5 kg/)).toBeInTheDocument();
    const farinha = screen.getByRole('article', { name: 'Farinha de trigo' });
    expect(within(farinha).queryByText('Estoque baixo')).not.toBeInTheDocument();
    const saco = screen.getByRole('article', { name: 'Saquinho para dindin' });
    expect(within(saco).getByText('Embalagem')).toBeInTheDocument();
    expect(within(saco).getByText('R$ 0,1200 por un')).toBeInTheDocument();
    const espatula = screen.getByRole('article', { name: 'Espátula de silicone' });
    expect(within(espatula).getByText('Utensílio')).toBeInTheDocument();
  });

  it('o aviso no topo conta os itens com estoque baixo e leva ao filtro', async () => {
    const registro = prepararTela({ ...sessaoLogada(), 'GET /insumos': paginaDe([FARINHA, LEITE]) });
    fireEvent.click(await screen.findByRole('button', { name: /1 item com Estoque baixo/ }));
    await waitFor(() => expect(ultimaChamadaDe(registro, 'GET')?.params?.estoque_baixo).toBe('true'));
  });

  it('os filtros Ingredientes, Embalagens e Utensílios pedem só aquele tipo, e a busca vai em q', async () => {
    const registro = prepararTela({ ...sessaoLogada(), 'GET /insumos': paginaDe([FARINHA, SACO, ESPATULA]) });
    await screen.findByRole('article', { name: 'Farinha de trigo' });
    fireEvent.click(screen.getByRole('button', { name: 'Embalagens' }));
    await waitFor(() => expect(ultimaChamadaDe(registro, 'GET')?.params?.tipo).toBe('embalagem'));
    fireEvent.click(screen.getByRole('button', { name: 'Utensílios' }));
    await waitFor(() => expect(ultimaChamadaDe(registro, 'GET')?.params?.tipo).toBe('utensilio'));
    fireEvent.change(screen.getByLabelText('Buscar pelo nome'), { target: { value: 'saq' } });
    await waitFor(() => expect(ultimaChamadaDe(registro, 'GET')?.params?.q).toBe('saq'), { timeout: 2000 });
    expect(chamadasDe(registro, 'GET').every((c) => c.params?.limit === 100)).toBe(true);
  });

  it('lista vazia convida a cadastrar o primeiro item', async () => {
    prepararTela({ ...sessaoLogada(), 'GET /insumos': paginaDe([]) });
    expect(await screen.findByRole('button', { name: 'Cadastrar o primeiro item' })).toBeInTheDocument();
  });

  it('staff lê a despensa, sem Novo item, Comprar/Repor, Editar nem Desativar', async () => {
    prepararTela({ ...sessaoLogada(USUARIO_ATENDENTE), 'GET /insumos': paginaDe([LEITE]) });
    await screen.findByRole('article', { name: 'Leite condensado' });
    expect(screen.queryByRole('button', { name: 'Novo item' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Comprar \/ Repor/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Editar/ })).not.toBeInTheDocument();
  });

  it('o formulário de novo item tem a escolha Ingrediente, Embalagem ou Utensílio e envia o tipo', async () => {
    const registro = prepararTela({
      ...sessaoLogada(),
      'GET /insumos': paginaDe([FARINHA]),
      'POST /insumos': { status: 201, corpo: SACO },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Novo item' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Novo item da despensa' });
    fireEvent.click(within(dialogo).getByRole('radio', { name: 'Embalagem' }));
    fireEvent.change(within(dialogo).getByLabelText('Nome do item'), { target: { value: 'Saquinho para dindin' } });
    fireEvent.change(within(dialogo).getByLabelText('Quantidade'), { target: { value: '100' } });
    fireEvent.change(within(dialogo).getByLabelText('Unidade'), { target: { value: 'un' } });
    fireEvent.change(within(dialogo).getByLabelText('Preço da embalagem (R$)'), { target: { value: '1200' } });
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Cadastrar item' }));
    await waitFor(() => expect(ultimaChamadaDe(registro, 'POST')?.corpo).toMatchObject({ tipo: 'embalagem', preco: '12,00' }));
  });

  it('cadastrar Utensílio marca o lançamento no financeiro por padrão e envia registrar_financeiro, data_compra e valor_compra_centavos', async () => {
    const registro = prepararTela({
      ...sessaoLogada(),
      'GET /insumos': paginaDe([FARINHA]),
      'POST /insumos': { status: 201, corpo: ESPATULA },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Novo item' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Novo item da despensa' });
    const checkboxFin = within(dialogo).getByRole('checkbox', { name: 'Contabilizar compra no Financeiro do mês' });
    expect(checkboxFin).not.toBeChecked();

    fireEvent.click(within(dialogo).getByRole('radio', { name: 'Utensílio' }));
    expect(checkboxFin).toBeChecked();

    fireEvent.change(within(dialogo).getByLabelText('Nome do item'), { target: { value: 'Espátula de silicone' } });
    fireEvent.change(within(dialogo).getByLabelText('Quantidade'), { target: { value: '1' } });
    fireEvent.change(within(dialogo).getByLabelText('Unidade'), { target: { value: 'un' } });
    fireEvent.change(within(dialogo).getByLabelText('Preço da embalagem (R$)'), { target: { value: '2800' } });
    fireEvent.change(within(dialogo).getByLabelText('Data da compra'), { target: { value: '2026-11-10' } });
    expect(within(dialogo).getByLabelText('Valor da compra')).toHaveValue('28,00');

    fireEvent.click(within(dialogo).getByRole('button', { name: 'Cadastrar item' }));
    await waitFor(() => expect(ultimaChamadaDe(registro, 'POST')).toBeDefined());
    expect(ultimaChamadaDe(registro, 'POST')?.corpo).toEqual({
      nome: 'Espátula de silicone',
      tipo: 'utensilio',
      embalagem: { quantidade: '1', unidade: 'un' },
      preco: '28,00',
      alergenos: [],
      registrar_financeiro: true,
      data_compra: '2026-11-10',
      valor_compra_centavos: 2800,
    });
  });

  it('preenche o formulário de novo item com o AssistenteIA', async () => {
    prepararTela({
      ...sessaoLogada(),
      'GET /insumos': paginaDe([FARINHA]),
      'POST /ia/preencher': {
        status: 200,
        corpo: {
          modo: 'local',
          aviso: null,
          tipo: 'insumo',
          sugestao: {
            nome: 'Espátula de silicone',
            tipo: 'utensilio',
            quantidade_embalagem: 1,
            unidade: 'un',
            preco_centavos: 2800,
            estoque_inicial: 2,
            alergenos: [],
          },
        },
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Novo item' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Novo item da despensa' });
    fireEvent.click(within(dialogo).getByRole('button', { name: /Preencher com IA/ }));
    fireEvent.change(within(dialogo).getByLabelText('Descreva o item da despensa'), {
      target: { value: 'Espátula de silicone 1 un R$ 28,00 tenho 2' },
    });
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Preencher campos' }));
    fireEvent.click(await within(dialogo).findByRole('button', { name: 'Preencher o formulário' }));
    await waitFor(() => expect(within(dialogo).getByLabelText('Nome do item')).toHaveValue('Espátula de silicone'));
    expect(within(dialogo).getByRole('radio', { name: 'Utensílio' })).toBeChecked();
    expect(within(dialogo).getByLabelText('Quantidade')).toHaveValue('1');
    expect(within(dialogo).getByLabelText('Unidade')).toHaveValue('un');
    expect(within(dialogo).getByLabelText('Preço da embalagem (R$)')).toHaveValue('28,00');
    expect(within(dialogo).getByLabelText('Quanto tem agora')).toHaveValue('2');
    expect(within(dialogo).getByRole('checkbox', { name: 'Contabilizar compra no Financeiro do mês' })).toBeChecked();
    expect(within(dialogo).getByLabelText('Valor da compra')).toHaveValue('56,00');
  });

  it('estoque atual informado vira um movimento de entrada no livro de estoque', async () => {
    const registro = prepararTela({
      ...sessaoLogada(),
      'GET /insumos': paginaDe([FARINHA]),
      'POST /insumos': { status: 201, corpo: { ...FARINHA, id: 9, nome: 'Oreo' } },
      'POST /estoque/movimentos': { status: 201, corpo: {} },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Novo item' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Novo item da despensa' });
    fireEvent.change(within(dialogo).getByLabelText('Nome do item'), { target: { value: 'Oreo' } });
    fireEvent.change(within(dialogo).getByLabelText('Quantidade'), { target: { value: '90' } });
    fireEvent.change(within(dialogo).getByLabelText('Preço da embalagem (R$)'), { target: { value: '299' } });
    fireEvent.change(within(dialogo).getByLabelText('Quanto tem agora'), { target: { value: '450' } });
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Cadastrar item' }));
    await waitFor(() =>
      expect(ultimaChamadaDe(registro, 'POST', '/estoque/movimentos')?.corpo).toEqual({
        item_id: 9,
        tipo: 'entrada',
        quantidade: '450',
        unidade: 'g',
      })
    );
  });

  it('Comprar / Repor registra entrada no estoque com lançamento financeiro por padrão', async () => {
    const registro = prepararTela({
      ...sessaoLogada(),
      'GET /insumos': paginaDe([FARINHA]),
      'POST /estoque/movimentos': { status: 201, corpo: { id: 33 } },
    });
    const cartao = await screen.findByRole('article', { name: 'Farinha de trigo' });
    fireEvent.click(within(cartao).getByRole('button', { name: /\+ Comprar \/ Repor/ }));
    const dialogo = await screen.findByRole('dialog', { name: 'Comprar ou repor Farinha de trigo' });

    const checkboxFin = within(dialogo).getByRole('checkbox', { name: 'Lançar compra no financeiro do mês' });
    expect(checkboxFin).toBeChecked();
    expect(within(dialogo).getByLabelText('Valor da compra')).toHaveValue('12,50');

    // 2 embalagens de 1,5 kg = 3 kg por R$ 25,00 (2500 centavos)
    fireEvent.click(within(dialogo).getByRole('button', { name: '2 embs.' }));
    expect(within(dialogo).getByLabelText('Quantidade')).toHaveValue('3');
    expect(within(dialogo).getByLabelText('Unidade')).toHaveValue('kg');
    expect(within(dialogo).getByLabelText('Valor da compra')).toHaveValue('25,00');

    fireEvent.change(within(dialogo).getByLabelText('Data da compra'), { target: { value: '2026-11-12' } });
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Confirmar reposição' }));

    await waitFor(() => expect(ultimaChamadaDe(registro, 'POST', '/estoque/movimentos')).toBeDefined());
    expect(ultimaChamadaDe(registro, 'POST', '/estoque/movimentos')?.corpo).toEqual({
      item_id: 1,
      tipo: 'entrada',
      quantidade: '3',
      unidade: 'kg',
      registrar_financeiro: true,
      valor_centavos: 2500,
      data_compra: '2026-11-12',
    });
  });

  it('Comprar / Repor sem marcar o financeiro envia apenas a entrada no estoque', async () => {
    const registro = prepararTela({
      ...sessaoLogada(),
      'GET /insumos': paginaDe([FARINHA]),
      'POST /estoque/movimentos': { status: 201, corpo: { id: 34 } },
    });
    const cartao = await screen.findByRole('article', { name: 'Farinha de trigo' });
    fireEvent.click(within(cartao).getByRole('button', { name: /\+ Comprar \/ Repor/ }));
    const dialogo = await screen.findByRole('dialog', { name: 'Comprar ou repor Farinha de trigo' });

    fireEvent.click(within(dialogo).getByRole('checkbox', { name: 'Lançar compra no financeiro do mês' }));
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Confirmar reposição' }));

    await waitFor(() => expect(ultimaChamadaDe(registro, 'POST', '/estoque/movimentos')).toBeDefined());
    expect(ultimaChamadaDe(registro, 'POST', '/estoque/movimentos')?.corpo).toEqual({
      item_id: 1,
      tipo: 'entrada',
      quantidade: '1.5',
      unidade: 'kg',
    });
  });
});

describe('Freezer (/freezer)', () => {
  it('lista sabores prontos com saldo, alerta de estoque baixo e registra Produzi com baixa de insumos', async () => {
    const registro = prepararTela({
      ...sessaoLogada(),
      'GET /insumos': paginaDe([FARINHA]),
      'GET /estoque/produtos': { status: 200, corpo: { items: [{ ...DINDIN_NINHO, minutos_unidade: 6 }, DINDIN_MORANGO], total: 2 } },
      'POST /estoque/produtos/movimentos': {
        status: 201,
        corpo: { movimento: { id: 50, tipo: 'producao', delta_base: 15 }, saldo_unidades: 27 },
      },
    }, false, '/freezer');

    const cardNinho = await screen.findByRole('article', { name: 'Dindin Ninho com Nutella' });
    expect(within(cardNinho).getByTestId('saldo-produto-10')).toHaveTextContent('12 un');
    expect(within(cardNinho).getByText('Estoque baixo')).toBeInTheDocument();
    expect(screen.getByTestId('total-dindin-freezer')).toHaveTextContent('37 un');
    expect(within(cardNinho).getByText('12 un · vence 15/02/2020')).toBeInTheDocument();
    expect(within(cardNinho).getByText('(vencido)')).toBeInTheDocument();

    fireEvent.click(within(cardNinho).getByRole('button', { name: /^Produzi/ }));
    const dialogo = await screen.findByRole('dialog', { name: 'Registrar produção de Dindin Ninho com Nutella' });
    const checkboxBaixar = within(dialogo).getByRole('checkbox', { name: 'Baixar ingredientes da despensa' });
    expect(checkboxBaixar).toBeChecked();
    fireEvent.change(within(dialogo).getByLabelText('Quantas unidades produziu?'), { target: { value: '15' } });
    expect(within(dialogo).getByText('Em branco, vale o tempo da receita: 90 min.')).toBeInTheDocument();
    expect(within(dialogo).getByLabelText('Dura (dias)')).toHaveValue('45');
    fireEvent.change(within(dialogo).getByLabelText('Produzido em'), { target: { value: '2026-01-10' } });
    expect(within(dialogo).getByText('24/02/2026')).toBeInTheDocument();
    fireEvent.change(within(dialogo).getByLabelText('Horas'), { target: { value: '1' } });
    fireEvent.change(within(dialogo).getByLabelText('Minutos'), { target: { value: '20' } });
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Registrar produção' }));

    await waitFor(() => expect(ultimaChamadaDe(registro, 'POST', '/estoque/produtos/movimentos')).toBeDefined());
    expect(ultimaChamadaDe(registro, 'POST', '/estoque/produtos/movimentos')?.corpo).toEqual({
      gerar_etiquetas: true,
      product_id: 10,
      tipo: 'producao',
      quantidade: 15,
      minutos_producao: 80,
      fabricado_em: '2026-01-10',
      validade_dias: 45,
      baixar_insumos: true,
    });
  });

  it('a dona liga "vender mesmo faltando insumo"; a atendente não vê a opção', async () => {
    const roteiro = {
      'GET /insumos': paginaDe([]),
      'GET /estoque/produtos': { status: 200, corpo: { items: [DINDIN_NINHO], total: 1 } },
      'GET /estoque/configuracao': { status: 200, corpo: { permite_negativo: false } },
      'PUT /estoque/configuracao': { status: 200, corpo: { permite_negativo: true } },
    };
    const registro = prepararTela({ ...sessaoLogada(), ...roteiro }, false, '/freezer');
    const opcao = await screen.findByRole('checkbox', { name: 'Vender mesmo faltando insumo na Despensa' });
    expect(opcao).not.toBeChecked();
    fireEvent.click(opcao);
    await waitFor(() => expect(opcao).toBeChecked());
    expect(ultimaChamadaDe(registro, 'PUT', '/estoque/configuracao')?.corpo).toEqual({ permite_negativo: true });
    cleanup();

    const daAtendente = prepararTela({ ...sessaoLogada(USUARIO_ATENDENTE), ...roteiro }, false, '/freezer');
    await screen.findByRole('article', { name: 'Dindin Ninho com Nutella' });
    expect(screen.queryByRole('checkbox', { name: /faltando insumo/ })).not.toBeInTheDocument();
    expect(ultimaChamadaDe(daAtendente, 'GET', '/estoque/configuracao')).toBeUndefined();
  });

  it('registra perda e exige motivo para ajuste no freezer', async () => {
    const registro = prepararTela({
      ...sessaoLogada(),
      'GET /insumos': paginaDe([]),
      'GET /estoque/produtos': { status: 200, corpo: { items: [DINDIN_NINHO], total: 1 } },
      'POST /estoque/produtos/movimentos': {
        status: 201,
        corpo: { movimento: { id: 51, tipo: 'ajuste', delta_base: -2 }, saldo_unidades: 10 },
      },
    }, false, '/freezer');
    const card = await screen.findByRole('article', { name: 'Dindin Ninho com Nutella' });
    fireEvent.click(within(card).getByRole('button', { name: /^Perda ou ajuste/ }));

    const dialogo = await screen.findByRole('dialog', { name: 'Registrar perda ou ajuste de Dindin Ninho com Nutella' });
    fireEvent.click(within(dialogo).getByRole('radio', { name: 'Ajuste de contagem' }));
    fireEvent.change(within(dialogo).getByLabelText('Quantidade (un)'), { target: { value: '2' } });
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Confirmar movimento' }));
    expect(await within(dialogo).findByText('Para ajuste de contagem, informe o motivo.')).toBeInTheDocument();

    fireEvent.change(within(dialogo).getByLabelText('Motivo do ajuste'), { target: { value: 'Contagem do freezer' } });
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Confirmar movimento' }));

    await waitFor(() => expect(ultimaChamadaDe(registro, 'POST', '/estoque/produtos/movimentos')).toBeDefined());
    expect(ultimaChamadaDe(registro, 'POST', '/estoque/produtos/movimentos')?.corpo).toEqual({
      product_id: 10,
      tipo: 'ajuste',
      quantidade: 2,
      sentido: 'reducao',
      motivo: 'Contagem do freezer',
    });
  });

  it('atualiza o estoque mínimo de um sabor via PATCH /estoque/produtos/:id/minimo', async () => {
    const registro = prepararTela({
      ...sessaoLogada(),
      'GET /insumos': paginaDe([]),
      'GET /estoque/produtos': { status: 200, corpo: { items: [DINDIN_NINHO], total: 1 } },
      'PATCH /estoque/produtos/10/minimo': { status: 200, corpo: { id: 10, estoque_minimo: 20 } },
    }, false, '/freezer');
    const card = await screen.findByRole('article', { name: 'Dindin Ninho com Nutella' });
    fireEvent.click(within(card).getByRole('button', { name: 'Definir estoque mínimo de Dindin Ninho com Nutella' }));
    fireEvent.change(within(card).getByLabelText('Estoque mínimo (un)'), { target: { value: '20' } });
    fireEvent.click(within(card).getByRole('button', { name: 'Salvar mínimo' }));

    await waitFor(() => expect(ultimaChamadaDe(registro, 'PATCH', '/estoque/produtos/10/minimo')).toBeDefined());
    expect(ultimaChamadaDe(registro, 'PATCH', '/estoque/produtos/10/minimo')?.corpo).toEqual({ estoque_minimo: 20 });
  });

  it('mostra estado vazio no freezer quando não há sabores cadastrados', async () => {
    prepararTela({
      ...sessaoLogada(),
      'GET /insumos': paginaDe([]),
      'GET /estoque/produtos': { status: 200, corpo: { items: [], total: 0 } },
    }, false, '/freezer');
    expect(await screen.findByText(/Nenhum sabor cadastrado ainda/)).toBeInTheDocument();
  });

  it('mostra estado de erro com Tentar de novo no freezer', async () => {
    const registroErro = prepararTela({
      ...sessaoLogada(),
      'GET /insumos': paginaDe([]),
      'GET /estoque/produtos': { status: 500, corpo: { error: 'Erro interno' } },
    }, false, '/freezer');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() => expect(chamadasDe(registroErro, 'GET', '/estoque/produtos')).toHaveLength(2));
  });

  it('staff vê e lança Produzi, mas sem perda, ajuste nem estoque mínimo', async () => {
    prepararTela({
      ...sessaoLogada(USUARIO_ATENDENTE),
      'GET /insumos': paginaDe([]),
      'GET /estoque/produtos': { status: 200, corpo: { items: [DINDIN_NINHO], total: 1 } },
    }, false, '/freezer');
    const card = await screen.findByRole('article', { name: 'Dindin Ninho com Nutella' });
    expect(within(card).getByRole('button', { name: /^Produzi/ })).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: /^Perda ou ajuste/ })).not.toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: /Definir estoque mínimo/ })).not.toBeInTheDocument();
  });
});

describe('Despensa: freezer e compra', () => {
  it('registra /freezer no menu de produção para todos os papéis', () => {
    const freezer = rotas.find((r) => r.caminho === '/freezer');
    expect(freezer?.titulo).toBe('Prontos no freezer');
    expect(freezer?.menu).toMatchObject({ rotulo: 'Freezer', grupo: 'producao', ordem: 0 });
    expect(freezer?.papeis).toBeUndefined();
  });

  it('a Despensa não tem aba do freezer, só o link "Ver o freezer"', async () => {
    prepararTela({ ...sessaoLogada(), 'GET /insumos': paginaDe([FARINHA]) });
    await screen.findByRole('article', { name: 'Farinha de trigo' });
    expect(screen.queryByRole('button', { name: /Estoque de Dindin/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Ver o freezer/ })).toHaveAttribute('href', '/freezer');
  });

  it('/despensa?comprar=1 abre a busca "Qual ingrediente ou embalagem você comprou?" e depois a reposição', async () => {
    const registro = prepararTela(
      { ...sessaoLogada(), 'GET /insumos': paginaDe([FARINHA, LEITE]) },
      false,
      '/despensa?comprar=1'
    );
    const busca = await screen.findByRole('dialog', { name: 'Qual ingrediente ou embalagem você comprou?' });
    fireEvent.click(await within(busca).findByRole('button', { name: 'Leite condensado' }));
    expect(await screen.findByRole('dialog', { name: /Comprar ou repor Leite condensado/ })).toBeInTheDocument();
    expect(chamadasDe(registro, 'GET').length).toBeGreaterThan(0);
  });

  it('/insumos?comprar=1 também abre a compra (redirecionamento preserva a query)', async () => {
    prepararTela({ ...sessaoLogada(), 'GET /insumos': paginaDe([FARINHA]) }, false, '/insumos?comprar=1');
    expect(await screen.findByRole('dialog', { name: 'Qual ingrediente ou embalagem você comprou?' })).toBeInTheDocument();
  });

  it('staff não abre a compra por ?comprar=1', async () => {
    prepararTela({ ...sessaoLogada(USUARIO_ATENDENTE), 'GET /insumos': paginaDe([FARINHA]) }, false, '/despensa?comprar=1');
    await screen.findByRole('article', { name: 'Farinha de trigo' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
