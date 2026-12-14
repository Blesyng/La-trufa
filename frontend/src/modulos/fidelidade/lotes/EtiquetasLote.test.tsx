import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from './api';
import * as etiqueta from './etiqueta';
import * as impressora from '../impressao/impressoraTermica';
import { lerConfigPainel, type ConfigPainel } from '../api';
import { MemoryRouter } from 'react-router-dom';
import EtiquetasLote from './EtiquetasLote';

vi.mock('./api');
vi.mock('../api', () => ({ lerConfigPainel: vi.fn() }));
vi.mock('./etiqueta', () => ({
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

describe('EtiquetasLote', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    usarModo('unidade');
    vi.mocked(api.lerLote).mockResolvedValue(lote);
    vi.mocked(impressora.obterEstadoImpressora).mockReturnValue(desconectada);
    vi.mocked(impressora.enviarParaImpressora).mockResolvedValue(undefined);
  });

  it('sem impressora usa o navegador, com uma etiqueta por código ainda livre', async () => {
    render(<MemoryRouter><EtiquetasLote loteId={7} /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Imprimir 3 etiquetas' }));
    await waitFor(() => expect(etiqueta.imprimirPeloNavegador).toHaveBeenCalled());
    const folhas = vi.mocked(etiqueta.imprimirPeloNavegador).mock.calls[0][0] as unknown as { codigo: string }[];
    expect(folhas.map((f) => f.codigo)).toEqual(['AAA2', 'CCC4', 'DDD5']);
    expect(screen.getByText('Maria')).toBeInTheDocument();
  });

  it('se a impressora cai no meio, diz onde parou e continua dali sem repetir', async () => {
    vi.mocked(impressora.obterEstadoImpressora).mockReturnValue(conectada);
    vi.mocked(impressora.enviarParaImpressora).mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('A conexão com a impressora caiu.'));
    render(<MemoryRouter><EtiquetasLote loteId={7} /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Imprimir 3 etiquetas' }));
    expect(await screen.findByText(/Parou na etiqueta 3/, undefined, { timeout: 3000 })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Imprimir 2 etiquetas' })).toBeEnabled();
  });

  it('sem alérgeno cadastrado só imprime depois da conferência', async () => {
    vi.mocked(api.lerLote).mockResolvedValue({ ...lote, alergenos: [] });
    render(<MemoryRouter><EtiquetasLote loteId={7} /></MemoryRouter>);
    const botao = await screen.findByRole('button', { name: 'Imprimir 3 etiquetas' });
    expect(botao).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: /não tem alérgenos/ }));
    expect(botao).toBeEnabled();
  });

  it('código por venda: imprime todas com o espaço do código em branco', async () => {
    usarModo('venda');
    render(<MemoryRouter><EtiquetasLote loteId={7} /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Imprimir 4 etiquetas' }));
    await waitFor(() => expect(etiqueta.imprimirPeloNavegador).toHaveBeenCalled());
    const folhas = vi.mocked(etiqueta.imprimirPeloNavegador).mock.calls[0][0] as unknown as { codigo: string }[];
    expect(folhas.map((f) => f.codigo)).toEqual(['', '', '', '']);
  });

  it('lote sem códigos no modo por unidade: cria os códigos antes de imprimir', async () => {
    vi.mocked(api.lerLote).mockResolvedValue({ ...lote, codigos: [] });
    vi.mocked(api.criarCodigosDoLote).mockResolvedValue(lote);
    render(<MemoryRouter><EtiquetasLote loteId={7} /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Criar 4 códigos' }));
    expect(await screen.findByRole('button', { name: 'Imprimir 3 etiquetas' })).toBeEnabled();
  });

  it('avisa quais ingredientes faltam para a tabela nutricional, sem impedir a impressão', async () => {
    vi.mocked(api.lerLote).mockResolvedValue({ ...lote, nutricao: { completo: false, contem_lactose: null, faltando: [{ nome: 'Geleia', motivo: 'valores' }] } });
    render(<MemoryRouter><EtiquetasLote loteId={7} /></MemoryRouter>);
    expect(await screen.findByText('Geleia')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Imprimir 3 etiquetas' })).toBeEnabled();
  });

  it('edita as datas e a quantidade do lote', async () => {
    vi.mocked(api.editarLote).mockResolvedValue({ ...lote, validade_em: '2027-02-10', quantidade: 2, codigos: lote.codigos.slice(0, 2) });
    render(<MemoryRouter><EtiquetasLote loteId={7} /></MemoryRouter>);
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
    render(<MemoryRouter><EtiquetasLote loteId={7} /></MemoryRouter>);
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível abrir este lote.');
  });
});
