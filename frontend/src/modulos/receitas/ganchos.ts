import { useEffect, useState } from 'react';
import { isCancel } from 'axios';

/** Devolve o valor só depois de ficar `atraso` ms sem mudar (busca com atraso). */
export function useAtrasado<T>(valor: T, atraso: number): T {
  const [atrasado, setAtrasado] = useState(valor);
  useEffect(() => {
    const id = window.setTimeout(() => setAtrasado(valor), atraso);
    return () => window.clearTimeout(id);
  }, [valor, atraso]);
  return atrasado;
}

/** Acompanha uma media query (tabela a partir de 768 px). Sem matchMedia, responde false (celular). */
export function useMediaQuery(consulta: string): boolean {
  const [casa, setCasa] = useState(() => casaConsulta(consulta));
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(consulta);
    const atualizar = () => setCasa(mq.matches);
    mq.addEventListener('change', atualizar);
    return () => mq.removeEventListener('change', atualizar);
  }, [consulta]);
  return casa;
}

function casaConsulta(consulta: string): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(consulta).matches;
}

/** Cancelamento de requisição (AbortController) não é erro para a tela: só descarta a resposta. */
export function ehCancelamento(erro: unknown): boolean {
  return isCancel(erro);
}
