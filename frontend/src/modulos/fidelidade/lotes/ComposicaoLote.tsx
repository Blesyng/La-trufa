import { useState } from 'react';
import { Link } from 'react-router-dom';
import { rotuloAlergeno } from '../../insumos/dominio';
import { mensagemDeErro } from '../../../utils/apiError';
import { buscarInsumo, type Insumo } from '../../insumos/api';
import type { LoteDetalhe } from './api';

const LACTOSE = { sim: 'com lactose', nao: 'sem lactose', incerto: 'lactose não informada' } as const;

interface ComposicaoLoteProps {
  lote: LoteDetalhe;
  aberta: boolean;
  aoEditar: (insumo: Insumo) => void;
}

/** De onde vêm a tabela e os avisos da etiqueta: cada ingrediente, com o atalho para corrigir. */
export default function ComposicaoLote({ lote, aberta, aoEditar }: ComposicaoLoteProps) {
  const [abrindo, setAbrindo] = useState<number | null>(null);
  const [erro, setErro] = useState('');
  const itens = lote.composicao ?? [];
  if (itens.length === 0) return null;

  const editar = async (id: number) => {
    setErro('');
    setAbrindo(id);
    try {
      aoEditar(await buscarInsumo(id));
    } catch (e) {
      setErro(mensagemDeErro(e, 'Não foi possível abrir este ingrediente.'));
      setAbrindo(null);
    }
  };

  return (
    <details open={aberta} className="rounded-card border border-border-subtle p-4">
      <summary className="min-h-8 cursor-pointer text-sm font-bold text-titulo">Alterar tabela nutricional e alérgenos</summary>
      <p className="mt-2 text-sm text-text-muted">
        A tabela e os avisos são a soma dos ingredientes. Corrija o ingrediente e a etiqueta se ajusta sozinha.
      </p>
      <ul className="mt-2 divide-y divide-border-subtle">
        {itens.map((i) => (
          <li key={i.id} className="flex items-center justify-between gap-3 py-2 text-sm">
            <span>
              <span className="block font-bold">{i.nome}</span>
              <span className={`block text-xs ${i.falta_leite ? 'font-bold text-danger' : 'text-text-muted'}`}>
                {i.alergenos.length > 0 ? i.alergenos.map(rotuloAlergeno).join(', ') : 'Sem alérgenos'} · {LACTOSE[i.lactose]}
                {i.falta_leite && ' · falta marcar Leite'}
              </span>
            </span>
            <button type="button" disabled={abrindo !== null} onClick={() => void editar(i.id)} aria-label={`Editar ${i.nome}`} className="min-h-12 shrink-0 rounded-pilula border-2 border-coral-claro px-4 font-bold text-titulo disabled:opacity-60">
              {abrindo === i.id ? 'Abrindo…' : 'Editar'}
            </button>
          </li>
        ))}
      </ul>
      {lote.receita_id && (
        <Link to={`/receitas/${lote.receita_id}`} className="mt-2 inline-flex min-h-12 items-center text-sm font-bold text-titulo underline underline-offset-4">
          Trocar um ingrediente na receita
        </Link>
      )}
      {erro && <p role="alert" className="text-sm font-bold text-danger">{erro}</p>}
    </details>
  );
}
