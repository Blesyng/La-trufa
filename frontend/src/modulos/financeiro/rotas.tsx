import { lazy } from 'react';
import { Wallet } from 'lucide-react';
import type { RotaModulo } from '../tipos';

// Financeiro (v1.2): faturamento, custos, lucro por mês e gastos extras. Só dona e gerente.
export const rotas: RotaModulo[] = [
  {
    caminho: '/financeiro',
    elemento: lazy(() => import('./Financeiro')),
    titulo: 'Financeiro',
    papeis: ['owner', 'manager'],
    menu: { rotulo: 'Financeiro', icone: Wallet, grupo: 'vendas', ordem: 50 },
  },
];
