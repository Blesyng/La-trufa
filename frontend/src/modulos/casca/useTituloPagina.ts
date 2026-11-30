import { useEffect } from 'react';

const MARCA = 'La Truffa Doces';

/** Atualiza o título da aba ("Insumos · La Truffa Doces"). Sem título, mantém só a marca. */
export function useTituloPagina(titulo: string | undefined): void {
  useEffect(() => {
    document.title = titulo ? `${titulo} · ${MARCA}` : MARCA;
  }, [titulo]);
}
