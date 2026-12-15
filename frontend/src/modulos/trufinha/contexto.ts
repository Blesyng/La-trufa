import { createContext, useContext } from 'react';
import type { Acao, Mensagem, StatusTrufinha } from './api';

export interface ValorTrufinha {
  aberto: boolean;
  abrir: () => void;
  fechar: () => void;
  status: StatusTrufinha | null;
  /** Texto do servidor quando a Trufinha não pode ser usada (503/não configurada). */
  bloqueio: string | null;
  conversaId: number | null;
  mensagens: Mensagem[];
  acoes: Record<number, Acao>;
  pensando: boolean;
  erro: string | null;
  enviarTexto: (texto: string) => Promise<void>;
  enviarAudio: (audio: Blob, mimeType: string) => Promise<void>;
  novaConversa: () => void;
  abrirConversa: (id: number) => Promise<void>;
  confirmar: (id: number) => Promise<void>;
  recusar: (id: number) => Promise<void>;
  desfazer: (id: number) => Promise<void>;
  /** Registra uma ação vinda de fora (histórico) depois de mudar de estado. */
  registrarAcao: (acao: Acao) => void;
  /** Erros por ação (409 expirada etc.). */
  errosAcao: Record<number, string>;
  ocupadas: Record<number, boolean>;
}

export const TrufinhaContext = createContext<ValorTrufinha | undefined>(undefined);

export function useTrufinha(): ValorTrufinha {
  const c = useContext(TrufinhaContext);
  if (!c) throw new Error('useTrufinha deve ser usado dentro de ProvedorTrufinha');
  return c;
}

export const EVENTO_DADOS_ALTERADOS = 'trufinha:dados-alterados';
