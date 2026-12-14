import { expect, it, vi } from 'vitest';
import { recarregarSeVersaoMudou } from './recarregarVersao';

it('recarrega uma vez quando o arquivo da versão antiga sumiu, sem laço', () => {
  const recarregar = vi.fn();
  sessionStorage.clear();
  recarregarSeVersaoMudou(recarregar);
  window.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
  window.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
  expect(recarregar).toHaveBeenCalledTimes(1);
});
