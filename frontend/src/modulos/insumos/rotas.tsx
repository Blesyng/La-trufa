import { lazy } from 'react';
import { Wheat } from 'lucide-react';
import type { RotaModulo } from '../tipos';

// Despensa (antes "Insumos"): ingredientes e embalagens, com preço, custo por unidade e estoque.
// Uma só tela: criar e editar abrem numa folha sobre a lista. Sem `papeis`: staff também lê.
// O caminho antigo /insumos continua funcionando e leva para /despensa.
export const rotas: RotaModulo[] = [
  {
    caminho: '/despensa',
    elemento: lazy(() => import('./paginas/Insumos')),
    titulo: 'Despensa',
    menu: { rotulo: 'Despensa', icone: Wheat, grupo: 'producao', ordem: 1 },
  },
  {
    caminho: '/insumos',
    elemento: lazy(() => import('./paginas/RedirecionarDespensa')),
    titulo: 'Despensa',
  },
];
