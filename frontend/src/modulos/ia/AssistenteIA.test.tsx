import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssistenteIA } from './AssistenteIA';
import * as api from './api';

vi.mock('./api', () => ({
  preencherComIA: vi.fn(),
  preencherPorAudio: vi.fn(),
  statusIADaSessao: vi.fn(),
}));

const GASTO = { descricao: 'Forma de silicone', valor_centavos: 4590, data: '2026-12-10', categoria: 'Utensílios' };

const RECEITA = {
  nome: 'Dindin de Ninho',
  categoria: 'Dindin',
  rendimento_unidades: 15,
  tempo_minutos: 40,
  itens: [
    { nome: 'leite condensado', quantidade: 395, unidade: 'g' as const, ingredient_id: 7, ingredient_nome: 'Leite condensado' },
    { nome: 'nutella', quantidade: 100, unidade: 'g' as const, ingredient_id: null, ingredient_nome: null },
  ],
};

const faixa = { stop: vi.fn() };
let gravadores: FakeRecorder[] = [];

class FakeRecorder {
  static isTypeSupported = (t: string) => t === 'audio/webm;codecs=opus';
  state = 'inactive';
  mimeType: string;
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor(_s: unknown, opts: { mimeType?: string }) {
    this.mimeType = opts.mimeType ?? '';
    gravadores.push(this);
  }
  start() {
    this.state = 'recording';
  }
  stop() {
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob(['abc'], { type: this.mimeType }) });
    this.onstop?.();
  }
}

function abrir() {
  fireEvent.click(screen.getByRole('button', { name: /preencher com ia/i }));
}

describe('AssistenteIA', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    gravadores = [];
    vi.mocked(api.statusIADaSessao).mockResolvedValue({ provedor: 'local', configurado: false, modelo: '', voz: false });
    vi.stubGlobal('MediaRecorder', FakeRecorder);
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [faixa] }) },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('valida texto vazio e só aplica depois de "Preencher o formulário"', async () => {
    const aoAplicar = vi.fn();
    vi.mocked(api.preencherComIA).mockResolvedValueOnce({ modo: 'local', aviso: 'Assistente local ativo.', tipo: 'gasto', transcricao: null, sugestao: GASTO });

    render(<AssistenteIA tipo="gasto" aoAplicar={aoAplicar} />);
    abrir();
    fireEvent.click(screen.getByRole('button', { name: /preencher campos/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/escreva uma frase curta/i);

    fireEvent.change(screen.getByLabelText(/descreva o gasto/i), { target: { value: 'Comprei forma de silicone R$ 45,90 hoje' } });
    fireEvent.click(screen.getByRole('button', { name: /preencher campos/i }));

    expect(await screen.findByText('Entendi assim:')).toBeInTheDocument();
    expect(screen.getByText('Valor:').parentElement).toHaveTextContent(/45,90/);
    expect(screen.getByText(/confira antes de salvar/i)).toBeInTheDocument();
    expect(aoAplicar).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Preencher o formulário' }));
    expect(aoAplicar).toHaveBeenCalledWith(GASTO, { modo: 'local', aviso: 'Assistente local ativo.' });
    expect(screen.queryByText('Entendi assim:')).not.toBeInTheDocument();
  });

  it('"Descartar" limpa o cartão sem aplicar', async () => {
    const aoAplicar = vi.fn();
    vi.mocked(api.preencherComIA).mockResolvedValueOnce({ modo: 'local', aviso: null, tipo: 'gasto', sugestao: GASTO });
    render(<AssistenteIA tipo="gasto" aoAplicar={aoAplicar} />);
    abrir();
    fireEvent.change(screen.getByLabelText(/descreva o gasto/i), { target: { value: 'forma 45,90' } });
    fireEvent.click(screen.getByRole('button', { name: /preencher campos/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Descartar' }));
    expect(screen.queryByText('Entendi assim:')).not.toBeInTheDocument();
    expect(aoAplicar).not.toHaveBeenCalled();
  });

  it('resumo da receita marca o que está ou não na Despensa', async () => {
    vi.mocked(api.preencherComIA).mockResolvedValueOnce({ modo: 'local', aviso: null, tipo: 'receita', sugestao: RECEITA });
    render(<AssistenteIA tipo="receita" aoAplicar={vi.fn()} />);
    abrir();
    fireEvent.change(screen.getByLabelText(/descreva a receita/i), { target: { value: 'dindin de ninho' } });
    fireEvent.click(screen.getByRole('button', { name: /preencher campos/i }));
    expect(await screen.findByText('395 g de Leite condensado')).toBeInTheDocument();
    expect(screen.getByText('já está na Despensa')).toBeInTheDocument();
    expect(screen.getByText('100 g de nutella')).toBeInTheDocument();
    expect(screen.getByText('não está na Despensa')).toBeInTheDocument();
    expect(screen.getByText(/15 un/)).toBeInTheDocument();
  });

  it('resumo da encomenda avisa sabor não encontrado', async () => {
    vi.mocked(api.preencherComIA).mockResolvedValueOnce({
      modo: 'gemini',
      aviso: null,
      tipo: 'encomenda',
      sugestao: {
        cliente_nome: 'Maria', cliente_telefone: '11988887777', customer_id: null,
        itens: [{ product_id: 1, nome: 'Ninho', quantidade: 10 }, { product_id: null, nome: 'Pistache', quantidade: 2 }],
        entrega_data: '2026-12-18', entrega_hora: '15:00', tipo_entrega: 'retirada', endereco: null, observacoes: null,
      },
    });
    render(<AssistenteIA tipo="encomenda" aoAplicar={vi.fn()} />);
    abrir();
    fireEvent.change(screen.getByLabelText(/descreva a encomenda/i), { target: { value: 'Maria 10 ninho' } });
    fireEvent.click(screen.getByRole('button', { name: /preencher campos/i }));
    expect(await screen.findByText('Não achei o sabor Pistache')).toBeInTheDocument();
    expect(screen.getByText(/18\/12\/2026 às 15:00/)).toBeInTheDocument();
  });

  it('mostra erro amigável quando a API falha', async () => {
    vi.mocked(api.preencherComIA).mockRejectedValueOnce(new Error('Falha de rede'));
    render(<AssistenteIA tipo="insumo" aoAplicar={vi.fn()} />);
    abrir();
    fireEvent.change(screen.getByLabelText(/descreva o item/i), { target: { value: 'Leite condensado 395g R$ 6,90' } });
    fireEvent.click(screen.getByRole('button', { name: /preencher campos/i }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/não foi possível preencher/i));
  });

  it('esconde o botão Falar quando o servidor não tem voz', async () => {
    render(<AssistenteIA tipo="gasto" aoAplicar={vi.fn()} />);
    abrir();
    await act(async () => {});
    expect(screen.queryByRole('button', { name: 'Falar' })).not.toBeInTheDocument();
  });

  it('esconde o botão Falar sem MediaRecorder', async () => {
    vi.mocked(api.statusIADaSessao).mockResolvedValue({ provedor: 'gemini', configurado: true, modelo: 'x', voz: true });
    vi.stubGlobal('MediaRecorder', undefined);
    render(<AssistenteIA tipo="gasto" aoAplicar={vi.fn()} />);
    abrir();
    await act(async () => {});
    expect(screen.queryByRole('button', { name: 'Falar' })).not.toBeInTheDocument();
  });

  describe('com voz', () => {
    beforeEach(() => {
      vi.mocked(api.statusIADaSessao).mockResolvedValue({ provedor: 'gemini', configurado: true, modelo: 'x', voz: true });
    });

    it('grava, envia o Blob com o Content-Type do gravador, mostra a transcrição e libera o microfone', async () => {
      const aoAplicar = vi.fn();
      vi.mocked(api.preencherPorAudio).mockResolvedValueOnce({ modo: 'gemini', aviso: null, tipo: 'gasto', transcricao: 'comprei uma forma', sugestao: GASTO });
      render(<AssistenteIA tipo="gasto" aoAplicar={aoAplicar} />);
      abrir();
      fireEvent.click(await screen.findByRole('button', { name: 'Falar' }));
      expect(await screen.findByText(/Gravando… 0:00 \/ 1:00/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Parar' }));

      expect(await screen.findByText('“comprei uma forma”')).toBeInTheDocument();
      expect(api.preencherPorAudio).toHaveBeenCalledTimes(1);
      const [tipo, blob, mime] = vi.mocked(api.preencherPorAudio).mock.calls[0];
      expect(tipo).toBe('gasto');
      expect(blob).toBeInstanceOf(Blob);
      expect(mime).toBe('audio/webm;codecs=opus');
      expect(faixa.stop).toHaveBeenCalled();
      expect(aoAplicar).not.toHaveBeenCalled();
    });

    it('para sozinho em 60 s', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        vi.mocked(api.preencherPorAudio).mockResolvedValueOnce({ modo: 'gemini', aviso: null, tipo: 'gasto', transcricao: 'x', sugestao: GASTO });
        render(<AssistenteIA tipo="gasto" aoAplicar={vi.fn()} />);
        abrir();
        fireEvent.click(await screen.findByRole('button', { name: 'Falar' }));
        await screen.findByRole('button', { name: 'Parar' });
        await act(async () => {
          vi.advanceTimersByTime(61_000);
        });
        await waitFor(() => expect(api.preencherPorAudio).toHaveBeenCalled());
        expect(faixa.stop).toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it('microfone negado mostra a orientação', async () => {
      vi.mocked(navigator.mediaDevices.getUserMedia).mockRejectedValueOnce(Object.assign(new Error('x'), { name: 'NotAllowedError' }));
      render(<AssistenteIA tipo="gasto" aoAplicar={vi.fn()} />);
      abrir();
      fireEvent.click(await screen.findByRole('button', { name: 'Falar' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('Libere o microfone para este site nas configurações do Chrome.');
    });

    it('libera o microfone ao desmontar durante a gravação', async () => {
      const { unmount } = render(<AssistenteIA tipo="gasto" aoAplicar={vi.fn()} />);
      abrir();
      fireEvent.click(await screen.findByRole('button', { name: 'Falar' }));
      await screen.findByRole('button', { name: 'Parar' });
      faixa.stop.mockClear();
      unmount();
      expect(faixa.stop).toHaveBeenCalled();
      expect(api.preencherPorAudio).not.toHaveBeenCalled();
    });
  });
});
