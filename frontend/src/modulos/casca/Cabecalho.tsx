import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, CircleUserRound } from 'lucide-react';
import { CaldaChocolate, LogoMarca } from '../../componentes/marca';
import type { ItemNavegacao } from './menu';

/** Item de menu que "contém" o caminho atual: o exato ou o de prefixo mais longo. */
function itemDoCaminho(itens: ItemNavegacao[], caminho: string): { item: ItemNavegacao | null; exato: boolean } {
  let melhor: ItemNavegacao | null = null;
  for (const item of itens) {
    if (item.caminho === '/') continue;
    if (caminho === item.caminho) return { item, exato: true };
    if (caminho.startsWith(`${item.caminho}/`) && (!melhor || item.caminho.length > melhor.caminho.length)) melhor = item;
  }
  return { item: melhor, exato: false };
}

const BotaoConta: React.FC<{ className?: string }> = ({ className = '' }) => (
  <Link
    to="/conta"
    aria-label="Minha conta"
    className={`flex min-h-12 min-w-12 items-center justify-center rounded-pilula ${className}`}
  >
    <CircleUserRound size={26} aria-hidden="true" />
  </Link>
);

interface CabecalhoProps {
  itens: ItemNavegacao[];
  nomeLoja: string | null;
}

/**
 * Cabeçalho da casca. No Início ("/") do celular: calda de chocolate + logo grande.
 * Nas demais telas: faixa compacta com a marca (o título fica na própria página) e "Voltar" nas subpáginas.
 */
export const Cabecalho: React.FC<CabecalhoProps> = ({ itens, nomeLoja }) => {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const inicio = pathname === '/';
  const { item, exato } = itemDoCaminho(itens, pathname);
  const subpagina = !inicio && !exato;
  const destinoVoltar = item?.caminho ?? '/';

  return (
    <>
      {inicio && (
        <header className="relative lg:hidden">
          <CaldaChocolate altura={52} className="pointer-events-none absolute inset-x-0 top-0" />
          <div className="relative grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 pt-11 pb-2">
            <span aria-hidden="true" />
            <Link to="/" aria-label="La Truffa Doces, ir para o início" className="flex justify-center">
              <LogoMarca variante="auto" largura={120} alvoIntro />
            </Link>
            <BotaoConta className="justify-self-end text-titulo" />
          </div>
        </header>
      )}
      <header
        className={`${inicio ? 'hidden lg:flex' : 'flex'} items-center gap-1 border-b-4 border-dourado bg-vinho px-2 py-1 text-creme`}
      >
        {subpagina ? (
          <button
            type="button"
            onClick={() => (window.history.length > 1 ? navigate(-1) : navigate(destinoVoltar))}
            aria-label="Voltar"
            className="flex min-h-12 min-w-12 items-center justify-center rounded-pilula"
          >
            <ArrowLeft size={24} aria-hidden="true" />
          </button>
        ) : null}
        {/* A página já mostra o próprio título (h1): a faixa leva só a marca, sem repetir o nome da tela. */}
        <Link to="/" className="min-w-0 flex-1 truncate px-2 font-marca text-xl" data-testid="titulo-cabecalho"
          aria-label={`${nomeLoja ?? 'La Truffa Doces'}: ir para o início`}>
          {nomeLoja ?? 'La Truffa Doces'}
        </Link>
        <BotaoConta />
      </header>
    </>
  );
};
