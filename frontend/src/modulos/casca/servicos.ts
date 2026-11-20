import { api } from '../../services/apiClient';
import type { PlanoResumo } from '../../components/recursosPlano';
import type { PapelUsuario } from '../tipos';

// Chamadas da casca (planos, assinatura, equipe, LGPD). Todas passam pelo apiClient
// (cookie httpOnly, sem token no navegador). Respostas são conferidas com cuidado.

export interface AssinaturaAtual {
  plano: PlanoResumo;
  situacao: string;
  trial_ate: string | null;
}

export interface MembroEquipe {
  id: number;
  nome: string;
  email: string;
  papel: PapelUsuario;
  ativo: boolean;
}

export interface DocumentoVigente {
  tipo: string;
  versao: string;
}

export interface ConsentimentoRegistrado {
  documento: string;
  versao: string;
}

type Dicionario = Record<string, unknown>;

function ehDicionario(valor: unknown): valor is Dicionario {
  return typeof valor === 'object' && valor !== null;
}

/** Status HTTP de um erro do axios, ou null se não for erro de resposta. */
export function statusHttp(erro: unknown): number | null {
  if (!ehDicionario(erro)) return null;
  const resposta = (erro as { response?: unknown }).response;
  if (!ehDicionario(resposta)) return null;
  const status = (resposta as { status?: unknown }).status;
  return typeof status === 'number' ? status : null;
}

function lerPlano(valor: unknown): PlanoResumo {
  const dados = ehDicionario(valor) ? valor : {};
  return {
    codigo: typeof dados.codigo === 'string' ? dados.codigo : '',
    nome: typeof dados.nome === 'string' ? dados.nome : 'Plano',
    preco_centavos: typeof dados.preco_centavos === 'number' ? dados.preco_centavos : 0,
    limites: ehDicionario(dados.limites) ? dados.limites : {},
    recursos: Array.isArray(dados.recursos) ? dados.recursos.filter((r): r is string => typeof r === 'string') : [],
  };
}

function lerMembro(valor: unknown): MembroEquipe {
  const dados = ehDicionario(valor) ? valor : {};
  return {
    id: typeof dados.id === 'number' ? dados.id : Number(dados.id),
    nome: typeof dados.nome === 'string' ? dados.nome : '',
    email: typeof dados.email === 'string' ? dados.email : '',
    papel: dados.papel === 'owner' || dados.papel === 'manager' ? dados.papel : 'staff',
    ativo: dados.ativo === true,
  };
}

// --- Planos e assinatura ---

export async function listarPlanos(): Promise<PlanoResumo[]> {
  const { data } = await api.get('/planos');
  const lista = ehDicionario(data) && Array.isArray(data.planos) ? data.planos : [];
  return lista.map(lerPlano);
}

export async function obterAssinatura(): Promise<AssinaturaAtual> {
  const { data } = await api.get('/assinatura');
  const dados = ehDicionario(data) ? data : {};
  return {
    plano: lerPlano(dados.plano),
    situacao: typeof dados.situacao === 'string' ? dados.situacao : 'sem_assinatura',
    trial_ate: typeof dados.trial_ate === 'string' ? dados.trial_ate : null,
  };
}

// --- Equipe (GET /api/team devolve { users }) ---

export async function listarEquipe(): Promise<MembroEquipe[]> {
  const { data } = await api.get('/team');
  const lista = ehDicionario(data) && Array.isArray(data.users) ? data.users : [];
  return lista.map(lerMembro);
}

export interface NovoMembro {
  nome: string;
  email: string;
  senha: string;
  papel: 'manager' | 'staff';
}

export async function criarMembro(novo: NovoMembro): Promise<MembroEquipe> {
  const { data } = await api.post('/team', novo);
  return lerMembro(ehDicionario(data) ? data.user : null);
}

export async function alterarAtivoMembro(id: number, ativo: boolean): Promise<MembroEquipe> {
  const { data } = await api.patch(`/team/${id}`, { ativo });
  return lerMembro(ehDicionario(data) ? data.user : null);
}

// --- LGPD (/api/lgpd) ---

export async function baixarMeusDados(): Promise<unknown> {
  const { data } = await api.get('/lgpd/meus-dados');
  return data;
}

export async function excluirConta(senha: string): Promise<void> {
  await api.post('/lgpd/exclusao', { senha });
}

export async function listarConsentimentos(): Promise<ConsentimentoRegistrado[]> {
  const { data } = await api.get('/lgpd/consentimentos');
  const lista = ehDicionario(data) && Array.isArray(data.items) ? data.items : [];
  return lista
    .filter(ehDicionario)
    .map((item) => ({
      documento: typeof item.documento === 'string' ? item.documento : '',
      versao: typeof item.versao === 'string' ? item.versao : '',
    }));
}

export async function obterDocumentoVigente(tipo: string): Promise<DocumentoVigente> {
  const { data } = await api.get(`/lgpd/documentos/${encodeURIComponent(tipo)}`);
  const dados = ehDicionario(data) ? data : {};
  return {
    tipo: typeof dados.tipo === 'string' ? dados.tipo : tipo,
    versao: typeof dados.versao === 'string' ? dados.versao : '',
  };
}

export async function registrarConsentimento(documento: string, versao: string): Promise<void> {
  await api.post('/lgpd/consentimentos', { documento, versao });
}
