import React from 'react';
import { AlertTriangle, Package, Wheat } from 'lucide-react';
import { CartaoMarca } from '../../../componentes/marca';
import type { Insumo } from '../api';
import { rotuloAlergeno } from '../dominio';
import { custoPorUnidadeParaExibir, formatarEmbalagem } from '../formatacao';
import { milesimosDeNumero } from '../../../utils/entradaNumerica';
import { reaisDeCentavos } from '../../../utils/format';

// Despensa em cartões (celular primeiro). Cada cartão mostra o que a Camila precisa decidir
// rápido: quanto custa a embalagem, quanto sai por unidade e quanto ainda tem. Item com
// "Estoque Baixo" (atual <= mínimo) ganha borda e selo de alerta, sempre com TEXTO, nunca só cor.

interface PropsLista {
  itens: Insumo[];
  /** Owner e manager veem as ações; staff só lê. */
  podeEscrever: boolean;
  /** Ids com alteração em andamento (botões desabilitados). */
  pendentes: readonly number[];
  onEditar: (insumo: Insumo) => void;
  onAlternarAtivo: (insumo: Insumo) => void;
}

/** Quantidade em unidade base para texto: '500 g', '1,5 kg', '12 un'. */
function textoEstoque(valorBase: number, insumo: Pick<Insumo, 'unidade_base'>): string {
  return formatarEmbalagem(milesimosDeNumero(valorBase), insumo.unidade_base);
}

const CLASSE_ACAO =
  'min-h-12 flex-1 rounded-pilula border-2 border-coral-claro bg-surface px-4 text-sm font-bold text-text-main disabled:opacity-60';

const ListaInsumos: React.FC<PropsLista> = ({ itens, podeEscrever, pendentes, onEditar, onAlternarAtivo }) => (
  <ul className="space-y-3">
    {itens.map((insumo) => {
      const ocupado = pendentes.includes(insumo.id);
      const Icone = insumo.tipo === 'embalagem' ? Package : Wheat;
      const minimo = milesimosDeNumero(insumo.estoque_minimo_base);
      return (
        <li key={insumo.id}>
          <CartaoMarca
            como="article"
            compacto
            aria-label={insumo.nome}
            className={`space-y-3 ${insumo.estoque_baixo ? 'border-2 border-danger' : ''} ${insumo.ativo ? '' : 'opacity-70'}`}
          >
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-coral-claro text-vinho">
                <Icone size={20} aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="break-words text-base font-extrabold text-text-main">{insumo.nome}</h3>
                <p className="text-xs font-bold text-text-muted">
                  {insumo.tipo === 'embalagem' ? 'Embalagem' : 'Ingrediente'}
                  {insumo.ativo ? '' : ' · Desativado'}
                </p>
              </div>
              <p className="shrink-0 text-right text-base font-extrabold text-titulo">
                {reaisDeCentavos(insumo.preco_embalagem_centavos)}
                <span className="block text-xs font-semibold text-text-muted">
                  {formatarEmbalagem(milesimosDeNumero(insumo.tamanho_embalagem_base), insumo.unidade_base)}
                </span>
              </p>
            </div>

            <dl className="grid grid-cols-2 gap-2 text-sm">
              <div className="rounded-card bg-creme-claro px-3 py-2 text-vinho-escuro">
                <dt className="text-xs font-bold">{insumo.tipo === 'embalagem' ? 'Custo por unidade' : 'Custo por unidade base'}</dt>
                <dd className="font-extrabold">
                  {custoPorUnidadeParaExibir(insumo.custo_por_unidade_base, insumo.unidade_base)}
                </dd>
              </div>
              <div className="rounded-card bg-creme-claro px-3 py-2 text-vinho-escuro">
                <dt className="text-xs font-bold">Em estoque</dt>
                <dd className="font-extrabold">
                  {textoEstoque(insumo.saldo_base, insumo)}
                  {minimo > 0n && (
                    <span className="block text-xs font-semibold">mín. {textoEstoque(insumo.estoque_minimo_base, insumo)}</span>
                  )}
                </dd>
              </div>
            </dl>

            {insumo.estoque_baixo && (
              <p
                role="status"
                className="inline-flex items-center gap-2 rounded-pilula bg-danger px-3 py-1.5 text-sm font-extrabold text-danger-contrast"
              >
                <AlertTriangle size={16} aria-hidden="true" />
                <span>⚠️ Estoque Baixo</span>
              </p>
            )}

            {insumo.alergenos.length > 0 && (
              <ul aria-label="Alérgenos" className="flex flex-wrap gap-1.5">
                {insumo.alergenos.map((chave) => (
                  <li key={chave} className="rounded-full border border-border-subtle bg-background px-2.5 py-1 text-xs font-bold text-text-main">
                    {rotuloAlergeno(chave)}
                  </li>
                ))}
              </ul>
            )}

            {podeEscrever && (
              <div className="flex gap-2">
                <button type="button" disabled={ocupado} onClick={() => onEditar(insumo)} className={CLASSE_ACAO} aria-label={`Editar ${insumo.nome}`}>
                  Editar
                </button>
                <button type="button" disabled={ocupado} onClick={() => onAlternarAtivo(insumo)} className={CLASSE_ACAO} aria-label={`${insumo.ativo ? 'Desativar' : 'Reativar'} ${insumo.nome}`}>
                  {insumo.ativo ? 'Desativar' : 'Reativar'}
                </button>
              </div>
            )}
          </CartaoMarca>
        </li>
      );
    })}
  </ul>
);

export default ListaInsumos;
