import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import FormEncomenda from './FormEncomenda';
import * as vendas from './api';
import * as ia from '../ia/api';

vi.mock('./api', async (original) => ({
  ...(await original<typeof import('./api')>()),
  listarProdutosVenda: vi.fn(),
  buscarCliente: vi.fn(),
  criarCliente: vi.fn(),
}));
vi.mock('../ia/api', () => ({
  preencherComIA: vi.fn(),
  preencherPorAudio: vi.fn(),
  statusIADaSessao: vi.fn().mockResolvedValue({ provedor: 'local', configurado: false, modelo: '', voz: false }),
}));

const PRODUTOS = [
  { id: 1, nome: 'Ninho', preco_centavos: 600 },
  { id: 2, nome: 'Morango', preco_centavos: 600 },
];

describe('FormEncomenda com o assistente de IA', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(vendas.listarProdutosVenda).mockResolvedValue(PRODUTOS as never);
    vi.mocked(vendas.criarCliente).mockResolvedValue({ id: 30, nome: 'Maria', telefone: '11988887777', email: null, data_nascimento: null, observacoes: null } as never);
  });

  it('preenche cliente novo, itens, data, entrega e observações só depois da confirmação', async () => {
    vi.mocked(ia.preencherComIA).mockResolvedValue({
      modo: 'gemini',
      aviso: null,
      transcricao: null,
      sugestao: {
        cliente_nome: 'Maria', cliente_telefone: '11988887777', customer_id: null,
        itens: [
          { product_id: 1, nome: 'Ninho', quantidade: 10 },
          { product_id: 2, nome: 'Morango', quantidade: 5 },
          { product_id: null, nome: 'Pistache', quantidade: 3 },
        ],
        entrega_data: '2099-12-18', entrega_hora: '15:00', tipo_entrega: 'entrega', endereco: 'Rua das Flores 12', observacoes: null,
      },
    } as never);
    render(<FormEncomenda pedido={null} podeDesconto={false} onSalvo={vi.fn()} onCancelar={vi.fn()} />);
    await waitFor(() => expect(vendas.listarProdutosVenda).toHaveBeenCalled());

    fireEvent.click(screen.getByRole('button', { name: /Preencher a encomenda com IA/ }));
    fireEvent.change(screen.getByLabelText('Descreva a encomenda'), { target: { value: 'Maria 10 ninho 5 morango' } });
    fireEvent.click(screen.getByRole('button', { name: 'Preencher campos' }));
    expect(await screen.findByText('Não achei o sabor Pistache')).toBeInTheDocument();
    expect(screen.getByText('Cliente nova: vai ser cadastrada ao preencher.')).toBeInTheDocument();
    expect(vendas.criarCliente).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Data de entrega')).toHaveValue('');

    fireEvent.click(screen.getByRole('button', { name: 'Preencher o formulário' }));
    await waitFor(() => expect(screen.getByLabelText('Data de entrega')).toHaveValue('2099-12-18'));
    expect(vendas.criarCliente).toHaveBeenCalledWith({ nome: 'Maria', telefone: '11988887777' });
    expect(screen.getByLabelText('Observações')).toHaveValue('Horário: 15:00\nEndereço: Rua das Flores 12');
    expect(screen.getByRole('radio', { name: 'Entrega' })).toBeChecked();
    expect(screen.getByLabelText('Preço de Ninho')).toBeInTheDocument();
    expect(screen.getByLabelText('Preço de Morango')).toBeInTheDocument();
    expect(screen.getByTestId('total-encomenda')).toHaveTextContent('90,00');
  });

  it('cliente existente entra por customer_id', async () => {
    vi.mocked(vendas.buscarCliente).mockResolvedValue({ id: 9, nome: 'Ana', telefone: null, email: null, data_nascimento: null, observacoes: null } as never);
    vi.mocked(ia.preencherComIA).mockResolvedValue({
      modo: 'gemini', aviso: null, transcricao: null,
      sugestao: { cliente_nome: 'Ana', cliente_telefone: null, customer_id: 9, itens: [], entrega_data: null, entrega_hora: null, tipo_entrega: 'retirada', endereco: null, observacoes: 'Sem granulado' },
    } as never);
    render(<FormEncomenda pedido={null} podeDesconto={false} onSalvo={vi.fn()} onCancelar={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Preencher a encomenda com IA/ }));
    fireEvent.change(screen.getByLabelText('Descreva a encomenda'), { target: { value: 'Ana, sem granulado' } });
    fireEvent.click(screen.getByRole('button', { name: 'Preencher campos' }));
    const confirmar = await screen.findByRole('button', { name: 'Preencher o formulário' });
    expect(screen.queryByText(/Cliente nova/)).not.toBeInTheDocument();
    fireEvent.click(confirmar);
    await waitFor(() => expect(vendas.buscarCliente).toHaveBeenCalledWith(9));
    expect(vendas.criarCliente).not.toHaveBeenCalled();
    expect(await screen.findByText('Ana')).toBeInTheDocument();
    expect(screen.getByLabelText('Observações')).toHaveValue('Sem granulado');
  });
});
