import { lazy } from 'react';
import { Award } from 'lucide-react';
import type { RotaModulo } from '../tipos';

export const rotas: RotaModulo[] = [
  {
    caminho: '/fidelidade',
    titulo: 'Clube La Truffa · Cartão Fidelidade',
    elemento: lazy(() => import('./paginas/FidelidadePublica')),
    publica: true,
    semCasca: true,
  },
  {
    caminho: '/lote/:token',
    titulo: 'Sobre este produto',
    elemento: lazy(() => import('./paginas/LotePublico')),
    publica: true,
    semCasca: true,
  },
  {
    caminho: '/fidelidade-painel',
    titulo: 'Fidelidade & Etiquetas',
    elemento: lazy(() => import('./paginas/FidelidadePainel')),
    menu: { rotulo: 'Fidelidade', icone: Award, grupo: 'vendas', ordem: 10 },
  },
];
