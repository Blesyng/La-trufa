import React from 'react';
import { ArrowRight, Check, Undo2 } from 'lucide-react';
import type { Acao } from './api';
import { useTrufinha } from './contexto';

const ROTULO: Record<Acao['status'], string> = {
  proposta: 'Confirma?',
  executada: 'Feito',
  recusada: 'Recusada',
  desfeita: 'Desfeita',
  falhou: 'Não deu certo',
};

/** Cartão de uma ação da Trufinha. Nada é alterado antes do toque em "Confirmar". */
export const CartaoAcao: React.FC<{ acao: Acao; compacto?: boolean }> = ({ acao, compacto = false }) => {
  const { confirmar, recusar, desfazer, errosAcao, ocupadas } = useTrufinha();
  const ocupada = ocupadas[acao.id] === true;
  const erro = errosAcao[acao.id] ?? (acao.status === 'falhou' ? acao.erro : null);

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

      {!compacto && acao.detalhes.length > 0 && (
        <table className="mt-2 w-full text-left text-xs">
          <thead>
            <tr className="text-text-muted">
              <th scope="col" className="py-1 pr-2 font-bold">Campo</th>
              <th scope="col" className="py-1 font-bold">Antes <ArrowRight size={12} aria-hidden="true" className="inline" /> Depois</th>
            </tr>
          </thead>
          <tbody>
            {acao.detalhes.map((d, i) => (
              <tr key={`${d.rotulo}-${i}`} className="border-t border-coral-claro align-top">
                <th scope="row" className="py-1 pr-2 font-bold">{d.rotulo}</th>
                <td className="py-1">
                  <span className="text-text-muted">{d.antes ?? '—'}</span>
                  <ArrowRight size={12} aria-hidden="true" className="mx-1 inline text-dourado" />
                  <span className="font-bold">{d.depois ?? '—'}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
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
          {ocupada ? 'Desfazendo…' : 'Desfazer'}
        </button>
      )}
    </section>
  );
};
