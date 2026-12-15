import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from './api';
import * as etiqueta from './etiqueta';
import * as impressora from '../impressao/impressoraTermica';
import { lerConfigPainel, type ConfigPainel } from '../api';
import { MemoryRouter } from 'react-router-dom';
import EtiquetasLote from './EtiquetasLote';

vi.mock('./api');
vi.mock('../../insumos/api', () => ({ buscarInsumo: vi.fn(async (id: number) => ({ id, nome: 'Creme zero' })) }));
vi.mock('../../insumos/componentes/FormularioInsumo', () => ({
  default: ({ insumo, onSalvo }: { insumo: { nome: string }; onSalvo: () => void }) => <button type="button" onClick={onSalvo}>Salvar {insumo.nome}</button>,
}));
vi.mock('../api', () => ({ lerConfigPainel: vi.fn() }));
vi.mock('./etiqueta', () => ({
  CODIGO_TESTE: 'TESTE',
  desenharEtiqueta: vi.fn(async (_l: unknown, codigo: string) => ({ codigo, toDataURL: () => 'data:image/png;base64,' })),
  comandosDoCanvas: vi.fn((c: { codigo: string }) => c.codigo),
  imprimirPeloNavegador: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../impressao/impressoraTermica', async (original) => ({
  ...(await original<typeof impressora>()),
  obterEstadoImpressora: vi.fn(),
  enviarParaImpressora: vi.fn(),
}));

const codigo = (c: string, usado = false) => ({ codigo: c, usado_em: usado ? '2026-12-01T12:00:00Z' : null, cancelado_em: null, cliente_nome: usado ? 'Maria' : null });
const lote = {
  id: 7, sabor_nome: 'Coco', codigo_lote: 'L261214-01', token: 'ABCDEFGHJK', quantidade: 4, fabricado_em: '2026-12-14', validade_em: '2027-01-28',
  ingredientes: ['Leite'], alergenos: ['leite'], codigos: [codigo('AAA2'), codigo('BBB3', true), codigo('CCC4'), codigo('DDD5')],
};
const conectada = Object.freeze({ status: 'conectada', tipo: 'bluetooth', nome: 'P5' } as const);
const desconectada = Object.freeze({ status: 'desconectada', tipo: null, nome: null } as const);

const usarModo = (codigo_por: 'venda' | 'unidade') =>
  vi.mocked(lerConfigPainel).mockResolvedValue({ url_publica: 'https://loja.com/fidelidade', codigo_por } as ConfigPainel);

const abrir = () => render(<MemoryRouter><EtiquetasLote loteId={7} /></MemoryRouter>);
const folhas = () =>
  (vi.mocked(etiqueta.imprimirPeloNavegador).mock.lastCall?.[0] as unknown as { codigo: string }[] | undefined)?.map((f) => f.codigo);

describe('EtiquetasLote', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    usarModo('unidade');
    vi.mocked(api.lerLote).mockResolvedValue(lote);
    // Como o servidor: marca ou devolve só os códigos pedidos.
    let atual: api.LoteDetalhe = lote;
    vi.mocked(api.marcarImpressao).mockImplementation(async (_id, codigos, impresso) => {
      atual = { ...atual, codigos: atual.codigos.map((c) => (codigos.includes(c.codigo) ? { ...c, impresso_em: impresso ? '2026-12-14T12:00:00Z' : null } : c)) };
      return atual;
    });
    vi.mocked(impressora.obterEstadoImpressora).mockReturnValue(desconectada);
    vi.mocked(impressora.enviarParaImpressora).mockResolvedValue(undefined);
  });

  it('sem impressora usa o navegador, com uma etiqueta por código ainda livre', async () => {
    abrir();
    fireEvent.click(await screen.findByRole('button', { name: 'Imprimir 3 etiquetas' }));
    await waitFor(() => expect(etiqueta.imprimirPeloNavegador).toHaveBeenCalled());
    expect(folhas()).toEqual(['AAA2', 'CCC4', 'DDD5']);
    expect(screen.getByText('Maria')).toBeInTheDocument();
    expect(api.marcarImpressao).toHaveBeenCalledWith(7, ['AAA2', 'CCC4', 'DDD5'], true);
    // Impressas: não dá para sair de novo com o mesmo código, a não ser que a loja diga que não saíram.
    expect(await screen.findByText(/Todas as etiquetas deste lote já foram impressas/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Imprimir \d+ etiqueta/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Não saiu: devolver' }));
    expect(await screen.findByRole('button', { name: 'Imprimir 3 etiquetas' })).toBeEnabled();
  });

  it('se a impressora cai no meio, devolve as que não saíram e pergunta da que estava saindo', async () => {
    vi.mocked(impressora.obterEstadoImpressora).mockReturnValue(conectada);
    vi.mocked(impressora.enviarParaImpressora).mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('A conexão com a impressora caiu.'));
    abrir();
    fireEvent.click(await screen.findByRole('button', { name: 'Imprimir 3 etiquetas' }));
    expect(await screen.findByText(/A etiqueta CCC4 saiu no papel/, undefined, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByText('A conexão com a impressora caiu.')).toBeInTheDocument();
    expect(api.marcarImpressao).toHaveBeenLastCalledWith(7, ['DDD5'], false);
    expect(await screen.findByRole('button', { name: 'Imprimir 1 etiqueta' })).toBeEnabled();
  });

  it('se outro aparelho já imprimiu, nada vai para o papel', async () => {
    vi.mocked(api.marcarImpressao).mockRejectedValue({ response: { data: { error: 'Parte destas etiquetas já foi impressa em outro aparelho.' } } });
    abrir();
    fireEvent.click(await screen.findByRole('button', { name: 'Imprimir 3 etiquetas' }));
    expect(await screen.findByText(/impressa em outro aparelho/)).toBeInTheDocument();
    expect(etiqueta.imprimirPeloNavegador).not.toHaveBeenCalled();
  });

  it('o teste não gasta código; dá para imprimir só uma parte', async () => {
    abrir();
    fireEvent.click(await screen.findByRole('button', { name: 'Imprimir 1 de teste' }));
    await waitFor(() => expect(folhas()).toEqual(['TESTE']));
    expect(api.marcarImpressao).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Quantas imprimir agora'), { target: { value: '9' } });
    expect(screen.getByText('Informe de 1 a 3.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Quantas imprimir agora'), { target: { value: '2' } });
    const botao = screen.getByRole('button', { name: 'Imprimir 2 etiquetas' });
    await waitFor(() => expect(botao).toBeEnabled());
    fireEvent.click(botao);
    await waitFor(() => expect(api.marcarImpressao).toHaveBeenCalledWith(7, ['AAA2', 'CCC4'], true));
  });

  it('reimprime com código novo, trocando o da etiqueta estragada', async () => {
    vi.mocked(api.reimprimirEtiquetas).mockResolvedValue({ lote, codigos: ['ZZZ9'] });
    abrir();
    fireEvent.change(await screen.findByLabelText(/Código da etiqueta estragada/), { target: { value: 'aaa2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reimprimir com código novo' }));
    await waitFor(() => expect(folhas()).toEqual(['ZZZ9']));
    expect(api.reimprimirEtiquetas).toHaveBeenCalledWith(7, { codigo: 'AAA2' });
    expect(api.marcarImpressao).not.toHaveBeenCalled();
  });

  it('vendido como zero lactose com ingrediente com lactose: trava e aponta; corrigir destrava', async () => {
    const item = { id: 3, nome: 'Creme de leite', alergenos: ['leite'], lactose: 'sim' as const, falta_leite: false, reconhecido: true };
    const nutricao = { completo: true, faltando: [], contem_lactose: true };
    vi.mocked(api.lerLote).mockResolvedValue({ ...lote, zero_lactose: true, nutricao, composicao: [item] });
    vi.mocked(api.atualizarComposicao).mockResolvedValue({ ...lote, zero_lactose: true, nutricao: { ...nutricao, contem_lactose: false }, composicao: [{ ...item, lactose: 'nao' }] });
    abrir();
    expect(await screen.findByText(/você digitou lactose no rótulo/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Imprimir 3 etiquetas' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Editar Creme de leite' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Salvar Creme zero' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Imprimir 3 etiquetas' })).toBeEnabled());
    expect(screen.queryByText(/você digitou lactose no rótulo/)).not.toBeInTheDocument();
  });

  it('avisa quando o rendimento não bate com os 120 ml', async () => {
    const nutricao = { completo: true, faltando: [], contem_lactose: true, medida: 'ml' as const, porcao_g: 120, linhas: {} };
    vi.mocked(api.lerLote).mockResolvedValue({ ...lote, nutricao: { ...nutricao, volume_por_unidade_ml: 200 } });
    abrir();
    expect(await screen.findByText(/cada unidade teria 200 ml/)).toBeInTheDocument();
    expect(screen.getByText('Porção: 120 ml (1 unidade)')).toBeInTheDocument();
  });

  it('sem alérgeno cadastrado só imprime depois da conferência', async () => {
    vi.mocked(api.lerLote).mockResolvedValue({ ...lote, alergenos: [] });
    abrir();
    const botao = await screen.findByRole('button', { name: 'Imprimir 3 etiquetas' });
    expect(botao).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: /não tem alérgenos/ }));
    expect(botao).toBeEnabled();
  });

  it('código por venda: imprime todas com o espaço do código em branco', async () => {
    usarModo('venda');
    abrir();
    fireEvent.click(await screen.findByRole('button', { name: 'Imprimir 4 etiquetas' }));
    await waitFor(() => expect(etiqueta.imprimirPeloNavegador).toHaveBeenCalled());
    expect(folhas()).toEqual(['', '', '', '']);
  });

  it('lote sem códigos no modo por unidade: cria os códigos antes de imprimir', async () => {
    vi.mocked(api.lerLote).mockResolvedValue({ ...lote, codigos: [] });
    vi.mocked(api.criarCodigosDoLote).mockResolvedValue(lote);
    abrir();
    fireEvent.click(await screen.findByRole('button', { name: 'Criar 4 códigos' }));
    expect(await screen.findByRole('button', { name: 'Imprimir 3 etiquetas' })).toBeEnabled();
  });

  it('avisa quais ingredientes faltam para a tabela nutricional, sem impedir a impressão', async () => {
    vi.mocked(api.lerLote).mockResolvedValue({ ...lote, nutricao: { completo: false, contem_lactose: null, faltando: [{ nome: 'Geleia', motivo: 'valores' }] } });
    abrir();
    expect(await screen.findByText('Geleia')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Imprimir 3 etiquetas' })).toBeEnabled();
  });

  it('edita as datas e a quantidade do lote', async () => {
    vi.mocked(api.editarLote).mockResolvedValue({ ...lote, validade_em: '2027-02-10', quantidade: 2, codigos: lote.codigos.slice(0, 2) });
    abrir();
    fireEvent.click(await screen.findByRole('button', { name: 'Editar lote' }));
    fireEvent.change(screen.getByLabelText('Data de validade'), { target: { value: '2026-01-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar lote' }));
    expect(screen.getByRole('alert')).toHaveTextContent('depois da produção');
    fireEvent.change(screen.getByLabelText('Data de validade'), { target: { value: '2027-02-10' } });
    fireEvent.change(screen.getByLabelText('Quantidade de etiquetas'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar lote' }));
    expect(await screen.findByText(/vence 10\/02\/2027/)).toBeInTheDocument();
    expect(api.editarLote).toHaveBeenCalledWith(7, { fabricado_em: '2026-12-14', validade_em: '2027-02-10', quantidade: 2 });
    expect(screen.getByRole('button', { name: 'Imprimir 1 etiqueta' })).toBeEnabled();
  });

  it('erro ao abrir o lote aparece na tela', async () => {
    vi.mocked(api.lerLote).mockRejectedValue(new Error('x'));
    abrir();
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível abrir este lote.');
  });
});
