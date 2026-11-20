import { lazy } from 'react';
import { House, UserRound, Users } from 'lucide-react';
import type { RotaModulo } from '../tipos';

// Rotas da própria casca. Entram na descoberta como qualquer módulo (pasta casca/ com rotas.tsx).
// As telas são preguiçosas (lazy inline), para o arquivo exportar só `rotas`.
export const rotas: RotaModulo[] = [
  {
    caminho: '/',
    elemento: lazy(() => import('./paginas/Inicio')),
    menu: { rotulo: 'Início', icone: House, grupo: 'principal', ordem: 0 },
  },
  {
    caminho: '/equipe',
    elemento: lazy(() => import('./paginas/Equipe')),
    papeis: ['owner', 'manager'],
    menu: { rotulo: 'Equipe', icone: Users, grupo: 'conta', ordem: 1 },
  },
  {
    caminho: '/conta',
    elemento: lazy(() => import('./paginas/MinhaConta')),
    menu: { rotulo: 'Minha conta', icone: UserRound, grupo: 'conta', ordem: 2 },
  },
];
