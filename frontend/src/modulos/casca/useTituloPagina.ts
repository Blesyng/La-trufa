import { useEffect, useSyncExternalStore } from 'react';

const MARCA = 'La Truffa Doces';
export const EVENTO_TITULO = 'la-truffa:titulo-pagina';

/** Atualiza o título da aba ("Insumos · La Truffa Doces"). Sem título, mantém só a marca. */
export function useTituloPagina(titulo: string | undefined): void {
  useEffect(() => {
    document.title = titulo ? `${titulo} · ${MARCA}` : MARCA;
    window.dispatchEvent(new Event(EVENTO_TITULO));
  }, [titulo]);
}

const SUFIXO = ` · ${MARCA}`;
const lerTitulo = () => (document.title.endsWith(SUFIXO) ? document.title.slice(0, -SUFIXO.length) : '');
const assinar = (aviso: () => void) => {
  window.addEventListener(EVENTO_TITULO, aviso);
  return () => window.removeEventListener(EVENTO_TITULO, aviso);
};

/** Título atual da página (sem a marca), para o cabeçalho compacto. Vazio se não houver. */
export function useTituloAtual(): string {
  return useSyncExternalStore(assinar, lerTitulo, () => '');
}
