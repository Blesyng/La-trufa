import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Plus, Search, Snowflake } from 'lucide-react';
import { BotaoPilula, CampoPilula, CartaoMarca, TituloMarca } from '../../../componentes/marca';
import { SkeletonList } from '../../../components/ui/Skeleton';
import { useCasca } from '../../casca/contextos';
import { listarProdutos, type ProdutoResumo } from '../api';
import { reais } from '../moeda';
import FotoSabor from '../componentes/FotoSabor';

// Produtos/Sabores: lista em cartões com foto, nome, preço no WhatsApp e na 99 e o lucro por
// unidade em cada canal. É daqui que a Venda rápida puxa os sabores (GET /api/produtos).

function Lucro({ rotulo, preco, lucro }: { rotulo: string; preco: number; lucro: number | null }) {
  const ruim = lucro !== null && lucro <= 0;
  return (
    <div className="rounded-card bg-creme-claro px-3 py-2 text-vinho-escuro">
      <dt className="text-xs font-bold">{rotulo}</dt>
      <dd className="text-base font-extrabold">{reais(preco)}</dd>
      <dd className={`text-xs font-bold ${ruim ? 'text-danger' : ''}`}>
        {lucro === null ? (
          'sem custo'
        ) : (
          <span className="inline-flex items-center gap-1">
            {ruim && <AlertTriangle size={12} aria-hidden="true" />}
            lucro {reais(lucro)}
          </span>
        )}
      </dd>
    </div>
  );
}

const Sabores: React.FC = () => {
  const { papel } = useCasca();
  const podeEscrever = papel === 'owner' || papel === 'manager';
  const [produtos, setProdutos] = useState<ProdutoResumo[] | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [tentativa, setTentativa] = useState(0);
  const [busca, setBusca] = useState('');

  useEffect(() => {
    const controle = new AbortController();
    listarProdutos(controle.signal)
      .then((lista) => {
        setProdutos(lista);
        setFalhou(false);
      })
      .catch(() => {
        if (!controle.signal.aborted) setFalhou(true);
      });
    return () => controle.abort();
  }, [tentativa]);

  const filtrados = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return (produtos ?? []).filter((p) => termo === '' || p.nome.toLowerCase().includes(termo));
  }, [produtos, busca]);

  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <TituloMarca>Cardápio e preços</TituloMarca>
        <p className="text-sm text-text-muted">O que você vende, por quanto, e quanto sobra em cada canal.</p>
      </header>

      {podeEscrever && (
        <BotaoPilula to="/sabores/novo" icone={<Plus size={20} aria-hidden="true" />}>Novo sabor</BotaoPilula>
      )}

      <CampoPilula
        id="sabores-busca"
        type="search"
        rotulo="Buscar sabor"
        placeholder="Buscar sabor"
        icone={<Search size={20} />}
        autoComplete="off"
        value={busca}
        onChange={(e) => setBusca(e.target.value)}
      />

      {falhou && (
        <CartaoMarca className="space-y-3">
          <p role="alert" className="text-sm font-bold text-text-main">Não foi possível carregar os sabores.</p>
          <BotaoPilula variante="secundaria" seta={false} onClick={() => setTentativa((t) => t + 1)}>Tentar de novo</BotaoPilula>
        </CartaoMarca>
      )}
      {produtos === null && !falhou && <SkeletonList count={3} />}

      {produtos !== null && produtos.length === 0 && (
        <CartaoMarca className="space-y-2">
          <p className="text-sm text-text-main">Nenhum sabor cadastrado ainda.</p>
          <p className="text-sm text-text-muted">Cadastre os insumos, monte a receita e crie o sabor ligado a ela.</p>
        </CartaoMarca>
      )}

      {produtos !== null && produtos.length > 0 && filtrados.length === 0 && (
        <p className="text-sm text-text-muted">Nenhum sabor com este nome.</p>
      )}

      <ul className="space-y-3">
        {filtrados.map((p) => {
          const alerta = (p.lucro_99food_centavos !== null && p.lucro_99food_centavos <= 0) ||
            (p.lucro_whatsapp_centavos !== null && p.lucro_whatsapp_centavos <= 0);
          const estoqueBaixo = p.estoque_minimo > 0 && p.saldo_unidades <= p.estoque_minimo;
          return (
            <li key={p.id}>
              <Link
                to={`/sabores/${p.id}`}
                aria-label={`Abrir ficha de ${p.nome}`}
                className="block rounded-card focus-visible:outline-2 focus-visible:outline-vinho"
              >
                <CartaoMarca como="article" compacto className={`space-y-3 ${alerta ? 'border-2 border-danger' : ''}`}>
                  <div className="flex items-center gap-3">
                    <FotoSabor foto={p.foto} nome={p.nome} />
                    <div className="min-w-0 flex-1">
                      <h3 className="break-words text-lg font-extrabold text-titulo">{p.nome}</h3>
                      <p className="text-xs font-bold text-text-muted">{p.categoria ?? 'Sem receita'}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <span
                          data-estoque-baixo={estoqueBaixo ? 'true' : undefined}
                          className={`inline-flex items-center gap-1 rounded-pilula border px-2.5 py-0.5 text-xs font-extrabold ${
                            estoqueBaixo
                              ? 'border-danger bg-danger text-danger-contrast'
                              : 'border-border-subtle bg-background text-text-main'
                          }`}
                        >
                          <span className="inline-flex items-center gap-1">
                            <Snowflake size={14} aria-hidden="true" />
                            {`${p.saldo_unidades} no freezer`}
                          </span>
                          {estoqueBaixo && <span>· repor</span>}
                        </span>
                      </div>
                    </div>
                    {alerta && <AlertTriangle aria-label="Atenção: lucro baixo ou negativo" size={22} className="shrink-0 text-danger" />}
                  </div>
                  <dl className="grid grid-cols-2 gap-2">
                    <Lucro rotulo="WhatsApp" preco={p.preco_centavos} lucro={p.lucro_whatsapp_centavos} />
                    <Lucro rotulo="99Food" preco={p.preco_99food_efetivo_centavos} lucro={p.lucro_99food_centavos} />
                  </dl>
                </CartaoMarca>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

export default Sabores;
