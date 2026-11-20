import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { CircleUserRound, Moon, Sun } from 'lucide-react';
import { useAuth } from '../../context/AuthContextValue';
import { useTheme } from '../../hooks/useTheme';
import PlanUpgradeModal from '../../components/PlanUpgradeModal';
import { CascaContext, useAssinatura, type ValorCasca } from './contextos';
import { caminhoInternoSeguro } from './seguranca';
import { itensDeMenu } from './menu';
import { papelDoPerfil, nomeDaLoja, primeiroNome } from './perfil';
import { MenuLateral, NavegacaoInferior } from './Navegacao';
import FaixaPlano from './FaixaPlano';
import TelaCarregando from './TelaCarregando';
import { instalarGanchoPlano } from './gatilhoPlano';
import { registrarAceitesPendentes } from './consentimentos';
import { usePlanosCatalogo } from './planosCatalogo';
import { encerrarSessao } from './sessao';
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
  const navigate = useNavigate();
  const tema = useTheme();
  const assinatura = useAssinatura();
  const papel = papelDoPerfil(perfil);
  const nomeLoja = nomeDaLoja(perfil);
  const idUsuario = String(perfil.id ?? perfil.email ?? 'sessao');

  const [recursoModal, setRecursoModal] = useState<{ recurso: string | null } | null>(null);
  const [menuUsuarioAberto, setMenuUsuarioAberto] = useState(false);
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

  const sair = async () => {
    setMenuUsuarioAberto(false);
    await encerrarSessao();
    navigate('/entrar', { replace: true });
  };

  const escuro = tema.theme !== 'light';

  return (
    <CascaContext.Provider value={valor}>
      <div className="min-h-screen bg-background text-text-main">
        <a
          href="#conteudo"
          onClick={focarConteudo}
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[500] focus:px-4 focus:py-3 focus:rounded-button focus:bg-primary focus:text-primary-contrast focus:font-bold"
        >
          Ir para o conteúdo
        </a>

        <MenuLateral itens={itens} />

        <div className="md:pl-64 min-h-screen flex flex-col pb-24 md:pb-10">
          <header className="sticky top-0 z-30 flex items-center justify-between gap-3 px-4 py-3 bg-surface border-b border-border-subtle">
            <div className="min-w-0">
              <p className="text-xs text-text-muted">Loja</p>
              <p className="font-black truncate">{nomeLoja ?? 'Sua loja'}</p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => tema.setTheme(escuro ? 'light' : 'dark')}
                aria-label={escuro ? 'Usar tema claro' : 'Usar tema escuro'}
                className="min-h-11 min-w-11 flex items-center justify-center rounded-button border border-border-subtle text-text-main"
              >
                {escuro ? <Sun size={20} aria-hidden="true" /> : <Moon size={20} aria-hidden="true" />}
              </button>

              <div className="relative"
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setMenuUsuarioAberto(false);
                }}
              >
                <button
                  type="button"
                  aria-expanded={menuUsuarioAberto}
                  aria-controls="menu-usuario"
                  onClick={() => setMenuUsuarioAberto((aberto) => !aberto)}
                  className="min-h-11 flex items-center gap-2 px-3 rounded-button border border-border-subtle text-text-main font-bold"
                >
                  <CircleUserRound size={20} aria-hidden="true" />
                  <span className="max-w-[7rem] truncate">{primeiroNome(perfil)}</span>
                  <span className="sr-only">menu do usuário</span>
                </button>
                {menuUsuarioAberto && (
                  <div id="menu-usuario" className="absolute right-0 mt-2 w-56 rounded-card border border-border-subtle bg-surface p-2 shadow-lg space-y-1">
                    <Link
                      to="/conta"
                      onClick={() => setMenuUsuarioAberto(false)}
                      className="flex items-center min-h-11 px-3 rounded-button text-text-main font-bold hover:bg-background"
                    >
                      Minha conta
                    </Link>
                    <button
                      type="button"
                      onClick={sair}
                      className="flex w-full items-center min-h-11 px-3 rounded-button text-left text-text-main font-bold hover:bg-background"
                    >
                      Sair
                    </button>
                  </div>
                )}
              </div>
            </div>
          </header>

          <FaixaPlano />

          <main
            id="conteudo"
            tabIndex={-1}
            aria-label="Conteúdo principal"
            className="flex-1 w-full max-w-5xl mx-auto px-4 py-6 md:px-8 outline-none"
          >
            <React.Suspense fallback={<TelaCarregando />}>
              <Outlet />
            </React.Suspense>
          </main>
        </div>

        <NavegacaoInferior itens={itens} />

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
