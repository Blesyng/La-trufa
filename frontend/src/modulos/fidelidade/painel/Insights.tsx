import { CartaoMarca } from '../../../componentes/marca';
import { lerInsights, type SaborVendido } from '../api';
import { dataCurta, nomeCanal } from '../formatacao';
import { BotaoWhats, Estado } from './ui';
import { useCarga } from './useCarga';

function Barras({ itens }: { itens: SaborVendido[] }) {
  const max = Math.max(1, ...itens.map((i) => i.quantidade));
  return (
    <ol className="space-y-2">
      {itens.map((i) => (
        <li key={i.sabor} className="text-sm">
          <div className="flex justify-between font-semibold"><span>{i.sabor}</span><span>{i.quantidade}</span></div>
          <div className="h-2.5 overflow-hidden rounded-full bg-creme"><div className="h-full rounded-full bg-vinho" style={{ width: `${(i.quantidade / max) * 100}%` }} /></div>
        </li>
      ))}
    </ol>
  );
}

export default function Insights() {
  const { dados, erro, carregando } = useCarga(lerInsights);
  const canais = Object.entries(dados?.sabores_por_canal ?? {});

  return (
    <Estado carregando={carregando} erro={erro}>
      <div className="space-y-4">
        <CartaoMarca como="section" aria-labelledby="ins-sabores">
          <h3 id="ins-sabores" className="font-marca text-xl text-titulo">Sabores mais vendidos</h3>
          <p className="mb-3 text-xs text-text-muted">Das vendas que geraram código de fidelidade.</p>
          {dados?.sabores_geral.length ? <Barras itens={dados.sabores_geral} /> : <p className="text-sm text-text-muted">Ainda sem vendas com código.</p>}
          {dados?.sabores_etiquetas && dados.sabores_etiquetas.length > 0 && (
            <div className="mt-4">
              <h4 className="mb-2 text-sm font-bold text-titulo">Pelas etiquetas que os clientes cadastraram</h4>
              <Barras itens={dados.sabores_etiquetas} />
            </div>
          )}
          {canais.map(([canal, itens]) => (
            <div key={canal} className="mt-4">
              <h4 className="mb-2 text-sm font-bold text-titulo">Só no {nomeCanal(canal)}</h4>
              <Barras itens={itens} />
            </div>
          ))}
        </CartaoMarca>

        <CartaoMarca como="section" aria-labelledby="ins-perto">
          <h3 id="ins-perto" className="font-marca text-xl text-titulo">Perto do prêmio</h3>
          {dados?.perto_do_premio.length ? (
            <ul className="mt-3 space-y-3">
              {dados.perto_do_premio.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3">
                  <div className="min-w-0"><p className="truncate font-bold">{c.nome}</p><p className="text-xs text-text-muted">{c.selos_atuais} de {dados.selos_necessarios} · falta{c.faltam > 1 ? 'm' : ''} {c.faltam}</p></div>
                  <BotaoWhats whatsapp={c.whatsapp} texto={`Oi, ${c.nome.split(' ')[0]}! ${c.faltam > 1 ? `Faltam só ${c.faltam} compras` : 'Falta só 1 compra'} para o seu dindin grátis no Cartão Fidelidade La Truffa \u{1F36B}`} />
                </li>
              ))}
            </ul>
          ) : <p className="mt-2 text-sm text-text-muted">Ninguém com {(dados?.selos_necessarios ?? 10) - 2} ou {(dados?.selos_necessarios ?? 10) - 1} selos agora.</p>}
        </CartaoMarca>

        <CartaoMarca como="section" aria-labelledby="ins-sumidos">
          <h3 id="ins-sumidos" className="font-marca text-xl text-titulo">Clientes sumidos</h3>
          <p className="text-xs text-text-muted">Sem comprar há mais de 30 dias.</p>
          {dados?.sumidos.length ? (
            <ul className="mt-3 space-y-3">
              {dados.sumidos.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3">
                  <div className="min-w-0"><p className="truncate font-bold">{c.nome}</p><p className="text-xs text-text-muted">{c.selos_atuais} selos · visto em {dataCurta(c.ultima_atividade)}</p></div>
                  <BotaoWhats whatsapp={c.whatsapp} texto={c.texto_whatsapp} rotulo="Chamar" />
                </li>
              ))}
            </ul>
          ) : <p className="mt-2 text-sm text-text-muted">Nenhum cliente sumido. Tudo em dia.</p>}
        </CartaoMarca>
      </div>
    </Estado>
  );
}
