import React from 'react';
import { NavLink } from 'react-router-dom';
import { Ellipsis, LogOut, Moon, Sun } from 'lucide-react';
import Modal from '../../components/Modal';
import { LogoMarca, TituloMarca } from '../../componentes/marca';
import type { useTheme } from '../../hooks/useTheme';
import { agruparPorGrupo, dividirBarraInferior, type ItemNavegacao } from './menu';

interface ListaPorGrupoProps {
  itens: ItemNavegacao[];
  prefixo: string;
  /** escuro = sobre o vinho (barra lateral); claro = sobre o fundo creme (folha "Mais"). */
  tom: 'escuro' | 'claro';
  aoEscolher?: () => void;
}

const classeItem = (ativo: boolean, tom: 'escuro' | 'claro') => {
  const base = 'flex items-center gap-3 min-h-12 px-4 rounded-pilula text-sm font-bold transition-colors';
  if (tom === 'escuro') return `${base} ${ativo ? 'bg-creme text-vinho' : 'text-creme hover:bg-vinho-escuro'}`;
  return `${base} ${ativo ? 'bg-vinho text-white' : 'bg-creme-claro border border-coral-claro text-tinta hover:bg-creme'}`;
};

const ListaPorGrupo: React.FC<ListaPorGrupoProps> = ({ itens, prefixo, tom, aoEscolher }) => (
  <>
    {agruparPorGrupo(itens).map((bloco) => {
      const idTitulo = `${prefixo}-${bloco.grupo}`;
      return (
        <section key={bloco.grupo} aria-labelledby={idTitulo} className="space-y-1">
          <p id={idTitulo} className={`px-4 pt-4 pb-1 text-xs font-black uppercase tracking-wider ${tom === 'escuro' ? 'text-coral-claro' : 'text-text-muted'}`}>
            {bloco.rotulo}
          </p>
          <ul className="space-y-1.5">
            {bloco.itens.map((item) => {
              const Icone = item.icone;
              return (
                <li key={item.caminho}>
                  <NavLink
                    to={item.caminho}
                    end={item.caminho === '/'}
                    onClick={aoEscolher}
                    className={({ isActive }) => classeItem(isActive, tom)}
                  >
                    <Icone size={20} aria-hidden="true" />
                    <span>{item.rotulo}</span>
                  </NavLink>
                </li>
              );
            })}
          </ul>
        </section>
      );
    })}
  </>
);

/** Barra lateral vinho com a logo negativa (desktop, 1024 px ou mais). */
export const MenuLateral: React.FC<{ itens: ItemNavegacao[] }> = ({ itens }) => (
  <nav
    aria-label="Menu principal"
    className="hidden lg:flex lg:flex-col fixed inset-y-0 left-0 w-64 overflow-y-auto bg-vinho px-3 py-6 border-r-4 border-dourado"
  >
    <div className="flex justify-center pb-2">
      <LogoMarca variante="negativa" largura={150} />
    </div>
    <ListaPorGrupo itens={itens} prefixo="menu-lateral" tom="escuro" />
  </nav>
);

interface BarraInferiorProps {
  itens: ItemNavegacao[];
  aoAbrirMais: () => void;
  maisAberto: boolean;
}

/**
 * Barra inferior fixa do celular (e tablet): Início · Financeiro · Fidelidade · Receitas · Mais.
 * Slot sem rota registrada fica oculto. Vinho, com o item ativo numa pílula creme.
 */
export const BarraInferior: React.FC<BarraInferiorProps> = ({ itens, aoAbrirMais, maisAberto }) => {
  const { barra } = dividirBarraInferior(itens);

  return (
    <nav
      aria-label="Navegação inferior"
      className="lg:hidden fixed inset-x-0 bottom-0 z-40 rounded-t-[1.75rem] border-t-4 border-dourado bg-vinho px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 shadow-[0_-6px_18px_-8px_rgb(0_0_0/0.4)]"
    >
      <ul className="grid gap-1" style={{ gridTemplateColumns: `repeat(${barra.length + 1}, minmax(0, 1fr))` }}>
        {barra.map((slot) => {
          const Icone = slot.icone;
          return (
            <li key={slot.caminho}>
              <NavLink
                to={slot.caminho}
                end={slot.caminho === '/'}
                className={({ isActive }) =>
                  `flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-pilula px-1 text-[11px] font-bold ${
                    isActive ? 'bg-creme text-vinho' : 'text-creme'
                  }`
                }
              >
                <Icone size={22} aria-hidden="true" />
                <span className="max-w-full truncate">{slot.rotulo}</span>
              </NavLink>
            </li>
          );
        })}
        <li>
          <button
            type="button"
            aria-haspopup="dialog"
            aria-expanded={maisAberto}
            onClick={aoAbrirMais}
            className={`flex min-h-14 w-full flex-col items-center justify-center gap-0.5 rounded-pilula px-1 text-[11px] font-bold ${
              maisAberto ? 'bg-creme text-vinho' : 'text-creme'
            }`}
          >
            <Ellipsis size={22} aria-hidden="true" />
            <span>Mais</span>
          </button>
        </li>
      </ul>
    </nav>
  );
};

interface FolhaMaisProps {
  aberto: boolean;
  aoFechar: () => void;
  itens: ItemNavegacao[];
  tema: ReturnType<typeof useTheme>;
  aoSair: () => void;
}

/** Folha (bottom sheet) "Mais": os demais itens do menu, tema e sair. */
export const FolhaMais: React.FC<FolhaMaisProps> = ({ aberto, aoFechar, itens, tema, aoSair }) => {
  const { mais } = dividirBarraInferior(itens);
  const escuro = tema.theme !== 'light';
  return (
    <Modal open={aberto} onClose={aoFechar} label="Mais opções" posicao="baixo" className="bg-background">
      <div className="space-y-2 p-5 pb-8">
        <div className="mx-auto h-1.5 w-12 rounded-full bg-coral-claro" aria-hidden="true" />
        <div className="flex items-center justify-between">
          <TituloMarca como="h2" tamanho="md">Mais opções</TituloMarca>
          <button type="button" onClick={aoFechar} className="min-h-12 rounded-pilula border-2 border-coral-claro px-5 font-bold text-text-main">
            Fechar
          </button>
        </div>
        <ListaPorGrupo itens={mais} prefixo="menu-mais" tom="claro" aoEscolher={aoFechar} />
        <div className="grid grid-cols-2 gap-2 pt-4">
          <button
            type="button"
            onClick={() => tema.setTheme(escuro ? 'light' : 'dark')}
            className="flex min-h-12 items-center justify-center gap-2 rounded-pilula border-2 border-coral-claro bg-surface font-bold text-text-main"
          >
            {escuro ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
            {escuro ? 'Tema claro' : 'Tema escuro'}
          </button>
          <button
            type="button"
            onClick={aoSair}
            className="flex min-h-12 items-center justify-center gap-2 rounded-pilula bg-vinho font-bold text-white"
          >
            <LogOut size={18} aria-hidden="true" />
            Sair
          </button>
        </div>
      </div>
    </Modal>
  );
};
