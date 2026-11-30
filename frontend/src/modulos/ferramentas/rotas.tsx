import { lazy } from 'react';
import { Wrench } from 'lucide-react';
import type { RotaModulo } from '../tipos';

// Ferramentas (v1.2): instalar o app, conversor, backup, tema e sair. Fica no "Mais".
export const rotas: RotaModulo[] = [
  {
    caminho: '/ferramentas',
    elemento: lazy(() => import('./Ferramentas')),
    titulo: 'Ferramentas',
    menu: { rotulo: 'Ferramentas', icone: Wrench, grupo: 'conta', ordem: 5 },
  },
];
