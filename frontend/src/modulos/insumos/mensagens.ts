// Textos de erro da tela de insumos, por código de status. Nunca a mensagem técnica do axios.
// O texto do corpo `error` (já amigável, vindo do servidor) só é usado onde a tela prevê.

export const MSG_ERRO_LISTA = 'Não foi possível carregar os insumos.';
export const MSG_NOME_EM_USO = 'Já existe um insumo com este nome.';
export const MSG_EM_USO = 'Insumo em uso e não pode ser removido.';
export const EXPLICACAO_EM_USO =
  'Ele aparece em uma receita ativa desta loja. Tire o insumo dessa receita, ou desative a receita, e tente de novo.';
export const MSG_SUMIU = 'Este insumo não está mais cadastrado. A lista foi atualizada.';
export const MSG_SEM_PERMISSAO_SALVAR = 'Você não tem permissão para salvar insumos.';
export const MSG_SEM_PERMISSAO_ALTERAR = 'Você não tem permissão para alterar insumos.';
export const MSG_PLANO = 'Seu plano atual não permite esta ação.';
export const MSG_FALHA_SALVAR = 'Não foi possível salvar agora. Tente de novo.';
export const MSG_FALHA_ALTERAR = 'Não foi possível alterar o insumo agora. Tente de novo.';

/** Falha ao criar ou editar, exceto 409 de nome (que vai para o campo) e 400 (que usa o texto do servidor). */
export function mensagemDeFalhaAoSalvar(status: number | null): string {
  if (status === 403) return MSG_SEM_PERMISSAO_SALVAR;
  if (status === 402) return MSG_PLANO;
  if (status === 404) return MSG_SUMIU;
  return MSG_FALHA_SALVAR;
}

/** Falha ao desativar ou reativar (o 409 de uso tem aviso próprio na tela). */
export function mensagemDeFalhaAoAlterar(status: number | null): string {
  if (status === 403) return MSG_SEM_PERMISSAO_ALTERAR;
  if (status === 404) return MSG_SUMIU;
  return MSG_FALHA_ALTERAR;
}
