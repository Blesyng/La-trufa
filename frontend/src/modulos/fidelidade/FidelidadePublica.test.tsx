import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { CardapioPublico, Cartao, ConfigPublica, PedidoCliente } from './api';

vi.mock('./api', () => ({
  lerConfigPublica: vi.fn(),
  lerCardapioPublico: vi.fn(),
  cadastrarCliente: vi.fn(),
  lerCartao: vi.fn(),
  lerPedidosCliente: vi.fn(),
  validarCodigo: vi.fn(),
  resgatarPremio: vi.fn(),
}));

import * as api from './api';
import FidelidadePublica from './paginas/FidelidadePublica';

const config: ConfigPublica = {
  nome_promocao: 'Clube',
  selos_necessarios: 10,
  descricao_premio: '1 dindin',
  validade_codigo_dias: 15,
  ativo: true,
  whatsapp_loja: '5511999998888',
  instagram_loja: 'latruffadoces',
  horario_funcionamento: 'Ter a Dom, 13h às 20h',
  mensagem_cliente: 'Feito com carinho todos os dias!',
};

const cartao = (selos: number, extra: Partial<Cartao> = {}): Cartao => ({
  cliente: { nome: 'Ana', selos_atuais: selos, faltam: Math.max(0, 10 - selos), premio_disponivel: selos >= 10 },
  config,
  resgate_aberto: null,
  ...extra,
});

const cardapioExemplo: CardapioPublico = {
  loja: 'La Truffa Doces',
  config: {
    nome_promocao: 'Clube',
    whatsapp_loja: '5511999998888',
    instagram_loja: 'latruffadoces',
    horario_funcionamento: 'Ter a Dom, 13h às 20h',
    mensagem_cliente: 'Feito com carinho todos os dias!',
  },
  produtos: [
    {
      id: 1,
      nome: 'Ninho com Nutella',
      descricao: 'Cremoso com creme de avelã',
      categoria: 'Especiais',
      preco_centavos: 800,
      foto: '/uploads/ninho.jpg',
      disponivel_agora: true,
    },
    {
      id: 2,
      nome: 'Maracujá',
      descricao: 'Refrescante com polpa da fruta',
      categoria: 'Tradicionais',
      preco_centavos: 600,
      foto: null,
      disponivel_agora: false,
    },
  ],
};

const pedidosExemplo: PedidoCliente[] = [
  {
    id: 101,
    numero: 42,
    criado_em: '2026-12-01T15:30:00.000Z',
    status: 'entregue',
    canal: 'whatsapp',
    total_centavos: 1600,
    itens: [{ nome_produto: 'Ninho com Nutella', quantidade: 2, preco_unitario_centavos: 800 }],
  },
];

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
    expect(await screen.findByText(/Falta 1 compra para/)).toBeInTheDocument();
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

  it('cliente sem cadastro pode abrir Cardápio, ver disponibilidade e montar pedido pelo WhatsApp', async () => {
    vi.mocked(api.lerConfigPublica).mockResolvedValue({ loja: { nome: 'La Truffa Doces', slug: 'la-truffa' }, config });
    vi.mocked(api.lerCardapioPublico).mockResolvedValue(cardapioExemplo);
    render(<FidelidadePublica />);

    await screen.findByRole('heading', { name: /Bem-vindo\(a\) ao Cartão Fidelidade/ });
    fireEvent.click(screen.getByRole('tab', { name: 'Cardápio' }));

    expect(await screen.findByRole('heading', { name: 'Nosso Cardápio' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Especiais' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Tradicionais' })).toBeInTheDocument();
    expect(screen.getByAltText('Ninho com Nutella')).toHaveAttribute('src', '/uploads/ninho.jpg');
    expect(screen.getAllByText('Disponível agora')).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Adicionar Ninho com Nutella' }));
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar Ninho com Nutella' }));
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar Maracujá' }));

    expect(screen.getByText('3 itens selecionados')).toBeInTheDocument();
    const botaoWhats = screen.getByRole('link', { name: /Pedir pelo WhatsApp/ });
    const href = botaoWhats.getAttribute('href') ?? '';
    expect(href.startsWith('https://wa.me/5511999998888?text=')).toBe(true);
    const mensagem = decodeURIComponent(href.split('?text=')[1] ?? '');
    expect(mensagem).toContain('2x Ninho com Nutella (R$ 16,00)');
    expect(mensagem).toContain('1x Maracujá (R$ 6,00)');
    expect(mensagem).toContain('R$ 22,00');
  });

  it('no Cardápio sem WhatsApp da loja configurado, mostra aviso em vez de link quebrado', async () => {
    const configSemWhats: ConfigPublica = { ...config, whatsapp_loja: null };
    vi.mocked(api.lerConfigPublica).mockResolvedValue({ loja: { nome: 'La Truffa Doces', slug: 'la-truffa' }, config: configSemWhats });
    vi.mocked(api.lerCardapioPublico).mockResolvedValue({
      ...cardapioExemplo,
      config: { ...cardapioExemplo.config, whatsapp_loja: null },
    });

    render(<FidelidadePublica />);
    await screen.findByRole('heading', { name: /Bem-vindo/ });
    fireEvent.click(screen.getByRole('tab', { name: 'Cardápio' }));
    await screen.findByText('Ninho com Nutella');

    fireEvent.click(screen.getByRole('button', { name: 'Adicionar Ninho com Nutella' }));

    expect(screen.queryByRole('link', { name: /Pedir pelo WhatsApp/ })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/WhatsApp da loja ainda não foi configurado/);
  });

  it('no Cardápio trata erro da API e permite tentar de novo', async () => {
    vi.mocked(api.lerConfigPublica).mockResolvedValue({ loja: { nome: 'La Truffa Doces', slug: 'la-truffa' }, config });
    vi.mocked(api.lerCardapioPublico)
      .mockRejectedValueOnce({ response: { status: 500, data: { error: 'Falha temporária' } } })
      .mockResolvedValueOnce(cardapioExemplo);

    render(<FidelidadePublica />);
    await screen.findByRole('heading', { name: /Bem-vindo/ });
    fireEvent.click(screen.getByRole('tab', { name: 'Cardápio' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Falha temporária');
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('Ninho com Nutella')).toBeInTheDocument();
  });

  it('aba Minhas Compras & Loja sem cadastro convida a cadastrar e exibe contato da loja', async () => {
    vi.mocked(api.lerConfigPublica).mockResolvedValue({ loja: { nome: 'La Truffa Doces', slug: 'la-truffa' }, config });
    render(<FidelidadePublica />);
    await screen.findByRole('heading', { name: /Bem-vindo/ });

    fireEvent.click(screen.getByRole('tab', { name: /Minhas Compras/ }));

    expect(await screen.findByRole('heading', { name: 'Minhas Compras' })).toBeInTheDocument();
    expect(screen.getByText(/Cadastre-se no Cartão Fidelidade para ver o histórico/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Fale com a La Truffa/ })).toBeInTheDocument();
    expect(screen.getByText('Ter a Dom, 13h às 20h')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /@latruffadoces/ })).toHaveAttribute('href', 'https://instagram.com/latruffadoces');
    expect(screen.getByRole('link', { name: /Chamar no WhatsApp/ })).toHaveAttribute('href', expect.stringContaining('https://wa.me/5511999998888'));

    fireEvent.click(screen.getByRole('button', { name: /Cadastrar no Cartão Fidelidade/ }));
    expect(await screen.findByRole('heading', { name: /Bem-vindo\(a\) ao Cartão Fidelidade/ })).toBeInTheDocument();
  });

  it('aba Minhas Compras & Loja com token carrega e exibe histórico de compras validadas', async () => {
    const token = 'y'.repeat(43);
    localStorage.setItem('latruffa_fidelidade_token', token);
    vi.mocked(api.lerCartao).mockResolvedValue(cartao(4));
    vi.mocked(api.lerPedidosCliente).mockResolvedValue(pedidosExemplo);

    render(<FidelidadePublica />);
    await screen.findByText('Seu progresso');

    fireEvent.click(screen.getByRole('tab', { name: /Minhas Compras/ }));

    expect(await screen.findByText('Pedido #42')).toBeInTheDocument();
    expect(api.lerPedidosCliente).toHaveBeenCalledWith(token);
    expect(screen.getByText('Entregue')).toBeInTheDocument();
    expect(screen.getByText(/Ninho com Nutella/)).toBeInTheDocument();
    expect(screen.getAllByText('R$ 16,00').length).toBeGreaterThanOrEqual(1);
  });
});
