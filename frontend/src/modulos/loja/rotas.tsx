import { lazy } from 'react';
import type { RotaModulo } from '../tipos';

export const rotas: RotaModulo[] = [
  {
    caminho: '/loja',
    titulo: 'La Truffa Doces · Cardápio Delivery',
    elemento: lazy(() => import('./paginas/LojaPublica')),
    publica: true,
    semCasca: true,
  },
];
