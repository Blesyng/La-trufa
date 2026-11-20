import { createContext, useContext } from 'react';
import type { RotaModulo, PapelUsuario } from '../tipos';
import type { useTheme } from '../../hooks/useTheme';
import type { AssinaturaAtual } from './servicos';

// Contextos da casca. Ficam fora dos componentes para o Fast Refresh funcionar.

export type SituacaoAssinatura = 'carregando' | 'pronto' | 'erro' | 'semSessao';

export interface EstadoAssinatura {
  status: SituacaoAssinatura;
  assinatura: AssinaturaAtual | null;
  recarregar: () => void;
  /** Só responde com 'pronto'. Antes disso, nenhum recurso é considerado liberado. */
  temRecurso: (recurso: string) => boolean;
}

export const AssinaturaContext = createContext<EstadoAssinatura | undefined>(undefined);

export function useAssinatura(): EstadoAssinatura {
  const contexto = useContext(AssinaturaContext);
  if (!contexto) throw new Error('useAssinatura deve ser usado dentro de AssinaturaProvider');
  return contexto;
}

export interface ValorCasca {
  rotas: RotaModulo[];
  papel: PapelUsuario | null;
  tema: ReturnType<typeof useTheme>;
  /** Abre o modal de planos. `recurso` explica o motivo, quando houver. */
  abrirPlanos: (recurso: string | null) => void;
}

export const CascaContext = createContext<ValorCasca | undefined>(undefined);

export function useCasca(): ValorCasca {
  const contexto = useContext(CascaContext);
  if (!contexto) throw new Error('useCasca deve ser usado dentro do layout protegido');
  return contexto;
}
