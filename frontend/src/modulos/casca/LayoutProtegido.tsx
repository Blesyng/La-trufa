import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContextValue';
import { useTheme } from '../../hooks/useTheme';
import PlanUpgradeModal from '../../components/PlanUpgradeModal';
import { CascaContext, useAssinatura, type ValorCasca } from './contextos';
import { caminhoInternoSeguro } from './seguranca';
import { itensDeMenu } from './menu';
import { papelDoPerfil, nomeDaLoja } from './perfil';
import { Cabecalho } from './Cabecalho';
import { BarraInferior, FolhaMais, MenuLateral } from './Navegacao';
import { IntroLogo } from '../../componentes/marca';
import TelaCarregando from './TelaCarregando';
import { instalarGanchoPlano } from './gatilhoPlano';
import { registrarAceitesPendentes } from './consentimentos';
import { usePlanosCatalogo } from './planosCatalogo';
import { BotaoTrufinha, EVENTO_DADOS_ALTERADOS, PainelTrufinha, ProvedorTrufinha } from '../trufinha';
import type { RotaModulo } from '../tipos';

type PerfilAtual = NonNullable<ReturnType<typeof useAuth>['user']>;

/**
 * Layout das rotas protegidas. Enquanto a sessão é conferida, mostra o esqueleto (nunca
 * a tela de login). Sem usuário, manda para /entrar guardando o caminho de origem.
 */
export const LayoutProtegido: React.FC<{ rotas: RotaModulo[] }> = ({ rotas }) => {
  const { user, carregandoSessao } = useAuth();
  const location = useLocation();

  if (carregandoSessao) return <TelaCarregando />;

  if (!user) {
    const from = caminhoInternoSeguro(`${location.pathname}${location.search}${location.hash}`) ?? '/';
    return <Navigate to="/entrar" state={{ from }} replace />;
  }

  return <CascaProtegida rotas={rotas} perfil={user} />;
};

const focarConteudo = (evento: React.MouseEvent<HTMLAnchorElement>) => {
  evento.preventDefault();
  document.getElementById('conteudo')?.focus();
};

const CascaProtegida: React.FC<{ rotas: RotaModulo[]; perfil: PerfilAtual }> = ({ rotas, perfil }) => {
  const tema = useTheme();
  const assinatura = useAssinatura();
  const papel = papelDoPerfil(perfil);
  const nomeLoja = nomeDaLoja(perfil);
  const idUsuario = String(perfil.id ?? perfil.email ?? 'sessao');

  const [recursoModal, setRecursoModal] = useState<{ recurso: string | null } | null>(null);
  const [maisAberto, setMaisAberto] = useState(false);
  // A Trufinha mudou dados: remonta o conteúdo da rota atual para recarregar tudo.
  const [chaveConteudo, setChaveConteudo] = useState(0);
  useEffect(() => {
    const aoAlterar = () => setChaveConteudo((n) => n + 1);
    window.addEventListener(EVENTO_DADOS_ALTERADOS, aoAlterar);
    return () => window.removeEventListener(EVENTO_DADOS_ALTERADOS, aoAlterar);
  }, []);
  const comTrufinha = papel === 'owner' || papel === 'manager';
  const abrirPlanos = useCallback((recurso: string | null) => setRecursoModal({ recurso }), []);
  const catalogo = usePlanosCatalogo(recursoModal !== null);

  // Gancho do 402 (e do evento 403 de plano). Desfeito ao desmontar.
  useEffect(() => instalarGanchoPlano(abrirPlanos), [abrirPlanos]);

  // R-050: aceite dos documentos vigentes no primeiro acesso. Falhas são ignoradas.
  useEffect(() => {
    void registrarAceitesPendentes(idUsuario);
  }, [idUsuario]);

  const itens = useMemo(() => itensDeMenu(rotas, papel), [rotas, papel]);

  const valor: ValorCasca = useMemo(
    () => ({ rotas, papel, tema, abrirPlanos }),
    [rotas, papel, tema, abrirPlanos]
  );

  return (
    <CascaContext.Provider value={valor}>
      <div className="min-h-screen bg-background text-text-main">
        <IntroLogo />
        <a
          href="#conteudo"
          onClick={focarConteudo}
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[500] focus:px-4 focus:py-3 focus:rounded-button focus:bg-primary focus:text-primary-contrast focus:font-bold"
        >
          Ir para o conteúdo
        </a>

        <MenuLateral itens={itens} />

        <div className="lg:pl-64 min-h-screen flex flex-col pb-28 lg:pb-10">
          <Cabecalho itens={itens} nomeLoja={nomeLoja} />

          <main
            id="conteudo"
            tabIndex={-1}
            aria-label="Conteúdo principal"
            className="flex-1 w-full max-w-5xl mx-auto px-4 py-4 md:px-8 outline-none"
          >
            <React.Suspense fallback={<TelaCarregando />}>
              <React.Fragment key={chaveConteudo}>
                <Outlet />
              </React.Fragment>
            </React.Suspense>
          </main>
        </div>

        <BarraInferior itens={itens} aoAbrirMais={() => setMaisAberto(true)} maisAberto={maisAberto} />
        <FolhaMais aberto={maisAberto} aoFechar={() => setMaisAberto(false)} itens={itens} />
        {comTrufinha && (
          <ProvedorTrufinha>
            <BotaoTrufinha />
            <PainelTrufinha />
          </ProvedorTrufinha>
        )}

        <PlanUpgradeModal
          aberto={recursoModal !== null}
          onFechar={() => setRecursoModal(null)}
          planos={catalogo.planos}
          carregando={catalogo.status === 'carregando'}
          erro={catalogo.status === 'erro'}
          onTentarNovamente={catalogo.recarregar}
          planoAtualCodigo={assinatura.assinatura?.plano.codigo ?? null}
          recursoSolicitado={recursoModal?.recurso ?? null}
        />
      </div>
    </CascaContext.Provider>
  );
};

export default LayoutProtegido;
