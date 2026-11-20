import React, { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { Ellipsis, Lock } from 'lucide-react';
import Modal from '../../components/Modal';
import { nomeDoRecurso } from '../../components/recursosPlano';
import { useAssinatura } from './contextos';
import { agruparPorGrupo, type ItemNavegacao } from './menu';

// Até 5 itens na barra do celular; com mais que isso, 4 + "Mais".
export const LIMITE_BARRA_INFERIOR = 5;

const classeItem = (ativo: boolean) =>
  `flex items-center gap-3 min-h-11 px-3 rounded-button text-sm font-bold transition-colors ${
    ativo ? 'bg-primary text-primary-contrast' : 'text-text-main hover:bg-background'
  }`;

/** Marca de recurso de plano, com texto (não só cor, nem só ícone). */
const MarcaPlano: React.FC<{ recurso?: string }> = ({ recurso }) => {
  const assinatura = useAssinatura();
  if (!recurso || assinatura.status !== 'pronto' || assinatura.temRecurso(recurso)) return null;
  return (
    <span className="ml-auto inline-flex items-center gap-1 text-xs font-bold text-text-muted">
      <Lock size={14} aria-hidden="true" />
      <span>Plano</span>
      <span className="sr-only">(recurso do plano: {nomeDoRecurso(recurso)})</span>
    </span>
  );
};

interface ListaPorGrupoProps {
  itens: ItemNavegacao[];
  prefixo: string;
  aoEscolher?: () => void;
}

const ListaPorGrupo: React.FC<ListaPorGrupoProps> = ({ itens, prefixo, aoEscolher }) => (
  <>
    {agruparPorGrupo(itens).map((bloco) => {
      const idTitulo = `${prefixo}-${bloco.grupo}`;
      return (
        <section key={bloco.grupo} aria-labelledby={idTitulo} className="space-y-1">
          <p id={idTitulo} className="px-3 pt-4 pb-1 text-xs font-black uppercase tracking-wider text-text-muted">
            {bloco.rotulo}
          </p>
          <ul className="space-y-1">
            {bloco.itens.map((item) => {
              const Icone = item.icone;
              return (
                <li key={item.caminho}>
                  <NavLink
                    to={item.caminho}
                    end={item.caminho === '/'}
                    onClick={aoEscolher}
                    className={({ isActive }) => classeItem(isActive)}
                  >
                    <Icone size={20} aria-hidden="true" />
                    <span>{item.rotulo}</span>
                    <MarcaPlano recurso={item.recurso} />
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

/** Menu lateral agrupado (desktop, 768 px ou mais). */
export const MenuLateral: React.FC<{ itens: ItemNavegacao[] }> = ({ itens }) => (
  <nav aria-label="Menu principal" className="hidden md:flex md:flex-col fixed inset-y-0 left-0 w-64 overflow-y-auto border-r border-border-subtle bg-surface px-3 py-6">
    <p className="px-3 pb-2 text-lg font-black text-primary tracking-tight">La-Doces</p>
    <ListaPorGrupo itens={itens} prefixo="menu-lateral" />
  </nav>
);

/**
 * Barra inferior do celular: até 5 itens. Se houver mais, 4 itens + "Mais", que abre
 * o restante agrupado num diálogo.
 */
export const NavegacaoInferior: React.FC<{ itens: ItemNavegacao[] }> = ({ itens }) => {
  const [maisAberto, setMaisAberto] = useState(false);
  const cabe = itens.length <= LIMITE_BARRA_INFERIOR;
  const visiveis = cabe ? itens : itens.slice(0, LIMITE_BARRA_INFERIOR - 1);
  const restantes = cabe ? [] : itens.slice(LIMITE_BARRA_INFERIOR - 1);

  return (
    <nav
      aria-label="Navegação inferior"
      className="md:hidden fixed inset-x-0 bottom-0 z-40 border-t border-border-subtle bg-surface px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2"
    >
      <ul className="grid gap-1" style={{ gridTemplateColumns: `repeat(${visiveis.length + (cabe ? 0 : 1)}, minmax(0, 1fr))` }}>
        {visiveis.map((item) => {
          const Icone = item.icone;
          return (
            <li key={item.caminho}>
              <NavLink
                to={item.caminho}
                end={item.caminho === '/'}
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center gap-0.5 min-h-11 rounded-button px-1 text-[11px] font-bold ${
                    isActive ? 'bg-primary text-primary-contrast' : 'text-text-main'
                  }`
                }
              >
                <Icone size={20} aria-hidden="true" />
                <span className="truncate max-w-full">{item.rotulo}</span>
              </NavLink>
            </li>
          );
        })}
        {!cabe && (
          <li>
            <button
              type="button"
              aria-haspopup="dialog"
              aria-expanded={maisAberto}
              onClick={() => setMaisAberto(true)}
              className="flex w-full flex-col items-center justify-center gap-0.5 min-h-11 rounded-button px-1 text-[11px] font-bold text-text-main"
            >
              <Ellipsis size={20} aria-hidden="true" />
              <span>Mais</span>
            </button>
          </li>
        )}
      </ul>

      <Modal open={maisAberto} onClose={() => setMaisAberto(false)} label="Mais opções">
        <div className="p-5 space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-black text-text-main">Mais opções</h2>
            <button type="button" onClick={() => setMaisAberto(false)} className="min-h-11 px-4 rounded-button border border-border-subtle text-text-main font-bold">
              Fechar
            </button>
          </div>
          <ListaPorGrupo itens={restantes} prefixo="menu-mais" aoEscolher={() => setMaisAberto(false)} />
        </div>
      </Modal>
    </nav>
  );
};
