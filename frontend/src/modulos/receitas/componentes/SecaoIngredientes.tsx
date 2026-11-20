import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { NOME_FAMILIA, TODAS_UNIDADES, UNIDADES_POR_BASE, type UnidadeBase } from '../dominio';
import type { InsumoBusca } from '../api';
import { idCampoIngrediente, type ErrosReceita, type LinhaIngrediente } from '../validacao';
import { CampoSelect, CampoTexto, CLASSE_AJUDA } from './Campos';
import SeletorInsumo from './SeletorInsumo';

// Seção 2 do editor: linhas de ingrediente (insumo, quantidade, unidade da mesma família e perda).
// Unidade de outra família aparece desabilitada e, se chegar por outro caminho, o erro explica o motivo.
// O aviso `aria-live` anuncia adicionar e remover; o foco é gerido pelo editor.

interface PropsSecao {
  linhas: LinhaIngrediente[];
  erros: ErrosReceita;
  desabilitado: boolean;
  aviso: string;
  limiteAtingido: boolean;
  onEscolher: (chave: string, insumo: InsumoBusca) => void;
  onTrocar: (chave: string) => void;
  onAlterar: (chave: string, patch: Partial<LinhaIngrediente>) => void;
  onAdicionar: () => void;
  onRemover: (chave: string) => void;
}

export const ID_BOTAO_ADICIONAR_INGREDIENTE = 'ingredientes-adicionar';

const CLASSE_BOTAO = 'min-h-11 px-5 rounded-button border border-border-subtle text-text-main font-bold inline-flex items-center gap-2 disabled:opacity-60';

const SecaoIngredientes: React.FC<PropsSecao> = ({
  linhas,
  erros,
  desabilitado,
  aviso,
  limiteAtingido,
  onEscolher,
  onTrocar,
  onAlterar,
  onAdicionar,
  onRemover,
}) => (
  <section aria-labelledby="secao-ingredientes" className="bg-surface rounded-card border border-border-subtle p-5 md:p-6 space-y-5 min-w-0">
    <div className="space-y-1">
      <h2 id="secao-ingredientes" className="text-xl font-black text-text-main">Ingredientes</h2>
      <p className={CLASSE_AJUDA}>Escolha cada insumo e a quantidade usada na receita toda.</p>
    </div>

    {linhas.length === 0 && (
      <p className="text-sm text-text-main">Nenhum ingrediente ainda. Adicione o primeiro.</p>
    )}

    <ol className="space-y-4">
      {linhas.map((linha, indice) => {
        const numero = indice + 1;
        const base: UnidadeBase | null = linha.base;
        const permitidas = base === null ? [] : UNIDADES_POR_BASE[base];
        return (
          <li key={linha.chave} className="rounded-card border border-border-subtle p-4 space-y-4 min-w-0">
            <fieldset className="space-y-4 min-w-0">
              <legend className="text-sm font-black text-text-main mb-2">Ingrediente {numero}</legend>
              <SeletorInsumo
                idCampo={idCampoIngrediente(linha.chave, 'insumo')}
                escolhido={linha.ingredienteId === null || linha.base === null
                  ? null
                  : { id: linha.ingredienteId, nome: linha.nome, base: linha.base, ativo: linha.ativo }}
                erro={erros[idCampoIngrediente(linha.chave, 'insumo')]}
                desabilitado={desabilitado}
                onEscolher={(insumo) => onEscolher(linha.chave, insumo)}
                onTrocar={() => onTrocar(linha.chave)}
              />
              <div className="grid gap-4 sm:grid-cols-2 min-w-0">
                <CampoTexto
                  id={idCampoIngrediente(linha.chave, 'quantidade')}
                  rotulo={`Quantidade do ingrediente ${numero}`}
                  valor={linha.quantidade}
                  onChange={(valor) => onAlterar(linha.chave, { quantidade: valor })}
                  erro={erros[idCampoIngrediente(linha.chave, 'quantidade')]}
                  ajuda="Use vírgula ou ponto: 1,5 ou 1.5. Sem separador de milhar."
                  inputMode="decimal"
                  desabilitado={desabilitado}
                />
                <CampoSelect
                  id={idCampoIngrediente(linha.chave, 'unidade')}
                  rotulo={`Unidade do ingrediente ${numero}`}
                  valor={linha.unidade}
                  onChange={(valor) => onAlterar(linha.chave, { unidade: valor as LinhaIngrediente['unidade'] })}
                  opcoes={[
                    { valor: '', rotulo: 'Escolha' },
                    ...TODAS_UNIDADES.map((unidade) => ({
                      valor: unidade,
                      rotulo: unidade,
                      desabilitada: base !== null && !permitidas.includes(unidade),
                    })),
                  ]}
                  erro={erros[idCampoIngrediente(linha.chave, 'unidade')]}
                  ajuda={base === null
                    ? 'Escolha o insumo para ver as unidades permitidas.'
                    : `${NOME_FAMILIA[base]}: use ${permitidas.join(' ou ')}.`}
                  desabilitado={desabilitado}
                />
                <CampoTexto
                  id={idCampoIngrediente(linha.chave, 'perda')}
                  rotulo={`Perda do ingrediente ${numero} (%), opcional`}
                  valor={linha.perda}
                  onChange={(valor) => onAlterar(linha.chave, { perda: valor })}
                  erro={erros[idCampoIngrediente(linha.chave, 'perda')]}
                  ajuda="Ex.: 5 quando se perde 5% na preparação."
                  inputMode="decimal"
                  desabilitado={desabilitado}
                />
              </div>
              {!desabilitado && (
                <button
                  type="button"
                  id={idCampoIngrediente(linha.chave, 'remover')}
                  onClick={() => onRemover(linha.chave)}
                  aria-label={`Remover ingrediente ${numero}`}
                  className={CLASSE_BOTAO}
                >
                  <Trash2 size={18} aria-hidden="true" />
                  Remover
                </button>
              )}
            </fieldset>
          </li>
        );
      })}
    </ol>

    {!desabilitado && (
      <div className="space-y-2">
        <button
          type="button"
          id={ID_BOTAO_ADICIONAR_INGREDIENTE}
          onClick={onAdicionar}
          disabled={limiteAtingido}
          className={CLASSE_BOTAO}
        >
          <Plus size={18} aria-hidden="true" />
          Adicionar ingrediente
        </button>
        {limiteAtingido && <p className={CLASSE_AJUDA}>Uma receita aceita no máximo 100 ingredientes.</p>}
      </div>
    )}
    <p role="status" className="sr-only">{aviso}</p>
  </section>
);

export default SecaoIngredientes;
