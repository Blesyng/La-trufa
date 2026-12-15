import { api } from '../../services/apiClient';

export interface DetalheAcao {
  rotulo: string;
  antes: string | null;
  depois: string | null;
}

export type StatusAcao = 'proposta' | 'executada' | 'recusada' | 'desfeita' | 'falhou';

export interface Acao {
  id: number;
  conversa_id: number;
  ferramenta: string;
  resumo: string;
  detalhes: DetalheAcao[];
  status: StatusAcao;
  pode_desfazer: boolean;
  erro: string | null;
  modulos_afetados: string[];
  criada_em: string;
  executada_em: string | null;
  desfeita_em: string | null;
}

export interface Mensagem {
  id: number;
  papel: 'usuario' | 'assistente';
  texto: string;
  criada_em: string;
  acao_ids: number[];
}

export interface StatusTrufinha {
  configurado: boolean;
  modelo: string;
  voz: boolean;
}

export interface RespostaMensagem {
  conversa_id: number;
  transcricao: string | null;
  mensagens: Mensagem[];
  acoes: Acao[];
}

export interface ResumoConversa {
  id: number;
  titulo: string;
  atualizada_em: string;
}

export interface Conversa {
  id: number;
  titulo: string;
  mensagens: Mensagem[];
  acoes: Acao[];
}

const BASE = '/trufinha';

export async function buscarStatus(): Promise<StatusTrufinha> {
  const { data } = await api.get<StatusTrufinha>(`${BASE}/status`);
  return data;
}

export async function enviarMensagem(corpo: { conversa_id?: number; texto: string; tela?: string }): Promise<RespostaMensagem> {
  const { data } = await api.post<RespostaMensagem>(`${BASE}/mensagem`, corpo, { timeout: 60_000 });
  return data;
}

export async function enviarMensagemAudio(audio: Blob, mimeType: string, conversaId?: number, tela?: string): Promise<RespostaMensagem> {
  const { data } = await api.post<RespostaMensagem>(`${BASE}/mensagem-audio`, audio, {
    params: { ...(conversaId ? { conversa_id: conversaId } : {}), ...(tela ? { tela } : {}) },
    headers: { 'Content-Type': mimeType },
    timeout: 60_000,
  });
  return data;
}

export async function listarConversas(): Promise<ResumoConversa[]> {
  const { data } = await api.get<ResumoConversa[]>(`${BASE}/conversas`);
  return data;
}

export async function buscarConversa(id: number): Promise<Conversa> {
  const { data } = await api.get<Conversa>(`${BASE}/conversas/${id}`);
  return data;
}

export async function apagarConversa(id: number): Promise<void> {
  await api.delete(`${BASE}/conversas/${id}`);
}

export async function confirmarAcao(id: number): Promise<{ acao: Acao; mensagem?: Mensagem | null }> {
  const { data } = await api.post(`${BASE}/acoes/${id}/confirmar`, {}, { timeout: 60_000 });
  return data;
}

export async function recusarAcao(id: number): Promise<{ acao: Acao }> {
  const { data } = await api.post(`${BASE}/acoes/${id}/recusar`, {});
  return data;
}

export async function desfazerAcao(id: number): Promise<{ acao: Acao; mensagem?: Mensagem | null }> {
  const { data } = await api.post(`${BASE}/acoes/${id}/desfazer`, {}, { timeout: 60_000 });
  return data;
}

export async function listarAcoesExecutadas(): Promise<Acao[]> {
  const { data } = await api.get<Acao[]>(`${BASE}/acoes`, { params: { status: 'executada' } });
  return data;
}
