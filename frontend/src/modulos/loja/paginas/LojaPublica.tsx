import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AtSign,
  Award,
  CircleCheck,
  Clock,
  ExternalLink,
  IceCreamCone,
  Info,
  MessageCircle,
  Minus,
  Plus,
  Sparkles,
  Store,
} from 'lucide-react';
import {
  BotaoPilula,
  CaldaChocolate,
  CartaoMarca,
  LogoMarca,
  OndaRodape,
  TituloMarca,
} from '../../../componentes/marca';
import { mensagemDeErro } from '../../../utils/apiError';
import type { ContatoLoja } from '../../fidelidade/api';
import {
  dinheiro,
  exibirInstagram,
  linkInstagram,
  linkWhatsapp,
  mensagemPedidoWhatsapp,
  urlFotoSegura,
  whatsappValido,
} from '../../fidelidade/formatacao';
import { lerProdutosLoja, type ProdutoLoja } from '../api';

const CONTATO_VAZIO: ContatoLoja = {
  whatsapp_loja: null,
  instagram_loja: null,
  horario_funcionamento: null,
  mensagem_cliente: null,
};

type EstadoLoja =
  | { fase: 'carregando' }
  | { fase: 'erro'; mensagem: string }
  | { fase: 'pronto'; loja: string; produtos: ProdutoLoja[]; contato: ContatoLoja };

function agruparPorCategoria(produtos: ProdutoLoja[]): { categoria: string; itens: ProdutoLoja[] }[] {
  const grupos = new Map<string, ProdutoLoja[]>();
  for (const produto of produtos) {
    const categoria = produto.categoria || 'Outros';
    const lista = grupos.get(categoria);
    if (lista) lista.push(produto);
    else grupos.set(categoria, [produto]);
  }
  return Array.from(grupos.entries()).map(([categoria, itens]) => ({ categoria, itens }));
}

function FotoProdutoLoja({ foto, nome }: { foto: string | null; nome: string }) {
  const segura = urlFotoSegura(foto);
  if (segura) {
    return (
      <img
        src={segura}
        alt={nome}
        loading="lazy"
        className="h-20 w-20 shrink-0 rounded-2xl border-2 border-dourado object-cover"
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border-2 border-dourado bg-coral-claro text-vinho"
    >
      <IceCreamCone size={32} />
    </span>
  );
}

export default function LojaPublica() {
  const [slug] = useState<string | undefined>(() => new URLSearchParams(window.location.search).get('l') ?? undefined);
  const [estado, setEstado] = useState<EstadoLoja>({ fase: 'carregando' });
  const [categoriaAtiva, setCategoriaAtiva] = useState<string>('Todas');
  const [quantidades, setQuantidades] = useState<Record<number, number>>({});

  const carregar = useCallback(() => {
    setEstado({ fase: 'carregando' });
    void lerProdutosLoja(slug).then(
      (dados) =>
        setEstado({
          fase: 'pronto',
          loja: dados.loja || 'La Truffa Doces',
          produtos: dados.produtos ?? [],
          contato: dados.contato ?? CONTATO_VAZIO,
        }),
      (erro) =>
        setEstado({
          fase: 'erro',
          mensagem: mensagemDeErro(erro, 'Não foi possível carregar o cardápio agora. Tente de novo em instantes.'),
        })
    );
  }, [slug]);

  useEffect(() => {
    let vivo = true;
    void lerProdutosLoja(slug).then(
      (dados) => {
        if (!vivo) return;
        const nomeLoja = dados.loja || 'La Truffa Doces';
        document.title = `${nomeLoja} · Cardápio`;
        setEstado({
          fase: 'pronto',
          loja: nomeLoja,
          produtos: dados.produtos ?? [],
          contato: dados.contato ?? CONTATO_VAZIO,
        });
      },
      (erro) => {
        if (!vivo) return;
        setEstado({
          fase: 'erro',
          mensagem: mensagemDeErro(erro, 'Não foi possível carregar o cardápio agora. Tente de novo em instantes.'),
        });
      }
    );
    return () => {
      vivo = false;
    };
  }, [slug]);

  const alterarQuantidade = useCallback((produtoId: number, delta: number) => {
    setQuantidades((atual) => {
      const proximo = Math.max(0, (atual[produtoId] ?? 0) + delta);
      if (proximo === 0) {
        const copia = { ...atual };
        delete copia[produtoId];
        return copia;
      }
      return { ...atual, [produtoId]: proximo };
    });
  }, []);

  const produtos = useMemo(() => (estado.fase === 'pronto' ? estado.produtos : []), [estado]);

  const categorias = useMemo(() => {
    const unicas = new Set<string>();
    for (const p of produtos) unicas.add(p.categoria || 'Outros');
    return Array.from(unicas);
  }, [produtos]);

  const produtosFiltrados = useMemo(
    () => (categoriaAtiva === 'Todas' ? produtos : produtos.filter((p) => (p.categoria || 'Outros') === categoriaAtiva)),
    [categoriaAtiva, produtos]
  );

  const grupos = useMemo(() => agruparPorCategoria(produtosFiltrados), [produtosFiltrados]);

  const selecionados = useMemo(
    () =>
      produtos
        .filter((p) => (quantidades[p.id] ?? 0) > 0)
        .map((p) => ({
          id: p.id,
          nome: p.nome,
          quantidade: quantidades[p.id] ?? 0,
          precoCentavos: p.preco_centavos,
        })),
    [produtos, quantidades]
  );

  const totalUnidades = selecionados.reduce((acc, item) => acc + item.quantidade, 0);
  const totalCentavos = selecionados.reduce((acc, item) => acc + item.precoCentavos * item.quantidade, 0);

  const linkFidelidade = slug ? `/fidelidade?l=${encodeURIComponent(slug)}` : '/fidelidade';
  const nomeLoja = estado.fase === 'pronto' ? estado.loja : 'La Truffa Doces';
  const contato = estado.fase === 'pronto' ? estado.contato : CONTATO_VAZIO;
  const whatsappSeguro = whatsappValido(contato.whatsapp_loja) ? contato.whatsapp_loja : null;
  const linkInsta = linkInstagram(contato.instagram_loja);
  const textoPedido =
    selecionados.length > 0 ? mensagemPedidoWhatsapp({ loja: nomeLoja, itens: selecionados, totalCentavos }) : '';

  return (
    <div className="relative min-h-dvh overflow-hidden bg-background text-text-main font-sans">
      <CaldaChocolate altura={72} className="absolute inset-x-0 top-0" />

      <div className="relative mx-auto flex w-full max-w-3xl min-w-0 flex-col px-4 pt-14 pb-28 sm:px-6">
        <header className="flex flex-col items-center text-center">
          <LogoMarca variante="auto" largura={176} />
          <TituloMarca como="h1" tamanho="lg" centralizado className="mt-2">
            {nomeLoja}
          </TituloMarca>
          <p className="mt-1 text-sm font-medium text-text-muted">
            Dindins Gourmet, Sorvetes &amp; Doces · Cardápio Delivery
          </p>

          {contato.mensagem_cliente && (
            <p className="mt-3 w-full max-w-md rounded-2xl border border-border-subtle bg-surface px-4 py-2.5 text-sm font-semibold text-text-main shadow-marca">
              <Sparkles aria-hidden="true" size={16} className="mr-1.5 inline text-dourado" />
              {contato.mensagem_cliente}
            </p>
          )}

          <div className="mt-4 w-full max-w-md">
            <BotaoPilula to={linkFidelidade} variante="dourada" icone={<Award aria-hidden="true" size={20} />}>
              Ver meu Cartão Fidelidade
            </BotaoPilula>
          </div>
        </header>

        <main className="mt-6 space-y-6">
          {estado.fase === 'carregando' && (
            <div className="space-y-3" role="status" aria-live="polite">
              <p className="text-center text-sm text-text-muted">Carregando cardápio...</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="skeleton h-32 w-full rounded-card" />
                ))}
              </div>
            </div>
          )}

          {estado.fase === 'erro' && (
            <CartaoMarca className="mx-auto max-w-md space-y-3 text-center">
              <p role="alert" className="text-sm font-semibold text-danger">{estado.mensagem}</p>
              <BotaoPilula variante="secundaria" seta={false} onClick={carregar}>Tentar de novo</BotaoPilula>
            </CartaoMarca>
          )}

          {estado.fase === 'pronto' && produtos.length === 0 && (
            <CartaoMarca className="mx-auto max-w-md space-y-2 text-center">
              <p className="text-sm font-semibold text-text-main">Nenhum produto publicado no catálogo ainda.</p>
              <p className="text-xs text-text-muted">Em breve nossos sabores estarão por aqui!</p>
            </CartaoMarca>
          )}

          {estado.fase === 'pronto' && produtos.length > 0 && (
            <>
              {categorias.length > 1 && (
                <div role="group" aria-label="Filtrar por categoria" className="flex flex-wrap gap-2">
                  {['Todas', ...categorias].map((cat) => {
                    const ativa = categoriaAtiva === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        aria-pressed={ativa}
                        onClick={() => setCategoriaAtiva(cat)}
                        className={`min-h-12 rounded-pilula border-2 px-4 text-xs font-bold transition ${
                          ativa
                            ? 'border-vinho bg-vinho text-white shadow-marca'
                            : 'border-coral-claro bg-surface text-titulo hover:bg-coral-claro/30'
                        }`}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="space-y-6">
                {grupos.map((grupo) => (
                  <section key={grupo.categoria} aria-label={grupo.categoria} className="space-y-3">
                    <h2 className="px-1 text-xs font-extrabold uppercase tracking-wider text-titulo">
                      {grupo.categoria}
                    </h2>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      {grupo.itens.map((p) => {
                        const qtd = quantidades[p.id] ?? 0;
                        return (
                          <CartaoMarca key={p.id} como="article" compacto className="flex flex-col justify-between gap-3">
                            <div className="flex items-start gap-3">
                              <FotoProdutoLoja foto={p.foto} nome={p.nome} />
                              <div className="min-w-0 flex-1 space-y-1">
                                <h3 className="text-base font-extrabold leading-snug text-titulo">{p.nome}</h3>
                                <div className="flex flex-wrap gap-1.5">
                                  {p.disponivel_agora && (
                                    <span className="inline-flex items-center gap-1 rounded-pilula bg-dourado px-2.5 py-0.5 text-[11px] font-extrabold text-tinta">
                                      <CircleCheck aria-hidden="true" size={12} />
                                      Disponível agora
                                    </span>
                                  )}
                                  {p.tipo_venda && (
                                    <span className="rounded-pilula bg-coral-claro px-2.5 py-0.5 text-[11px] font-bold text-vinho-escuro">
                                      {p.tipo_venda === 'pronta_entrega'
                                        ? 'Pronta entrega'
                                        : p.antecedencia_horas > 0
                                          ? `Encomenda (${p.antecedencia_horas}h)`
                                          : 'Encomenda'}
                                    </span>
                                  )}
                                </div>
                                {p.descricao && (
                                  <p className="text-xs leading-snug text-text-muted">{p.descricao}</p>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center justify-between gap-2 border-t border-border-subtle pt-2.5">
                              <span className="text-base font-extrabold text-titulo">{dinheiro(p.preco_centavos)}</span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => alterarQuantidade(p.id, -1)}
                                  disabled={qtd === 0}
                                  aria-label={`Diminuir quantidade de ${p.nome}`}
                                  className="flex min-h-12 min-w-12 items-center justify-center rounded-pilula border-2 border-coral-claro bg-background text-titulo disabled:opacity-40"
                                >
                                  <Minus aria-hidden="true" size={18} />
                                </button>
                                <span
                                  aria-live="polite"
                                  aria-label={`Quantidade de ${p.nome}: ${qtd}`}
                                  className="min-w-7 text-center text-sm font-extrabold tabular-nums text-text-main"
                                >
                                  {qtd}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => alterarQuantidade(p.id, 1)}
                                  aria-label={`Adicionar ${p.nome}`}
                                  className="flex min-h-12 min-w-12 items-center justify-center rounded-pilula bg-vinho text-white shadow-marca hover:bg-vinho-escuro"
                                >
                                  <Plus aria-hidden="true" size={18} />
                                </button>
                              </div>
                            </div>
                          </CartaoMarca>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>

              {totalUnidades > 0 && (
                <CartaoMarca
                  aria-label="Resumo do pedido"
                  className="sticky bottom-4 mx-auto max-w-md space-y-3 border-2 border-vinho"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-text-muted">
                        {totalUnidades === 1 ? '1 item selecionado' : `${totalUnidades} itens selecionados`}
                      </p>
                      <p className="text-lg font-extrabold text-titulo">{dinheiro(totalCentavos)}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setQuantidades({})}
                      className="min-h-12 rounded-pilula border border-border-subtle px-3 text-xs font-bold text-text-muted hover:text-titulo"
                    >
                      Limpar
                    </button>
                  </div>

                  {whatsappSeguro ? (
                    <a
                      href={linkWhatsapp(whatsappSeguro, textoPedido) ?? undefined}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-pilula bg-vinho px-5 text-base font-bold text-white shadow-marca hover:bg-vinho-escuro"
                    >
                      <MessageCircle aria-hidden="true" size={20} />
                      Pedir pelo WhatsApp
                    </a>
                  ) : (
                    <div
                      role="status"
                      className="flex items-start gap-2 rounded-2xl border border-coral-claro bg-background p-3 text-xs font-semibold text-text-main"
                    >
                      <Info aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-titulo" />
                      <p>
                        O WhatsApp da loja ainda não foi configurado. Configure em <strong>Fidelidade → Ajustes</strong> no painel.
                      </p>
                    </div>
                  )}
                </CartaoMarca>
              )}
            </>
          )}

          {estado.fase === 'pronto' && (contato.horario_funcionamento || whatsappSeguro || linkInsta) && (
            <section aria-label="Contato e atendimento">
              <CartaoMarca className="mx-auto max-w-md space-y-3">
                <h2 className="flex items-center gap-2 font-marca text-2xl text-titulo">
                  <Store aria-hidden="true" size={22} />
                  Fale com a {nomeLoja}
                </h2>

                {contato.horario_funcionamento && (
                  <p className="flex items-center gap-2 text-sm font-semibold text-text-main">
                    <Clock aria-hidden="true" size={18} className="shrink-0 text-titulo" />
                    <span>{contato.horario_funcionamento}</span>
                  </p>
                )}

                {whatsappSeguro && (
                  <a
                    href={linkWhatsapp(whatsappSeguro, `Oi, ${nomeLoja}! Vim pelo cardápio online 🍫`) ?? undefined}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-pilula bg-vinho px-5 text-sm font-bold text-white shadow-marca hover:bg-vinho-escuro"
                  >
                    <MessageCircle aria-hidden="true" size={18} />
                    Chamar no WhatsApp
                  </a>
                )}

                {linkInsta && (
                  <a
                    href={linkInsta}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-pilula border-2 border-coral-claro bg-background px-5 text-sm font-bold text-titulo hover:bg-coral-claro/30"
                  >
                    <AtSign aria-hidden="true" size={18} />
                    <span>{exibirInstagram(contato.instagram_loja)}</span>
                    <ExternalLink aria-hidden="true" size={15} />
                  </a>
                )}
              </CartaoMarca>
            </section>
          )}
        </main>
      </div>

      <OndaRodape altura={56} className="absolute inset-x-0 bottom-0" />
    </div>
  );
}
