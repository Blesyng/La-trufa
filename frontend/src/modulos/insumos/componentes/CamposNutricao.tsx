import { useEffect, useState } from 'react';
import { buscarReferenciaNutricional, type ReferenciaNutricional } from '../api';
import type { UnidadeBase } from '../dominio';
import { CAMPOS_NUTRICAO, textosDaNutricao, type TextosNutricao } from '../nutricao';

interface CamposNutricaoProps {
  nome: string;
  unidadeBase: UnidadeBase;
  textos: TextosNutricao;
  aoMudar: (t: TextosNutricao) => void;
}

const CLASSE_CAMPO = 'w-28 min-h-12 shrink-0 rounded-pilula border-2 border-coral-claro bg-surface px-3 text-right text-text-main outline-none focus:border-vinho';

/** Rótulo do ingrediente. Sem nada digitado, o cálculo usa a referência encontrada pelo nome. */
export default function CamposNutricao({ nome, unidadeBase, textos, aoMudar }: CamposNutricaoProps) {
  const [busca, setBusca] = useState<{ nome: string; ref: ReferenciaNutricional | null } | null>(null);
  const termo = nome.trim();

  useEffect(() => {
    if (termo.length < 2) return undefined;
    let vivo = true;
    const espera = window.setTimeout(() => {
      buscarReferenciaNutricional(termo).then((ref) => vivo && setBusca({ nome: termo, ref })).catch(() => undefined);
    }, 400);
    return () => {
      vivo = false;
      window.clearTimeout(espera);
    };
  }, [termo]);

  const ref = busca?.nome === termo ? busca.ref : undefined;
  const proprio = CAMPOS_NUTRICAO.some(([c]) => textos[c].trim() !== '');
  const sugestao = textosDaNutricao(ref);
  const faltaPeso = unidadeBase === 'un' && textos.peso_unidade_g.trim() === '' && !ref?.peso_unidade_g;
  const base = unidadeBase === 'ml' ? '100 ml' : '100 g';

  let situacao = '';
  if (proprio) situacao = 'Usando os valores do rótulo que você digitou.';
  else if (ref?.desprezivel) situacao = 'Usado em pouca quantidade: não precisa preencher.';
  else if (ref) situacao = `Usando valores de referência de “${ref.rotulo}”. Para ficar exato, copie do rótulo.`;
  else if (ref === null) situacao = 'Não reconheci este ingrediente: copie os valores do rótulo para a tabela nutricional sair.';

  return (
    <details className="rounded-card border-2 border-coral-claro bg-background p-4" open={ref === null ? true : undefined}>
      <summary className="min-h-8 cursor-pointer text-sm font-extrabold text-text-main">Informação nutricional</summary>
      <div className="mt-2 space-y-3">
        {situacao && <p role="status" className="text-sm text-text-main">{situacao}</p>}
        {unidadeBase === 'un' && (
          <label className="flex items-center justify-between gap-3 text-sm font-bold text-text-main">
            <span>Peso de 1 unidade (g){faltaPeso && <span className="block text-xs text-danger">Necessário para o cálculo</span>}</span>
            <input inputMode="decimal" autoComplete="off" value={textos.peso_unidade_g} placeholder={sugestao.peso_unidade_g} onChange={(e) => aoMudar({ ...textos, peso_unidade_g: e.target.value })} className={CLASSE_CAMPO} />
          </label>
        )}
        <p className="text-xs text-text-muted">Valores por {base}, como no rótulo. Em cinza, a referência.</p>
        {CAMPOS_NUTRICAO.map(([campo, rotulo]) => (
          <label key={campo} className="flex items-center justify-between gap-3 text-sm text-text-main">
            <span>{rotulo}</span>
            <input inputMode="decimal" autoComplete="off" value={textos[campo]} placeholder={proprio ? '' : sugestao[campo]} onChange={(e) => aoMudar({ ...textos, [campo]: e.target.value })} className={CLASSE_CAMPO} />
          </label>
        ))}
        {proprio && (
          <button type="button" onClick={() => aoMudar({ ...textosDaNutricao(null), peso_unidade_g: textos.peso_unidade_g })} className="min-h-12 text-sm font-bold text-titulo underline underline-offset-4">
            Apagar e usar a referência
          </button>
        )}
      </div>
    </details>
  );
}
