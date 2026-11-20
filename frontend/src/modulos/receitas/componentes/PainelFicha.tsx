import React from 'react';
import type { FichaReceita } from '../api';
import { margemParaExibir, custoParaExibir } from '../formatacao';
import { MSG_MARGEM_SEM_PRECO } from '../mensagens';
import { CLASSE_AJUDA } from './Campos';

// Painel "De onde vem o preço". NÃO calcula nada: mostra a ficha que a API devolveu (prévia
// ao vivo ou a ficha salva). No celular fica fixo no rodapé e pode ser recolhido.

/** Estado visual da ficha, derivado no editor. */
export type PreviaVisual =
  | { status: 'invalido' }
  | { status: 'calculando' }
  | { status: 'erro'; mensagem: string }
  | { status: 'ok'; ficha: FichaReceita | null };

interface PropsPainel {
  previa: PreviaVisual;
  recolhido: boolean;
  onAlternar: () => void;
  onTentarDeNovo: () => void;
}

const LINHAS_VALOR: { chave: keyof FichaReceita; rotulo: string }[] = [
  { chave: 'total_insumos_centavos', rotulo: 'Total dos ingredientes' },
  { chave: 'embalagem_centavos', rotulo: 'Embalagem' },
  { chave: 'mao_de_obra_centavos', rotulo: 'Mão de obra' },
  { chave: 'indiretos_centavos', rotulo: 'Custos indiretos' },
  { chave: 'custo_total_centavos', rotulo: 'Custo total da receita' },
  { chave: 'custo_unitario_centavos', rotulo: 'Custo de cada unidade' },
  { chave: 'preco_sugerido_centavos', rotulo: 'Preço de venda sugerido' },
];

const CLASSE_BOTAO = 'min-h-11 px-4 rounded-button border border-border-subtle text-text-main font-bold';

const ConteudoFicha: React.FC<{ ficha: FichaReceita }> = ({ ficha }) => {
  const margem = margemParaExibir(ficha.margem_real_percentual);
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <h3 className="text-sm font-black text-text-main">Custo de cada ingrediente</h3>
        {ficha.insumos.length === 0 ? (
          <p className={CLASSE_AJUDA}>Nenhum ingrediente nesta receita.</p>
        ) : (
          <ul className="space-y-1">
            {ficha.insumos.map((item, indice) => (
              <li key={`${item.nome}-${indice}`} className="flex justify-between gap-3 text-sm text-text-main">
                <span className="min-w-0 break-words">{item.nome}</span>
                <span className="whitespace-nowrap tabular-nums">{custoParaExibir(item.custo_centavos)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <dl className="space-y-2">
        {LINHAS_VALOR.map((linha) => (
          <div key={linha.chave} className="flex justify-between gap-3 text-sm text-text-main">
            <dt className="min-w-0">{linha.rotulo}</dt>
            <dd className="whitespace-nowrap font-bold tabular-nums">{custoParaExibir(ficha[linha.chave] as number)}</dd>
          </div>
        ))}
        <div className="flex justify-between gap-3 text-sm text-text-main">
          <dt className="min-w-0">Lucro de cada unidade</dt>
          <dd className="whitespace-nowrap font-bold tabular-nums">{custoParaExibir(ficha.lucro_por_unidade_centavos)}</dd>
        </div>
        <div className="flex justify-between gap-3 text-sm text-text-main">
          <dt className="min-w-0">Margem real</dt>
          <dd className="text-right font-bold tabular-nums">{margem ?? MSG_MARGEM_SEM_PRECO}</dd>
        </div>
      </dl>
    </div>
  );
};

const PainelFicha: React.FC<PropsPainel> = ({ previa, recolhido, onAlternar, onTentarDeNovo }) => {
  const idConteudo = 'painel-ficha-conteudo';
  return (
    <aside
      aria-labelledby="painel-ficha-titulo"
      className="fixed inset-x-0 bottom-0 z-30 bg-surface border-t border-border-subtle shadow-2xl md:static md:z-auto md:rounded-card md:border md:shadow-none md:self-start md:sticky md:top-4 min-w-0"
    >
      <div className="flex items-center justify-between gap-3 p-4">
        <h2 id="painel-ficha-titulo" className="text-base font-black text-text-main">De onde vem o preço</h2>
        <button
          type="button"
          aria-expanded={!recolhido}
          aria-controls={idConteudo}
          onClick={onAlternar}
          className={`${CLASSE_BOTAO} md:hidden`}
        >
          {recolhido ? 'Ver ficha' : 'Ocultar ficha'}
        </button>
      </div>
      <div
        id={idConteudo}
        className={`${recolhido ? 'hidden' : 'block'} md:block px-4 pb-4 space-y-4 max-h-[60vh] overflow-y-auto md:max-h-none`}
      >
        <p className={CLASSE_AJUDA}>Valores calculados pelo servidor</p>

        {previa.status === 'invalido' && (
          <p role="status" className="text-sm text-text-main">Corrija os campos marcados para ver a ficha.</p>
        )}
        {previa.status === 'calculando' && (
          <p role="status" className="text-sm font-bold text-text-main">Calculando...</p>
        )}
        {previa.status === 'erro' && (
          <div className="space-y-2">
            <p role="alert" className="text-sm font-bold text-danger">{previa.mensagem}</p>
            <button type="button" onClick={onTentarDeNovo} className={CLASSE_BOTAO}>
              Tentar de novo
            </button>
          </div>
        )}
        {previa.status === 'ok' && (
          <>
            <p role="status" className={CLASSE_AJUDA}>Atualizado</p>
            {previa.ficha === null
              ? <p className="text-sm text-text-main">Ainda não há ficha calculada para esta receita.</p>
              : <ConteudoFicha ficha={previa.ficha} />}
          </>
        )}
      </div>
    </aside>
  );
};

export default PainelFicha;
