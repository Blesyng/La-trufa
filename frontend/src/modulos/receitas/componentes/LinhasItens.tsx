import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { ItemDespensa } from '../api';
import { UNIDADES_POR_BASE, type UnidadeEmbalagem } from '../dominio';
import type { LinhaItem } from '../corpo';

// Linhas de ingredientes ou de embalagens de uma receita. Cada linha: item da despensa,
// quantidade e unidade (só as da família do item). Embalagem: quantidade POR UNIDADE produzida.

interface Props {
  titulo: string;
  tipo: 'ingrediente' | 'embalagem';
  linhas: LinhaItem[];
  opcoes: ItemDespensa[];
  erros: Record<string, string>;
  disabled: boolean;
  onMudar: (linhas: LinhaItem[]) => void;
  onNova: () => LinhaItem;
}

const CLASSE_CAMPO =
  'min-h-12 w-full rounded-pilula border-2 border-coral-claro bg-surface px-4 text-base text-text-main outline-none focus:border-vinho disabled:opacity-60';

const LinhasItens: React.FC<Props> = ({ titulo, tipo, linhas, opcoes, erros, disabled, onMudar, onNova }) => {
  const atualizar = (chave: string, parcial: Partial<LinhaItem>) =>
    onMudar(linhas.map((l) => (l.chave === chave ? { ...l, ...parcial } : l)));

  const escolherItem = (linha: LinhaItem, itemId: string) => {
    const item = opcoes.find((o) => String(o.id) === itemId);
    const permitidas = item ? UNIDADES_POR_BASE[item.unidade_base] : [];
    // Mantém a unidade se ela ainda vale para o novo item; senão usa a primeira da família.
    const unidade = item
      ? (linha.unidade !== '' && permitidas.includes(linha.unidade) ? linha.unidade : permitidas[0])
      : '';
    atualizar(linha.chave, { itemId, unidade });
  };

  return (
    <fieldset className="space-y-3">
      <legend className="px-2 text-sm font-extrabold text-text-main">{titulo}</legend>
      {tipo === 'embalagem' && (
        <p className="px-2 text-xs text-text-muted">A quantidade é por unidade produzida: 1 saquinho para cada dindin.</p>
      )}
      <ul className="space-y-3">
        {linhas.map((linha, i) => {
          const item = opcoes.find((o) => String(o.id) === linha.itemId);
          const unidades: readonly UnidadeEmbalagem[] = item ? UNIDADES_POR_BASE[item.unidade_base] : [];
          const erro = erros[linha.chave];
          const n = i + 1;
          return (
            <li key={linha.chave} className="space-y-2 rounded-card border border-border-subtle bg-creme-claro p-3 text-vinho-escuro">
              <label htmlFor={`${linha.chave}-item`} className="sr-only">{`${tipo === 'embalagem' ? 'Embalagem' : 'Ingrediente'} ${n}`}</label>
              <select
                id={`${linha.chave}-item`}
                value={linha.itemId}
                disabled={disabled}
                aria-invalid={erro ? true : undefined}
                onChange={(e) => escolherItem(linha, e.target.value)}
                className={CLASSE_CAMPO}
              >
                <option value="">{tipo === 'embalagem' ? 'Escolha a embalagem' : 'Escolha o ingrediente'}</option>
                {opcoes.map((o) => (
                  <option key={o.id} value={o.id}>{o.nome}</option>
                ))}
              </select>
              <div className="flex gap-2">
                <div className="min-w-0 flex-1">
                  <label htmlFor={`${linha.chave}-qtd`} className="sr-only">{`Quantidade ${tipo === 'embalagem' ? 'da embalagem' : 'do ingrediente'} ${n}`}</label>
                  <input
                    id={`${linha.chave}-qtd`}
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="Quantidade"
                    value={linha.quantidade}
                    disabled={disabled}
                    aria-invalid={erro ? true : undefined}
                    onChange={(e) => atualizar(linha.chave, { quantidade: e.target.value })}
                    className={CLASSE_CAMPO}
                  />
                </div>
                <div className="w-28 shrink-0">
                  <label htmlFor={`${linha.chave}-un`} className="sr-only">{`Unidade ${tipo === 'embalagem' ? 'da embalagem' : 'do ingrediente'} ${n}`}</label>
                  <select
                    id={`${linha.chave}-un`}
                    value={linha.unidade}
                    disabled={disabled || !item}
                    onChange={(e) => atualizar(linha.chave, { unidade: e.target.value as UnidadeEmbalagem })}
                    className={CLASSE_CAMPO}
                  >
                    {unidades.length === 0 && <option value="">—</option>}
                    {unidades.map((u) => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </div>
                {!disabled && (
                  <button
                    type="button"
                    aria-label={`Remover ${tipo === 'embalagem' ? 'embalagem' : 'ingrediente'} ${n}`}
                    onClick={() => onMudar(linhas.filter((l) => l.chave !== linha.chave))}
                    className="flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-pilula border-2 border-coral-claro bg-surface text-titulo"
                  >
                    <Trash2 size={20} aria-hidden="true" />
                  </button>
                )}
              </div>
              {erro && <p role="alert" className="px-2 text-sm font-bold text-danger">{erro}</p>}
            </li>
          );
        })}
      </ul>
      {!disabled && (
        <button
          type="button"
          onClick={() => onMudar([...linhas, onNova()])}
          disabled={opcoes.length === 0}
          className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-pilula border-2 border-dashed border-coral bg-surface px-4 text-sm font-bold text-titulo disabled:opacity-60"
        >
          <Plus size={18} aria-hidden="true" />
          {tipo === 'embalagem' ? 'Adicionar embalagem' : 'Adicionar ingrediente'}
        </button>
      )}
      {opcoes.length === 0 && (
        <p className="px-2 text-xs text-text-muted">
          {tipo === 'embalagem' ? 'Cadastre saquinho, palito e caixa na Despensa (tipo Embalagem).' : 'Cadastre os ingredientes na Despensa.'}
        </p>
      )}
    </fieldset>
  );
};

export default LinhasItens;
