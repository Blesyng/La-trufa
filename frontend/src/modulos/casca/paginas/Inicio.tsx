import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { BotaoPilula, CartaoMarca, TituloMarca } from '../../../componentes/marca';
import { SkeletonList } from '../../../components/ui/Skeleton';
import { useAuth } from '../../../context/AuthContextValue';
import { mensagemDeErro } from '../../../utils/apiError';
import { reais } from '../../custos/moeda';
import { buscarInicio, type InicioDados, type VendasResumo } from '../../relatorios/api';
import { primeiroNome } from '../perfil';

// Início da Camila: como está o dia e o mês, num olhar. Os números vêm de GET /relatorios/inicio
// (o servidor calcula). Atendente recebe só vendas, sem lucro nem horas.

const Etiqueta: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="text-xs font-extrabold uppercase tracking-wider text-text-muted">{children}</p>
);

const CartaoVendas: React.FC<{ titulo: string; vendas: VendasResumo }> = ({ titulo, vendas }) => (
  <CartaoMarca compacto className="space-y-1">
    <Etiqueta>{titulo}</Etiqueta>
    <p className="font-marca text-2xl leading-tight text-titulo">{reais(vendas.faturamento_centavos)}</p>
    <p className="text-xs text-text-muted">
      {vendas.pedidos} {vendas.pedidos === 1 ? 'venda' : 'vendas'} · {vendas.unidades} {vendas.unidades === 1 ? 'dindin' : 'dindins'}
    </p>
  </CartaoMarca>
);

const Inicio: React.FC = () => {
  const { user } = useAuth();
  const [dados, setDados] = useState<InicioDados | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let ativo = true;
    buscarInicio()
      .then((d) => {
        if (ativo) setDados(d);
      })
      .catch((e) => {
        if (ativo) setErro(mensagemDeErro(e, 'Não foi possível carregar os números agora.'));
      });
    return () => {
      ativo = false;
    };
  }, []);

  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <TituloMarca>Olá, {primeiroNome(user)}!</TituloMarca>
        <p className="text-sm text-text-muted">Veja como está o seu dia e o seu mês.</p>
      </header>

      <BotaoPilula to="/vender" className="min-h-14 text-lg">Vender</BotaoPilula>

      {erro ? (
        <p role="alert" className="rounded-card border-2 border-danger bg-surface p-4 text-sm font-bold text-text-main">{erro}</p>
      ) : !dados ? (
        <SkeletonList count={3} />
      ) : (
        <Painel dados={dados} />
      )}
    </div>
  );
};

const Painel: React.FC<{ dados: InicioDados }> = ({ dados }) => {
  const lucro = dados.lucro_liquido_mes_centavos;
  const porHora = dados.lucro_por_hora_centavos;
  const { gerados, validados } = dados.fidelidade;
  return (
    <>
      {lucro !== undefined && (
        <section aria-labelledby="titulo-lucro" className="space-y-1 rounded-card bg-vinho p-5 text-white shadow-marca">
          <h2 id="titulo-lucro" className="text-xs font-extrabold uppercase tracking-wider text-coral-claro">Lucro líquido do mês</h2>
          <p className="font-marca text-4xl leading-tight text-dourado" data-testid="lucro-mes">{reais(lucro)}</p>
          <p className="text-xs text-creme">
            {lucro < 0 ? 'No vermelho: o que entrou ainda não cobriu os custos e taxas.' : 'Depois de ingredientes, taxas, entrega e mensalidade da 99.'}
          </p>
        </section>
      )}

      <div className="grid grid-cols-2 gap-3">
        <CartaoVendas titulo="Vendas de hoje" vendas={dados.vendas_hoje} />
        <CartaoVendas titulo="Vendas do mês" vendas={dados.vendas_mes} />

        {lucro !== undefined && (
          <CartaoMarca compacto className="space-y-1">
            <Etiqueta>Lucro por hora</Etiqueta>
            <p className="font-marca text-2xl leading-tight text-titulo" data-testid="lucro-hora">
              {porHora === null || porHora === undefined ? '—' : reais(porHora)}
            </p>
            <p className="text-xs text-text-muted">
              {dados.horas_trabalhadas_mes ? `em ${String(dados.horas_trabalhadas_mes).replace('.', ',')} h de preparo` : 'sem horas de preparo no mês'}
            </p>
          </CartaoMarca>
        )}

        <CartaoMarca compacto className="space-y-1">
          <Etiqueta>Sabor campeão</Etiqueta>
          <p className="text-lg font-extrabold leading-tight text-titulo" data-testid="sabor-campeao">{dados.sabor_campeao?.nome ?? '—'}</p>
          <p className="text-xs text-text-muted">
            {dados.sabor_campeao ? `${dados.sabor_campeao.unidades} vendidos no mês` : 'ainda sem vendas no mês'}
          </p>
        </CartaoMarca>

        <CartaoMarca compacto className="col-span-2 space-y-1">
          <Etiqueta>Fidelidade no mês</Etiqueta>
          <p className="text-base font-extrabold text-titulo" data-testid="fidelidade-mes">
            {validados} {validados === 1 ? 'código validado' : 'códigos validados'} de {gerados} {gerados === 1 ? 'gerado' : 'gerados'}
          </p>
          <Link to="/fidelidade-painel" className="inline-flex min-h-12 items-center text-sm font-bold text-titulo underline">Abrir fidelidade</Link>
        </CartaoMarca>
      </div>

      {dados.alertas_estoque.length > 0 && (
        <section aria-labelledby="titulo-estoque" className="space-y-3 rounded-card border-2 border-danger bg-surface p-4">
          <h2 id="titulo-estoque" className="flex items-center gap-2 text-base font-extrabold text-text-main">
            <AlertTriangle size={20} aria-hidden="true" className="text-danger" />
            Estoque baixo
          </h2>
          <ul className="space-y-1 text-sm text-text-main">
            {dados.alertas_estoque.map((a) => (
              <li key={a.id}>{a.nome}</li>
            ))}
          </ul>
          <BotaoPilula to="/despensa" variante="secundaria">Ver na Despensa</BotaoPilula>
        </section>
      )}
    </>
  );
};

export default Inicio;
