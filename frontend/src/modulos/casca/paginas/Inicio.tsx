import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CalendarClock, ChevronRight } from 'lucide-react';
import { BotaoPilula, CartaoMarca, TituloMarca } from '../../../componentes/marca';
import { SkeletonList } from '../../../components/ui/Skeleton';
import { useAuth } from '../../../context/AuthContextValue';
import { mensagemDeErro } from '../../../utils/apiError';
import { reais } from '../../custos/moeda';
import { buscarInicio, type EncomendaProxima, type InicioDados, type VendasResumo } from '../../relatorios/api';
import { primeiroNome } from '../perfil';

// Início da Camila: como está o dia e o mês, num olhar. Os números vêm de GET /relatorios/inicio
// (o servidor calcula). Ordem pensada no dia dela: Vender, encomendas de hoje e amanhã, estoque baixo, números.
// Atendente vê as encomendas e as vendas, sem lucro nem horas.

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

const QUANDO: Record<EncomendaProxima['quando'], string> = { hoje: 'Hoje', amanha: 'Amanhã' };

const Encomendas: React.FC<{ encomendas: InicioDados['encomendas'] }> = ({ encomendas }) => (
  <section aria-labelledby="titulo-encomendas" className="space-y-3 rounded-card border-2 border-coral-claro bg-surface p-4">
    <h2 id="titulo-encomendas" className="flex items-center gap-2 text-base font-extrabold text-text-main">
      <CalendarClock size={20} aria-hidden="true" className="text-vinho" />
      Encomendas de hoje e amanhã
      {encomendas.total > 0 && <span className="rounded-pilula bg-vinho px-2.5 py-0.5 text-xs text-white" data-testid="encomendas-total">{encomendas.total}</span>}
    </h2>
    {encomendas.itens.length === 0 ? (
      <p className="text-sm text-text-muted" data-testid="encomendas-vazio">Nenhuma encomenda para hoje nem para amanhã.</p>
    ) : (
      <ul className="divide-y divide-border-subtle">
        {encomendas.itens.map((e) => (
          <li key={e.id} className="space-y-0.5 py-2 first:pt-0 last:pb-0">
            <p className="text-sm font-extrabold text-titulo">
              {QUANDO[e.quando]} às {e.hora}
              <span className="font-bold text-text-main"> · {e.cliente}</span>
            </p>
            {e.resumo && <p className="break-words text-sm text-text-muted">{e.resumo}</p>}
          </li>
        ))}
      </ul>
    )}
    {encomendas.total > encomendas.itens.length && (
      <p className="text-xs text-text-muted">E mais {encomendas.total - encomendas.itens.length} {encomendas.total - encomendas.itens.length === 1 ? 'encomenda' : 'encomendas'}.</p>
    )}
    <BotaoPilula to="/encomendas?filtro=hoje" variante="secundaria">Ver todas</BotaoPilula>
  </section>
);

const Painel: React.FC<{ dados: InicioDados }> = ({ dados }) => {
  const lucro = dados.lucro_liquido_mes_centavos;
  const porHora = dados.lucro_por_hora_centavos;
  const { gerados, validados } = dados.fidelidade;
  return (
    <>
      <Encomendas encomendas={dados.encomendas} />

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

      {lucro !== undefined && (
        <Link
          to="/financeiro"
          className="block min-h-12 space-y-1 rounded-card bg-vinho p-5 text-white shadow-marca"
        >
          <span className="flex items-center justify-between gap-2">
            <span id="titulo-lucro" className="text-xs font-extrabold uppercase tracking-wider text-coral-claro">Lucro do mês</span>
            <ChevronRight size={20} aria-hidden="true" className="text-coral-claro" />
          </span>
          <span className="block font-marca text-4xl leading-tight text-dourado" data-testid="lucro-mes">{reais(lucro)}</span>
          <span className="block text-xs text-creme">
            {lucro < 0 ? 'No vermelho: o que entrou ainda não cobriu os custos e taxas.' : 'Depois de ingredientes, taxas, entrega, utensílios e contas. Toque para ver a conta.'}
          </span>
        </Link>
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
    </>
  );
};

export default Inicio;
