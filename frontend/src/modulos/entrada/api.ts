import { api } from '../../services/apiClient';
import { TEXTOS, type CategoriaErro } from './textos';

// Chamadas das telas de entrada. Tudo passa pelo apiClient (cookies httpOnly,
// baseURL /api). Nenhum token ou senha é guardado aqui nem gravado em storage.

export interface RespostaLogin {
  user: Record<string, unknown>;
}

export interface DadosCadastro {
  nomeLoja: string;
  nome: string;
  email: string;
  senha: string;
}

export interface DadosRedefinicao {
  email: string;
  codigo: string;
  novaSenha: string;
}

/** Login: 200 com { user } (cookie de sessão já gravado pelo backend). */
export const entrar = async (email: string, senha: string): Promise<RespostaLogin> => {
  const resposta = await api.post<RespostaLogin>('/auth/login', { email, password: senha });
  return resposta.data;
};

/** Cadastro: sempre 202 com mensagem neutra. */
export const cadastrar = async (dados: DadosCadastro): Promise<void> => {
  await api.post('/cadastro', dados);
};

/** Confirma o e-mail pelo token do link. 200 ou 400. */
export const confirmarEmail = async (token: string): Promise<void> => {
  await api.post('/cadastro/confirmar', { token });
};

/** Novo link de confirmação. Sempre 202. */
export const reenviarConfirmacaoEmail = async (email: string): Promise<void> => {
  await api.post('/cadastro/reenviar', { email });
};

/** Pede o código de redefinição. Sempre 202. */
export const pedirCodigoRedefinicao = async (email: string): Promise<void> => {
  await api.post('/cadastro/senha/esqueci', { email });
};

/** Troca a senha com o código de 6 dígitos. 200 ou 400. */
export const redefinirSenha = async (dados: DadosRedefinicao): Promise<void> => {
  await api.post('/cadastro/senha/redefinir', dados);
};

interface ErroHttp {
  response?: { status?: number; data?: { error?: unknown } };
}

/**
 * Traduz o erro do axios em uma categoria da tela. Não devolve a mensagem do
 * servidor: a tela escolhe o texto (ver mensagemPara em textos.ts).
 */
export function categoriaDoErro(erro: unknown): CategoriaErro {
  const resposta = (erro as ErroHttp | null | undefined)?.response;
  if (!resposta) return 'rede';
  const { status, data } = resposta;
  if (status === 401) return 'credenciais';
  if (status === 403) {
    return data?.error === TEXTOS.confirmarEmail ? 'confirmar-email' : 'bloqueado';
  }
  if (status === 429) return 'limite';
  if (status === 400) return 'invalido';
  return 'generico';
}
