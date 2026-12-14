const CHAVE = 'lt:recarga-versao';
const INTERVALO_MS = 60_000;

/**
 * Depois de uma publicação, uma tela já aberta pode pedir um arquivo que não existe mais.
 * Recarrega para pegar a versão nova; no máximo uma vez por minuto, para nunca virar um laço.
 */
export function recarregarSeVersaoMudou(recarregar: () => void = () => window.location.reload()): void {
  window.addEventListener('vite:preloadError', (evento) => {
    try {
      if (Date.now() - Number(sessionStorage.getItem(CHAVE) ?? 0) < INTERVALO_MS) return;
      sessionStorage.setItem(CHAVE, String(Date.now()));
    } catch {
      return;
    }
    evento.preventDefault();
    recarregar();
  });
}
