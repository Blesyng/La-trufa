import { lazy } from 'react';
import { ChefHat } from 'lucide-react';
import type { RotaModulo } from '../tipos';

// Receitas e fichas técnicas. A lista tem o item de menu (grupo Produção, ordem 2). Criar e
// editar ficam em telas próprias, sem menu: /receitas/nova e /receitas/:id. Staff acessa as três
// (lê); só owner e manager escrevem, e a própria tela esconde as ações de escrita.
// Os títulos das rotas são usados enquanto a tela não carregou o nome da receita.
export const rotas: RotaModulo[] = [
  {
    caminho: '/receitas',
    elemento: lazy(() => import('./paginas/ListaReceitas')),
    titulo: 'Receitas',
    menu: { rotulo: 'Receitas', icone: ChefHat, grupo: 'producao', ordem: 2 },
  },
  {
    caminho: '/receitas/nova',
    elemento: lazy(() => import('./paginas/EditorReceita')),
    titulo: 'Nova receita',
  },
  {
    caminho: '/receitas/:id',
    elemento: lazy(() => import('./paginas/EditorReceita')),
    titulo: 'Receita',
  },
];
