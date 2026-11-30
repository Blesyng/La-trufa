import React from 'react';
import { CartaoMarca, TituloMarca } from '../../../componentes/marca';
import { rotuloAlergeno } from '../../insumos/dominio';
import type { FichaReceita } from '../api';
import { custoParaExibir } from '../formatacao';

// Ficha ao vivo: de onde vem o custo da receita. Só mostra os números do servidor.

interface Props {
  ficha: FichaReceita | null;
  alergenos: string[];
  /** true enquanto a ficha mostrada ainda é a anterior (esperando o servidor recalcular). */
  atualizando: boolean;
}

function Linha({ rotulo, centavos, ajuda, forte = false }: { rotulo: string; centavos: number; ajuda?: string; forte?: boolean }) {
  return (
    <div className={`flex items-start justify-between gap-3 py-2 ${forte ? 'border-t-2 border-dourado pt-3' : ''}`}>
      <dt className={forte ? 'text-base font-extrabold text-titulo' : 'text-sm font-semibold text-text-main'}>
        {rotulo}
        {ajuda && <span className="block text-xs font-medium text-text-muted">{ajuda}</span>}
      </dt>
      <dd className={forte ? 'font-marca text-3xl text-titulo' : 'text-sm font-extrabold text-text-main'}>{custoParaExibir(centavos)}</dd>
    </div>
  );
}

const FichaVivo: React.FC<Props> = ({ ficha, alergenos, atualizando }) => (
  <CartaoMarca aria-labelledby="ficha-viva" aria-busy={atualizando} className={`space-y-1 ${atualizando ? 'opacity-70' : ''}`}>
    <TituloMarca como="h2" tamanho="md" id="ficha-viva">Ficha da receita</TituloMarca>
    {ficha === null ? (
      <p className="text-sm text-text-muted">Preencha o rendimento e os ingredientes para ver quanto custa cada unidade.</p>
    ) : (
      <>
        <dl className="divide-y divide-border-subtle">
          <Linha rotulo="Ingredientes" centavos={ficha.total_insumos_centavos - ficha.embalagem_centavos} />
          <Linha
            rotulo="Embalagem"
            centavos={ficha.embalagem_centavos}
            ajuda={ficha.embalagens.map((e) => `${e.nome} ${custoParaExibir(e.custo_por_unidade_centavos)}/un`).join(' · ') || undefined}
          />
          <Linha rotulo="Mão de obra" centavos={ficha.mao_de_obra_centavos} />
          <Linha rotulo="Gás, luz e água" centavos={ficha.indiretos_centavos} />
          <Linha rotulo="Custo do lote" centavos={ficha.custo_total_centavos} />
          <Linha rotulo="Custo por unidade" centavos={ficha.custo_unitario_centavos} forte />
        </dl>
        {alergenos.length > 0 && (
          <p className="pt-2 text-sm text-text-main">
            <strong>Contém:</strong> {alergenos.map(rotuloAlergeno).join(', ')}
          </p>
        )}
      </>
    )}
  </CartaoMarca>
);

export default FichaVivo;
