import { describe, it, expect } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { contarChamadas } from '../casca/auxiliaresTeste';
import { ultimaChamadaDe } from '../insumos/auxiliaresTeste';
import { abrir, FINANCEIRO, GASTO } from '../relatorios/auxiliaresTeste';

const GASTO_ESTOQUE = {
  id: 8,
  data: '2026-11-08',
  descricao: 'Reposição: Leite condensado',
  categoria: 'Insumos',
  valor_centavos: 8000,
  origem_tipo: 'estoque_movimento',
  origem_id: 42,
  grupo: 'ingredientes' as const,
};

const GASTO_UTENSILIO = { id: 9, data: '2026-11-09', descricao: 'Espátula de silicone', categoria: 'Utensílios', valor_centavos: 2800, grupo: 'utensilios' as const };

const LISTA = {
  mes: '2026-11',
  total_centavos: 12000,
  total_compras_insumos_centavos: 0,
  subtotais: { ingredientes: 0, utensilios: 0, contas: 12000 },
  itens: [GASTO],
};

const ROTEIRO_BASE = {
  'GET /relatorios/financeiro': { status: 200, corpo: FINANCEIRO },
  'GET /financeiro/gastos': { status: 200, corpo: LISTA },
};

describe('Financeiro', () => {
  it('mostra faturamento, custos e lucro do mês, o gráfico em SVG e a lista de gastos', async () => {
    abrir('/financeiro', ROTEIRO_BASE);
    expect(await screen.findByTestId('faturamento')).toHaveTextContent('R$ 640,00');
    expect(screen.getByTestId('custos')).toHaveTextContent('R$ 452,00');
    expect(screen.getByTestId('lucro')).toHaveTextContent('R$ 188,00');
    const grafico = screen.getByRole('img', { name: /Faturamento e custos por mês/ });
    expect(grafico.tagName.toLowerCase()).toBe('svg');
    expect(grafico.querySelectorAll('rect.fill-vinho')).toHaveLength(6);
    expect(screen.getByText('Aluguel do espaço')).toBeInTheDocument();
  });

  it('lucro negativo aparece com sinal, nunca como zero', async () => {
    const negativo = { ...FINANCEIRO, resumo: { ...FINANCEIRO.resumo, lucro_centavos: -5675 } };
    abrir('/financeiro', { ...ROTEIRO_BASE, 'GET /relatorios/financeiro': { status: 200, corpo: negativo } });
    expect(await screen.findByTestId('lucro')).toHaveTextContent('-R$ 56,75');
  });

  it('três grupos fixos: subtotais, filtro e aviso batem; Despensa fica travada', async () => {
    const finComInsumos = {
      ...FINANCEIRO,
      resumo: {
        ...FINANCEIRO.resumo,
        custo_producao_centavos: 25200,
        gastos_extras_centavos: 14800,
        compras_insumos_centavos: 8000,
      },
    };
    const listaMista = {
      mes: '2026-11',
      total_centavos: 22800,
      total_compras_insumos_centavos: 8000,
      subtotais: { ingredientes: 8000, utensilios: 2800, contas: 12000 },
      itens: [GASTO_ESTOQUE, GASTO_UTENSILIO, GASTO],
    };
    abrir('/financeiro', {
      'GET /relatorios/financeiro': { status: 200, corpo: finComInsumos },
      'GET /financeiro/gastos': { status: 200, corpo: listaMista },
    });
    expect(await screen.findByTestId('detalhamento-custos')).toHaveTextContent(/utensílios e contas da casa R\$ 148,00/);
    expect(screen.getByTestId('aviso-producao-compras')).toHaveTextContent(
      'Não entram de novo no lucro: o custo delas já está no custo de produção das vendas.'
    );
    expect(screen.getByText('Vindo da Despensa')).toBeInTheDocument();
    // Gasto vindo da Despensa não pode ser editado nem excluído (o servidor responde 409).
    expect(screen.queryByRole('button', { name: 'Editar Reposição: Leite condensado' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Excluir Reposição: Leite condensado' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Editar Aluguel do espaço' })).toBeInTheDocument();
    // Subtotais: 80,00 (só informa) + 28,00 + 120,00; desconta do lucro = 28 + 120 = 148,00.
    expect(screen.getByTestId('subtotal-ingredientes')).toHaveTextContent('R$ 80,00');
    expect(screen.getByTestId('subtotal-utensilios')).toHaveTextContent('R$ 28,00');
    expect(screen.getByTestId('subtotal-contas')).toHaveTextContent('R$ 120,00');
    expect(screen.getByTestId('total-desconta')).toHaveTextContent('R$ 148,00');

    // O filtro tem os MESMOS três grupos.
    fireEvent.click(screen.getByRole('button', { name: 'Ingredientes e embalagens' }));
    expect(screen.getByText('Reposição: Leite condensado')).toBeInTheDocument();
    expect(screen.queryByText('Espátula de silicone')).not.toBeInTheDocument();
    expect(screen.queryByText('Aluguel do espaço')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Utensílios' }));
    expect(screen.getByText('Espátula de silicone')).toBeInTheDocument();
    expect(screen.queryByText('Aluguel do espaço')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Contas da casa' }));
    expect(screen.getByText('Aluguel do espaço')).toBeInTheDocument();
    expect(screen.queryByText('Reposição: Leite condensado')).not.toBeInTheDocument();
  });

  it('"Comprei ingrediente ou embalagem" leva para a Despensa pronta para repor', async () => {
    abrir('/financeiro', ROTEIRO_BASE);
    fireEvent.click(await screen.findByRole('button', { name: /Comprei ingrediente ou embalagem/ }));
    // Saiu do Financeiro e foi para a Despensa (lá a reposição repõe o estoque e já lança o gasto).
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Financeiro' })).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: /Lançar Compra de Insumo/ })).not.toBeInTheDocument();
  });

  it('trocar de mês refaz as consultas com o mês anterior; não passa do mês atual', async () => {
    const registro = abrir('/financeiro', ROTEIRO_BASE);
    await screen.findByTestId('lucro');
    expect(screen.getByRole('button', { name: 'Próximo mês' })).toBeDisabled();
    const antes = ultimaChamadaDe(registro, 'GET', '/relatorios/financeiro')?.params?.mes;
    fireEvent.click(screen.getByRole('button', { name: 'Mês anterior' }));
    await waitFor(() => expect(ultimaChamadaDe(registro, 'GET', '/relatorios/financeiro')?.params?.mes).not.toBe(antes));
    expect(ultimaChamadaDe(registro, 'GET', '/financeiro/gastos')?.params?.mes).not.toBe(antes);
    expect(screen.getByRole('button', { name: 'Próximo mês' })).toBeEnabled();
  });

  it('lança um utensílio com as pílulas de tipo (sem campo livre de categoria)', async () => {
    const registro = abrir('/financeiro', {
      ...ROTEIRO_BASE,
      'POST /financeiro/gastos': { status: 201, corpo: GASTO_UTENSILIO },
    });
    fireEvent.click(await screen.findByRole('button', { name: /Lançar utensílio ou conta/ }));
    expect(screen.queryByLabelText('Categoria')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Outros', pressed: true })).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('group', { name: 'Tipo do lançamento' })).getByRole('button', { name: 'Utensílios' }));
    fireEvent.change(screen.getByLabelText('O que foi'), { target: { value: 'Espátula de silicone' } });
    fireEvent.change(screen.getByLabelText('Valor'), { target: { value: '2800' } });
    fireEvent.change(screen.getByLabelText('Data'), { target: { value: '2026-11-09' } });
    fireEvent.click(screen.getByRole('button', { name: 'Registrar' }));
    await waitFor(() => expect(ultimaChamadaDe(registro, 'POST', '/financeiro/gastos')).toBeDefined());
    expect(ultimaChamadaDe(registro, 'POST', '/financeiro/gastos')?.corpo).toEqual({
      data: '2026-11-09',
      descricao: 'Espátula de silicone',
      categoria: 'Utensílios',
      valor_centavos: 2800,
    });
  });

  it('registra uma conta da casa em centavos e recarrega', async () => {
    const registro = abrir('/financeiro', { ...ROTEIRO_BASE, 'POST /financeiro/gastos': { status: 201, corpo: { ...GASTO, id: 6 } } });
    fireEvent.click(await screen.findByRole('button', { name: /Lançar utensílio ou conta/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Gás' }));
    fireEvent.change(screen.getByLabelText('O que foi'), { target: { value: 'Botijão' } });
    fireEvent.change(screen.getByLabelText('Valor'), { target: { value: '4590' } });
    fireEvent.change(screen.getByLabelText('Data'), { target: { value: '2026-11-07' } });
    fireEvent.click(screen.getByRole('button', { name: 'Registrar' }));
    await waitFor(() => expect(ultimaChamadaDe(registro, 'POST', '/financeiro/gastos')).toBeDefined());
    expect(ultimaChamadaDe(registro, 'POST', '/financeiro/gastos')?.corpo).toEqual({
      data: '2026-11-07', descricao: 'Botijão', categoria: 'Gás', valor_centavos: 4590,
    });
    await waitFor(() => expect(contarChamadas(registro, 'GET', '/financeiro/gastos')).toBe(2));
  });

  it('preenche o formulário de gasto usando o AssistenteIA', async () => {
    abrir('/financeiro', {
      ...ROTEIRO_BASE,
      'POST /ia/preencher': {
        status: 200,
        corpo: {
          modo: 'local',
          aviso: null,
          tipo: 'gasto',
          sugestao: {
            descricao: 'Forma de silicone',
            valor_centavos: 4590,
            data: '2026-11-10',
            categoria: 'Utensílios',
          },
        },
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: /Lançar utensílio ou conta/ }));
    fireEvent.click(screen.getByRole('button', { name: /Preencher com IA/ }));
    fireEvent.change(screen.getByLabelText('Descreva o gasto ou compra'), {
      target: { value: 'Comprei forma de silicone R$ 45,90' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Preencher campos' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Preencher o formulário' }));
    await waitFor(() => expect(screen.getByLabelText('O que foi')).toHaveValue('Forma de silicone'));
    expect(screen.getByLabelText('Valor')).toHaveValue('45,90');
    expect(screen.getByLabelText('Data')).toHaveValue('2026-11-10');
    expect(screen.getByRole('button', { name: 'Utensílios', pressed: true })).toBeInTheDocument();
  });

  it('não envia gasto sem descrição ou sem valor', async () => {
    const registro = abrir('/financeiro', ROTEIRO_BASE);
    fireEvent.click(await screen.findByRole('button', { name: /Lançar utensílio ou conta/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Registrar' }));
    expect(await screen.findByText('Diga o que foi o gasto.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('O que foi'), { target: { value: 'Gás' } });
    fireEvent.click(screen.getByRole('button', { name: 'Registrar' }));
    expect(await screen.findByText('Informe o valor do gasto.')).toBeInTheDocument();
    expect(ultimaChamadaDe(registro, 'POST', '/financeiro/gastos')).toBeUndefined();
  });

  it('edita um gasto: o formulário vem preenchido e envia PATCH', async () => {
    const registro = abrir('/financeiro', { ...ROTEIRO_BASE, 'PATCH /financeiro/gastos/5': { status: 200, corpo: GASTO } });
    fireEvent.click(await screen.findByRole('button', { name: 'Editar Aluguel do espaço' }));
    expect(screen.getByLabelText('O que foi')).toHaveValue('Aluguel do espaço');
    expect(screen.getByLabelText('Valor')).toHaveValue('120,00');
    fireEvent.change(screen.getByLabelText('Valor'), { target: { value: '13000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));
    await waitFor(() => expect(ultimaChamadaDe(registro, 'PATCH', '/financeiro/gastos/5')).toBeDefined());
    expect(ultimaChamadaDe(registro, 'PATCH', '/financeiro/gastos/5')?.corpo).toEqual({
      data: '2026-11-05', descricao: 'Aluguel do espaço', categoria: 'Aluguel', valor_centavos: 13000,
    });
  });

  it('exclui um gasto só depois de confirmar', async () => {
    const registro = abrir('/financeiro', { ...ROTEIRO_BASE, 'DELETE /financeiro/gastos/5': { status: 204 } });
    fireEvent.click(await screen.findByRole('button', { name: 'Excluir Aluguel do espaço' }));
    expect(ultimaChamadaDe(registro, 'DELETE', '/financeiro/gastos/5')).toBeUndefined();
    const dialogo = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Excluir' }));
    await waitFor(() => expect(ultimaChamadaDe(registro, 'DELETE', '/financeiro/gastos/5')).toBeDefined());
  });

  it('mostra erro amigável com botão Tentar de novo quando a API falha', async () => {
    const registro = abrir('/financeiro', {
      'GET /relatorios/financeiro': { status: 500, corpo: { error: 'Erro interno' } },
      'GET /financeiro/gastos': { status: 200, corpo: LISTA },
    });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() => expect(contarChamadas(registro, 'GET', '/relatorios/financeiro')).toBe(2));
  });
});
