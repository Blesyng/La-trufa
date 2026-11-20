import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../../context/AuthContextValue';
import { useCasca } from '../contextos';
import { itensDeMenu } from '../menu';
import { primeiroNome } from '../perfil';

// Primeiros passos: lista fixa, sem dado da loja. Só orienta o começo de uso.
const PASSOS = [
  'Cadastre os insumos que você compra, com o preço e o tamanho da embalagem.',
  'Monte suas receitas: o sistema calcula o custo e a margem de cada uma.',
  'Crie os produtos que você vende e defina o preço com a margem mínima.',
  'Convide quem trabalha com você em Equipe (disponível para dono e gerente).',
];

const Inicio: React.FC = () => {
  const { user } = useAuth();
  const { rotas, papel } = useCasca();
  const atalhos = itensDeMenu(rotas, papel).filter((item) => item.caminho !== '/');

  return (
    <div className="space-y-8">
      <header className="space-y-1">
        <h1 className="text-2xl md:text-3xl font-black tracking-tight text-text-main">
          Olá, {primeiroNome(user)}!
        </h1>
        <p className="text-sm text-text-muted">Escolha por onde começar.</p>
      </header>

      <section aria-labelledby="titulo-atalhos" className="space-y-3">
        <h2 id="titulo-atalhos" className="text-lg font-black text-text-main">Atalhos</h2>
        {atalhos.length === 0 ? (
          <p className="text-sm text-text-muted">Nenhum módulo disponível para o seu perfil.</p>
        ) : (
          <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {atalhos.map((item) => {
              const Icone = item.icone;
              return (
                <li key={item.caminho}>
                  <Link
                    to={item.caminho}
                    className="flex items-center gap-3 min-h-11 p-4 rounded-card border border-border-subtle bg-surface text-text-main font-bold"
                  >
                    <Icone size={22} aria-hidden="true" />
                    <span>{item.rotulo}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="titulo-passos" className="space-y-3">
        <h2 id="titulo-passos" className="text-lg font-black text-text-main">Primeiros passos</h2>
        <ol className="list-decimal pl-5 space-y-2 text-sm text-text-muted">
          {PASSOS.map((passo) => (
            <li key={passo}>{passo}</li>
          ))}
        </ol>
      </section>
    </div>
  );
};

export default Inicio;
