import React from 'react';
import type { Insumo } from '../api';
import { rotuloAlergeno } from '../dominio';
import { custoPorUnidadeParaExibir, formatarEmbalagem } from '../formatacao';
import { milesimosDeNumero } from '../../../utils/entradaNumerica';
import { reaisDeCentavos } from '../../../utils/format';

// Lista de insumos: tabela no desktop, cartões no celular. Os dois mostram as mesmas
// informações. Alérgenos sempre como TEXTO (chips com nome), nunca só por cor.

interface PropsLista {
  itens: Insumo[];
  desktop: boolean;
  /** Owner e manager veem as ações; staff só lê. */
  podeEscrever: boolean;
  /** Ids com alteração em andamento (botões desabilitados). */
  pendentes: readonly number[];
  onEditar: (insumo: Insumo) => void;
  onAlternarAtivo: (insumo: Insumo) => void;
}

interface DescricaoInsumo {
  embalagem: string;
  preco: string;
  custo: string;
  estoqueMinimo: string;
  status: string;
}

/** Textos prontos para exibir. Só formata o que a API devolveu; não recalcula custo. */
function descreverInsumo(insumo: Insumo): DescricaoInsumo {
  const minimo = milesimosDeNumero(insumo.estoque_minimo_base);
  return {
    embalagem: formatarEmbalagem(milesimosDeNumero(insumo.tamanho_embalagem_base), insumo.unidade_base),
    preco: reaisDeCentavos(insumo.preco_embalagem_centavos),
    custo: custoPorUnidadeParaExibir(insumo.custo_por_unidade_base, insumo.unidade_base),
    estoqueMinimo: minimo === 0n
      ? 'Não definido'
      : formatarEmbalagem(minimo, insumo.unidade_base),
    status: insumo.ativo ? 'Ativo' : 'Desativado',
  };
}

const ChipsAlergenos: React.FC<{ alergenos: string[] }> = ({ alergenos }) => {
  if (alergenos.length === 0) return <span className="text-sm text-text-muted">Nenhum</span>;
  return (
    <ul aria-label="Alérgenos" className="flex flex-wrap gap-1.5">
      {alergenos.map((chave) => (
        <li
          key={chave}
          className="px-2.5 py-1 rounded-full border border-border-subtle bg-background text-xs font-bold text-text-main"
        >
          {rotuloAlergeno(chave)}
        </li>
      ))}
    </ul>
  );
};

const BotoesAcao: React.FC<{
  insumo: Insumo;
  ocupado: boolean;
  onEditar: () => void;
  onAlternar: () => void;
  compacto?: boolean;
}> = ({ insumo, ocupado, onEditar, onAlternar, compacto = false }) => (
  <div className={compacto ? 'grid grid-cols-2 gap-2' : 'flex gap-2 justify-end'}>
    <button
      type="button"
      onClick={onEditar}
      disabled={ocupado}
      aria-label={`Editar ${insumo.nome}`}
      className="min-h-11 px-4 rounded-button border border-border-subtle text-text-main font-bold disabled:opacity-60"
    >
      Editar
    </button>
    <button
      type="button"
      onClick={onAlternar}
      disabled={ocupado}
      aria-label={`${insumo.ativo ? 'Desativar' : 'Reativar'} ${insumo.nome}`}
      className="min-h-11 px-4 rounded-button border border-border-subtle text-text-main font-bold disabled:opacity-60"
    >
      {insumo.ativo ? 'Desativar' : 'Reativar'}
    </button>
  </div>
);

const TabelaInsumos: React.FC<PropsLista> = ({ itens, podeEscrever, pendentes, onEditar, onAlternarAtivo }) => (
  <div className="overflow-x-auto bg-surface rounded-card border border-border-subtle">
    <table className="w-full text-sm">
      <caption className="sr-only">Insumos cadastrados</caption>
      <thead className="text-left text-text-muted">
        <tr>
          <th scope="col" className="p-3 font-bold">Nome</th>
          <th scope="col" className="p-3 font-bold">Embalagem</th>
          <th scope="col" className="p-3 font-bold text-right">Preço da embalagem</th>
          <th scope="col" className="p-3 font-bold text-right">Custo por unidade</th>
          <th scope="col" className="p-3 font-bold">Alérgenos</th>
          <th scope="col" className="p-3 font-bold text-right">Estoque mínimo</th>
          <th scope="col" className="p-3 font-bold">Status</th>
          {podeEscrever && <th scope="col" className="p-3 font-bold"><span className="sr-only">Ações</span></th>}
        </tr>
      </thead>
      <tbody>
        {itens.map((insumo) => {
          const d = descreverInsumo(insumo);
          return (
            <tr key={insumo.id} className="border-t border-border-subtle align-middle">
              <th scope="row" className="p-3 text-left font-black text-text-main">{insumo.nome}</th>
              <td className="p-3 text-text-main">{d.embalagem}</td>
              <td className="p-3 text-right text-text-main">{d.preco}</td>
              <td className="p-3 text-right text-text-main">{d.custo}</td>
              <td className="p-3"><ChipsAlergenos alergenos={insumo.alergenos} /></td>
              <td className="p-3 text-right text-text-main">{d.estoqueMinimo}</td>
              <td className="p-3 text-text-main">{d.status}</td>
              {podeEscrever && (
                <td className="p-3">
                  <BotoesAcao
                    insumo={insumo}
                    ocupado={pendentes.includes(insumo.id)}
                    onEditar={() => onEditar(insumo)}
                    onAlternar={() => onAlternarAtivo(insumo)}
                  />
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  </div>
);

const CartoesInsumos: React.FC<PropsLista> = ({ itens, podeEscrever, pendentes, onEditar, onAlternarAtivo }) => (
  <ul className="space-y-3">
    {itens.map((insumo) => {
      const d = descreverInsumo(insumo);
      return (
        <li
          key={insumo.id}
          className="bg-surface rounded-card border border-border-subtle p-4 space-y-3"
        >
          <div className="flex items-start justify-between gap-3">
            <h2 className="text-lg font-black text-text-main break-words min-w-0">{insumo.nome}</h2>
            <span className="shrink-0 text-xs font-bold text-text-muted">{d.status}</span>
          </div>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
            <dt className="text-text-muted">Embalagem</dt>
            <dd className="text-right text-text-main">{d.embalagem}</dd>
            <dt className="text-text-muted">Preço</dt>
            <dd className="text-right text-text-main">{d.preco}</dd>
            <dt className="text-text-muted">Custo por unidade</dt>
            <dd className="text-right text-text-main">{d.custo}</dd>
            <dt className="text-text-muted">Estoque mínimo</dt>
            <dd className="text-right text-text-main">{d.estoqueMinimo}</dd>
          </dl>
          <div className="space-y-1">
            <p className="text-sm text-text-muted">Alérgenos</p>
            <ChipsAlergenos alergenos={insumo.alergenos} />
          </div>
          {podeEscrever && (
            <BotoesAcao
              insumo={insumo}
              ocupado={pendentes.includes(insumo.id)}
              onEditar={() => onEditar(insumo)}
              onAlternar={() => onAlternarAtivo(insumo)}
              compacto
            />
          )}
        </li>
      );
    })}
  </ul>
);

const ListaInsumos: React.FC<PropsLista> = (props) =>
  props.desktop ? <TabelaInsumos {...props} /> : <CartoesInsumos {...props} />;

export default ListaInsumos;
