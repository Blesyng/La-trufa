import axios from 'axios';
import { mensagemDeErro } from '../utils/apiError';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';

// Base sem o sufixo /api (ex.: para links de arquivos servidos pelo backend).
export const BASE_URL = API_URL.replace(/\/api\/?$/, '');

// AUTENTICAÇÃO POR COOKIE httpOnly.
// O backend grava o token de acesso e o de renovação em cookies httpOnly. O
// JavaScript nunca lê nem guarda esses tokens (nem em localStorage, nem em
// sessionStorage, nem em memória): `withCredentials` faz o navegador enviar e
// receber os cookies. Assim, um XSS não consegue roubar a sessão.
// Não há cabeçalho Authorization nem cabeçalho de aparelho nesta base.
const api = axios.create({
  baseURL: API_URL,
  withCredentials: true, // MANDATÓRIO para enviar/receber cookies httpOnly
});

// Endpoints de entrada de autenticação: um 401 aqui significa "credencial
// errada" ou "refresh inválido", não "sessão expirou no meio do uso". Tentar
// renovar nesses casos não faz sentido e poderia gerar loop de login.
const ROTA_DE_ENTRADA_DE_AUTH = /\/auth\/(login|google-login|2fa|register|refresh|logout)/;

// Renovação silenciosa do token de acesso via o cookie de refresh (POST
// /api/auth/refresh no backend). Deduplicado com uma promise compartilhada: se
// várias chamadas tomam 401 ao mesmo tempo (comum ao voltar de segundo plano no
// celular), só UMA requisição de refresh sai; as outras esperam o mesmo resultado.
let refreshEmAndamento: Promise<boolean> | null = null;
const tentarRenovarSessao = (): Promise<boolean> => {
  if (!refreshEmAndamento) {
    refreshEmAndamento = api
      .post('/auth/refresh')
      .then(() => true)
      .catch(() => false)
      .finally(() => {
        refreshEmAndamento = null;
      });
  }
  return refreshEmAndamento;
};

// Interceptor de respostas: renova sessão em 401, trata gates globais e mostra
// erro genérico via evento para o ToastProvider.
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config;
    if (
      error.response?.status === 401 &&
      original &&
      !original._retryAposRefresh &&
      !ROTA_DE_ENTRADA_DE_AUTH.test(original.url || '')
    ) {
      original._retryAposRefresh = true;
      const renovou = await tentarRenovarSessao();
      if (renovou) {
        return api(original);
      }
    }

    if (error.response?.status === 401) {
      // Cookie expirado, invalidado ou revogado: avisa o AuthContext para a UI
      // sair da sessão. Não redirecionamos aqui, para evitar loops; quem decide
      // é o componente.
      window.dispatchEvent(new Event('auth_change'));
    } else if (error.response?.status === 403 && error.response?.data?.upgrade_required) {
      // GATE DE PLANO. Diferente do 403 de permissão (role), que cai no toast
      // comum. Quem escuta é o modal de upgrade, montado no Layout.
      window.dispatchEvent(new CustomEvent('plan_upgrade_required', { detail: error.response.data }));
    } else if (error.response?.status === 403 && error.response?.data?.error === 'terms_reacceptance_required') {
      // RE-ACEITE DE TERMOS. Sem este ramo, o usuário veria um toast de erro
      // ao lado do modal legítimo que pede o aceite.
      window.dispatchEvent(new CustomEvent('terms_reacceptance_required', { detail: error.response.data }));
    } else {
      // Erro genérico ou de conexão: o ToastProvider exibe.
      const errorMessage = mensagemDeErro(error, 'Erro de conexão com o servidor.');
      window.dispatchEvent(new CustomEvent('global_api_error', { detail: errorMessage }));
    }
    return Promise.reject(error);
  }
);

export { api };
export default api;
