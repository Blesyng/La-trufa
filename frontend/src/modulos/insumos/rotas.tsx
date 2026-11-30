import { lazy } from 'react';
import { Wheat } from 'lucide-react';
import type { RotaModulo } from '../tipos';

// Insumos (ingredientes). Uma só tela: criar e editar abrem em janela (Modal) sobre a lista,
// então não há rota de detalhe e o menu tem um único item. Sem `papeis`: staff também lê.
// O título da aba sai do rótulo do menu ("Insumos · La Truffa Doces").
export const rotas: RotaModulo[] = [
  {
    caminho: '/insumos',
    elemento: lazy(() => import('./paginas/Insumos')),
    menu: { rotulo: 'Insumos', icone: Wheat, grupo: 'producao', ordem: 1 },
  },
];
