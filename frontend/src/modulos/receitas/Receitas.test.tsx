import { describe, it, expect } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ultimaChamadaDe } from '../insumos/auxiliaresTeste';
import { CONFIG, DESPENSA, RECEITA, abrir } from '../custos/auxiliaresTeste';

const RESUMO = { ...RECEITA };
const MUDOU = { ...RECEITA, id: 2, nome: 'Trufa de Maracujá', categoria: 'Trufas e bombons', custo_mudou: true };

describe('Receitas: lista', () => {
  it('agrupa por categoria, mostra custo por unidade e o alerta de custo que mudou', async () => {
    abrir('/receitas', { 'GET /receitas': { status: 200, corpo: { items: [RESUMO, MUDOU], total: 2, page: 1, limit: 100 } } });
    const dindins = await screen.findByRole('region', { name: 'Dindins — Tradicionais' });
    const card = within(dindins).getByRole('article', { name: 'Dindin de Ninho' });
    expect(within(card).getByText('R$ 1,38')).toBeInTheDocument();
    const trufas = screen.getByRole('region', { name: 'Trufas e bombons' });
    expect(within(trufas).getByText(/O preço de algum insumo mudou/)).toBeInTheDocument();
  });

  it('cada receita leva a Editar e a Criar sabor com a receita escolhida', async () => {
    abrir('/receitas', { 'GET /receitas': { status: 200, corpo: { items: [RESUMO], total: 1, page: 1, limit: 100 } } });
    expect(await screen.findByRole('link', { name: 'Editar Dindin de Ninho' })).toHaveAttribute('href', '/receitas/1');
    expect(screen.getByRole('link', { name: 'Criar sabor com Dindin de Ninho' })).toHaveAttribute('href', '/sabores/novo?receita=1');
    expect(screen.getByRole('link', { name: 'Nova receita' })).toHaveAttribute('href', '/receitas/nova');
  });

  it('a busca filtra pelo nome', async () => {
    abrir('/receitas', { 'GET /receitas': { status: 200, corpo: { items: [RESUMO, MUDOU], total: 2, page: 1, limit: 100 } } });
    await screen.findByRole('article', { name: 'Dindin de Ninho' });
    fireEvent.change(screen.getByLabelText('Buscar receita'), { target: { value: 'trufa' } });
    expect(screen.queryByRole('article', { name: 'Dindin de Ninho' })).not.toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'Trufa de Maracujá' })).toBeInTheDocument();
  });
});

describe('Receitas: editor', () => {
  const roteiro = {
    'GET /receitas/1': { status: 200, corpo: RECEITA },
    'GET /insumos': DESPENSA,
    'GET /custos/config': { status: 200, corpo: CONFIG },
    'POST /receitas/calcular': { status: 200, corpo: { ficha: RECEITA.ficha, alergenos: ['leite'], margem_abaixo_do_minimo: null } },
  };

  it('abre a receita com categoria, rendimento, tempo em minutos, validade, ingredientes e embalagens', async () => {
    abrir('/receitas/1', roteiro);
    expect(await screen.findByLabelText('Nome da receita')).toHaveValue('Dindin de Ninho');
    expect(screen.getByLabelText('Categoria')).toHaveValue('Dindins — Tradicionais');
    expect(screen.getByLabelText('Rende quantas unidades')).toHaveValue('20');
    expect(screen.getByLabelText('Tempo de trabalho (min)')).toHaveValue('60');
    expect(screen.getByLabelText('Validade (dias)')).toHaveValue('60');
    expect(screen.getByLabelText('Ingrediente 1')).toHaveValue('10');
    expect(screen.getByLabelText('Quantidade do ingrediente 1')).toHaveValue('395');
    expect(screen.getByLabelText('Embalagem 1')).toHaveValue('12');
  });

  it('mostra a ficha da receita (custo por unidade e alérgenos) e as embalagens por unidade', async () => {
    abrir('/receitas/1', roteiro);
    const ficha = await screen.findByRole('heading', { name: 'Ficha da receita' });
    const cartao = ficha.closest('section') as HTMLElement;
    expect(within(cartao).getByText('Custo por unidade').nextElementSibling).toHaveTextContent('R$ 1,59');
    expect(within(cartao).getByText('Embalagem').nextElementSibling).toHaveTextContent('R$ 2,40');
    expect(within(cartao).getByText(/Saquinho para dindin R\$ 0,12\/un/)).toBeInTheDocument();
    expect(within(cartao).getByText(/Contém:/).parentElement).toHaveTextContent('Leite');
  });

  it('ficha ao vivo: ao mudar o rendimento pede o cálculo ao servidor, com hora e indiretos da configuração', async () => {
    const registro = abrir('/receitas/1', roteiro);
    fireEvent.change(await screen.findByLabelText('Rende quantas unidades'), { target: { value: '40' } });
    await waitFor(() => {
      const corpo = ultimaChamadaDe(registro, 'POST', '/receitas/calcular')?.corpo as Record<string, unknown>;
      expect(corpo).toMatchObject({ rendimento_unidades: '40', valor_hora: '20,00', indiretos_percentual: '10.00', tempo_minutos: 60 });
    }, { timeout: 3000 });
  });

  it('salvar envia PUT com os itens, categoria e validade', async () => {
    const registro = abrir('/receitas/1', { ...roteiro, 'PUT /receitas/1': { status: 200, corpo: RECEITA } });
    await screen.findByLabelText('Nome da receita');
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'Dindins — Especiais' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar receita' }));
    await waitFor(() => expect(ultimaChamadaDe(registro, 'PUT', '/receitas/1')).toBeDefined());
    expect(ultimaChamadaDe(registro, 'PUT', '/receitas/1')?.corpo).toMatchObject({
      nome: 'Dindin de Ninho',
      categoria: 'Dindins — Especiais',
      validade_dias: 60,
      itens: [
        { ingrediente_id: 10, quantidade: '395', unidade: 'g' },
        { ingrediente_id: 12, quantidade: '1', unidade: 'un' },
      ],
    });
  });

  it('receita nova: adiciona ingrediente da despensa e só oferece embalagens na seção de embalagens', async () => {
    abrir('/receitas/nova', roteiro);
    const ingrediente = await screen.findByLabelText('Ingrediente 1');
    expect(within(ingrediente).queryByRole('option', { name: 'Saquinho para dindin' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar embalagem' }));
    const embalagem = screen.getByLabelText('Embalagem 1');
    expect(within(embalagem).getByRole('option', { name: 'Saquinho para dindin' })).toBeInTheDocument();
    expect(within(embalagem).queryByRole('option', { name: 'Leite condensado' })).not.toBeInTheDocument();
  });

  it('receita nova sem nome nem ingredientes mostra os erros e não envia', async () => {
    const registro = abrir('/receitas/nova', roteiro);
    fireEvent.click(await screen.findByRole('button', { name: 'Criar receita' }));
    expect(await screen.findByText(/Digite o nome da receita/)).toBeInTheDocument();
    expect(screen.getByText('Informe quantas unidades a receita rende.')).toBeInTheDocument();
    expect(ultimaChamadaDe(registro, 'POST', '/receitas')).toBeUndefined();
  });

  it('409 de nome repetido aparece junto do campo nome', async () => {
    abrir('/receitas/1', { ...roteiro, 'PUT /receitas/1': { status: 409, corpo: { error: 'Já existe uma receita com este nome.' } } });
    await screen.findByLabelText('Nome da receita');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar receita' }));
    expect(await screen.findByText('Já existe uma receita com este nome.')).toBeInTheDocument();
  });

  it('sem configuração de custos, avisa para preencher Custos e taxas', async () => {
    abrir('/receitas/1', { ...roteiro, 'GET /custos/config': { status: 200, corpo: { ...CONFIG, configurado: false } } });
    expect(await screen.findByRole('link', { name: 'Custos e taxas' })).toHaveAttribute('href', '/custos');
  });

  it('autocomplete de sabor no nome da receita filtra sem acento e preenche ao clicar', async () => {
    abrir('/receitas/nova', roteiro);
    const campoNome = await screen.findByLabelText('Nome da receita');
    const regiaoChips = screen.getByRole('region', { name: 'Sugestões rápidas de sabor' });
    expect(within(regiaoChips).getByRole('button', { name: 'Ninho com Nutella' })).toBeInTheDocument();

    fireEvent.change(campoNome, { target: { value: 'pacoca' } });
    const lista = screen.getByRole('listbox', { name: 'Sugestões de sabor' });
    fireEvent.click(within(lista).getByRole('option', { name: /Paçoca/ }));
    expect(campoNome).toHaveValue('Paçoca');
  });

  it('botão "Sugerir nome pelos ingredientes" preenche o nome com base nos ingredientes escolhidos', async () => {
    abrir('/receitas/nova', roteiro);
    const campoNome = await screen.findByLabelText('Nome da receita');
    expect(screen.queryByRole('button', { name: 'Sugerir nome pelos ingredientes' })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Ingrediente 1'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar ingrediente' }));
    fireEvent.change(screen.getByLabelText('Ingrediente 2'), { target: { value: '11' } });

    fireEvent.click(screen.getByRole('button', { name: 'Sugerir nome pelos ingredientes' }));
    expect(campoNome).toHaveValue('Dindin de Ninho');
  });

  it('assistente IA preenche receita, casa itens com a despensa e avisa sobre ingredientes ausentes', async () => {
    const registro = abrir('/receitas/nova', {
      ...roteiro,
      'POST /ia/preencher': {
        status: 200,
        corpo: {
          modo: 'gemini',
          aviso: null,
          tipo: 'receita',
          sugestao: {
            nome: 'Dindin de Ninho com Nutella',
            categoria: 'Dindins — Especiais',
            rendimento_unidades: 15,
            tempo_minutos: 40,
            itens: [
              { nome: 'Leite condensado', quantidade: 395, unidade: 'g', ingredient_id: 10, ingredient_nome: 'Leite condensado' },
              { nome: 'Leite Ninho', quantidade: 100, unidade: 'g', ingredient_id: 11, ingredient_nome: 'Leite Ninho' },
              { nome: 'Nutella', quantidade: 150, unidade: 'g', ingredient_id: null, ingredient_nome: null },
            ],
          },
        },
      },
    });

    await screen.findByLabelText('Nome da receita');
    fireEvent.click(screen.getByRole('button', { name: 'Preencher com IA' }));
    fireEvent.change(screen.getByLabelText('Descreva a receita'), {
      target: { value: 'Dindin de Ninho com Nutella rende 15 un, 40 min' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Preencher campos' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Preencher o formulário' }));

    await waitFor(() => expect(screen.getByLabelText('Nome da receita')).toHaveValue('Dindin de Ninho com Nutella'));
    expect(screen.getByLabelText('Categoria')).toHaveValue('Dindins — Especiais');
    expect(screen.getByLabelText('Rende quantas unidades')).toHaveValue('15');
    expect(screen.getByLabelText('Tempo de trabalho (min)')).toHaveValue('40');
    expect(screen.getByLabelText('Ingrediente 1')).toHaveValue('10');
    expect(screen.getByLabelText('Quantidade do ingrediente 1')).toHaveValue('395');
    expect(screen.getByLabelText('Ingrediente 2')).toHaveValue('11');
    expect(screen.getByLabelText('Quantidade do ingrediente 2')).toHaveValue('100');
    expect(screen.getAllByText(/Não encontrados na despensa: Nutella/).length).toBeGreaterThanOrEqual(1);
    expect(ultimaChamadaDe(registro, 'POST', '/ia/preencher')?.corpo).toEqual({
      tipo: 'receita',
      texto: 'Dindin de Ninho com Nutella rende 15 un, 40 min',
    });
  });
});
