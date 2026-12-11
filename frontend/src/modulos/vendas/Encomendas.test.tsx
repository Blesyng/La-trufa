import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Encomendas from './Encomendas';
import { CascaContext, type ValorCasca } from '../casca/contextos';
import { api as clienteHttp } from '../../services/apiClient';
import { reciboComSinal50, resumoDoPedido } from './mensagens';

vi.mock('../../services/apiClient', () => ({ api: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));

const http = vi.mocked(clienteHttp);

const RESUMO = {
  id: 5,
  numero: 5,
  canal: 'whatsapp',
  status: 'recebido',
  entrega_em: '2026-12-20T18:00:00.000Z',
  cliente: { id: 9, nome: 'Maria' },
  total_centavos: 9000,
  pago_centavos: 0,
  saldo_centavos: 9000,
  sinal_exigido_centavos: 4500,
  codigo_externo: null,
  created_at: '2026-11-30T12:00:00.000Z',
};

const DETALHE = {
  ...RESUMO,
  tipo_entrega: 'retirada',
  observacoes: 'Sem granulado',
  desconto_centavos: 0,
  subtotal_centavos: 9000,
  sinal_percentual: 50,
  cancelado_motivo: null,
  pagamentos: [],
  itens: [
    { id: 1, product_id: 1, nome_produto: 'Ninho', quantidade: 10, preco_unitario_centavos: 600, total_centavos: 6000 },
    { id: 2, product_id: 2, nome_produto: 'Oreo', quantidade: 5, preco_unitario_centavos: 600, total_centavos: 3000 },
  ],
};

let lista: unknown[];

beforeEach(() => {
  vi.clearAllMocks();
  lista = [RESUMO];
  http.get.mockImplementation(((url: string) => {
    if (url === '/pedidos') return Promise.resolve({ data: { items: lista, total: lista.length, page: 1, limit: 50 } });
    if (url === '/pedidos/5') return Promise.resolve({ data: DETALHE });
    if (url === '/clientes/9') return Promise.resolve({ data: { id: 9, nome: 'Maria', telefone: '5511912345678' } });
    return Promise.reject({ response: { status: 404, data: { error: 'Não encontrado' } } });
  }) as never);
  http.post.mockResolvedValue({ data: {} } as never);
  http.patch.mockResolvedValue({ data: DETALHE } as never);
});

const casca = { rotas: [], papel: 'owner', tema: {}, abrirPlanos: () => {} } as unknown as ValorCasca;

function abrir(url = '/encomendas') {
  render(
    <MemoryRouter initialEntries={[url]}>
      <CascaContext.Provider value={casca}>
        <Encomendas />
      </CascaContext.Provider>
    </MemoryRouter>
  );
}

describe('encomendas: lista', () => {
  it('mostra o cartão com status, pagamento em aberto e o botão do sinal', async () => {
    abrir();
    const item = await screen.findByRole('listitem');
    expect(within(item).getByText('#5 · Maria')).toBeInTheDocument();
    expect(within(item).getByText('20/12/2026')).toBeInTheDocument();
    expect(within(item).getByText('Pendente')).toBeInTheDocument();
    expect(within(item).getByText('Falta R$ 90,00')).toBeInTheDocument();
    expect(within(item).getByRole('button', { name: /Receber sinal R\$ 45,00/ })).toBeInTheDocument();
  });

  it('só traz encomendas com data de entrega (filtro) e vazio mostra a orientação', async () => {
    lista = [];
    abrir();
    expect(await screen.findByText(/Nenhuma entrega para hoje/)).toBeInTheDocument();
    expect(http.get).toHaveBeenCalledWith('/pedidos', { params: expect.objectContaining({ entrega_de: expect.any(String) }) });
  });

  it('Hoje vazio ensina e leva para Próximas; cada aba pede o status e o intervalo certos', async () => {
    lista = [];
    abrir();
    fireEvent.click(await screen.findByRole('button', { name: 'Ver as próximas' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Próximas' })).toHaveAttribute('aria-checked', 'true'));
    const chamadas = http.get.mock.calls.filter((c) => c[0] === '/pedidos').map((c) => (c[1] as { params: Record<string, string> }).params);
    expect(chamadas[0]).toMatchObject({ status: 'recebido,sinal_pago,em_producao,pronto', direcao: 'asc', entrega_ate: expect.stringContaining('-03:00') });
    expect(chamadas.at(-1)).toMatchObject({ status: 'recebido,sinal_pago,em_producao,pronto', direcao: 'asc', entrega_de: expect.stringContaining('-03:00') });
    fireEvent.click(screen.getByRole('radio', { name: 'Concluídas' }));
    await waitFor(() => {
      const ultima = http.get.mock.calls.filter((c) => c[0] === '/pedidos').at(-1)![1] as { params: Record<string, string> };
      expect(ultima.params).toMatchObject({ status: 'entregue,cancelado', direcao: 'desc' });
    });
  });

  it('lê ?filtro=concluidas da URL e Carregar mais busca a próxima página', async () => {
    http.get.mockImplementation(((url: string, cfg?: { params?: { page?: number } }) => {
      if (url !== '/pedidos') return Promise.reject({ response: { status: 404, data: {} } });
      const pagina = cfg?.params?.page ?? 1;
      const item = { ...RESUMO, id: pagina, numero: pagina, status: 'entregue' };
      return Promise.resolve({ data: { items: [item], total: 2, page: pagina, limit: 20 } });
    }) as never);
    abrir('/encomendas?filtro=concluidas');
    expect(await screen.findByText('#1 · Maria')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Concluídas' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('button', { name: /Carregar mais/ }));
    expect(await screen.findByText('#2 · Maria')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Carregar mais/ })).not.toBeInTheDocument();
  });

  it('receber o sinal lança o pagamento do sinal na forma escolhida', async () => {
    abrir();
    await screen.findByRole('listitem');
    fireEvent.click(screen.getByRole('radio', { name: 'Dinheiro' }));
    fireEvent.click(screen.getByRole('button', { name: /Receber sinal/ }));
    await waitFor(() => expect(http.post).toHaveBeenCalled());
    const [url, corpo] = http.post.mock.calls[0] as [string, Record<string, unknown>];
    expect(url).toBe('/pedidos/5/pagamentos');
    expect(corpo).toMatchObject({ tipo: 'sinal', forma: 'dinheiro', valor: '45,00' });
    expect(String(corpo.chave_idempotencia).length).toBeGreaterThanOrEqual(8);
  });

  it('sinal pago: o próximo passo é iniciar a produção', async () => {
    lista = [{ ...RESUMO, status: 'sinal_pago', pago_centavos: 4500, saldo_centavos: 4500 }];
    abrir();
    await screen.findByText('Sinal pago · falta R$ 45,00');
    fireEvent.click(screen.getByRole('button', { name: 'Iniciar produção' }));
    await waitFor(() => expect(http.post).toHaveBeenCalledWith('/pedidos/5/status', { para: 'em_producao' }));
  });

  it('erro do servidor aparece no cartão', async () => {
    http.post.mockRejectedValue({ response: { status: 409, data: { error: 'Sinal pendente' } } } as never);
    abrir();
    await screen.findByRole('listitem');
    fireEvent.click(screen.getByRole('button', { name: /Receber sinal/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Sinal pendente');
  });
});

describe('encomendas: mensagens de WhatsApp', () => {
  it('Resumo do pedido e Recibo com sinal de 50% abrem a conversa do cliente com os textos do legado', async () => {
    const abrirJanela = vi.spyOn(window, 'open').mockReturnValue(null);
    abrir();
    await screen.findByRole('listitem');
    fireEvent.click(screen.getByRole('button', { name: /Itens e mensagens/ }));
    const base = {
      cliente: 'Maria',
      itens: [
        { quantidade: 10, nome: 'Ninho', total_centavos: 6000 },
        { quantidade: 5, nome: 'Oreo', total_centavos: 3000 },
      ],
      total_centavos: 9000,
      entrega_em: '2026-12-20T18:00:00.000Z',
    };

    fireEvent.click(await screen.findByRole('button', { name: 'Resumo do pedido' }));
    let url = String(abrirJanela.mock.calls[0][0]);
    expect(url).toContain('phone=5511912345678');
    expect(decodeURIComponent(url.split('text=')[1])).toBe(resumoDoPedido({ ...base, status: 'Pendente' }));

    fireEvent.click(screen.getByRole('button', { name: 'Recibo com sinal de 50%' }));
    url = String(abrirJanela.mock.calls[1][0]);
    expect(decodeURIComponent(url.split('text=')[1])).toBe(reciboComSinal50({ ...base, status: 'Pendente' }));
    expect(decodeURIComponent(url.split('text=')[1])).toContain('*Sinal (50%):* R$ 45,00');
    abrirJanela.mockRestore();
  });
});

describe('encomendas: editar e cancelar', () => {
  it('Editar abre o formulário com os itens travados e salva só o que mudou', async () => {
    abrir();
    await screen.findByRole('listitem');
    fireEvent.click(screen.getByRole('button', { name: /Itens e mensagens/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    expect(await screen.findByText('Editar encomenda #5')).toBeInTheDocument();
    expect(screen.getByText(/Os itens não mudam depois de salvos/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Sinal 30%' }));
    fireEvent.change(screen.getByPlaceholderText(/Observações/), { target: { value: 'Só chocolate' } });
    fireEvent.change(screen.getByLabelText('Desconto (R$)'), { target: { value: '5,00' } });
    fireEvent.click(screen.getByRole('button', { name: /Salvar encomenda/ }));
    await waitFor(() => expect(http.patch).toHaveBeenCalled());
    expect(http.patch).toHaveBeenCalledWith('/pedidos/5', { observacoes: 'Só chocolate', sinal_percentual: '30', desconto: '5,00' });
  });

  it('cancelar pede o motivo e chama o cancelamento', async () => {
    abrir();
    await screen.findByRole('listitem');
    fireEvent.click(screen.getByRole('button', { name: /Itens e mensagens/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar encomenda' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cancelamento' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('motivo');
    expect(http.post).not.toHaveBeenCalled();
    fireEvent.change(screen.getByPlaceholderText('Motivo do cancelamento'), { target: { value: 'Cliente desistiu' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cancelamento' }));
    await waitFor(() => expect(http.post).toHaveBeenCalledWith('/pedidos/5/cancelar', { motivo: 'Cliente desistiu' }));
  });
});

describe('encomendas: nova', () => {
  it('cria a encomenda com cliente, data, itens com preço ajustado e sinal', async () => {
    http.get.mockImplementation(((url: string) => {
      if (url === '/pedidos') return Promise.resolve({ data: { items: [], total: 0, page: 1, limit: 50 } });
      if (url === '/produtos') return Promise.resolve({ data: { items: [{ id: 1, nome: 'Ninho', preco_centavos: 600 }], total: 1, page: 1, limit: 100 } });
      if (url === '/clientes') return Promise.resolve({ data: { items: [{ id: 9, nome: 'Maria', telefone: '5511912345678' }], total: 1, page: 1, limit: 5 } });
      if (url === '/clientes/9') return Promise.resolve({ data: { id: 9, nome: 'Maria', telefone: '5511912345678', enderecos: [] } });
      return Promise.reject({ response: { status: 404, data: {} } });
    }) as never);
    http.post.mockResolvedValue({ data: DETALHE } as never);
    abrir();
    fireEvent.click(await screen.findByRole('button', { name: /Nova encomenda/ }));
    fireEvent.change(await screen.findByPlaceholderText(/Buscar cliente/), { target: { value: 'Mar' } });
    fireEvent.click(await screen.findByRole('button', { name: /Maria/ }));
    await screen.findByRole('button', { name: 'Trocar cliente' });
    fireEvent.click(await screen.findByRole('button', { name: 'Colocar um Ninho' }));
    fireEvent.click(screen.getByRole('button', { name: 'Colocar um Ninho' }));
    fireEvent.change(screen.getByLabelText('Preço de Ninho'), { target: { value: '7,00' } });
    expect(screen.getByTestId('total-encomenda')).toHaveTextContent('R$ 14,00');
    fireEvent.change(screen.getByLabelText('Data de entrega'), { target: { value: '2099-12-20' } });
    fireEvent.click(screen.getByRole('button', { name: /Salvar encomenda/ }));
    await waitFor(() => expect(http.post).toHaveBeenCalled());
    const [url, corpo] = http.post.mock.calls[0] as [string, Record<string, unknown>];
    expect(url).toBe('/pedidos');
    expect(corpo).toMatchObject({
      canal: 'whatsapp',
      tipo_entrega: 'retirada',
      customer_id: 9,
      sinal_percentual: '50',
      itens: [{ product_id: 1, quantidade: 2, preco_praticado: '7,00' }],
    });
    expect(String(corpo.entrega_em)).toMatch(/^2099-12-20T/);
  });
});
