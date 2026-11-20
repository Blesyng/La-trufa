import type { PapelUsuario } from '../tipos';

// Leitura do perfil de GET /api/auth/session. O AuthContext guarda o objeto como
// Record<string, unknown>; aqui cada campo é conferido antes de uso.

const PAPEIS: readonly string[] = ['owner', 'manager', 'staff'];

type PerfilLido = Record<string, unknown> | null | undefined;

function textoDe(valor: unknown): string | null {
  return typeof valor === 'string' && valor.trim() !== '' ? valor : null;
}

/** Papel do usuário, ou null se ausente/desconhecido (o acesso restrito então fica negado). */
export function papelDoPerfil(perfil: PerfilLido): PapelUsuario | null {
  const papel = perfil?.papel;
  return typeof papel === 'string' && PAPEIS.includes(papel) ? (papel as PapelUsuario) : null;
}

/** Nome da loja (organization.nome), ou null. */
export function nomeDaLoja(perfil: PerfilLido): string | null {
  const organizacao = perfil?.organization;
  if (typeof organizacao !== 'object' || organizacao === null) return null;
  return textoDe((organizacao as { nome?: unknown }).nome);
}

/** Primeiro nome para a saudação ('Ana Souza' -> 'Ana'). Vazio vira 'por aqui'. */
export function primeiroNome(perfil: PerfilLido): string {
  const nome = textoDe(perfil?.nome);
  return nome ? nome.trim().split(/\s+/)[0] : 'por aqui';
}

export function nomeCompleto(perfil: PerfilLido): string {
  return textoDe(perfil?.nome) ?? 'Sem nome cadastrado';
}

export function emailDoPerfil(perfil: PerfilLido): string {
  return textoDe(perfil?.email) ?? 'Sem e-mail cadastrado';
}

/** Rótulo do papel em português claro (para tela e para a lista de equipe). */
export const ROTULO_PAPEL: Record<PapelUsuario, string> = {
  owner: 'Dono',
  manager: 'Gerente',
  staff: 'Atendente',
};
