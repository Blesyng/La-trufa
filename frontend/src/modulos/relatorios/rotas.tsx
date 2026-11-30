import { lazy } from 'react';
import { BarChart3 } from 'lucide-react';
import type { RotaModulo } from '../tipos';

// Relatórios (v1.2): "a 99 compensa?". Só dona e gerente (mostra custo e lucro). Fica no "Mais".
export const rotas: RotaModulo[] = [
  {
    caminho: '/relatorios',
    elemento: lazy(() => import('./Relatorios')),
    titulo: 'Relatórios',
    papeis: ['owner', 'manager'],
    menu: { rotulo: 'Relatórios', icone: BarChart3, grupo: 'vendas', ordem: 40 },
  },
];
