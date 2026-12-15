import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
  avaliacao_google_url: 'https://g.page/r/CUh4RKceQHFKEAE/review',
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
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent('Código já usado');
    expect(alerta).toHaveTextContent('Este código já foi usado.');
    expect(api.validarCodigo).toHaveBeenCalledWith('x'.repeat(43), 'AB2C');
    // Começar a digitar outro código apaga o aviso.
    fireEvent.change(caixas[0], { target: { value: 'z' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each([
    [429, 'Muitas tentativas erradas seguidas. Aguarde.', 'Muitas tentativas'],
    [400, 'Código não encontrado. Confira.', 'Código não encontrado'],
    [400, 'Este código expirou em 05/03/2026. Fale com a loja se achar que é um engano.', 'Código expirado'],
    [400, 'Esta compra foi cancelada, então o código não vale selo. Fale com a loja.', 'Compra cancelada'],
    [400, 'Este código foi cancelado pela loja.', 'Código cancelado'],
  ])('erro %i vira cartão de alerta com título específico (%s)', async (status, error, titulo) => {
    localStorage.setItem('latruffa_fidelidade_token', 'x'.repeat(43));
    vi.mocked(api.lerCartao).mockResolvedValue(cartao(3));
    vi.mocked(api.validarCodigo).mockRejectedValue({ response: { status, data: { error } } });
    render(<FidelidadePublica />);
    await screen.findByText('Seu progresso');
    fireEvent.change(screen.getAllByLabelText(/Código da compra, caractere/)[0], { target: { value: 'ab2c' } });
    fireEvent.click(screen.getByRole('button', { name: /Validar compra/ }));
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent(titulo);
    // A frase igual ao título não se repete no texto; o resto da mensagem do servidor aparece.
    const resto = error.startsWith(`${titulo}.`) ? error.slice(titulo.length + 1).trim() : error;
    expect(alerta).toHaveTextContent(resto);
    if (resto !== error) expect(alerta.textContent?.split(titulo).length).toBe(2);
  });

  it('código com menos de 4 caracteres avisa sem chamar a API', async () => {
    localStorage.setItem('latruffa_fidelidade_token', 'x'.repeat(43));
    vi.mocked(api.lerCartao).mockResolvedValue(cartao(3));
    render(<FidelidadePublica />);
    await screen.findByText('Seu progresso');
    fireEvent.click(screen.getByRole('button', { name: /Validar compra/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Código incompleto');
    expect(api.validarCodigo).not.toHaveBeenCalled();
  });

  it('código válido mostra cartão de sucesso com selos e some ao digitar outro código', async () => {
    localStorage.setItem('latruffa_fidelidade_token', 'x'.repeat(43));
    vi.mocked(api.lerCartao).mockResolvedValue(cartao(3));
    vi.mocked(api.validarCodigo).mockResolvedValue(cartao(4));
    render(<FidelidadePublica />);
    await screen.findByText('Seu progresso');
    const caixas = screen.getAllByLabelText(/Código da compra, caractere/);
    fireEvent.change(caixas[0], { target: { value: 'ab2c' } });
    fireEvent.click(screen.getByRole('button', { name: /Validar compra/ }));
    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent('Código validado! +1 selo no seu cartão');
    expect(status).toHaveTextContent('Você tem 4 de 10 selos. Faltam 6 compras');
    fireEvent.change(screen.getAllByLabelText(/Código da compra, caractere/)[0], { target: { value: 'x' } });
    expect(screen.queryByText(/Código validado!/)).not.toBeInTheDocument();
  });

  it('o aviso de sucesso some sozinho em 6 segundos', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      localStorage.setItem('latruffa_fidelidade_token', 'x'.repeat(43));
      vi.mocked(api.lerCartao).mockResolvedValue(cartao(3));
      vi.mocked(api.validarCodigo).mockResolvedValue(cartao(4));
      render(<FidelidadePublica />);
      await screen.findByText('Seu progresso');
      fireEvent.change(screen.getAllByLabelText(/Código da compra, caractere/)[0], { target: { value: 'ab2c' } });
      fireEvent.click(screen.getByRole('button', { name: /Validar compra/ }));
      expect(await screen.findByText(/Código validado!/)).toBeInTheDocument();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(6100);
      });
      expect(screen.queryByText(/Código validado!/)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('último selo: o aviso de sucesso comemora e aponta para o prêmio', async () => {
    localStorage.setItem('latruffa_fidelidade_token', 'x'.repeat(43));
    vi.mocked(api.lerCartao).mockResolvedValue(cartao(9));
    vi.mocked(api.validarCodigo).mockResolvedValue(cartao(10));
    render(<FidelidadePublica />);
    await screen.findByText('Seu progresso');
    fireEvent.change(screen.getAllByLabelText(/Código da compra, caractere/)[0], { target: { value: 'ab2c' } });
    fireEvent.click(screen.getByRole('button', { name: /Validar compra/ }));
    expect(await screen.findByRole('heading', { name: 'Parabéns!' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Cartão completo!');
    expect(screen.getByRole('status')).toHaveTextContent('Resgatar prêmio');
  });

  it('falha ao resgatar mostra cartão de alerta', async () => {
    localStorage.setItem('latruffa_fidelidade_token', 'x'.repeat(43));
    vi.mocked(api.lerCartao).mockResolvedValue(cartao(10));
    vi.mocked(api.resgatarPremio).mockRejectedValue({ response: { status: 409, data: { error: 'Você tem 8 de 10 selos.' } } });
    render(<FidelidadePublica />);
    await screen.findByRole('heading', { name: 'Parabéns!' });
    fireEvent.click(screen.getByRole('button', { name: /Resgatar prêmio/ }));
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent('Selos insuficientes');
    expect(alerta).toHaveTextContent('Você tem 8 de 10 selos.');
  });

  it('resgate recusado por já haver prêmio aberto mostra a mensagem e deixa tentar de novo', async () => {
    localStorage.setItem('latruffa_fidelidade_token', 'x'.repeat(43));
    vi.mocked(api.lerCartao).mockResolvedValue(cartao(10));
    const msg = 'Você já tem um prêmio para retirar (código K7M3QZ). Mostre esse código na loja; depois da baixa você pode resgatar o próximo.';
    vi.mocked(api.resgatarPremio).mockRejectedValue({ response: { status: 409, data: { error: msg } } });
    render(<FidelidadePublica />);
    await screen.findByRole('heading', { name: 'Parabéns!' });
    fireEvent.click(screen.getByRole('button', { name: /Resgatar prêmio/ }));
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent('K7M3QZ');
    expect(alerta).not.toHaveTextContent('Selos insuficientes');
    expect(screen.getByRole('button', { name: /Resgatar prêmio/ })).toBeEnabled();
  });

  it('botões de contato: aparecem no cartão só com o dado existente, abrindo em nova aba', async () => {
    localStorage.setItem('latruffa_fidelidade_token', 'x'.repeat(43));
    vi.mocked(api.lerCartao).mockResolvedValue(cartao(3));
    render(<FidelidadePublica />);
    await screen.findByText('Seu progresso');
    const zap = screen.getByRole('link', { name: 'Falar no WhatsApp' });
    expect(zap).toHaveAttribute('href', expect.stringContaining('https://wa.me/5511999998888'));
    expect(screen.getByRole('link', { name: 'Instagram' })).toHaveAttribute('href', 'https://instagram.com/latruffadoces');
    const google = screen.getByRole('link', { name: 'Avaliar no Google' });
    expect(google).toHaveAttribute('href', 'https://g.page/r/CUh4RKceQHFKEAE/review');
    for (const a of [zap, google]) {
      expect(a).toHaveAttribute('target', '_blank');
      expect(a).toHaveAttribute('rel', 'noopener noreferrer');
    }
  });

  it('botões de contato somem quando a loja não cadastrou o dado (e o link do Google exige https)', async () => {
    localStorage.setItem('latruffa_fidelidade_token', 'x'.repeat(43));
    vi.mocked(api.lerCartao).mockResolvedValue(
      cartao(3, { config: { ...config, whatsapp_loja: null, instagram_loja: null, avaliacao_google_url: 'javascript:alert(1)' } })
    );
    render(<FidelidadePublica />);
    await screen.findByText('Seu progresso');
    expect(screen.queryByRole('link', { name: 'Falar no WhatsApp' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Instagram' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Avaliar no Google' })).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Contato com a loja' })).not.toBeInTheDocument();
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

  it('aba Minhas compras sem cadastro convida a cadastrar e exibe contato da loja', async () => {
    vi.mocked(api.lerConfigPublica).mockResolvedValue({ loja: { nome: 'La Truffa Doces', slug: 'la-truffa' }, config });
    render(<FidelidadePublica />);
    await screen.findByRole('heading', { name: /Bem-vindo/ });

    fireEvent.click(screen.getByRole('tab', { name: /Minhas compras/ }));

    expect(await screen.findByRole('heading', { name: 'Minhas Compras' })).toBeInTheDocument();
    expect(screen.getByText(/Cadastre-se no Cartão Fidelidade para ver o histórico/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Fale com a La Truffa/ })).toBeInTheDocument();
    expect(screen.getByText('Ter a Dom, 13h às 20h')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Instagram/ })).toHaveAttribute('href', 'https://instagram.com/latruffadoces');
    expect(screen.getByRole('link', { name: /Falar no WhatsApp/ })).toHaveAttribute('href', expect.stringContaining('https://wa.me/5511999998888'));

    fireEvent.click(screen.getByRole('button', { name: /Cadastrar no Cartão Fidelidade/ }));
    expect(await screen.findByRole('heading', { name: /Bem-vindo\(a\) ao Cartão Fidelidade/ })).toBeInTheDocument();
  });

  it('aba Minhas compras com token carrega e exibe histórico de compras validadas', async () => {
    const token = 'y'.repeat(43);
    localStorage.setItem('latruffa_fidelidade_token', token);
    vi.mocked(api.lerCartao).mockResolvedValue(cartao(4));
    vi.mocked(api.lerPedidosCliente).mockResolvedValue(pedidosExemplo);

    render(<FidelidadePublica />);
    await screen.findByText('Seu progresso');

    fireEvent.click(screen.getByRole('tab', { name: /Minhas compras/ }));

    expect(await screen.findByText('Pedido #42')).toBeInTheDocument();
    expect(api.lerPedidosCliente).toHaveBeenCalledWith(token);
    expect(screen.getByText('Entregue')).toBeInTheDocument();
    expect(screen.getByText(/Ninho com Nutella/)).toBeInTheDocument();
    expect(screen.getAllByText('R$ 16,00').length).toBeGreaterThanOrEqual(1);
  });
});

describe('caixa de avaliação pós-uso', () => {
  const CHAVE = 'latruffa_avaliacao_padrao';
  const URL_GOOGLE = 'https://g.page/r/CUh4RKceQHFKEAE/review';
  const resgate = { codigo: 'K7M3QZ', gerado_em: '2026-11-30T12:00:00Z', descricao_premio: '1 dindin' };

  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
    window.history.replaceState(null, '', '/fidelidade');
    localStorage.setItem('latruffa_fidelidade_token', 'x'.repeat(43));
  });

  const caixa = () => screen.queryByRole('region', { name: 'Avalie a loja no Google' });

  async function validar() {
    vi.mocked(api.lerCartao).mockResolvedValue(cartao(3));
    vi.mocked(api.validarCodigo).mockResolvedValue(cartao(4));
    render(<FidelidadePublica />);
    await screen.findByText('Seu progresso');
    expect(caixa()).not.toBeInTheDocument();
    fireEvent.change(screen.getAllByLabelText(/Código da compra, caractere/)[0], { target: { value: 'ab2c' } });
    fireEvent.click(screen.getByRole('button', { name: /Validar compra/ }));
    await screen.findByText(/Código validado!/);
  }

  async function resgatar() {
    vi.mocked(api.lerCartao).mockResolvedValue(cartao(10));
    vi.mocked(api.resgatarPremio).mockResolvedValue({ ...cartao(0, { resgate_aberto: resgate }), resgate });
    render(<FidelidadePublica />);
    await screen.findByRole('heading', { name: 'Parabéns!' });
    expect(caixa()).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Resgatar prêmio/ }));
    await screen.findByText('Prêmio resgatado!');
  }

  it('aparece depois de validar um código, com texto, estrelas e botões', async () => {
    await validar();
    const regiao = caixa();
    expect(regiao).toBeInTheDocument();
    expect(within(regiao as HTMLElement).getByRole('heading', { name: 'Gostou dos nossos doces?' })).toBeInTheDocument();
    expect(regiao).toHaveTextContent('Sua avaliação no Google ajuda muito a La Truffa Doces!');
    expect(within(regiao as HTMLElement).getByRole('button', { name: 'Agora não' })).toBeInTheDocument();
    // Não rouba o foco.
    expect(regiao).not.toContainElement(document.activeElement as HTMLElement);
  });

  it('aparece depois de resgatar o prêmio', async () => {
    await resgatar();
    expect(caixa()).toBeInTheDocument();
  });

  it('não aparece quando a loja não tem link de avaliação', async () => {
    vi.mocked(api.lerCartao).mockResolvedValue(cartao(3, { config: { ...config, avaliacao_google_url: null } }));
    vi.mocked(api.validarCodigo).mockResolvedValue(cartao(4, { config: { ...config, avaliacao_google_url: null } }));
    render(<FidelidadePublica />);
    await screen.findByText('Seu progresso');
    fireEvent.change(screen.getAllByLabelText(/Código da compra, caractere/)[0], { target: { value: 'ab2c' } });
    fireEvent.click(screen.getByRole('button', { name: /Validar compra/ }));
    await screen.findByText(/Código validado!/);
    expect(caixa()).not.toBeInTheDocument();
  });

  it('fica na tela depois que o aviso de sucesso some (6 s)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await validar();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(6100);
      });
      expect(screen.queryByText(/Código validado!/)).not.toBeInTheDocument();
      expect(caixa()).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('"Agora não" esconde a caixa, bloqueia por 30 dias e ela volta depois', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-12-01T12:00:00Z'));
      await validar();
      fireEvent.click(screen.getByRole('button', { name: 'Agora não' }));
      expect(caixa()).not.toBeInTheDocument();
      expect(localStorage.getItem(CHAVE)).not.toBeNull();
      cleanup();

      // 29 dias depois: ainda bloqueada.
      vi.setSystemTime(new Date('2026-12-30T12:00:00Z'));
      await validar();
      expect(caixa()).not.toBeInTheDocument();
      cleanup();

      // 30 dias depois: reaparece.
      vi.setSystemTime(new Date('2026-12-31T12:00:01Z'));
      await validar();
      expect(caixa()).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('o resgate também respeita os 30 dias do "Agora não"', async () => {
    localStorage.setItem(CHAVE, JSON.stringify({ adiadoEm: Date.now() - 5 * 24 * 60 * 60 * 1000 }));
    await resgatar();
    expect(caixa()).not.toBeInTheDocument();
  });

  it('"Avaliar no Google" abre o link certo em nova aba e bloqueia para sempre', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['Date'] });
    try {
      await validar();
      const link = within(caixa() as HTMLElement).getByRole('link', { name: 'Avaliar no Google' });
      expect(link).toHaveAttribute('href', URL_GOOGLE);
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
      // jsdom não navega; só registra o clique.
      link.addEventListener('click', (e) => e.preventDefault());
      fireEvent.click(link);
      expect(caixa()).not.toBeInTheDocument();
      cleanup();

      vi.setSystemTime(new Date(Date.now() + 400 * 24 * 60 * 60 * 1000));
      await validar();
      expect(caixa()).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('só ignorar não bloqueia: aparece de novo no próximo uso', async () => {
    await validar();
    expect(caixa()).toBeInTheDocument();
    expect(localStorage.getItem(CHAVE)).toBeNull();
    cleanup();
    await validar();
    expect(caixa()).toBeInTheDocument();
  });
});
