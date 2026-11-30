import { lazy } from 'react';
import type { RotaModulo } from '../tipos';

// Vitrine dos componentes de marca. Só existe no `npm run dev` (em produção a lista é vazia,
// então a rota não é registrada e o código da página nem entra no pacote). Fora do menu.
export const rotas: RotaModulo[] = import.meta.env.DEV
  ? [
      {
        caminho: '/dev/marca',
        titulo: 'Vitrine da marca',
        elemento: lazy(() => import('./paginas/VitrineMarca')),
        publica: true,
        semCasca: true,
      },
    ]
  : [];
