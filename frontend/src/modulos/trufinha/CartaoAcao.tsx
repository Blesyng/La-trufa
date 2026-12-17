import React, { useState } from 'react';
import { ArrowRight, Check, Undo2 } from 'lucide-react';
import type { Acao, DetalheAcao, ItemLote } from './api';
import { useTrufinha } from './contexto';

const ROTULO: Record<Acao['status'], string> = {
  proposta: 'Confirma?',
  executada: 'Feito',
  recusada: 'Recusada',
  desfeita: 'Desfeita',
  falhou: 'Não deu certo',
};

const LINHAS_A_MOSTRA = 8;

/** Liga cada linha ao item do lote pelo nome, na ordem (nomes podem se repetir e falhas não têm item). */
function comItens(detalhes: DetalheAcao[], itens: ItemLote[]): { detalhe: DetalheAcao; item?: ItemLote }[] {
  const livres = [...itens];
  return detalhes.map((detalhe) => {
    const i = livres.findIndex((x) => x.nome === detalhe.rotulo);
    return { detalhe, item: i >= 0 ? livres.splice(i, 1)[0] : undefined };
  });
}

/** Cartão de uma ação da Trufinha. Nada é alterado antes do toque em "Confirmar". */
export const CartaoAcao: React.FC<{ acao: Acao; compacto?: boolean }> = ({ acao, compacto = false }) => {
  const { confirmar, recusar, desfazer, errosAcao, ocupadas, forcaveis } = useTrufinha();
  const [todas, setTodas] = useState(false);
  const [aberto, setAberto] = useState(!compacto);
  const ocupada = ocupadas[acao.id] === true;
  const erro = errosAcao[acao.id] ?? (acao.status === 'falhou' ? acao.erro : null);

  const linhas = comItens(acao.detalhes, acao.itens ?? []);
  const visiveis = todas ? linhas : linhas.slice(0, LINHAS_A_MOSTRA);
  const voltaItem = acao.status === 'executada' && acao.pode_desfazer && (acao.itens?.length ?? 0) > 1;

  return (
    <section
      aria-label={`Ação: ${acao.resumo}`}
      className="rounded-card border-2 border-dourado bg-surface p-3 text-sm text-text-main shadow-marca"
    >
      <p className="text-xs font-extrabold uppercase tracking-wide text-titulo">
        {acao.status === 'executada' && <Check size={14} aria-hidden="true" className="mr-1 inline text-dourado" />}
        {ROTULO[acao.status]}
      </p>
      <p className="mt-1 font-bold">{acao.resumo}</p>

      {compacto && linhas.length > 0 && (
        <button type="button" aria-expanded={aberto} onClick={() => setAberto((v) => !v)} className="min-h-12 text-xs font-extrabold text-titulo underline">
          {aberto ? 'Esconder' : 'Ver o que mudou'}
        </button>
      )}

      {aberto && linhas.length > 0 && (
        <table className="mt-2 w-full text-left text-xs">
          <thead>
            <tr className="text-text-muted">
              <th scope="col" className="py-1 pr-2 font-bold">Campo</th>
              <th scope="col" className="py-1 font-bold">Antes <ArrowRight size={12} aria-hidden="true" className="inline" /> Depois</th>
            </tr>
          </thead>
          <tbody>
            {visiveis.map(({ detalhe: d, item }, i) => (
              <tr key={`${d.rotulo}-${i}`} className="border-t border-coral-claro align-top">
                <th scope="row" className="py-1 pr-2 font-bold">{d.rotulo}</th>
                <td className="py-1">
                  <span className="text-text-muted">{d.antes ?? '—'}</span>
                  <ArrowRight size={12} aria-hidden="true" className="mx-1 inline text-dourado" />
                  <span className="font-bold">{d.depois ?? '—'}</span>
                  {item?.desfeita && <span className="ml-2 font-bold text-text-muted">(voltou)</span>}
                  {voltaItem && item && !item.desfeita && (
                    <button
                      type="button"
                      aria-label={`Desfazer só ${item.nome}`}
                      disabled={ocupada}
                      onClick={() => void desfazer(acao.id, { itens: [item.indice] })}
                      className="ml-1 inline-flex min-h-12 min-w-12 items-center justify-center align-middle text-titulo disabled:opacity-50"
                    >
                      <Undo2 size={16} aria-hidden="true" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {aberto && linhas.length > LINHAS_A_MOSTRA && (
        <button type="button" onClick={() => setTodas((v) => !v)} className="min-h-12 text-xs font-extrabold text-titulo underline">
          {todas ? 'Mostrar menos' : `Ver todas as ${linhas.length} linhas`}
        </button>
      )}

      {erro && (
        <p role="alert" className="mt-2 rounded-card border border-danger bg-background px-2 py-1 text-xs font-bold text-danger">
          {erro}
        </p>
      )}

      {acao.status === 'proposta' && (
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            disabled={ocupada}
            onClick={() => void confirmar(acao.id)}
            className="min-h-12 flex-1 rounded-pilula bg-vinho px-4 text-sm font-extrabold text-creme disabled:opacity-50"
          >
            {ocupada ? 'Aguarde…' : 'Confirmar'}
          </button>
          <button
            type="button"
            disabled={ocupada}
            onClick={() => void recusar(acao.id)}
            className="min-h-12 flex-1 rounded-pilula border-2 border-coral-claro bg-background px-4 text-sm font-bold text-text-main disabled:opacity-50"
          >
            Recusar
          </button>
        </div>
      )}

      {acao.status === 'executada' && acao.pode_desfazer && (
        <button
          type="button"
          disabled={ocupada}
          onClick={() => void desfazer(acao.id)}
          className="mt-3 inline-flex min-h-12 items-center gap-2 rounded-pilula border-2 border-vinho bg-background px-4 text-sm font-extrabold text-titulo disabled:opacity-50"
        >
          <Undo2 size={16} aria-hidden="true" />
          {ocupada ? 'Desfazendo…' : voltaItem ? 'Desfazer tudo' : 'Desfazer'}
        </button>
      )}
      {acao.status === 'executada' && forcaveis[acao.id] && (
        <div className="mt-3">
          <p className="text-xs text-text-muted">Algum cadastro foi editado depois. Restaurar volta só o que esta alteração mudou e mantém o resto.</p>
          <button
            type="button"
            disabled={ocupada}
            onClick={() => void desfazer(acao.id, { forcar: true })}
            className="mt-1 min-h-12 rounded-pilula border-2 border-danger bg-background px-4 text-sm font-extrabold text-danger disabled:opacity-50"
          >
            Restaurar mesmo assim
          </button>
        </div>
      )}
    </section>
  );
};
