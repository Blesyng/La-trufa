import React, { useEffect, useState } from 'react';
import { CampoPilula, CartaoMarca, TituloMarca } from '../../componentes/marca';
import { SkeletonList } from '../../components/ui/Skeleton';
import { mensagemDeErro } from '../../utils/apiError';
import { reais, percentual } from '../custos/moeda';
import Pilulas from '../vendas/Pilulas';
import { buscarCanais, type CanalRelatorio, type RelatorioCanais } from './api';
import { dataParaExibir, periodoDe, type TipoPeriodo } from './periodo';
import PainelDinheiro from './PainelDinheiro';
import Simulador from './Simulador';
import { fraseDoVeredito } from './veredito';

// "A 99 compensa?": compara a 99Food com as vendas diretas (WhatsApp e balcão) no período, com veredito em linguagem simples,
// números por canal, por sabor e um simulador. Taxas são as do dia de cada venda.

type CanalSabor = 'whatsapp' | 'balcao' | '99food';

const DIAS: { valor: TipoPeriodo; rotulo: string }[] = [
  { valor: '7', rotulo: '7 dias' },
  { valor: '15', rotulo: '15 dias' },
  { valor: '30', rotulo: '30 dias' },
];
const PERIODOS: { valor: TipoPeriodo; rotulo: string }[] = [
  { valor: 'mes', rotulo: 'Este mês' },
  { valor: 'passado', rotulo: 'Mês passado' },
  { valor: 'personalizado', rotulo: 'Escolher' },
];

const Relatorios: React.FC = () => {
  const [tipo, setTipo] = useState<TipoPeriodo>('mes');
  const [de, setDe] = useState('');
  const [ate, setAte] = useState('');
  // O resultado guarda a chave do período a que pertence: período novo = ainda carregando.
  const [resultado, setResultado] = useState<{ chave: string; relatorio: RelatorioCanais | null; erro: string | null } | null>(null);
  const [canalSabor, setCanalSabor] = useState<CanalSabor>('whatsapp');

  const fixo = periodoDe(tipo);
  const periodo = fixo ?? (de && ate && de <= ate ? { de, ate } : null);

  const chave = periodo ? `${periodo.de}|${periodo.ate}` : '';
  const atual = resultado && resultado.chave === chave ? resultado : null;
  const relatorio = atual?.relatorio ?? null;
  const erro = atual?.erro ?? null;

  useEffect(() => {
    if (!periodo) return;
    let ativo = true;
    buscarCanais(periodo.de, periodo.ate)
      .then((r) => {
        if (ativo) setResultado({ chave, relatorio: r, erro: null });
      })
      .catch((e) => {
        if (ativo) setResultado({ chave, relatorio: null, erro: mensagemDeErro(e, 'Não foi possível carregar o relatório agora.') });
      });
    return () => {
      ativo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave]);

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <TituloMarca>Relatórios</TituloMarca>
        <p className="text-sm text-text-muted">Para onde foi o dinheiro, descontos, taxas da 99 e quanto sobra em cada canal.</p>
      </header>

      <div className="space-y-2">
        <Pilulas rotulo="Últimos dias" opcoes={DIAS} valor={tipo} onChange={setTipo} />
        <Pilulas rotulo="Período" opcoes={PERIODOS} valor={tipo} onChange={setTipo} />
      </div>

      {tipo === 'personalizado' && (
        <div className="grid grid-cols-1 gap-3">
          <CampoPilula id="rel-de" rotulo="De" rotuloVisivel type="date" value={de} onChange={(e) => setDe(e.target.value)} />
          <CampoPilula id="rel-ate" rotulo="Até" rotuloVisivel type="date" value={ate} onChange={(e) => setAte(e.target.value)} />
          {de && ate && de > ate && <p role="alert" className="px-4 text-sm font-bold text-danger">A data inicial é depois da final.</p>}
        </div>
      )}

      {periodo && <PainelDinheiro de={periodo.de} ate={periodo.ate} />}

      {!periodo ? (
        <p className="text-sm text-text-muted">Escolha a data inicial e a final para ver o relatório.</p>
      ) : erro ? (
        <p role="alert" className="rounded-card border-2 border-danger bg-surface p-4 text-sm font-bold text-text-main">{erro}</p>
      ) : !relatorio ? (
        <SkeletonList count={3} />
      ) : (
        <Conteudo relatorio={relatorio} canalSabor={canalSabor} onCanalSabor={setCanalSabor} />
      )}
    </div>
  );
};

const Conteudo: React.FC<{
  relatorio: RelatorioCanais;
  canalSabor: CanalSabor;
  onCanalSabor: (c: CanalSabor) => void;
}> = ({ relatorio, canalSabor, onCanalSabor }) => {
  const frase = fraseDoVeredito(relatorio.veredito);
  const sabores = relatorio.canais[canalSabor].sabores;
  return (
    <>
      <section aria-labelledby="titulo-veredito" className="space-y-2 rounded-card bg-vinho p-5 text-white shadow-marca">
        <h2 id="titulo-veredito" className="text-xs font-extrabold uppercase tracking-wider text-creme">
          A 99 compensa? · {dataParaExibir(relatorio.de)} a {dataParaExibir(relatorio.ate)}
        </h2>
        <p className="text-lg font-bold leading-snug" data-testid="veredito">{frase.texto}</p>
        {frase.detalhe && (
          <p className="rounded-pilula bg-dourado px-4 py-2 text-sm font-bold text-tinta" data-testid="veredito-detalhe">{frase.detalhe}</p>
        )}
      </section>

      <CartaoCanal titulo="WhatsApp" canal={relatorio.canais.whatsapp} tipo="whatsapp" />
      <CartaoCanal titulo="Balcão" canal={relatorio.canais.balcao} tipo="balcao" />
      <CartaoCanal titulo="99Food" canal={relatorio['canais']['99food']} tipo="99food" />

      <section aria-labelledby="titulo-sabores" className="space-y-3">
        <TituloMarca como="h2" tamanho="md" id="titulo-sabores">Por sabor</TituloMarca>
        <Pilulas
          rotulo="Canal dos sabores"
          opcoes={[{ valor: 'whatsapp', rotulo: 'WhatsApp' }, { valor: 'balcao', rotulo: 'Balcão' }, { valor: '99food', rotulo: '99Food' }]}
          valor={canalSabor}
          onChange={onCanalSabor}
        />
        {sabores.length === 0 ? (
          <p className="text-sm text-text-muted">Nenhuma venda neste canal no período.</p>
        ) : (
          <ul className="space-y-2">
            {sabores.map((s) => (
              <li key={s.nome}>
                <CartaoMarca compacto como="div" className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-bold text-text-main">{s.nome}</p>
                    <p className="text-xs text-text-muted">{s.unidades} un. · margem {s.margem_bp === null ? '—' : percentual(s.margem_bp / 100)}</p>
                  </div>
                  <div className="text-right">
                    <p className={`text-base font-extrabold ${s.lucro_liquido_centavos < 0 ? 'text-danger' : 'text-titulo'}`}>{reais(s.lucro_liquido_centavos)}</p>
                    <p className="text-xs text-text-muted">{s.lucro_por_unidade_centavos === null ? '—' : `${reais(s.lucro_por_unidade_centavos)} por un.`}</p>
                  </div>
                </CartaoMarca>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Simulador key={`${relatorio.de}-${relatorio.ate}`} relatorio={relatorio} />

      <p className="px-2 text-xs text-text-muted">
        Cada venda usa as taxas do dia em que foi feita. Só entram pedidos entregues ou totalmente pagos, sem os cancelados. Por canal, o custo
        de produção inclui a sua mão de obra e o % de gás e luz da receita; contas da casa, perdas e prêmios ficam só no quadro do topo.
      </p>
    </>
  );
};

const Linha: React.FC<{ rotulo: string; valor: string; negativo?: boolean }> = ({ rotulo, valor, negativo }) => (
  <div className="flex items-baseline justify-between gap-3 py-1.5">
    <dt className="text-sm text-text-muted">{rotulo}</dt>
    <dd className={`text-sm font-bold ${negativo ? 'text-danger' : 'text-text-main'}`}>{valor}</dd>
  </div>
);

const CartaoCanal: React.FC<{ titulo: string; canal: CanalRelatorio; tipo: CanalSabor }> = ({ titulo, canal, tipo }) => {
  const id = `canal-${tipo}`;
  const lucroNegativo = canal.lucro_liquido_centavos < 0;
  return (
    <CartaoMarca aria-labelledby={id} className="space-y-3">
      <TituloMarca como="h2" tamanho="md" id={id}>{titulo}</TituloMarca>
      {canal.pedidos === 0 ? (
        <p className="text-sm text-text-muted">Nenhuma venda neste canal no período.</p>
      ) : (
        <>
          <div className="rounded-card bg-creme p-3 text-tinta">
            <p className="text-xs font-extrabold uppercase tracking-wider">Lucro líquido</p>
            <p className={`font-marca text-3xl ${lucroNegativo ? 'text-danger' : 'text-vinho'}`}>{reais(canal.lucro_liquido_centavos)}</p>
            <p className="text-sm font-bold">
              {canal.lucro_por_unidade_centavos === null ? '—' : `${reais(canal.lucro_por_unidade_centavos)} por dindin`}
              {' · '}margem {canal.margem_bp === null ? '—' : percentual(canal.margem_bp / 100)}
            </p>
          </div>
          <dl className="divide-y divide-border-subtle">
            <Linha rotulo="Pedidos" valor={String(canal.pedidos)} />
            <Linha rotulo="Unidades" valor={String(canal.unidades)} />
            <Linha rotulo="Faturamento" valor={reais(canal.faturamento_centavos)} />
            <Linha rotulo="Custo de produção" valor={`-${reais(canal.custo_producao_centavos)}`} />
            {tipo === '99food' ? (
              <>
                <Linha rotulo="Taxas e cupom da 99" valor={`-${reais(canal.taxas_99_centavos)}`} />
                <Linha rotulo="Mensalidade da 99" valor={`-${reais(canal.mensalidade_99_centavos)}`} />
              </>
            ) : (
              <>
                <Linha rotulo="Taxa de cartão" valor={`-${reais(canal.taxa_cartao_centavos)}`} />
                {tipo === 'whatsapp' && <Linha rotulo="Entrega própria" valor={`-${reais(canal.entrega_propria_centavos)}`} />}
              </>
            )}
          </dl>
        </>
      )}
    </CartaoMarca>
  );
};

export default Relatorios;
