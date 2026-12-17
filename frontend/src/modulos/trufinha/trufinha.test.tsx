import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import {
  contarChamadas,
  instalarApi,
  prepararAmbiente,
  renderizarCasca,
  roteiroLogado,
  rotaFalsa,
  ultimoCorpo,
  USUARIO_ATENDENTE,
  USUARIO_DONO,
  type Roteiro,
} from '../casca/auxiliaresTeste';

const ACAO_PROPOSTA = {
  id: 7, conversa_id: 1, ferramenta: 'alterar_preco', resumo: 'Mudar o preço do Dindin de Ninho',
  detalhes: [{ rotulo: 'Preço WhatsApp', antes: 'R$ 8,00', depois: 'R$ 9,00' }],
  status: 'proposta', pode_desfazer: false, erro: null, modulos_afetados: ['sabores'],
  criada_em: '2026-12-15T10:00:00Z', executada_em: null, desfeita_em: null,
};
const ACAO_FEITA = { ...ACAO_PROPOSTA, status: 'executada', pode_desfazer: true, executada_em: '2026-12-15T10:01:00Z' };
const ACAO_DESFEITA = { ...ACAO_FEITA, status: 'desfeita', pode_desfazer: false };

const RESPOSTA_PROPOSTA = {
  conversa_id: 1, transcricao: null, acoes: [ACAO_PROPOSTA],
  mensagens: [
    { id: 1, papel: 'usuario', texto: 'Sobe o dindin de Ninho para 9', criada_em: '2026-12-15T10:00:00Z', acao_ids: [] },
    { id: 2, papel: 'assistente', texto: 'Posso mudar o preço. Confirma?', criada_em: '2026-12-15T10:00:01Z', acao_ids: [7] },
  ],
};

const STATUS_OK = { 'GET /trufinha/status': { status: 200, corpo: { configurado: true, modelo: 'gemini', voz: true } } };

const rotas = [rotaFalsa('/', 'TELA INICIO'), rotaFalsa('/insumos', 'TELA INSUMOS')];

async function abrirPainel(roteiro: Roteiro = {}, usuario = USUARIO_DONO, rota = '/') {
  const registro = instalarApi(roteiroLogado(usuario, undefined, { ...STATUS_OK, ...roteiro }));
  renderizarCasca({ rotas, rota });
  fireEvent.click(await screen.findByRole('button', { name: /abrir a trufinha/i }));
  return registro;
}

describe('Trufinha', () => {
  beforeEach(() => prepararAmbiente());
  afterEach(() => vi.unstubAllGlobals());

  it('mostra o botão em várias rotas para o dono e o gerente', async () => {
    instalarApi(roteiroLogado(USUARIO_DONO, undefined, STATUS_OK));
    const { unmount } = renderizarCasca({ rotas, rota: '/insumos' });
    expect(await screen.findByRole('button', { name: /abrir a trufinha/i })).toBeInTheDocument();
    unmount();
    instalarApi(roteiroLogado({ ...USUARIO_DONO, papel: 'manager' }, undefined, STATUS_OK));
    renderizarCasca({ rotas, rota: '/' });
    expect(await screen.findByRole('button', { name: /abrir a trufinha/i })).toBeInTheDocument();
  });

  it('esconde o botão para o atendente', async () => {
    instalarApi(roteiroLogado(USUARIO_ATENDENTE, undefined, STATUS_OK));
    renderizarCasca({ rotas, rota: '/' });
    expect(await screen.findByText('TELA INICIO')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /abrir a trufinha/i })).not.toBeInTheDocument();
  });

  it('enviar texto mostra a resposta e manda a tela atual', async () => {
    const registro = await abrirPainel(
      { 'POST /trufinha/mensagem': { status: 200, corpo: { conversa_id: 1, transcricao: null, acoes: [], mensagens: [
        { id: 1, papel: 'usuario', texto: 'oi', criada_em: '2026-12-15T10:00:00Z', acao_ids: [] },
        { id: 2, papel: 'assistente', texto: 'Olá! Como posso ajudar?', criada_em: '2026-12-15T10:00:01Z', acao_ids: [] },
      ] } } },
      USUARIO_DONO,
      '/insumos',
    );
    fireEvent.change(screen.getByLabelText(/mensagem para a trufinha/i), { target: { value: 'oi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(await screen.findByText('Olá! Como posso ajudar?')).toBeInTheDocument();
    expect(ultimoCorpo(registro, 'POST', '/trufinha/mensagem')).toEqual({ texto: 'oi', tela: '/insumos' });
    expect(window.sessionStorage.getItem('trufinha:conversa')).toBe('1');
  });

  it('proposta só chama confirmar ao tocar em Confirmar, e a tela é recarregada', async () => {
    const ouvinte = vi.fn();
    window.addEventListener('trufinha:dados-alterados', ouvinte);
    const registro = await abrirPainel({
      'POST /trufinha/mensagem': { status: 200, corpo: RESPOSTA_PROPOSTA },
      'POST /trufinha/acoes/7/confirmar': { status: 200, corpo: { acao: ACAO_FEITA, mensagem: null } },
    });
    fireEvent.change(screen.getByLabelText(/mensagem para a trufinha/i), { target: { value: 'sobe' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    const cartao = await screen.findByRole('region', { name: /mudar o preço do dindin/i });
    expect(within(cartao).getByText('R$ 9,00')).toBeInTheDocument();
    expect(contarChamadas(registro, 'POST', '/trufinha/acoes/7/confirmar')).toBe(0);

    fireEvent.click(within(cartao).getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(within(screen.getByRole('region', { name: /mudar o preço/i })).getByText('Feito')).toBeInTheDocument());
    expect(contarChamadas(registro, 'POST', '/trufinha/acoes/7/confirmar')).toBe(1);
    expect(ouvinte).toHaveBeenCalledTimes(1);
    expect((ouvinte.mock.calls[0][0] as CustomEvent).detail).toEqual({ modulos: ['sabores'] });
    window.removeEventListener('trufinha:dados-alterados', ouvinte);
  });

  it('Desfazer chama a rota e dispara o evento', async () => {
    const ouvinte = vi.fn();
    window.addEventListener('trufinha:dados-alterados', ouvinte);
    const registro = await abrirPainel({
      'POST /trufinha/mensagem': { status: 200, corpo: { ...RESPOSTA_PROPOSTA, acoes: [ACAO_FEITA] } },
      'POST /trufinha/acoes/7/desfazer': { status: 200, corpo: { acao: ACAO_DESFEITA, mensagem: null } },
    });
    fireEvent.change(screen.getByLabelText(/mensagem para a trufinha/i), { target: { value: 'sobe' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Desfazer' }));
    expect(await screen.findByText('Desfeita')).toBeInTheDocument();
    expect(contarChamadas(registro, 'POST', '/trufinha/acoes/7/desfazer')).toBe(1);
    expect(ouvinte).toHaveBeenCalledTimes(1);
    window.removeEventListener('trufinha:dados-alterados', ouvinte);
  });

  const LOTE = {
    ...ACAO_FEITA, id: 8, ferramenta: 'lote', resumo: 'Alterar 10 sabores (+10%)', usuario: 'Camila',
    detalhes: Array.from({ length: 10 }, (_, i) => ({ rotulo: `Sabor ${i}`, antes: 'R$ 8,00', depois: 'R$ 8,80' })),
    itens: Array.from({ length: 10 }, (_, i) => ({ indice: i, nome: `Sabor ${i}`, desfeita: false })),
  };

  it('registro: mostra quem alterou, volta um item só e oferece restaurar mesmo assim', async () => {
    const registro = await abrirPainel({
      'GET /trufinha/conversas': { status: 200, corpo: [] },
      'GET /trufinha/acoes': { status: 200, corpo: [LOTE] },
      'POST /trufinha/acoes/8/desfazer': {
        status: 200,
        corpo: { acao: { ...LOTE, itens: LOTE.itens.map((x) => ({ ...x, desfeita: x.indice === 2 })) }, mensagem: null, pode_forcar: true },
      },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Histórico' }));
    fireEvent.click(await screen.findByRole('tab', { name: /o que a trufinha alterou/i }));
    expect(await screen.findByText(/Camila/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ver o que mudou' }));
    expect(screen.queryByText('Sabor 9')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /ver todas as 10 linhas/i }));
    expect(screen.getByText('Sabor 9')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Desfazer só Sabor 2' }));
    expect(await screen.findByText('(voltou)')).toBeInTheDocument();
    expect(ultimoCorpo(registro, 'POST', '/trufinha/acoes/8/desfazer')).toEqual({ itens: [2] });
    fireEvent.click(screen.getByRole('button', { name: 'Restaurar mesmo assim' }));
    await waitFor(() => expect(ultimoCorpo(registro, 'POST', '/trufinha/acoes/8/desfazer')).toEqual({ forcar: true }));
  });

  it('se a resposta falhar, mostra o motivo e devolve o texto para reenviar', async () => {
    await abrirPainel({ 'POST /trufinha/mensagem': { status: 429, corpo: { error: 'Espere um minuto e envie de novo.' } } });
    const campo = screen.getByLabelText(/mensagem para a trufinha/i);
    fireEvent.change(campo, { target: { value: 'sobe tudo 10%' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(await screen.findByText('Espere um minuto e envie de novo.')).toBeInTheDocument();
    await waitFor(() => expect(campo).toHaveValue('sobe tudo 10%'));
    expect(campo).toBeEnabled();
  });

  it('503 mostra o texto do servidor e desabilita o envio', async () => {
    await abrirPainel({ 'POST /trufinha/mensagem': { status: 503, corpo: { erro: 'A Trufinha ainda não foi ligada.' } } });
    fireEvent.change(screen.getByLabelText(/mensagem para a trufinha/i), { target: { value: 'oi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    expect((await screen.findAllByText('A Trufinha ainda não foi ligada.')).length).toBeGreaterThan(0);
    expect(screen.getByLabelText(/mensagem para a trufinha/i)).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Enviar' })).toBeDisabled();
  });

  it('status não configurado desabilita o envio', async () => {
    await abrirPainel({ 'GET /trufinha/status': { status: 200, corpo: { configurado: false, modelo: '', voz: false } } });
    expect(await screen.findByText(/falta configurar a chave/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/mensagem para a trufinha/i)).toBeDisabled();
  });

  it('histórico lista, abre conversa e mostra o aviso de 30 dias', async () => {
    const registro = await abrirPainel({
      'GET /trufinha/conversas': { status: 200, corpo: [{ id: 5, titulo: 'Preço do dindin', atualizada_em: '2026-12-14T10:00:00Z' }] },
      'GET /trufinha/conversas/5': { status: 200, corpo: { id: 5, titulo: 'Preço do dindin', acoes: [], mensagens: [
        { id: 9, papel: 'assistente', texto: 'Conversa antiga aberta', criada_em: '2026-12-14T10:00:00Z', acao_ids: [] },
      ] } },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Histórico' }));
    expect(await screen.findByText(/apagado depois de 30 dias/i)).toBeInTheDocument();
    fireEvent.click(await screen.findByText('Preço do dindin'));
    expect(await screen.findByText('Conversa antiga aberta')).toBeInTheDocument();
    expect(contarChamadas(registro, 'GET', '/trufinha/conversas/5')).toBe(1);
  });

  describe('gravação', () => {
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
      start() { this.state = 'recording'; }
      stop() {
        this.state = 'inactive';
        this.ondataavailable?.({ data: new Blob(['abc'], { type: this.mimeType }) });
        this.onstop?.();
      }
    }
    beforeEach(() => {
      gravadores = [];
      vi.stubGlobal('MediaRecorder', FakeRecorder);
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }) },
      });
    });

    it('Falar e tocar de novo envia o áudio para mensagem-audio', async () => {
      const registro = await abrirPainel({
        'POST /trufinha/mensagem-audio': { status: 200, corpo: { conversa_id: 2, transcricao: 'qual o preço', acoes: [], mensagens: [
          { id: 1, papel: 'usuario', texto: 'qual o preço', criada_em: '2026-12-15T10:00:00Z', acao_ids: [] },
          { id: 2, papel: 'assistente', texto: 'Custa R$ 8,00.', criada_em: '2026-12-15T10:00:01Z', acao_ids: [] },
        ] } },
      });
      fireEvent.click(await screen.findByRole('button', { name: 'Falar' }));
      expect(await screen.findByText(/gravando/i)).toBeInTheDocument();
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /enviar áudio/i }));
      });
      expect(await screen.findByText('Custa R$ 8,00.')).toBeInTheDocument();
      expect(contarChamadas(registro, 'POST', '/trufinha/mensagem-audio')).toBe(1);
      expect(gravadores).toHaveLength(1);
    });

    it('Cancelar não envia nada', async () => {
      const registro = await abrirPainel({});
      fireEvent.click(await screen.findByRole('button', { name: 'Falar' }));
      await screen.findByText(/gravando/i);
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
      });
      expect(contarChamadas(registro, 'POST', '/trufinha/mensagem-audio')).toBe(0);
    });
  });
});
