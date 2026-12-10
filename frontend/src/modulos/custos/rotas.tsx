import { lazy } from 'react';
import { IceCreamCone, Percent } from 'lucide-react';
import type { RotaModulo } from '../tipos';

// Custos e preço (v1.2): "Custos e taxas" (valor da hora, taxas, 99Food) e Sabores (produtos com
// ficha de custo e preço por canal). Entram no menu "Mais"; a barra inferior tem só Receitas.
export const rotas: RotaModulo[] = [
  {
    caminho: '/sabores',
    elemento: lazy(() => import('./paginas/Sabores')),
    titulo: 'Cardápio e preços',
    menu: { rotulo: 'Cardápio e preços', icone: IceCreamCone, grupo: 'producao', ordem: 3 },
  },
  {
    caminho: '/sabores/novo',
    elemento: lazy(() => import('./paginas/FichaProduto')),
    titulo: 'Novo sabor',
  },
  {
    caminho: '/sabores/:id',
    elemento: lazy(() => import('./paginas/FichaProduto')),
    titulo: 'Sabor',
  },
  {
    caminho: '/custos',
    elemento: lazy(() => import('./paginas/CustosETaxas')),
    titulo: 'Custos e taxas',
    menu: { rotulo: 'Custos e taxas', icone: Percent, grupo: 'producao', ordem: 4 },
  },
];
