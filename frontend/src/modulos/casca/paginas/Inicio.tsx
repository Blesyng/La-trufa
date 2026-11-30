import React from 'react';
import { CartaoMarca, TituloMarca } from '../../../componentes/marca';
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
];

const Inicio: React.FC = () => {
  const { user } = useAuth();
  const { rotas, papel } = useCasca();
  const atalhos = itensDeMenu(rotas, papel).filter((item) => item.caminho !== '/');

  return (
    <div className="space-y-8">
      <header className="space-y-1">
        <TituloMarca>Olá, {primeiroNome(user)}!</TituloMarca>
        <p className="text-sm text-text-muted">Escolha por onde começar.</p>
      </header>

      <section aria-labelledby="titulo-atalhos" className="space-y-3">
        <TituloMarca como="h2" tamanho="md" id="titulo-atalhos">Atalhos</TituloMarca>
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
                    className="flex items-center gap-3 min-h-14 p-4 rounded-card border border-border-subtle bg-surface text-text-main font-bold shadow-marca"
                  >
                    <Icone size={22} aria-hidden="true" className="text-titulo" />
                    <span>{item.rotulo}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <CartaoMarca aria-labelledby="titulo-passos" className="space-y-3">
        <TituloMarca como="h2" tamanho="md" id="titulo-passos">Primeiros passos</TituloMarca>
        <ol className="list-decimal pl-5 space-y-2 text-sm text-text-muted">
          {PASSOS.map((passo) => (
            <li key={passo}>{passo}</li>
          ))}
        </ol>
      </CartaoMarca>
    </div>
  );
};

export default Inicio;
