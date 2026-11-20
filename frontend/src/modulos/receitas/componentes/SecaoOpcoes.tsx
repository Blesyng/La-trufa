import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { GRUPOS_OPCAO, MAX_OPCOES } from '../dominio';
import { idCampoOpcao, type ErrosReceita, type LinhaOpcao } from '../validacao';
import { CampoReais, CampoSelect, CampoTexto, CLASSE_AJUDA } from './Campos';

// Seção 5 do editor: opções de bolo (tamanho, massa, recheio, cobertura). Cada opção tem custo
// adicional e preço adicional em reais. O preço adicional é o que o pedido soma; o custo entra no custo.

interface PropsSecao {
  linhas: LinhaOpcao[];
  erros: ErrosReceita;
  desabilitado: boolean;
  aviso: string;
  onAlterar: (chave: string, patch: Partial<LinhaOpcao>) => void;
  onAdicionar: () => void;
  onRemover: (chave: string) => void;
}

export const ID_BOTAO_ADICIONAR_OPCAO = 'opcoes-adicionar';

const CLASSE_BOTAO = 'min-h-11 px-5 rounded-button border border-border-subtle text-text-main font-bold inline-flex items-center gap-2 disabled:opacity-60';

const SecaoOpcoes: React.FC<PropsSecao> = ({ linhas, erros, desabilitado, aviso, onAlterar, onAdicionar, onRemover }) => (
  <section aria-labelledby="secao-opcoes" className="bg-surface rounded-card border border-border-subtle p-5 md:p-6 space-y-5 min-w-0">
    <div className="space-y-1">
      <h2 id="secao-opcoes" className="text-xl font-black text-text-main">Opções de bolo</h2>
      <p className={CLASSE_AJUDA}>
        Tamanho, massa, recheio ou cobertura com custo e preço extra. Opcional.
      </p>
    </div>

    <ol className="space-y-4">
      {linhas.map((linha, indice) => {
        const numero = indice + 1;
        return (
          <li key={linha.chave} className="rounded-card border border-border-subtle p-4 min-w-0">
            <fieldset className="space-y-4 min-w-0">
              <legend className="text-sm font-black text-text-main mb-2">Opção {numero}</legend>
              <div className="grid gap-4 sm:grid-cols-2 min-w-0">
                <CampoSelect
                  id={idCampoOpcao(linha.chave, 'grupo')}
                  rotulo={`Grupo da opção ${numero}`}
                  valor={linha.grupo}
                  onChange={(valor) => onAlterar(linha.chave, { grupo: valor as LinhaOpcao['grupo'] })}
                  opcoes={[{ valor: '', rotulo: 'Escolha' }, ...GRUPOS_OPCAO.map((grupo) => ({ valor: grupo.chave, rotulo: grupo.rotulo }))]}
                  erro={erros[idCampoOpcao(linha.chave, 'grupo')]}
                  desabilitado={desabilitado}
                />
                <CampoTexto
                  id={idCampoOpcao(linha.chave, 'nome')}
                  rotulo={`Nome da opção ${numero}`}
                  valor={linha.nome}
                  onChange={(valor) => onAlterar(linha.chave, { nome: valor })}
                  erro={erros[idCampoOpcao(linha.chave, 'nome')]}
                  ajuda="Ex.: 20 cm, chocolate meio amargo, morango."
                  desabilitado={desabilitado}
                />
                <CampoReais
                  id={idCampoOpcao(linha.chave, 'custo')}
                  rotulo={`Custo adicional da opção ${numero} (R$)`}
                  digitos={linha.custoDigitos}
                  onDigitos={(digitos) => onAlterar(linha.chave, { custoDigitos: digitos })}
                  ajuda="Quanto custa a mais para você fazer."
                  desabilitado={desabilitado}
                />
                <CampoReais
                  id={idCampoOpcao(linha.chave, 'preco')}
                  rotulo={`Preço adicional da opção ${numero} (R$)`}
                  digitos={linha.precoDigitos}
                  onDigitos={(digitos) => onAlterar(linha.chave, { precoDigitos: digitos })}
                  ajuda="Quanto o cliente paga a mais."
                  desabilitado={desabilitado}
                />
              </div>
              {!desabilitado && (
                <button
                  type="button"
                  id={idCampoOpcao(linha.chave, 'remover')}
                  onClick={() => onRemover(linha.chave)}
                  aria-label={`Remover opção ${numero}`}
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
          id={ID_BOTAO_ADICIONAR_OPCAO}
          onClick={onAdicionar}
          disabled={linhas.length >= MAX_OPCOES}
          className={CLASSE_BOTAO}
        >
          <Plus size={18} aria-hidden="true" />
          Adicionar opção
        </button>
      </div>
    )}
    <p role="status" className="sr-only">{aviso}</p>
  </section>
);

export default SecaoOpcoes;
