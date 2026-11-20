import { lazy } from 'react';
import type { RotaModulo } from '../tipos';

// Telas de entrada. Os caminhos são EXATAMENTE os que os links dos e-mails do
// backend usam (APP_URL + /confirmar-email?token=..., /esqueci-senha, /redefinir-senha).
// Não mude sem mudar o backend (servicos/email/templates.js).
// Todas são públicas e sem a casca do aplicativo (sem menu nem layout interno).
export const rotas: RotaModulo[] = [
  {
    caminho: '/entrar',
    elemento: lazy(() => import('./paginas/Login')),
    publica: true,
    semCasca: true,
  },
  {
    caminho: '/cadastrar',
    elemento: lazy(() => import('./paginas/Cadastro')),
    publica: true,
    semCasca: true,
  },
  {
    caminho: '/confirmar-email',
    elemento: lazy(() => import('./paginas/ConfirmarEmail')),
    publica: true,
    semCasca: true,
  },
  {
    caminho: '/esqueci-senha',
    elemento: lazy(() => import('./paginas/EsqueciSenha')),
    publica: true,
    semCasca: true,
  },
  {
    caminho: '/redefinir-senha',
    elemento: lazy(() => import('./paginas/RedefinirSenha')),
    publica: true,
    semCasca: true,
  },
];
