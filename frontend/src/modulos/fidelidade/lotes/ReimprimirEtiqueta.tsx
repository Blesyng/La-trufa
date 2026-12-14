import { useState } from 'react';
import { BotaoPilula } from '../../../componentes/marca';
import { classeCampo } from '../painel/ui';

const MAX_REPOSICAO = 50;

interface ReimprimirEtiquetaProps {
  desabilitado: boolean;
  /** Etiquetas que o sistema dá como impressas e ninguém usou: podem ser liberadas. */
  liberaveis: number;
  aoReimprimir: (pedido: { quantidade: number } | { codigo: string }) => Promise<boolean>;
  aoLiberar: () => void;
}

/** Etiqueta de reposição: código novo no mesmo lote, sem produzir de novo. */
export default function ReimprimirEtiqueta({ desabilitado, liberaveis, aoReimprimir, aoLiberar }: ReimprimirEtiquetaProps) {
  const [quantidade, setQuantidade] = useState('1');
  const [codigo, setCodigo] = useState('');
  const qtd = Number(quantidade);
  const ok = codigo ? codigo.length === 4 : qtd >= 1 && qtd <= MAX_REPOSICAO;

  const enviar = async () => {
    if (await aoReimprimir(codigo ? { codigo } : { quantidade: qtd })) {
      setCodigo('');
      setQuantidade('1');
    }
  };

  return (
    <details className="rounded-card border border-border-subtle p-4">
      <summary className="min-h-8 cursor-pointer text-sm font-bold text-titulo">Reimprimir etiqueta</summary>
      <div className="mt-2 space-y-3 text-sm">
        <p>Sai com um <strong>código novo</strong>. O estoque do freezer não muda.</p>
        <label className="block font-bold">Código da etiqueta estragada (se souber)
          <input value={codigo} maxLength={4} autoCapitalize="characters" autoComplete="off" placeholder="Ex.: A7K9" onChange={(e) => setCodigo(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} className={`${classeCampo} mt-1 text-center uppercase`} />
        </label>
        {codigo
          ? <p className="text-text-muted">O código {codigo} deixa de valer e o novo entra no lugar dele.</p>
          : (
            <label className="block font-bold">Quantas reimprimir
              <input inputMode="numeric" value={quantidade} onChange={(e) => setQuantidade(e.target.value.replace(/\D/g, ''))} className={`${classeCampo} mt-1 text-center`} />
            </label>
          )}
        {!codigo && !ok && <p role="alert" className="font-bold text-danger">Informe de 1 a {MAX_REPOSICAO} etiquetas.</p>}
        <BotaoPilula variante="secundaria" seta={false} disabled={desabilitado || !ok} onClick={() => void enviar()}>Reimprimir com código novo</BotaoPilula>
        {liberaveis > 0 && (
          <div className="space-y-2 border-t border-border-subtle pt-3">
            <p><strong>As etiquetas deste lote não chegaram a sair no papel?</strong> Libere os mesmos códigos. Se alguma já foi colada, não libere: use a reimpressão acima.</p>
            <button type="button" disabled={desabilitado} onClick={aoLiberar} className="min-h-12 rounded-pilula border-2 border-coral-claro px-4 font-bold text-titulo disabled:opacity-60">
              Liberar {liberaveis} {liberaveis === 1 ? 'etiqueta' : 'etiquetas'}
            </button>
          </div>
        )}
      </div>
    </details>
  );
}
