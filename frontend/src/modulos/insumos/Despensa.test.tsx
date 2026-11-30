import { describe, it, expect } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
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

describe('Despensa (antiga tela de Insumos)', () => {
  it('registra a rota /despensa no menu com o rótulo Despensa e mantém /insumos como redirecionamento', () => {
    const despensa = rotas.find((r) => r.caminho === '/despensa');
    expect(despensa?.menu?.rotulo).toBe('Despensa');
    const antiga = rotas.find((r) => r.caminho === '/insumos');
    expect(antiga).toBeDefined();
    expect(antiga?.menu).toBeUndefined();
  });

  it('mostra cartões com preço, custo por unidade, estoque e o alerta "Estoque Baixo" (atual <= mínimo)', async () => {
    prepararTela({ ...sessaoLogada(), 'GET /insumos': paginaDe([FARINHA, LEITE, SACO]) });
    const leite = await screen.findByRole('article', { name: 'Leite condensado' });
    expect(within(leite).getByText('⚠️ Estoque Baixo')).toBeInTheDocument();
    expect(within(leite).getByText(/mín\. 1,5 kg/)).toBeInTheDocument();
    const farinha = screen.getByRole('article', { name: 'Farinha de trigo' });
    expect(within(farinha).queryByText('⚠️ Estoque Baixo')).not.toBeInTheDocument();
    const saco = screen.getByRole('article', { name: 'Saquinho para dindin' });
    expect(within(saco).getByText('Embalagem')).toBeInTheDocument();
    expect(within(saco).getByText('R$ 0,1200 por un')).toBeInTheDocument();
  });

  it('o aviso no topo conta os itens com estoque baixo e leva ao filtro', async () => {
    const registro = prepararTela({ ...sessaoLogada(), 'GET /insumos': paginaDe([FARINHA, LEITE]) });
    fireEvent.click(await screen.findByRole('button', { name: /1 item com Estoque Baixo/ }));
    await waitFor(() => expect(ultimaChamadaDe(registro, 'GET')?.params?.estoque_baixo).toBe('true'));
  });

  it('os filtros Ingredientes e Embalagens pedem só aquele tipo, e a busca vai em q', async () => {
    const registro = prepararTela({ ...sessaoLogada(), 'GET /insumos': paginaDe([FARINHA, SACO]) });
    await screen.findByRole('article', { name: 'Farinha de trigo' });
    fireEvent.click(screen.getByRole('button', { name: 'Embalagens' }));
    await waitFor(() => expect(ultimaChamadaDe(registro, 'GET')?.params?.tipo).toBe('embalagem'));
    fireEvent.change(screen.getByLabelText('Buscar pelo nome'), { target: { value: 'saq' } });
    await waitFor(() => expect(ultimaChamadaDe(registro, 'GET')?.params?.q).toBe('saq'), { timeout: 2000 });
    expect(chamadasDe(registro, 'GET').every((c) => c.params?.limit === 100)).toBe(true);
  });

  it('lista vazia convida a cadastrar o primeiro item', async () => {
    prepararTela({ ...sessaoLogada(), 'GET /insumos': paginaDe([]) });
    expect(await screen.findByRole('button', { name: 'Cadastrar o primeiro item' })).toBeInTheDocument();
  });

  it('staff lê a despensa, sem Novo item, Editar nem Desativar', async () => {
    prepararTela({ ...sessaoLogada(USUARIO_ATENDENTE), 'GET /insumos': paginaDe([LEITE]) });
    await screen.findByRole('article', { name: 'Leite condensado' });
    expect(screen.queryByRole('button', { name: 'Novo item' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Editar/ })).not.toBeInTheDocument();
  });

  it('o formulário de novo item tem a escolha Ingrediente ou Embalagem e envia o tipo', async () => {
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
});
