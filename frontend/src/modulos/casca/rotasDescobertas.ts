import type { RotaModulo } from '../tipos';
import { montarRotas } from './descoberta';

// Descoberta automática: todo `src/modulos/<nome>/rotas.tsx` entra sozinho. Criar a
// pasta e o rotas.tsx basta; nenhum arquivo compartilhado precisa ser editado.
// `eager` carrega os módulos já na inicialização (as telas continuam preguiçosas via lazy).
const modulos = import.meta.glob('../*/rotas.tsx', { eager: true });

const avisoDeDesenvolvimento = (mensagem: string) => {
  if (import.meta.env.DEV) console.warn(`[casca] ${mensagem}`);
};

export const ROTAS_DESCOBERTAS: RotaModulo[] = montarRotas(modulos, {
  emDev: import.meta.env.DEV,
  aviso: avisoDeDesenvolvimento,
});
