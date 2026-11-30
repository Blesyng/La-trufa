import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { CircleUserRound, Menu, Moon, Sun } from 'lucide-react';
import { CaldaChocolate, LogoMarca } from '../../componentes/marca';
import { useAuth } from '../../context/AuthContextValue';
import { useTheme } from '../../hooks/useTheme';
import PlanUpgradeModal from '../../components/PlanUpgradeModal';
import { CascaContext, useAssinatura, type ValorCasca } from './contextos';
import { caminhoInternoSeguro } from './seguranca';
import { itensDeMenu } from './menu';
import { papelDoPerfil, nomeDaLoja, primeiroNome } from './perfil';
import { BarraInferior, FolhaMais, MenuLateral } from './Navegacao';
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
  const [maisAberto, setMaisAberto] = useState(false);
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
    setMaisAberto(false);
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

        <div className="lg:pl-64 min-h-screen flex flex-col pb-28 lg:pb-10">
          <header className="relative">
            <CaldaChocolate altura={52} className="pointer-events-none absolute inset-x-0 top-0" />
            <div className="relative grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 pt-11 pb-2">
              <div className="flex items-center justify-start">
                <button
                  type="button"
                  onClick={() => setMaisAberto(true)}
                  aria-label="Abrir menu"
                  aria-haspopup="dialog"
                  className="lg:hidden flex min-h-12 min-w-12 items-center justify-center rounded-pilula text-titulo"
                >
                  <Menu size={28} aria-hidden="true" />
                </button>
                <div className="hidden lg:block min-w-0 pt-2">
                  <p className="text-xs text-text-muted">Loja</p>
                  <p className="font-black truncate">{nomeLoja ?? 'Sua loja'}</p>
                </div>
              </div>

              <Link to="/" aria-label="La Truffa Doces, ir para o início" className="lg:invisible flex justify-center">
                <LogoMarca variante="positiva" largura={120} />
              </Link>

              <div className="flex items-center justify-end gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => tema.setTheme(escuro ? 'light' : 'dark')}
                  aria-label={escuro ? 'Usar tema claro' : 'Usar tema escuro'}
                  className="min-h-12 min-w-12 flex items-center justify-center rounded-pilula text-titulo"
                >
                  {escuro ? <Sun size={22} aria-hidden="true" /> : <Moon size={22} aria-hidden="true" />}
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
                    className="min-h-12 min-w-12 flex items-center justify-center gap-2 rounded-pilula text-titulo font-bold"
                  >
                    <CircleUserRound size={26} aria-hidden="true" />
                    <span className="hidden lg:inline max-w-[7rem] truncate">{primeiroNome(perfil)}</span>
                    <span className="sr-only">menu do usuário</span>
                  </button>
                  {menuUsuarioAberto && (
                    <div id="menu-usuario" className="absolute right-0 z-50 mt-2 w-56 rounded-card border border-border-subtle bg-surface p-2 shadow-marca space-y-1">
                      <Link
                        to="/conta"
                        onClick={() => setMenuUsuarioAberto(false)}
                        className="flex items-center min-h-12 px-4 rounded-pilula text-text-main font-bold hover:bg-background"
                      >
                        Minha conta
                      </Link>
                      <button
                        type="button"
                        onClick={sair}
                        className="flex w-full items-center min-h-12 px-4 rounded-pilula text-left text-text-main font-bold hover:bg-background"
                      >
                        Sair
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </header>

          <main
            id="conteudo"
            tabIndex={-1}
            aria-label="Conteúdo principal"
            className="flex-1 w-full max-w-5xl mx-auto px-4 py-4 md:px-8 outline-none"
          >
            <React.Suspense fallback={<TelaCarregando />}>
              <Outlet />
            </React.Suspense>
          </main>
        </div>

        <BarraInferior itens={itens} aoAbrirMais={() => setMaisAberto(true)} maisAberto={maisAberto} />
        <FolhaMais aberto={maisAberto} aoFechar={() => setMaisAberto(false)} itens={itens} tema={tema} aoSair={sair} />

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
