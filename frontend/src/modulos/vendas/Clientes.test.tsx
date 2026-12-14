import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Clientes from './Clientes';
import { api as clienteHttp } from '../../services/apiClient';
import { itensDeMenu } from '../casca/menu';
import { rotas } from './rotas';
import { sugestoesParaCliente } from './mensagens';

vi.mock('../../services/apiClient', () => ({ api: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));

const http = vi.mocked(clienteHttp);

const MARIA = { id: 9, nome: 'Maria Souza', telefone: '5511912345678', email: null, data_nascimento: '1990-03-25', observacoes: 'Alérgica a amendoim' };

const PERFIL = {
  ...MARIA, created_at: '2026-10-01T12:00:00.000Z', compras: 3, total_gasto_centavos: 4500, ultima_compra: '2026-11-20T15:00:00.000Z', sabor_favorito: 'Coco',
  cartao: { id: 4, selos_atuais: 8, total_selos: 8, total_resgates: 1, desde: '2026-10-01T12:00:00.000Z' },
};
const FIDELIDADE = { selos_necessarios: 8, descricao_premio: '1 dindin' };
const FICHA = {
  ...PERFIL, fidelidade: FIDELIDADE, ticket_medio_centavos: 1500, enderecos: [{ id: 3, logradouro: 'Rua das Flores, 10', principal: true }],
  preferencias: { sabores: [{ sabor: 'Coco', quantidade: 5, ultima: '2026-11-20T15:00:00.000Z' }], canal: 'whatsapp', dia_semana: 'sábado', periodo: 'tarde', intervalo_dias: 7 },
  compras_recentes: [{ id: 5, numero: 5, created_at: '2026-11-20T15:00:00.000Z', canal: 'balcao', status: 'entregue', total_centavos: 1800, pago_centavos: 1800, observacoes: null, itens: [{ nome: 'Coco', quantidade: 2 }], lotes: ['L261110-01'] }],
};

beforeEach(() => {
  vi.clearAllMocks();
  http.get.mockImplementation(((url: string) => {
    if (url === '/clientes/perfis') return Promise.resolve({ data: { items: [PERFIL], total: 1, page: 1, limit: 50, fidelidade: FIDELIDADE } });
    if (url === '/clientes/9/perfil') return Promise.resolve({ data: FICHA });
    if (url === '/clientes/9') return Promise.resolve({ data: { ...MARIA, enderecos: [{ id: 3, logradouro: 'Rua das Flores, 10', principal: true }] } });
    return Promise.reject({ response: { status: 404, data: {} } });
  }) as never);
  http.post.mockResolvedValue({ data: { ...MARIA, id: 10 } } as never);
  http.patch.mockResolvedValue({ data: MARIA } as never);
});

describe('clientes', () => {
  it('lista com WhatsApp que abre a conversa e data de nascimento', async () => {
    render(<MemoryRouter><Clientes /></MemoryRouter>);
    expect(await screen.findByText('Maria Souza')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Abrir WhatsApp de Maria Souza' })).toBeInTheDocument();
    expect(screen.getByText('(11) 91234-5678')).toBeInTheDocument();
    expect(screen.getByLabelText('8 de 8 selos')).toBeInTheDocument();
    expect(screen.getByText(/tem prêmio para retirar/)).toBeInTheDocument();
    expect(screen.getByText('R$ 45,00')).toBeInTheDocument();
    expect(screen.getByText('25/03/1990')).toBeInTheDocument();
  });

  it('o WhatsApp abre a caixa; escolher pelo título monta o link com o nome', async () => {
    const padrao = http.get.getMockImplementation() as (url: string) => Promise<unknown>;
    http.get.mockImplementation(((url: string) =>
      url === '/mensagens'
        ? Promise.resolve({ data: { items: [{ id: 1, titulo: 'Esqueceu o dindin', texto: 'Oi, {nome}!' }] } })
        : padrao(url)) as never);
    render(<MemoryRouter><Clientes /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir WhatsApp de Maria Souza' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Esqueceu o dindin' }));
    expect(screen.getByRole('link', { name: /Enviar no WhatsApp/ })).toHaveAttribute('href', 'https://wa.me/5511912345678?text=Oi%2C%20Maria!');
  });

  it('busca chama a API com o termo (depois de uma pausa)', async () => {
    render(<MemoryRouter><Clientes /></MemoryRouter>);
    await screen.findByText('Maria Souza');
    fireEvent.change(screen.getByPlaceholderText(/Buscar por nome/), { target: { value: 'Mar' } });
    await waitFor(() => expect(http.get).toHaveBeenCalledWith('/clientes/perfis', { params: expect.objectContaining({ q: 'Mar', page: 1 }) }));
  });

  it('a ficha junta preferências, compras, cartão e endereço', async () => {
    render(<MemoryRouter><Clientes /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: /Compras, preferências e selos/ }));
    expect(await screen.findByText('5× Coco')).toBeInTheDocument();
    expect(screen.getByText('mais no sábado, à tarde')).toBeInTheDocument();
    expect(screen.getByText('7 dias')).toBeInTheDocument();
    expect(screen.getByText('#5 · 20/11/2026 · Entregue')).toBeInTheDocument();
    expect(screen.getByText('2x Coco')).toBeInTheDocument();
    expect(screen.getByText('Balcão · Lote L261110-01')).toBeInTheDocument();
    expect(screen.getByText(/1 prêmio retirado/)).toBeInTheDocument();
    expect(screen.getByText('Histórico e ajuste de selos')).toBeInTheDocument();
    expect(screen.getByText('Rua das Flores, 10', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('Alérgica a amendoim', { exact: false })).toBeInTheDocument();
  });

  it('filtro e ordem vão para a API; ?filtro= abre já filtrado', async () => {
    render(<MemoryRouter initialEntries={['/clientes?filtro=cartao']}><Clientes /></MemoryRouter>);
    await screen.findByText('Maria Souza');
    expect(http.get).toHaveBeenCalledWith('/clientes/perfis', { params: expect.objectContaining({ filtro: 'cartao' }) });
    fireEvent.click(screen.getByRole('button', { name: 'Sumidos' }));
    fireEvent.change(screen.getByLabelText('Ordenar'), { target: { value: 'gasto' } });
    await waitFor(() => expect(http.get).toHaveBeenLastCalledWith('/clientes/perfis', { params: expect.objectContaining({ filtro: 'sumidos', ordem: 'gasto' }) }));
  });

  it('sugere mensagens conforme selos, favorito e tempo sem comprar', () => {
    const titulos = (c: object, hoje: string) => sugestoesParaCliente({ ...PERFIL, ...c }, FIDELIDADE, new Date(hoje)).map((m) => m.titulo);
    expect(titulos({}, '2026-11-25T12:00:00')).toEqual(['Prêmio pronto', 'Tem o favorito']);
    expect(titulos({ cartao: null }, '2027-03-10T12:00:00')).toEqual(['Aniversário', 'Saudade', 'Tem o favorito']);
    expect(titulos({ cartao: null, sabor_favorito: null, ultima_compra: null }, '2026-11-25T12:00:00')).toEqual([]);
  });

  it('novo cliente envia nome, WhatsApp, nascimento e cria o endereço principal', async () => {
    render(<MemoryRouter><Clientes /></MemoryRouter>);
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
    render(<MemoryRouter><Clientes /></MemoryRouter>);
    await screen.findByText('Maria Souza');
    fireEvent.click(screen.getByRole('button', { name: /Novo cliente/ }));
    fireEvent.click(screen.getByRole('button', { name: /Salvar cliente/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Informe o nome');
    expect(http.post).not.toHaveBeenCalled();
  });

  it('editar atualiza o endereço existente em vez de criar outro', async () => {
    render(<MemoryRouter><Clientes /></MemoryRouter>);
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
