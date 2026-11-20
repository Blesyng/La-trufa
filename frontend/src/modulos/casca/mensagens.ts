// Textos de erro da casca, por código de status. Nunca a mensagem bruta do servidor:
// o usuário lê a explicação escrita aqui, em português claro.

export const MENSAGEM_UNICO_DONO =
  'Você é o único dono ativo desta loja. Transfira a titularidade para outro dono ou encerre a loja antes de excluir sua conta.';

/** Exclusão de conta (POST /lgpd/exclusao). */
export function mensagemExclusao(status: number | null): string {
  if (status === 401) return 'Senha incorreta. Confira e tente de novo.';
  if (status === 409) return MENSAGEM_UNICO_DONO;
  if (status === 400) return 'Digite sua senha para confirmar.';
  return 'Não foi possível excluir a conta agora. Tente novamente.';
}

/** Cadastro de membro da equipe (POST /team). */
export const TAMANHO_MIN_SENHA_EQUIPE = 10;

export function mensagemCadastro(status: number | null): string {
  if (status === 409) return 'Não foi possível cadastrar com este e-mail. Verifique se ele já não está em uso.';
  if (status === 400) {
    return `Confira os dados: nome, e-mail válido e senha com pelo menos ${TAMANHO_MIN_SENHA_EQUIPE} caracteres.`;
  }
  if (status === 403) return 'Você não tem permissão para cadastrar esta pessoa.';
  return 'Não foi possível cadastrar agora. Tente novamente.';
}

/** Ativação/desativação de membro (PATCH /team/:id). */
export function mensagemAlteracao(status: number | null): string {
  if (status === 409) {
    return 'Não é possível desativar esta pessoa agora. Você não pode desativar a sua própria conta nem o último dono ativo.';
  }
  if (status === 403) return 'Você não tem permissão para alterar esta pessoa.';
  if (status === 404) return 'Esta pessoa não foi encontrada. Atualize a lista.';
  return 'Não foi possível alterar o acesso agora. Tente novamente.';
}
