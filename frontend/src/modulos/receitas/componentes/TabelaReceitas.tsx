import React from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Copy, Pencil, Trash2 } from 'lucide-react';
import type { ReceitaResumo } from '../api';
import { MSG_CUSTO_MUDOU } from '../mensagens';
import { custoParaExibir, rendimentoParaExibir } from '../formatacao';

// Lista de receitas: tabela no desktop, cartões no celular. Os dois mostram as mesmas
// informações. O alerta de preço mudou tem ícone e texto (não depende só de cor).

interface PropsTabela {
  itens: ReceitaResumo[];
  desktop: boolean;
  /** Owner e manager veem as ações de escrita; staff só consulta. */
  podeEscrever: boolean;
  /** Ids com ação em andamento (botões desabilitados). */
  pendentes: readonly number[];
  onDuplicar: (receita: ReceitaResumo) => void;
  onDesativar: (receita: ReceitaResumo) => void;
}

const CLASSE_ACAO =
  'min-h-11 min-w-11 px-3 inline-flex items-center justify-center gap-2 rounded-button border border-border-subtle text-text-main font-bold disabled:opacity-60';

const AcoesReceita: React.FC<{
  receita: ReceitaResumo;
  podeEscrever: boolean;
  ocupada: boolean;
  onDuplicar: () => void;
  onDesativar: () => void;
}> = ({ receita, podeEscrever, ocupada, onDuplicar, onDesativar }) => {
  if (!podeEscrever) {
    return (
      <Link to={`/receitas/${receita.id}`} aria-label={`Ver ${receita.nome}`} className={CLASSE_ACAO}>
        Ver
      </Link>
    );
  }
  return (
    <div className="flex flex-wrap gap-2 justify-end">
      <Link to={`/receitas/${receita.id}`} aria-label={`Editar ${receita.nome}`} className={CLASSE_ACAO}>
        <Pencil size={16} aria-hidden="true" />
        Editar
      </Link>
      {receita.ativo && (
        <>
          <button
            type="button"
            onClick={onDuplicar}
            disabled={ocupada}
            aria-label={`Duplicar ${receita.nome}`}
            className={CLASSE_ACAO}
          >
            <Copy size={16} aria-hidden="true" />
            Duplicar
          </button>
          <button
            type="button"
            onClick={onDesativar}
            disabled={ocupada}
            aria-label={`Desativar ${receita.nome}`}
            className={CLASSE_ACAO}
          >
            <Trash2 size={16} aria-hidden="true" />
            Desativar
          </button>
        </>
      )}
    </div>
  );
};

const TabelaReceitas: React.FC<PropsTabela> = ({ itens, desktop, podeEscrever, pendentes, onDuplicar, onDesativar }) => {
  if (desktop) {
    return (
      <div className="bg-surface rounded-card border border-border-subtle overflow-x-auto">
        <table className="w-full text-sm text-text-main">
          <caption className="sr-only">Receitas cadastradas</caption>
          <thead>
            <tr className="text-left border-b border-border-subtle">
              <th scope="col" className="p-4 font-black">Nome</th>
              <th scope="col" className="p-4 font-black text-right">Rendimento</th>
              <th scope="col" className="p-4 font-black text-right">Custo por unidade</th>
              <th scope="col" className="p-4 font-black">Situação</th>
              <th scope="col" className="p-4 font-black text-right">Ações</th>
            </tr>
          </thead>
          <tbody>
            {itens.map((receita) => (
              <tr key={receita.id} className="border-b border-border-subtle align-top">
                <td className="p-4 space-y-1">
                  <span className="font-bold">{receita.nome}</span>
                  {receita.custo_mudou && (
                    <span className="flex items-start gap-2 text-sm font-bold text-text-main">
                      <AlertTriangle size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
                      {MSG_CUSTO_MUDOU}
                    </span>
                  )}
                </td>
                <td className="p-4 text-right whitespace-nowrap">{rendimentoParaExibir(receita.rendimento_unidades)}</td>
                <td className="p-4 text-right whitespace-nowrap">{custoParaExibir(receita.custo_unitario_ultimo_centavos)}</td>
                <td className="p-4">{receita.ativo ? 'Ativa' : 'Desativada'}</td>
                <td className="p-4">
                  <AcoesReceita
                    receita={receita}
                    podeEscrever={podeEscrever}
                    ocupada={pendentes.includes(receita.id)}
                    onDuplicar={() => onDuplicar(receita)}
                    onDesativar={() => onDesativar(receita)}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <ul className="space-y-3">
      {itens.map((receita) => (
        <li key={receita.id} className="bg-surface rounded-card border border-border-subtle p-5 space-y-3 min-w-0">
          <div className="space-y-1">
            <h2 className="text-lg font-black text-text-main break-words">{receita.nome}</h2>
            <p className="text-sm text-text-muted">
              {receita.ativo ? 'Ativa' : 'Desativada'} · {rendimentoParaExibir(receita.rendimento_unidades)}
            </p>
          </div>
          <p className="text-sm text-text-main">
            <span className="font-bold">Custo por unidade:</span> {custoParaExibir(receita.custo_unitario_ultimo_centavos)}
          </p>
          {receita.custo_mudou && (
            <p className="flex items-start gap-2 text-sm font-bold text-text-main">
              <AlertTriangle size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
              {MSG_CUSTO_MUDOU}
            </p>
          )}
          <AcoesReceita
            receita={receita}
            podeEscrever={podeEscrever}
            ocupada={pendentes.includes(receita.id)}
            onDuplicar={() => onDuplicar(receita)}
            onDesativar={() => onDesativar(receita)}
          />
        </li>
      ))}
    </ul>
  );
};

export default TabelaReceitas;
