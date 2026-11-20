import { useEffect, useState, useCallback } from 'react';
import type { PlanoResumo } from '../../components/recursosPlano';
import { listarPlanos } from './servicos';

export interface CatalogoPlanos {
  status: 'carregando' | 'pronto' | 'erro';
  planos: PlanoResumo[];
  recarregar: () => void;
}

interface EstadoCatalogo {
  versao: number;
  status: 'carregando' | 'pronto' | 'erro';
  planos: PlanoResumo[];
}

/** Busca GET /api/planos quando `ativo` (modal aberto). Erro vira estado, nunca exceção. */
export function usePlanosCatalogo(ativo: boolean): CatalogoPlanos {
  const [versao, setVersao] = useState(0);
  const [estado, setEstado] = useState<EstadoCatalogo>({ versao: -1, status: 'carregando', planos: [] });

  useEffect(() => {
    if (!ativo) return;
    let vivo = true;
    listarPlanos()
      .then((planos) => {
        if (vivo) setEstado({ versao, status: 'pronto', planos });
      })
      .catch(() => {
        if (vivo) setEstado({ versao, status: 'erro', planos: [] });
      });
    return () => {
      vivo = false;
    };
  }, [ativo, versao]);

  const recarregar = useCallback(() => setVersao((v) => v + 1), []);
  const atual = estado.versao === versao ? estado : { versao, status: 'carregando' as const, planos: [] };
  return { status: atual.status, planos: atual.planos, recarregar };
}
