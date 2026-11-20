import React, { Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContextValue';
import type { RotaModulo } from '../tipos';
import { AssinaturaProvider } from './AssinaturaProvider';
import ControleRota from './ControleRota';
import LayoutProtegido from './LayoutProtegido';
import TelaCarregando from './TelaCarregando';
import NaoEncontrada from './paginas/NaoEncontrada';
import { lerFromDoEstado } from './seguranca';

// Telas de entrada que um usuário já logado não deve ver (redireciona para onde ele
// estava, ou para '/').
const CAMINHOS_SO_SEM_LOGIN: readonly string[] = ['/entrar', '/cadastrar'];

const Elemento: React.FC<{ rota: RotaModulo }> = ({ rota }) => {
  const Tela = rota.elemento;
  return (
    <Suspense fallback={<TelaCarregando />}>
      <Tela />
    </Suspense>
  );
};

/** Entrada sem login: espera a sessão (sem piscar a tela) e tira quem já está logado. */
const RotaDeEntrada: React.FC<{ rota: RotaModulo }> = ({ rota }) => {
  const { user, carregandoSessao } = useAuth();
  const location = useLocation();

  if (carregandoSessao) return <TelaCarregando />;
  if (user) return <Navigate to={lerFromDoEstado(location.state) ?? '/'} replace />;
  return <Elemento rota={rota} />;
};

/**
 * Árvore de rotas do aplicativo. `publica` e `semCasca` ficam fora do layout; as demais
 * ficam dentro dele e exigem login. Rota sem caminho válido nem chega aqui (descoberta).
 */
export const RotasApp: React.FC<{ rotas: RotaModulo[] }> = ({ rotas }) => {
  const foraDaCasca = rotas.filter((rota) => rota.publica || rota.semCasca);
  const dentroDaCasca = rotas.filter((rota) => !(rota.publica || rota.semCasca));

  return (
    <AssinaturaProvider>
      <Routes>
        {foraDaCasca.map((rota) => (
          <Route
            key={rota.caminho}
            path={rota.caminho}
            element={
              CAMINHOS_SO_SEM_LOGIN.includes(rota.caminho) ? <RotaDeEntrada rota={rota} /> : <Elemento rota={rota} />
            }
          />
        ))}

        <Route element={<LayoutProtegido rotas={rotas} />}>
          {dentroDaCasca.map((rota) => (
            <Route
              key={rota.caminho}
              path={rota.caminho}
              element={
                <ControleRota rota={rota}>
                  <Elemento rota={rota} />
                </ControleRota>
              }
            />
          ))}
        </Route>

        <Route path="*" element={<NaoEncontrada />} />
      </Routes>
    </AssinaturaProvider>
  );
};

export default RotasApp;
