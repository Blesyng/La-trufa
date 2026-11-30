import { lazy } from 'react';
import { ClipboardList, ShoppingBag, Users } from 'lucide-react';
import type { RotaModulo } from '../tipos';

export const rotas: RotaModulo[] = [
  {
    caminho: '/vender',
    titulo: 'Vender',
    elemento: lazy(() => import('./VendaRapida')),
    menu: { rotulo: 'Vender', icone: ShoppingBag, grupo: 'vendas', ordem: 1 },
  },
  {
    caminho: '/encomendas',
    titulo: 'Encomendas',
    elemento: lazy(() => import('./Encomendas')),
    menu: { rotulo: 'Encomendas', icone: ClipboardList, grupo: 'vendas', ordem: 20 },
  },
  {
    caminho: '/clientes',
    titulo: 'Clientes',
    elemento: lazy(() => import('./Clientes')),
    menu: { rotulo: 'Clientes', icone: Users, grupo: 'vendas', ordem: 30 },
  },
];
