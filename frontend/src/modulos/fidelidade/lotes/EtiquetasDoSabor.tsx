import { useState } from 'react';
import { Estado } from '../painel/ui';
import { useCarga } from '../painel/useCarga';
import { criarLoteDeProducao, listarLotes, listarSemEtiqueta, type ProducaoSemEtiqueta } from './api';
import EtiquetasLote from './EtiquetasLote';
import FormDadosLote from './FormDadosLote';

const diaBr = (iso: string) => iso.split('-').reverse().join('/');
const CLASSE_ITEM = 'flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border-2 border-coral-claro bg-surface px-4 py-2 text-left';

interface EtiquetasDoSaborProps {
  produtoId: number;
  nome: string;
  /** Unidades no freezer: sugere quantas etiquetas ainda fazem falta numa produção antiga. */
  saldo: number;
  aoMudar: () => void;
}

/** Freezer → Etiquetas: escolhe a produção do sabor e imprime. Produção antiga ganha lote na hora. */
export default function EtiquetasDoSabor({ produtoId, nome, saldo, aoMudar }: EtiquetasDoSaborProps) {
  const { dados, erro, carregando, recarregar } = useCarga(
    async () => {
      const [lotes, producoes] = await Promise.all([listarLotes(produtoId), listarSemEtiqueta(produtoId)]);
      return { lotes, producoes };
    },
    produtoId
  );
  const [loteId, setLoteId] = useState<number | null>(null);
  const [producao, setProducao] = useState<ProducaoSemEtiqueta | null>(null);
  const [verLista, setVerLista] = useState(false);

  const lotes = dados?.lotes ?? [];
  const producoes = dados?.producoes ?? [];
  // Uma opção só: pula a lista e já abre a impressão (ou a conferência das datas).
  const unica = !verLista && lotes.length + producoes.length === 1;
  const lote = loteId ?? (unica && lotes.length === 1 ? lotes[0].id : null);
  const aEtiquetar = producao ?? (unica && producoes.length === 1 ? producoes[0] : null);

  const voltar = (
    <button
      type="button"
      onClick={() => {
        setLoteId(null);
        setProducao(null);
        setVerLista(true);
        recarregar();
      }}
      className="min-h-12 text-sm font-bold text-titulo underline underline-offset-4"
    >
      Ver todas as produções deste sabor
    </button>
  );

  if (lote !== null) return <div className="space-y-4"><EtiquetasLote loteId={lote} />{voltar}</div>;
  if (aEtiquetar) {
    return (
      <div className="space-y-4">
        <h2 className="font-marca text-2xl text-titulo">Etiquetas de {nome}</h2>
        <p className="text-sm text-text-muted">Produção de {diaBr(aEtiquetar.fabricado_em)}, {aEtiquetar.quantidade} un. Confira as datas e quantas unidades vão receber etiqueta.</p>
        <FormDadosLote
          key={aEtiquetar.movimento_id}
          inicial={{ ...aEtiquetar, quantidade: saldo > 0 ? Math.min(saldo, aEtiquetar.quantidade) : aEtiquetar.quantidade }}
          rotuloBotao="Continuar para imprimir"
          aoSalvar={async (d) => {
            setLoteId((await criarLoteDeProducao(aEtiquetar.movimento_id, d)).id);
            aoMudar();
          }}
        />
        {voltar}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <h2 className="font-marca text-2xl text-titulo">Etiquetas de {nome}</h2>
      <Estado carregando={carregando} erro={erro} vazio={lotes.length + producoes.length === 0 && 'Nenhuma produção registrada deste sabor. Feche e toque em Produzi.'}>
        <p className="text-sm text-text-muted">Qual produção você quer etiquetar?</p>
        <ul className="space-y-2" aria-label="Produções">
          {producoes.map((p) => (
            <li key={`p${p.movimento_id}`}>
              <button type="button" onClick={() => setProducao(p)} className={CLASSE_ITEM}>
                <span>
                  <span className="block text-sm font-bold">Feito em {diaBr(p.fabricado_em)}</span>
                  <span className="block text-xs text-text-muted">{p.quantidade} un · vence {diaBr(p.validade_em)}</span>
                </span>
                <span className="shrink-0 rounded-pilula bg-dourado px-3 py-1 text-xs font-bold text-tinta">Sem etiqueta</span>
              </button>
            </li>
          ))}
          {lotes.map((l) => (
            <li key={`l${l.id}`}>
              <button type="button" onClick={() => setLoteId(l.id)} className={CLASSE_ITEM}>
                <span>
                  <span className="block text-sm font-bold">Feito em {diaBr(l.fabricado_em)}</span>
                  <span className="block text-xs text-text-muted">{l.quantidade} un · vence {diaBr(l.validade_em)} · {l.codigo_lote}</span>
                </span>
                <span className="shrink-0 text-xs font-bold text-titulo">Imprimir</span>
              </button>
            </li>
          ))}
        </ul>
      </Estado>
    </div>
  );
}
