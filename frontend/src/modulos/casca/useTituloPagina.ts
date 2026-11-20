import { useEffect } from 'react';

const MARCA = 'La-Doces';

/** Atualiza o título da aba ("Insumos · La-Doces"). Sem título, mantém só a marca. */
export function useTituloPagina(titulo: string | undefined): void {
  useEffect(() => {
    document.title = titulo ? `${titulo} · ${MARCA}` : MARCA;
  }, [titulo]);
}
