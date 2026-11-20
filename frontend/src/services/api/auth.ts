import { api } from '../apiClient';

// Perfil devolvido por GET /auth/session. Tipo aberto: a UI lê os campos com narrowing.
export type PerfilSessao = Record<string, unknown>;

export const login = async (credentials: Record<string, unknown>) => {
  const response = await api.post('/auth/login', credentials);
  return response.data;
};

export const googleLogin = async (token: string) => {
  const response = await api.post('/auth/google-login', { token });
  return response.data;
};

// Só o backend consegue apagar os cookies httpOnly da sessão.
export const logout = async () => {
    const response = await api.post('/auth/logout');
    return response.data;
};


export const register = async (data: Record<string, unknown>) => {
  const response = await api.post('/auth/register', data);
  return response.data;
};


export const forgotPassword = async (email: string) => {
  const response = await api.post('/auth/forgot-password', { email });
  return response.data;
};


export const verifyResetCode = async (email: string, code: string) => {
  const response = await api.post('/auth/verify-reset-code', { email, code });
  return response.data;
};


export const resetPassword = async (payload: Record<string, unknown>) => {
  const response = await api.post('/auth/reset-password', payload);
  return response.data;
};


export const generate2FA = async () => {
    const response = await api.post('/auth/2fa/generate');
    return response.data;
};


export const verify2FA = async (token: string) => {
    const response = await api.post('/auth/2fa/verify', { token });
    return response.data;
};


export const disable2FA = async () => {
    const response = await api.post('/auth/2fa/disable');
    return response.data;
};


// `pendingToken` é a prova de que o passo da senha aconteceu (emitido pelo
// /auth/login quando requires2FA). O backend recusa a verificação sem ele.
//
// `rememberDevice`: marca ESTE aparelho como confiável por 30 dias, para o
// código não ser pedido de novo aqui. Só o servidor decide isso, e só depois de
// conferir senha e código — o navegador não guarda nada por conta própria.
export const login2FA = async (username: string, token: string, pendingToken?: string, rememberDevice?: boolean) => {
    const response = await api.post('/auth/2fa/login-verify', { username, token, pendingToken, rememberDevice });
    return response.data;
};

// Reconstrói o perfil da sessão a partir do cookie httpOnly (GET /api/auth/session).
// O perfil não é gravado no navegador: o AuthContext guarda só em memória.
export const getSessionProfile = async () => {
    const response = await api.get('/auth/session');
    return response.data as { user: PerfilSessao };
};

export interface DispositivoConfiavel {
    id: number;
    rotulo: string | null;
    created_at: string;
    last_used_at: string | null;
    expires_at: string;
    /** true = é o aparelho de onde você está vendo esta tela agora. */
    atual: boolean;
}

export const getDispositivosConfiaveis = async () => {
    const response = await api.get('/auth/2fa/devices');
    return response.data as { dispositivos: DispositivoConfiavel[]; dias: number };
};

export const revogarDispositivoConfiavel = async (id: number) => {
    const response = await api.delete(`/auth/2fa/devices/${id}`);
    return response.data;
};

export const revogarTodosDispositivosConfiaveis = async () => {
    const response = await api.delete('/auth/2fa/devices');
    return response.data as { message: string; revogados: number };
};


export const changePassword = async (data: Record<string, unknown>) => {
    const response = await api.post('/auth/change-password', data);
    return response.data;
};


// --- Dados da conta (e-mail, telefone, Google) ---
export const getMyAccount = async () => {
    const response = await api.get('/auth/me');
    return response.data;
};

export const updateEmail = async (data: { new_email: string; current_password: string }) => {
    const response = await api.post('/auth/update-email', data);
    return response.data;
};

export const updatePhone = async (phone: string) => {
    const response = await api.post('/auth/update-phone', { phone });
    return response.data;
};

export const linkGoogle = async (google_token: string) => {
    const response = await api.post('/auth/link-google', { google_token });
    return response.data;
};

export const unlinkGoogle = async () => {
    const response = await api.post('/auth/unlink-google');
    return response.data;
};


// --- LGPD (Art. 18): direitos do titular ---
// Baixa os dados pessoais do titular logado (conta + loja) como arquivo JSON.
export const exportMyData = async () => {
    const response = await api.get('/auth/export-data', { responseType: 'blob' });
    return response.data as Blob;
};

// Solicita a exclusão da conta/loja (desativa acesso + registra pedido). Exige senha.
export const requestAccountDeletion = async (currentPassword: string) => {
    const response = await api.post('/auth/request-account-deletion', { currentPassword });
    return response.data;
};

