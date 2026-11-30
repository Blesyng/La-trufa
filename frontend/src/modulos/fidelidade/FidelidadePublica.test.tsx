import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Cartao } from './api';

vi.mock('./api', () => ({
  lerConfigPublica: vi.fn(),
  cadastrarCliente: vi.fn(),
  lerCartao: vi.fn(),
  validarCodigo: vi.fn(),
  resgatarPremio: vi.fn(),
}));

import * as api from './api';
import FidelidadePublica from './paginas/FidelidadePublica';

const config = { nome_promocao: 'Clube', selos_necessarios: 10, descricao_premio: '1 dindin', validade_codigo_dias: 15, ativo: true };
const cartao = (selos: number, extra: Partial<Cartao> = {}): Cartao => ({
  cliente: { nome: 'Ana', selos_atuais: selos, faltam: Math.max(0, 10 - selos), premio_disponivel: selos >= 10 },
  config,
  resgate_aberto: null,
  ...extra,
});

describe('página pública do cartão fidelidade', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
    window.history.replaceState(null, '', '/fidelidade');
  });

  it('sem token mostra o cadastro (nome e WhatsApp) e guarda só o token recebido', async () => {
    vi.mocked(api.lerConfigPublica).mockResolvedValue({ loja: { nome: 'L', slug: 'l' }, config });
    vi.mocked(api.cadastrarCliente).mockResolvedValue({ token: 'tok'.repeat(15), ...cartao(0) });
    render(<FidelidadePublica />);
    expect(await screen.findByRole('heading', { name: /Bem-vindo\(a\) ao Cartão Fidelidade/ })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Seu nome'), { target: { value: 'Ana Souza' } });
    fireEvent.change(screen.getByLabelText('Seu WhatsApp'), { target: { value: '11987654321' } });
    expect(screen.getByLabelText('Seu WhatsApp')).toHaveValue('(11) 98765-4321');
    fireEvent.click(screen.getByRole('button', { name: /Cadastrar e continuar/ }));
    expect(await screen.findByText('Seu progresso')).toBeInTheDocument();
    expect(localStorage.getItem('latruffa_fidelidade_token')).toBe('tok'.repeat(15));
    expect(api.cadastrarCliente).toHaveBeenCalledWith({ nome: 'Ana Souza', whatsapp: '(11) 98765-4321', loja: undefined });
  });

  it('com token mostra o progresso e a contagem de compras que faltam', async () => {
    localStorage.setItem('latruffa_fidelidade_token', 'x'.repeat(43));
    vi.mocked(api.lerCartao).mockResolvedValue(cartao(9));
    render(<FidelidadePublica />);
    expect(await screen.findByText(/Faltam 1 compra para/)).toBeInTheDocument();
    expect(screen.getByLabelText('9 de 10 selos')).toBeInTheDocument();
  });

  it('código recusado mostra a mensagem da loja e mantém o cartão', async () => {
    localStorage.setItem('latruffa_fidelidade_token', 'x'.repeat(43));
    vi.mocked(api.lerCartao).mockResolvedValue(cartao(3));
    vi.mocked(api.validarCodigo).mockRejectedValue({ response: { status: 400, data: { error: 'Este código já foi usado.' } } });
    render(<FidelidadePublica />);
    await screen.findByText('Seu progresso');
    const caixas = screen.getAllByLabelText(/Código da compra, caractere/);
    fireEvent.change(caixas[0], { target: { value: 'ab2c' } });
    fireEvent.click(screen.getByRole('button', { name: /Validar compra/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Este código já foi usado.');
    expect(api.validarCodigo).toHaveBeenCalledWith('x'.repeat(43), 'AB2C');
  });

  it('token inválido (401) apaga o token e volta ao cadastro', async () => {
    localStorage.setItem('latruffa_fidelidade_token', 'x'.repeat(43));
    vi.mocked(api.lerCartao).mockRejectedValue({ response: { status: 401 } });
    vi.mocked(api.lerConfigPublica).mockResolvedValue({ loja: { nome: 'L', slug: 'l' }, config });
    render(<FidelidadePublica />);
    expect(await screen.findByRole('heading', { name: /Bem-vindo/ })).toBeInTheDocument();
    expect(localStorage.getItem('latruffa_fidelidade_token')).toBeNull();
  });

  it('10 selos: tela Parabéns, resgate mostra o código para apresentar', async () => {
    localStorage.setItem('latruffa_fidelidade_token', 'x'.repeat(43));
    vi.mocked(api.lerCartao).mockResolvedValue(cartao(10));
    const resgate = { codigo: 'K7M3QZ', gerado_em: '2026-11-30T12:00:00Z', descricao_premio: '1 dindin' };
    vi.mocked(api.resgatarPremio).mockResolvedValue({ ...cartao(0, { resgate_aberto: resgate }), resgate });
    render(<FidelidadePublica />);
    expect(await screen.findByRole('heading', { name: 'Parabéns!' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Resgatar prêmio/ }));
    await waitFor(() => expect(screen.getByLabelText(/Código de resgate: K 7 M 3 Q Z/)).toBeInTheDocument());
  });

  it('o token do link de acesso (?acesso=) é guardado e sai da barra de endereço', async () => {
    window.history.replaceState(null, '', '/fidelidade?acesso=' + 'z'.repeat(43));
    vi.mocked(api.lerCartao).mockResolvedValue(cartao(2));
    render(<FidelidadePublica />);
    await screen.findByText('Seu progresso');
    expect(localStorage.getItem('latruffa_fidelidade_token')).toBe('z'.repeat(43));
    expect(window.location.search).toBe('');
  });
});
