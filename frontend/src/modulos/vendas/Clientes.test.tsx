import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import Clientes from './Clientes';
import { api as clienteHttp } from '../../services/apiClient';
import { itensDeMenu } from '../casca/menu';
import { rotas } from './rotas';

vi.mock('../../services/apiClient', () => ({ api: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));

const http = vi.mocked(clienteHttp);

const MARIA = { id: 9, nome: 'Maria Souza', telefone: '5511912345678', email: null, data_nascimento: '1990-03-25', observacoes: 'Alérgica a amendoim' };

beforeEach(() => {
  vi.clearAllMocks();
  http.get.mockImplementation(((url: string) => {
    if (url === '/clientes') return Promise.resolve({ data: { items: [MARIA], total: 1, page: 1, limit: 50 } });
    if (url === '/clientes/9') return Promise.resolve({ data: { ...MARIA, enderecos: [{ id: 3, logradouro: 'Rua das Flores, 10', principal: true }] } });
    if (url === '/pedidos') {
      return Promise.resolve({ data: { items: [{ id: 5, numero: 5, status: 'entregue', total_centavos: 1800, created_at: '2026-11-20T12:00:00.000Z' }], total: 1, page: 1, limit: 10 } });
    }
    return Promise.reject({ response: { status: 404, data: {} } });
  }) as never);
  http.post.mockResolvedValue({ data: { ...MARIA, id: 10 } } as never);
  http.patch.mockResolvedValue({ data: MARIA } as never);
});

describe('clientes', () => {
  it('lista com WhatsApp que abre a conversa e data de nascimento', async () => {
    render(<Clientes />);
    expect(await screen.findByText('Maria Souza')).toBeInTheDocument();
    const link = screen.getByRole('button', { name: 'Abrir WhatsApp de Maria Souza' });
    expect(link).toHaveTextContent('(11) 91234-5678');
    expect(screen.getByText('25/03/1990')).toBeInTheDocument();
  });

  it('o WhatsApp abre a caixa; escolher pelo título monta o link com o nome', async () => {
    const padrao = http.get.getMockImplementation() as (url: string) => Promise<unknown>;
    http.get.mockImplementation(((url: string) =>
      url === '/mensagens'
        ? Promise.resolve({ data: { items: [{ id: 1, titulo: 'Esqueceu o dindin', texto: 'Oi, {nome}!' }] } })
        : padrao(url)) as never);
    render(<Clientes />);
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir WhatsApp de Maria Souza' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Esqueceu o dindin' }));
    expect(screen.getByRole('link', { name: /Enviar no WhatsApp/ })).toHaveAttribute('href', 'https://wa.me/5511912345678?text=Oi%2C%20Maria!');
  });

  it('busca chama a API com o termo (depois de uma pausa)', async () => {
    render(<Clientes />);
    await screen.findByText('Maria Souza');
    fireEvent.change(screen.getByPlaceholderText(/Buscar por nome/), { target: { value: 'Mar' } });
    await waitFor(() => expect(http.get).toHaveBeenCalledWith('/clientes', { params: expect.objectContaining({ q: 'Mar' }) }));
  });

  it('abrir mostra endereço, observações e histórico de pedidos', async () => {
    render(<Clientes />);
    await screen.findByText('Maria Souza');
    fireEvent.click(screen.getByRole('button', { name: /Endereço, observações e pedidos/ }));
    expect(await screen.findByText('Rua das Flores, 10', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('Alérgica a amendoim', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('#5 · 20/11/2026 · Entregue')).toBeInTheDocument();
    expect(screen.getByText('R$ 18,00')).toBeInTheDocument();
  });

  it('novo cliente envia nome, WhatsApp, nascimento e cria o endereço principal', async () => {
    render(<Clientes />);
    await screen.findByText('Maria Souza');
    fireEvent.click(screen.getByRole('button', { name: /Novo cliente/ }));
    fireEvent.change(screen.getByPlaceholderText('Nome'), { target: { value: 'Ana Lima' } });
    fireEvent.change(screen.getByPlaceholderText(/WhatsApp/), { target: { value: '(11) 98888-7777' } });
    fireEvent.change(screen.getByLabelText('Data de nascimento'), { target: { value: '1985-07-01' } });
    fireEvent.change(screen.getByPlaceholderText('Endereço'), { target: { value: 'Av. Brasil, 100' } });
    fireEvent.click(screen.getByRole('button', { name: /Salvar cliente/ }));
    await waitFor(() => expect(http.post).toHaveBeenCalledTimes(2));
    expect(http.post).toHaveBeenNthCalledWith(1, '/clientes', { nome: 'Ana Lima', telefone: '(11) 98888-7777', data_nascimento: '1985-07-01' });
    expect(http.post).toHaveBeenNthCalledWith(2, '/clientes/10/enderecos', { logradouro: 'Av. Brasil, 100', principal: true });
  });

  it('nome vazio não envia e mostra o erro', async () => {
    render(<Clientes />);
    await screen.findByText('Maria Souza');
    fireEvent.click(screen.getByRole('button', { name: /Novo cliente/ }));
    fireEvent.click(screen.getByRole('button', { name: /Salvar cliente/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Informe o nome');
    expect(http.post).not.toHaveBeenCalled();
  });

  it('editar atualiza o endereço existente em vez de criar outro', async () => {
    render(<Clientes />);
    await screen.findByText('Maria Souza');
    fireEvent.click(screen.getByRole('button', { name: 'Editar Maria Souza' }));
    const campo = await screen.findByPlaceholderText('Endereço');
    expect(campo).toHaveValue('Rua das Flores, 10');
    fireEvent.change(campo, { target: { value: 'Rua Nova, 5' } });
    fireEvent.click(screen.getByRole('button', { name: /Salvar cliente/ }));
    await waitFor(() => expect(http.patch).toHaveBeenCalledTimes(2));
    expect(http.patch).toHaveBeenCalledWith('/clientes/9/enderecos/3', { logradouro: 'Rua Nova, 5' });
    expect(http.post).not.toHaveBeenCalled();
  });
});

describe('rotas do módulo de vendas', () => {
  it('registra /vender, /encomendas e /clientes com item de menu', () => {
    expect(rotas.map((r) => [r.caminho, r.menu?.rotulo])).toEqual([
      ['/vender', 'Vender'],
      ['/encomendas', 'Encomendas'],
      ['/clientes', 'Clientes'],
    ]);
    expect(itensDeMenu(rotas, 'staff').map((i) => i.caminho)).toContain('/vender');
  });
});
