import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import AvisoInstalar, { CHAVE_INSTALAR } from './AvisoInstalar';
import BotoesContato from './BotoesContato';

const UA_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1';
const UA_ANDROID = 'Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile Safari/537.36';
const MS_DIA = 24 * 60 * 60 * 1000;

function definirUA(ua: string) {
  Object.defineProperty(navigator, 'userAgent', { value: ua, configurable: true });
}

function disparaInstalacao(resultado: 'accepted' | 'dismissed' = 'accepted') {
  const evento = new Event('beforeinstallprompt', { cancelable: true }) as Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
  evento.prompt = vi.fn().mockResolvedValue(undefined);
  evento.userChoice = Promise.resolve({ outcome: resultado });
  act(() => {
    window.dispatchEvent(evento);
  });
  return evento;
}

function simularStandalone(ativo: boolean) {
  window.matchMedia = vi.fn().mockReturnValue({ matches: ativo }) as unknown as typeof window.matchMedia;
}

describe('aviso para adicionar o cartão à tela inicial', () => {
  beforeEach(() => {
    localStorage.clear();
    simularStandalone(false);
    definirUA(UA_ANDROID);
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('Android: só aparece quando o navegador oferece a instalação e o botão chama o prompt', async () => {
    render(<AvisoInstalar />);
    expect(screen.queryByRole('region', { name: 'Adicionar à tela inicial' })).not.toBeInTheDocument();
    const evento = disparaInstalacao();
    expect(screen.getByText('Adicione o cartão à tela inicial')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Adicionar' }));
    });
    expect(evento.prompt).toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: 'Adicionar à tela inicial' })).not.toBeInTheDocument();
  });

  it('iPhone: mostra a instrução de Compartilhar, sem botão Adicionar', () => {
    definirUA(UA_IPHONE);
    render(<AvisoInstalar />);
    expect(screen.getByText('Compartilhar')).toBeInTheDocument();
    expect(screen.getByText('Adicionar à Tela de Início')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Adicionar' })).not.toBeInTheDocument();
  });

  it('não aparece se já está instalado (standalone)', () => {
    simularStandalone(true);
    definirUA(UA_IPHONE);
    render(<AvisoInstalar />);
    disparaInstalacao();
    expect(screen.queryByRole('region', { name: 'Adicionar à tela inicial' })).not.toBeInTheDocument();
  });

  it('o X esconde e só volta depois de 14 dias', () => {
    definirUA(UA_IPHONE);
    const { unmount } = render(<AvisoInstalar />);
    fireEvent.click(screen.getByRole('button', { name: 'Fechar aviso' }));
    expect(screen.queryByRole('region', { name: 'Adicionar à tela inicial' })).not.toBeInTheDocument();
    expect(localStorage.getItem(CHAVE_INSTALAR)).not.toBeNull();
    unmount();

    render(<AvisoInstalar />);
    expect(screen.queryByRole('region', { name: 'Adicionar à tela inicial' })).not.toBeInTheDocument();
    cleanup();

    localStorage.setItem(CHAVE_INSTALAR, String(Date.now() - 13 * MS_DIA));
    render(<AvisoInstalar />);
    expect(screen.queryByRole('region', { name: 'Adicionar à tela inicial' })).not.toBeInTheDocument();
    cleanup();

    localStorage.setItem(CHAVE_INSTALAR, String(Date.now() - 15 * MS_DIA));
    render(<AvisoInstalar />);
    expect(screen.getByRole('region', { name: 'Adicionar à tela inicial' })).toBeInTheDocument();
  });
});

describe('linha de ícones de contato', () => {
  const contato = {
    whatsapp_loja: '5561991759646',
    instagram_loja: 'latruffa_doces12',
    avaliacao_google_url: 'https://g.page/r/CUh4RKceQHFKEAE/review',
    horario_funcionamento: null,
    mensagem_cliente: null,
  };

  it('mostra três ícones com aria-label, legenda e alvo de 48 px', () => {
    render(<BotoesContato contato={contato} nomeLoja="La Truffa" />);
    const links = screen.getAllByRole('link');
    expect(links.map((l) => l.getAttribute('aria-label'))).toEqual(['Falar no WhatsApp', 'Instagram', 'Avaliar no Google']);
    for (const l of links) {
      expect(l.querySelector('span')).toHaveClass('h-12', 'w-12', 'rounded-full');
    }
    expect(screen.getByText('WhatsApp')).toBeInTheDocument();
    expect(screen.getByText('Avaliar')).toBeInTheDocument();
  });

  it('só renderiza os ícones com dado válido', () => {
    render(<BotoesContato contato={{ ...contato, whatsapp_loja: null, avaliacao_google_url: 'http://inseguro.com' }} nomeLoja="La Truffa" />);
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });
});
