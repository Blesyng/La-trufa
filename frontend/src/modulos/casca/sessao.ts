import { logout as sairNoServidor } from '../../services/api/auth';

// Encerra a sessão. O cookie httpOnly só o backend apaga (POST /auth/logout). Depois,
// dispara 'auth_change', que o AuthContext já escuta para limpar o perfil em memória.
// Mesmo com falha de rede, a tela sai da conta (igual ao AuthContext). A navegação
// para /entrar fica com quem chama, porque depende do roteador.
export async function encerrarSessao(): Promise<void> {
  try {
    await sairNoServidor();
  } catch {
    // Segue: a UI sai da sessão mesmo sem resposta do servidor.
  } finally {
    window.dispatchEvent(new Event('auth_change'));
  }
}

/**
 * Limpa só o perfil em memória (AuthContext), sem chamar o servidor. Usado depois da
 * exclusão de conta, quando o backend já apagou os cookies de sessão.
 */
export function limparSessaoLocal(): void {
  window.dispatchEvent(new Event('auth_change'));
}
