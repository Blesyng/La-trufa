import React, { useEffect, useState } from 'react';
import { buscarInsumos, type InsumoBusca } from '../api';
import { ATRASO_BUSCA_MS, NOME_FAMILIA, UNIDADES_POR_BASE, type UnidadeBase } from '../dominio';
import { useAtrasado, ehCancelamento } from '../ganchos';
import { MSG_BUSCA_INSUMOS, MSG_SEM_INSUMOS } from '../mensagens';
import { CLASSE_AJUDA, CLASSE_ROTULO } from './Campos';

// Escolha do insumo de uma linha de ingrediente. Busca em GET /api/insumos (só ativos, o servidor
// e o filtro da tela garantem). Insumo já escolhido mostra o nome e o botão Trocar.

export interface InsumoEscolhido {
  id: number;
  nome: string;
  base: UnidadeBase;
  ativo: boolean;
}

interface PropsSeletor {
  idCampo: string;
  escolhido: InsumoEscolhido | null;
  erro?: string;
  desabilitado: boolean;
  onEscolher: (insumo: InsumoBusca) => void;
  onTrocar: () => void;
}

interface Resultado {
  termo: string;
  itens: InsumoBusca[] | null;
}

const CLASSE_BOTAO_PEQUENO =
  'min-h-11 px-4 rounded-button border border-border-subtle text-text-main font-bold disabled:opacity-60';

const SeletorInsumo: React.FC<PropsSeletor> = ({ idCampo, escolhido, erro, desabilitado, onEscolher, onTrocar }) => {
  const [busca, setBusca] = useState('');
  const termo = useAtrasado(busca.trim(), ATRASO_BUSCA_MS);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const semEscolha = escolhido === null;

  // Busca só enquanto não há insumo escolhido. `vivo` descarta respostas de termos antigos.
  useEffect(() => {
    if (!semEscolha) return;
    const controle = new AbortController();
    buscarInsumos(termo, controle.signal)
      .then((itens) => {
        if (!controle.signal.aborted) setResultado({ termo, itens });
      })
      .catch((falha: unknown) => {
        if (controle.signal.aborted || ehCancelamento(falha)) return;
        setResultado({ termo, itens: null });
      });
    return () => controle.abort();
  }, [termo, semEscolha]);

  const idAjuda = `${idCampo}-ajuda`;
  const idErro = `${idCampo}-erro`;

  if (!semEscolha) {
    const familia = escolhido.base;
    return (
      <div className="space-y-2 min-w-0">
        <p className="rounded-button border border-border-subtle p-3 text-sm text-text-main break-words">
          <span className="font-bold">Insumo:</span> {escolhido.nome}
          {!escolhido.ativo && ' (desativado)'}
          <span className={`block ${CLASSE_AJUDA}`}>{NOME_FAMILIA[familia]}</span>
        </p>
        {!desabilitado && (
          <button type="button" onClick={onTrocar} className={CLASSE_BOTAO_PEQUENO}>
            Trocar insumo
          </button>
        )}
        {erro && <p id={idErro} role="alert" className="text-sm font-bold text-danger">{erro}</p>}
      </div>
    );
  }

  const carregando = resultado === null || resultado.termo !== termo;
  const itens = resultado !== null && resultado.termo === termo ? resultado.itens : null;

  return (
    <div className="space-y-2 min-w-0">
      <label htmlFor={idCampo} className={CLASSE_ROTULO}>Buscar insumo</label>
      <input
        id={idCampo}
        type="search"
        autoComplete="off"
        value={busca}
        disabled={desabilitado}
        onChange={(evento) => setBusca(evento.target.value)}
        aria-invalid={erro ? true : undefined}
        aria-describedby={erro ? `${idAjuda} ${idErro}` : idAjuda}
        className="w-full min-h-11 px-4 rounded-button border border-border-subtle bg-background text-text-main disabled:opacity-70"
      />
      <p id={idAjuda} className={CLASSE_AJUDA}>Digite parte do nome. Só aparecem insumos ativos.</p>
      {erro && <p id={idErro} role="alert" className="text-sm font-bold text-danger">{erro}</p>}
      {!desabilitado && carregando && <p role="status" className={CLASSE_AJUDA}>Buscando insumos...</p>}
      {!carregando && itens === null && <p role="alert" className="text-sm font-bold text-danger">{MSG_BUSCA_INSUMOS}</p>}
      {!carregando && itens !== null && itens.length === 0 && <p className="text-sm text-text-main">{MSG_SEM_INSUMOS}</p>}
      {!carregando && itens !== null && itens.length > 0 && (
        <ul aria-label="Insumos encontrados" className="space-y-2">
          {itens.map((insumo) => (
            <li key={insumo.id}>
              <button
                type="button"
                onClick={() => onEscolher(insumo)}
                className="w-full min-h-11 px-4 py-2 text-left rounded-button border border-border-subtle bg-background text-text-main"
              >
                <span className="block font-bold break-words">{insumo.nome}</span>
                <span className={CLASSE_AJUDA}>
                  {NOME_FAMILIA[insumo.unidade_base]}: use {UNIDADES_POR_BASE[insumo.unidade_base].join(' ou ')}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default SeletorInsumo;
