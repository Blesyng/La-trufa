import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { RespostaLojaPublica } from './api';

vi.mock('./api', () => ({
  lerProdutosLoja: vi.fn(),
}));

import * as api from './api';
import LojaPublica from './paginas/LojaPublica';

const respostaLoja: RespostaLojaPublica = {
  loja: 'La Truffa Doces',
  produtos: [
    {
      id: 1,
      nome: 'Ninho com Nutella',
      descricao: 'Cremoso com avelã',
      categoria: 'Especiais',
      preco_centavos: 900,
      tipo_venda: 'pronta_entrega',
      antecedencia_horas: 0,
      foto: '/uploads/ninho.jpg',
      disponivel_agora: true,
    },
    {
      id: 2,
      nome: 'Bolo de Pote Chocolate',
      descricao: 'Recheio de brigadeiro belga',
      categoria: 'Bolos',
      preco_centavos: 1200,
      tipo_venda: 'encomenda',
      antecedencia_horas: 24,
      foto: null,
      disponivel_agora: false,
    },
  ],
  contato: {
    whatsapp_loja: '5511999998888',
    instagram_loja: 'latruffadoces',
    horario_funcionamento: 'Ter a Dom, 13h às 20h',
    mensagem_cliente: 'Doces feitos com muito carinho!',
  },
};

function renderizar() {
  return render(
    <MemoryRouter>
      <LojaPublica />
    </MemoryRouter>
  );
}

describe('página pública da loja (/loja)', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    window.history.replaceState(null, '', '/loja');
  });

  it('exibe fotos, categorias, badge Disponível agora, contato e botão para o Cartão Fidelidade', async () => {
    vi.mocked(api.lerProdutosLoja).mockResolvedValue(respostaLoja);
    renderizar();

    expect(await screen.findByText('Ninho com Nutella')).toBeInTheDocument();
    expect(screen.getByAltText('Ninho com Nutella')).toHaveAttribute('src', '/uploads/ninho.jpg');
    expect(screen.getAllByText('Disponível agora')).toHaveLength(1);
    expect(screen.getByText('Encomenda (24h)')).toBeInTheDocument();
    expect(screen.getByText('Doces feitos com muito carinho!')).toBeInTheDocument();
    expect(screen.getByText('Ter a Dom, 13h às 20h')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /@latruffadoces/ })).toHaveAttribute('href', 'https://instagram.com/latruffadoces');

    const linkFidelidade = screen.getByRole('link', { name: /Ver meu Cartão Fidelidade/ });
    expect(linkFidelidade).toHaveAttribute('href', '/fidelidade');

    // Filtro por categoria
    fireEvent.click(screen.getByRole('button', { name: 'Bolos' }));
    expect(screen.queryByText('Ninho com Nutella')).not.toBeInTheDocument();
    expect(screen.getByText('Bolo de Pote Chocolate')).toBeInTheDocument();
  });

  it('preserva ?l=slug ao chamar a API e no link para /fidelidade', async () => {
    window.history.replaceState(null, '', '/loja?l=la-truffa');
    vi.mocked(api.lerProdutosLoja).mockResolvedValue(respostaLoja);
    renderizar();

    await screen.findByText('Ninho com Nutella');
    expect(api.lerProdutosLoja).toHaveBeenCalledWith('la-truffa');
    expect(screen.getByRole('link', { name: /Ver meu Cartão Fidelidade/ })).toHaveAttribute('href', '/fidelidade?l=la-truffa');
  });

  it('monta pedido pelo WhatsApp com resumo e total exato', async () => {
    vi.mocked(api.lerProdutosLoja).mockResolvedValue(respostaLoja);
    renderizar();
    await screen.findByText('Ninho com Nutella');

    fireEvent.click(screen.getByRole('button', { name: 'Adicionar Ninho com Nutella' }));
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar Bolo de Pote Chocolate' }));

    expect(screen.getByText('2 itens selecionados')).toBeInTheDocument();
    const botaoWhats = screen.getByRole('link', { name: /Pedir pelo WhatsApp/ });
    const href = botaoWhats.getAttribute('href') ?? '';
    expect(href.startsWith('https://wa.me/5511999998888?text=')).toBe(true);
    const texto = decodeURIComponent(href.split('?text=')[1] ?? '');
    expect(texto).toContain('1x Ninho com Nutella (R$ 9,00)');
    expect(texto).toContain('1x Bolo de Pote Chocolate (R$ 12,00)');
    expect(texto).toContain('R$ 21,00');
  });

  it('mostra aviso claro quando whatsapp_loja não está configurado', async () => {
    vi.mocked(api.lerProdutosLoja).mockResolvedValue({
      ...respostaLoja,
      contato: { ...respostaLoja.contato, whatsapp_loja: null },
    });
    renderizar();
    await screen.findByText('Ninho com Nutella');

    fireEvent.click(screen.getByRole('button', { name: 'Adicionar Ninho com Nutella' }));

    expect(screen.queryByRole('link', { name: /Pedir pelo WhatsApp/ })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/WhatsApp da loja ainda não foi configurado/);
  });

  it('trata estado vazio e erro da API com tentar de novo', async () => {
    vi.mocked(api.lerProdutosLoja)
      .mockRejectedValueOnce({ response: { status: 500, data: { error: 'Serviço indisponível.' } } })
      .mockResolvedValueOnce({ ...respostaLoja, produtos: [] });

    renderizar();
    expect(await screen.findByRole('alert')).toHaveTextContent('Serviço indisponível.');

    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText(/Nenhum produto publicado no catálogo ainda/)).toBeInTheDocument();
  });
});
