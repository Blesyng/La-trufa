import React from 'react';
import Modal from './Modal';
import { formatCurrency } from '../utils/format';
import { nomeDoRecurso, precoParaExibir, type PlanoResumo } from './recursosPlano';

export interface PlanUpgradeModalProps {
  aberto: boolean;
  onFechar: () => void;
  /** Lista vinda de GET /api/planos. */
  planos: PlanoResumo[];
  carregando: boolean;
  erro: boolean;
  onTentarNovamente: () => void;
  /** Código do plano atual da loja (marca "Seu plano atual"). */
  planoAtualCodigo: string | null;
  /** Recurso que motivou a abertura, se houver. */
  recursoSolicitado: string | null;
}

// Modal de planos. Não guarda preço: cada valor vem de preco_centavos da API.
const PlanUpgradeModal: React.FC<PlanUpgradeModalProps> = ({
  aberto,
  onFechar,
  planos,
  carregando,
  erro,
  onTentarNovamente,
  planoAtualCodigo,
  recursoSolicitado,
}) => (
  <Modal open={aberto} onClose={onFechar} label="Escolha um plano">
    <div className="p-6 md:p-8 space-y-5">
      <header className="space-y-2">
        <h2 className="text-xl font-black text-text-main tracking-tight">Escolha um plano</h2>
        {recursoSolicitado && (
          <p className="text-sm text-text-muted">
            Para usar {nomeDoRecurso(recursoSolicitado).toLowerCase()}, escolha um plano que inclua este recurso.
          </p>
        )}
      </header>

      {carregando && (
        <p role="status" className="text-sm text-text-muted">Carregando os planos...</p>
      )}

      {!carregando && erro && (
        <div className="space-y-3">
          <p role="alert" className="text-sm text-text-main">Não foi possível carregar os planos agora.</p>
          <button
            type="button"
            onClick={onTentarNovamente}
            className="min-h-11 px-5 rounded-button border border-border-subtle text-text-main font-bold"
          >
            Tentar de novo
          </button>
        </div>
      )}

      {!carregando && !erro && planos.length === 0 && (
        <p className="text-sm text-text-muted">Nenhum plano disponível no momento.</p>
      )}

      {!carregando && !erro && planos.length > 0 && (
        <ul className="space-y-3">
          {planos.map((plano) => {
            const atual = plano.codigo === planoAtualCodigo;
            const incluiRecurso = recursoSolicitado ? plano.recursos.includes(recursoSolicitado) : null;
            return (
              <li
                key={plano.codigo}
                className={`rounded-card border p-5 space-y-2 ${atual ? 'border-primary' : 'border-border-subtle'} bg-background`}
              >
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-lg font-black text-text-main">{plano.nome}</h3>
                  {atual && (
                    <span className="text-xs font-bold text-primary whitespace-nowrap">Seu plano atual</span>
                  )}
                </div>
                <p className="text-base font-bold text-text-main">
                  {precoParaExibir(plano.preco_centavos, formatCurrency)}
                </p>
                {incluiRecurso !== null && (
                  <p className="text-xs text-text-muted">
                    {incluiRecurso ? 'Inclui este recurso.' : 'Não inclui este recurso.'}
                  </p>
                )}
                {plano.recursos.length > 0 && (
                  <p className="text-xs text-text-muted">
                    Inclui: {plano.recursos.map((codigo) => nomeDoRecurso(codigo)).join(', ')}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <div className="flex justify-end">
        <button
          type="button"
          onClick={onFechar}
          className="min-h-11 px-5 rounded-button border border-border-subtle text-text-main font-bold"
        >
          Fechar
        </button>
      </div>
    </div>
  </Modal>
);

export default PlanUpgradeModal;
