import React from 'react';
import { formatDate } from '../../utils/format';
import { useAssinatura, useCasca } from './contextos';

// Faixa discreta no topo: teste grátis em andamento ou teste encerrado. Some nos demais casos.
const FaixaPlano: React.FC = () => {
  const assinatura = useAssinatura();
  const { abrirPlanos } = useCasca();

  if (assinatura.status !== 'pronto' || !assinatura.assinatura) return null;
  const { situacao, trial_ate: trialAte } = assinatura.assinatura;

  if (situacao === 'trial') {
    const texto = trialAte ? `Teste grátis até ${formatDate(trialAte).slice(0, 5)}` : 'Teste grátis em andamento';
    return (
      <div role="status" className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-accent text-accent-contrast text-sm font-bold">
        <span>{texto}</span>
        <button type="button" onClick={() => abrirPlanos(null)} className="min-h-11 px-3 underline font-bold">
          Ver planos
        </button>
      </div>
    );
  }

  if (situacao === 'trial_expirado') {
    return (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-primary text-primary-contrast text-sm font-bold">
        <span>Seu teste grátis terminou. Escolha um plano para continuar usando tudo.</span>
        <button type="button" onClick={() => abrirPlanos(null)} className="min-h-11 px-3 underline font-bold">
          Ver planos
        </button>
      </div>
    );
  }

  return null;
};

export default FaixaPlano;
