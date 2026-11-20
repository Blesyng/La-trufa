import { useEffect, useState } from 'react';

/** Devolve o valor só depois de ficar `atraso` ms sem mudar (busca com debounce). */
export function useDebounce<T>(valor: T, atraso: number): T {
  const [atrasado, setAtrasado] = useState(valor);
  useEffect(() => {
    const id = window.setTimeout(() => setAtrasado(valor), atraso);
    return () => window.clearTimeout(id);
  }, [valor, atraso]);
  return atrasado;
}

function casaComConsulta(consulta: string): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(consulta).matches;
}

/** Acompanha uma media query (ex.: tabela só a partir de 768 px). Sem matchMedia, responde false. */
export function useMediaQuery(consulta: string): boolean {
  const [casa, setCasa] = useState(() => casaComConsulta(consulta));
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(consulta);
    const atualizar = () => setCasa(mq.matches);
    mq.addEventListener('change', atualizar);
    return () => mq.removeEventListener('change', atualizar);
  }, [consulta]);
  return casa;
}
