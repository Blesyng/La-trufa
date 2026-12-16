import { api } from '../../services/apiClient';

export interface DetalheAcao {
  rotulo: string;
  antes: string | null;
  depois: string | null;
}

export type StatusAcao = 'proposta' | 'executada' | 'recusada' | 'desfeita' | 'falhou';

/** Um cadastro dentro de uma alteração em lote (índice usado para restaurar só ele). */
export interface ItemLote {
  indice: number;
  nome: string;
  desfeita: boolean;
}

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
  itens?: ItemLote[];
  /** Quem pediu a alteração. */
  usuario?: string | null;
}

export interface OpcoesDesfazer {
  itens?: number[];
  forcar?: boolean;
}

/** O servidor corta em 75 s; pedidos grandes fazem várias consultas. */
const ESPERA_MS = 95_000;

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
  const { data } = await api.post<RespostaMensagem>(`${BASE}/mensagem`, corpo, { timeout: ESPERA_MS });
  return data;
}

export async function enviarMensagemAudio(audio: Blob, mimeType: string, conversaId?: number, tela?: string): Promise<RespostaMensagem> {
  const { data } = await api.post<RespostaMensagem>(`${BASE}/mensagem-audio`, audio, {
    params: { ...(conversaId ? { conversa_id: conversaId } : {}), ...(tela ? { tela } : {}) },
    headers: { 'Content-Type': mimeType },
    timeout: ESPERA_MS,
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
  const { data } = await api.post(`${BASE}/acoes/${id}/confirmar`, {}, { timeout: ESPERA_MS });
  return data;
}

export async function recusarAcao(id: number): Promise<{ acao: Acao }> {
  const { data } = await api.post(`${BASE}/acoes/${id}/recusar`, {});
  return data;
}

export async function desfazerAcao(id: number, opcoes: OpcoesDesfazer = {}): Promise<{ acao: Acao; mensagem?: Mensagem | null; pode_forcar?: boolean }> {
  const { data } = await api.post(`${BASE}/acoes/${id}/desfazer`, opcoes, { timeout: ESPERA_MS });
  return data;
}

export const ACOES_POR_PAGINA = 50;

/** Registro do que foi alterado, do mais novo para o mais antigo. */
export async function listarAlteracoes(antesDe?: number): Promise<Acao[]> {
  const { data } = await api.get<Acao[]>(`${BASE}/acoes`, { params: { status: 'executada,desfeita', ...(antesDe ? { antes_de: antesDe } : {}) } });
  return data;
}
