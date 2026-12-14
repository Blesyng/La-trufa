import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import type { ConfigPainel, Lead } from '../api';

vi.mock('../api', () => ({
  listarLeads: vi.fn(),
  lerConfigPainel: vi.fn(),
  lerLead: vi.fn(),
  ajustarSelos: vi.fn(),
  gerarLinkAcesso: vi.fn(),
}));

import * as api from '../api';
import { MemoryRouter } from 'react-router-dom';
import Clientes from './Clientes';

const configPainel: ConfigPainel = {
  codigo_por: 'venda',
  nome_promocao: 'Clube La Truffa',
  selos_necessarios: 8,
  descricao_premio: '1 Dindin Especial Grátis',
  validade_codigo_dias: 15,
  ativo: true,
  url_publica: 'https://latruffa.exemplo/fidelidade',
  whatsapp_loja: '5511999998888',
  instagram_loja: 'latruffadoces',
  horario_funcionamento: 'Ter a Dom, 13h às 20h',
  mensagem_cliente: null,
};

const leads: Lead[] = [
  {
    id: 1,
    nome: 'Ana Paula',
    whatsapp: '5511988881111',
    selos_atuais: 5,
    total_selos_historico: 5,
    total_resgates: 0,
    created_at: '2026-11-01T12:00:00.000Z',
    ultima_compra: '2026-11-28T15:00:00.000Z',
    total_gasto_centavos: 4000,
    sabor_favorito: 'Ninho com Nutella',
  },
  {
    id: 2,
    nome: 'Bruno Costa',
    whatsapp: '5511977772222',
    selos_atuais: 8,
    total_selos_historico: 8,
    total_resgates: 0,
    created_at: '2026-10-15T12:00:00.000Z',
    ultima_compra: '2026-11-29T18:00:00.000Z',
    total_gasto_centavos: 6400,
    sabor_favorito: 'Oreo',
  },
  {
    id: 3,
    nome: 'Carla Mendes',
    whatsapp: '5511966663333',
    selos_atuais: 0,
    total_selos_historico: 0,
    total_resgates: 0,
    created_at: '2026-11-30T10:00:00.000Z',
    ultima_compra: null,
    total_gasto_centavos: 0,
    sabor_favorito: null,
  },
];

function textoDoLink(link: HTMLElement): string {
  const href = link.getAttribute('href') ?? '';
  return decodeURIComponent(href.split('?text=')[1] ?? '');
}

describe('aba Selos da fidelidade', () => {
  it('explica que o cadastro completo fica em Clientes, com link', async () => {
    vi.mocked(api.listarLeads).mockResolvedValue([]);
    vi.mocked(api.lerConfigPainel).mockResolvedValue(configPainel);
    render(<MemoryRouter><Clientes aoMudar={vi.fn()} /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Clientes' })).toHaveAttribute('href', '/clientes');
  });

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('gera mensagens personalizadas de WhatsApp usando a configuração da loja', async () => {
    vi.mocked(api.listarLeads).mockResolvedValue(leads);
    vi.mocked(api.lerConfigPainel).mockResolvedValue(configPainel);

    render(<MemoryRouter><Clientes aoMudar={vi.fn()} /></MemoryRouter>);

    expect(await screen.findByText('Ana Paula')).toBeInTheDocument();

    await waitFor(() => {
      const botoes = screen.getAllByRole('link', { name: 'WhatsApp' });
      expect(botoes).toHaveLength(3);

      const msgAna = textoDoLink(botoes[0]);
      expect(msgAna).toContain('Oi, Ana!');
      expect(msgAna).toContain('5 selos');
      expect(msgAna).toContain('faltam só 3 compras');
      expect(msgAna).toContain('1 Dindin Especial Grátis');
      expect(msgAna).toContain('Já temos Ninho com Nutella fresquinho por aqui 😋');

      const msgBruno = textoDoLink(botoes[1]);
      expect(msgBruno).toContain('Oi, Bruno!');
      expect(msgBruno).toContain('completou seu Cartão Fidelidade');
      expect(msgBruno).toContain('1 Dindin Especial Grátis');

      const msgCarla = textoDoLink(botoes[2]);
      expect(msgCarla).toContain('Oi, Carla!');
      expect(msgCarla).toContain('Clube La Truffa Doces');
    });
  });

  it('usa padrão (10 selos e 1 Dindin Gourmet Grátis) se lerConfigPainel falhar', async () => {
    vi.mocked(api.listarLeads).mockResolvedValue([leads[0]]);
    vi.mocked(api.lerConfigPainel).mockRejectedValue(new Error('offline'));

    render(<MemoryRouter><Clientes aoMudar={vi.fn()} /></MemoryRouter>);
    expect(await screen.findByText('Ana Paula')).toBeInTheDocument();

    const botao = screen.getByRole('link', { name: 'WhatsApp' });
    const msg = textoDoLink(botao);
    expect(msg).toContain('5 selos');
    expect(msg).toContain('faltam só 5 compras');
    expect(msg).toContain('1 Dindin Gourmet Grátis');
  });

  it('exibe estado vazio e estado de erro', async () => {
    vi.mocked(api.listarLeads).mockResolvedValue([]);
    vi.mocked(api.lerConfigPainel).mockResolvedValue(configPainel);

    const { unmount } = render(<MemoryRouter><Clientes aoMudar={vi.fn()} /></MemoryRouter>);
    expect(await screen.findByText(/Ninguém se cadastrou ainda/)).toBeInTheDocument();
    unmount();

    vi.mocked(api.listarLeads).mockRejectedValue({ response: { status: 500, data: { error: 'Erro ao buscar clientes.' } } });
    render(<MemoryRouter><Clientes aoMudar={vi.fn()} /></MemoryRouter>);
    expect(await screen.findByRole('alert')).toHaveTextContent('Erro ao buscar clientes.');
  });
});
