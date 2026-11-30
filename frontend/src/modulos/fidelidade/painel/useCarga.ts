import { useCallback, useEffect, useRef, useState } from 'react';
import { mensagemDeErro } from '../../../utils/apiError';

/**
 * Carrega dados ao montar (e quando `chave` muda) e expõe recarregar(). Erro vira texto em
 * português. Durante um recarregamento os dados antigos continuam visíveis.
 */
export function useCarga<T>(buscar: () => Promise<T>, chave: string | number = '') {
  const [dados, setDados] = useState<T | null>(null);
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(true);
  const [rodada, setRodada] = useState(0);
  const buscarRef = useRef(buscar);
  useEffect(() => {
    buscarRef.current = buscar;
  });

  useEffect(() => {
    let vivo = true;
    buscarRef.current().then(
      (novos) => {
        if (!vivo) return;
        setDados(novos);
        setErro('');
        setCarregando(false);
      },
      (e: unknown) => {
        if (!vivo) return;
        setErro(mensagemDeErro(e, 'Não foi possível carregar. Tente de novo.'));
        setCarregando(false);
      }
    );
    return () => {
      vivo = false;
    };
  }, [chave, rodada]);

  const recarregar = useCallback(() => setRodada((r) => r + 1), []);
  return { dados, erro, carregando, recarregar };
}
