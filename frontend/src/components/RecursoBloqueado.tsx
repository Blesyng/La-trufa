import React from 'react';
import { Lock } from 'lucide-react';
import { nomeDoRecurso } from './recursosPlano';

interface RecursoBloqueadoProps {
  /** Código do recurso do plano (ex.: 'loja_online'). Vira um nome amigável. */
  recurso: string;
  /** Nome do plano atual da loja, como vem da API. */
  planoAtual: string;
  /** Abre a lista de planos (PlanUpgradeModal fica com quem chama). */
  onVerPlanos: () => void;
}

// Tela de bloqueio: explica em linguagem simples por que a página não abre e leva
// para os planos. Não mostra preço (isso é do modal, vindo da API).
const RecursoBloqueado: React.FC<RecursoBloqueadoProps> = ({ recurso, planoAtual, onVerPlanos }) => {
  const nome = nomeDoRecurso(recurso);
  return (
    <section
      aria-labelledby="titulo-recurso-bloqueado"
      className="max-w-lg mx-auto bg-surface rounded-card border border-border-subtle p-8 text-center space-y-4"
    >
      <div className="mx-auto w-14 h-14 rounded-2xl bg-accent flex items-center justify-center text-accent-contrast" aria-hidden="true">
        <Lock size={26} />
      </div>
      <h1 id="titulo-recurso-bloqueado" className="text-2xl font-black text-text-main tracking-tight">
        {nome} não está no seu plano
      </h1>
      <p className="text-sm text-text-muted leading-relaxed">
        Você está no plano <strong className="text-text-main">{planoAtual}</strong>. Para usar {nome.toLowerCase()},
        veja os planos disponíveis e escolha um que inclua este recurso.
      </p>
      <button
        type="button"
        onClick={onVerPlanos}
        className="min-h-11 px-6 rounded-button bg-primary text-primary-contrast font-bold"
      >
        Ver planos
      </button>
    </section>
  );
};

export default RecursoBloqueado;
