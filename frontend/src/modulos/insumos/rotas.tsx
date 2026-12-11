import { lazy } from 'react';
import { Snowflake, Wheat } from 'lucide-react';
import type { RotaModulo } from '../tipos';

// Despensa (antes "Insumos"): ingredientes e embalagens, com preço, custo por unidade e estoque.
// Uma só tela: criar e editar abrem numa folha sobre a lista. Sem `papeis`: staff também lê.
// O caminho antigo /insumos continua funcionando e leva para /despensa (preserva ?comprar=1).
// /despensa?comprar=1 abre direto a compra: escolher o item e repor (estoque + gasto no Financeiro).
export const rotas: RotaModulo[] = [
  {
    caminho: '/despensa',
    elemento: lazy(() => import('./paginas/Insumos')),
    titulo: 'Despensa',
    menu: { rotulo: 'Despensa', icone: Wheat, grupo: 'producao', ordem: 1 },
  },
  {
    // Estoque de dindin, bolo de pote e brownie prontos. Sem `papeis`: staff vê e lança produção.
    caminho: '/freezer',
    elemento: lazy(() => import('./paginas/Freezer')),
    titulo: 'Prontos no freezer',
    menu: { rotulo: 'Freezer', icone: Snowflake, grupo: 'producao', ordem: 0 },
  },
  {
    caminho: '/insumos',
    elemento: lazy(() => import('./paginas/RedirecionarDespensa')),
    titulo: 'Despensa',
  },
];
