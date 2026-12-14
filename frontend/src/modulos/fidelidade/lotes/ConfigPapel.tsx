import { useState } from 'react';
import { classeCampo } from '../painel/ui';
import { LIMITES, TAMANHOS_PRONTOS, medidaValida, type Linguagem, type PapelLote } from './papel';

const LINGUAGENS: [Linguagem, string, string][] = [
  ['escpos', 'Modo 1', 'Comum (ESC/POS)'],
  ['tspl', 'Modo 2', 'Etiquetadora (TSPL)'],
];

const classeOpcao = (ativo: boolean) =>
  `min-h-12 rounded-pilula border-2 px-2 text-sm font-bold ${ativo ? 'border-vinho bg-vinho text-white' : 'border-coral-claro bg-surface text-titulo'}`;

/** Largura × altura do papel (tamanhos prontos ou digitados) e modo da impressora. */
export default function ConfigPapel({ papel, aoMudar }: { papel: PapelLote; aoMudar: (p: PapelLote) => void }) {
  const [texto, setTexto] = useState({ larguraMm: String(papel.larguraMm), alturaMm: String(papel.alturaMm) });

  const digitar = (campo: keyof typeof LIMITES, valor: string) => {
    const limpo = valor.replace(/\D/g, '').slice(0, 3);
    setTexto({ ...texto, [campo]: limpo });
    if (medidaValida(campo, Number(limpo))) aoMudar({ ...papel, [campo]: Number(limpo) });
  };

  return (
    <div className="space-y-3">
      <div role="group" aria-label="Tamanho do papel">
        <p className="mb-1 text-sm font-bold">Tamanho do papel (largura × altura, mm)</p>
        <div className="grid grid-cols-4 gap-2">
          {TAMANHOS_PRONTOS.map(([l, a]) => (
            <button
              key={`${l}x${a}`}
              type="button"
              aria-pressed={papel.larguraMm === l && papel.alturaMm === a}
              onClick={() => {
                setTexto({ larguraMm: String(l), alturaMm: String(a) });
                aoMudar({ ...papel, larguraMm: l, alturaMm: a });
              }}
              className={classeOpcao(papel.larguraMm === l && papel.alturaMm === a)}
            >
              {l}×{a}
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {([['larguraMm', 'Largura (mm)'], ['alturaMm', 'Altura (mm)']] as const).map(([campo, rotulo]) => {
          const invalido = !medidaValida(campo, Number(texto[campo]));
          return (
            <label key={campo} className="block text-sm font-bold">
              {rotulo}
              <input inputMode="numeric" autoComplete="off" value={texto[campo]} aria-invalid={invalido || undefined} onChange={(e) => digitar(campo, e.target.value)} className={`${classeCampo} mt-1 text-center`} />
              {invalido && <span role="alert" className="text-xs text-danger">De {LIMITES[campo][0]} a {LIMITES[campo][1]} mm.</span>}
            </label>
          );
        })}
      </div>
      <div role="group" aria-label="Modo da impressora">
        <p className="mb-1 text-sm font-bold">Modo da impressora</p>
        <div className="grid grid-cols-2 gap-2">
          {LINGUAGENS.map(([valor, nome, detalhe]) => (
            <button key={valor} type="button" aria-pressed={papel.linguagem === valor} onClick={() => aoMudar({ ...papel, linguagem: valor })} className={classeOpcao(papel.linguagem === valor)}>
              {nome}
              <span className="block text-xs font-semibold">{detalhe}</span>
            </button>
          ))}
        </div>
        <p className="mt-1 text-xs text-text-muted">Se conectar e sair em branco ou com letras estranhas, troque o modo.</p>
      </div>
    </div>
  );
}
