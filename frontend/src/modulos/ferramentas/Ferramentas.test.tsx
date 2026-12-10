import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { ultimaChamadaDe } from '../insumos/auxiliaresTeste';
import { abrir } from '../relatorios/auxiliaresTeste';
import { converter, lerNumero } from './conversor';

describe('conversor (puro)', () => {
  it('converte peso e volume dentro da mesma natureza', () => {
    expect(converter(1.5, 'kg', 'g')).toBe(1500);
    expect(converter(250, 'ml', 'L')).toBe(0.25);
    expect(converter(1, 'xicara', 'ml')).toBe(240);
    expect(converter(2, 'colher', 'ml')).toBe(30);
  });

  it('recusa peso para volume e unidade desconhecida', () => {
    expect(converter(1, 'g', 'ml')).toBeNull();
    expect(converter(1, 'kg', 'xicara')).toBeNull();
    expect(converter(1, 'x', 'g')).toBeNull();
  });

  it('lê número com vírgula ou ponto e recusa lixo', () => {
    expect(lerNumero('1,5')).toBe(1.5);
    expect(lerNumero('2.25')).toBe(2.25);
    expect(lerNumero('')).toBeNull();
    expect(lerNumero('-1')).toBeNull();
    expect(lerNumero('1,2,3')).toBeNull();
  });
});

describe('Ferramentas', () => {
  it('conversor: 1 kg vira 1.000 g e 1 xícara vira 240 ml', async () => {
    abrir('/ferramentas', {});
    expect(await screen.findByTestId('resultado-conversao')).toHaveTextContent('1 kg = 1.000 g');
    fireEvent.change(screen.getByLabelText('De'), { target: { value: 'xicara' } });
    fireEvent.change(screen.getByLabelText('Para'), { target: { value: 'ml' } });
    expect(screen.getByTestId('resultado-conversao')).toHaveTextContent('1 xíc. = 240 ml');
    expect(screen.getByText(/medidas aproximadas/)).toBeInTheDocument();
  });

  it('conversor: peso para volume explica que não dá', async () => {
    abrir('/ferramentas', {});
    await screen.findByTestId('resultado-conversao');
    fireEvent.change(screen.getByLabelText('Para'), { target: { value: 'ml' } });
    expect(screen.getByText(/Não dá para converter peso em volume/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Quantidade'), { target: { value: '' } });
    expect(screen.getByText('Digite um número, como 1,5.')).toBeInTheDocument();
  });

  it('instalar app: com o evento do navegador, mostra o botão e dispara o prompt', async () => {
    abrir('/ferramentas', {});
    await screen.findByText('Instalar o app');
    const prompt = vi.fn().mockResolvedValue(undefined);
    const evento = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt,
      userChoice: Promise.resolve({ outcome: 'accepted' as const }),
    });
    act(() => {
      window.dispatchEvent(evento);
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Instalar app' }));
    await waitFor(() => expect(prompt).toHaveBeenCalled());
    expect(await screen.findByText('O app já está instalado neste aparelho.')).toBeInTheDocument();
  });

  it('instalar app: no iPhone mostra a instrução Compartilhar -> Adicionar à Tela de Início', async () => {
    const original = navigator.userAgent;
    Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', configurable: true });
    try {
      abrir('/ferramentas', {});
      expect(await screen.findByText(/Adicionar à Tela de Início/)).toBeInTheDocument();
      expect(screen.getByText('Compartilhar')).toBeInTheDocument();
    } finally {
      Object.defineProperty(navigator, 'userAgent', { value: original, configurable: true });
    }
  });

  it('impressora: mostra o estado, conectar Bluetooth/USB e explica quando o navegador não suporta', async () => {
    abrir('/ferramentas', {});
    expect(await screen.findByRole('heading', { name: 'Impressora' })).toBeInTheDocument();
    expect(screen.getByTestId('estado-impressora')).toHaveTextContent('Nenhuma impressora conectada');
    expect(screen.getByRole('button', { name: 'Conectar USB' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Testar impressão' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Conectar Bluetooth' }));
    expect(await screen.findByText(/não suporta Bluetooth/i)).toBeInTheDocument();
  });

  it('backup: baixa o JSON da API', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:teste');
    URL.revokeObjectURL = vi.fn();
    const clique = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const registro = abrir('/ferramentas', { 'GET /ferramentas/backup': { status: 200, corpo: { versao: 1, dados: {} } } });
    fireEvent.click(await screen.findByRole('button', { name: /Baixar backup \(JSON\)/ }));
    await waitFor(() => expect(clique).toHaveBeenCalled());
    expect(ultimaChamadaDe(registro, 'GET', '/ferramentas/backup')).toBeDefined();
    clique.mockRestore();
  });

  it('tema: escolher Alto contraste aplica data-theme=contrast', async () => {
    abrir('/ferramentas', {});
    fireEvent.click(await screen.findByRole('button', { name: 'Alto contraste' }));
    await waitFor(() => expect(document.documentElement.getAttribute('data-theme')).toBe('contrast'));
    expect(screen.getByRole('button', { name: 'Alto contraste' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Claro' }));
    await waitFor(() => expect(document.documentElement.getAttribute('data-theme')).toBe('light'));
  });
});
