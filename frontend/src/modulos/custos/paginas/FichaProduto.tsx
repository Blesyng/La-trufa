import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Camera, MessageCircle, Snowflake } from 'lucide-react';
import { BotaoPilula, CampoPilula, CartaoMarca, TituloMarca } from '../../../componentes/marca';
import { SkeletonList } from '../../../components/ui/Skeleton';
import { useConfirm } from '../../../context/ConfirmContextValue';
import { useToast } from '../../../context/ToastContextValue';
import { mensagemDeErro } from '../../../utils/apiError';
import { useCasca } from '../../casca/contextos';
import { AssistenteIA } from '../../ia/AssistenteIA';
import type { SugestaoSaborIA } from '../../ia/api';
import { centavosDaSugestao } from '../../ia/preenchimento';
import {
  buscarReceita,
  listarDespensa,
  listarReceitas,
  type ItemDespensa,
  type ReceitaDetalhe,
  type ReceitaResumo,
} from '../../receitas/api';
import { rotuloAlergeno } from '../../insumos/dominio';
import {
  atualizarProduto,
  buscarProduto,
  criarProduto,
  desativarProduto,
  simularFicha,
  type FichaProduto as Ficha,
  type ProdutoDetalhe,
} from '../api';
import { linkWhatsApp, textoOrcamento } from '../calculos';
import { reduzirFoto } from '../foto';
import { reais, reaisParaEnvio } from '../moeda';
import CampoSaborAutocomplete from '../componentes/CampoSaborAutocomplete';
import ComparacaoCanais from '../componentes/ComparacaoCanais';
import Escalonar from '../componentes/Escalonar';
import FotoSabor from '../componentes/FotoSabor';

// Ficha do produto (o coração do sistema): custo por unidade aberto em partes, preço sugerido e
// preço praticado em cada canal (WhatsApp e 99Food), lucro e margem, escalonar e orçamento.
// Serve para um sabor novo (/sabores/novo) e para um sabor existente (/sabores/:id).

const ATRASO_SIMULACAO_MS = 400;

interface Carregado {
  produto: ProdutoDetalhe | null;
  receita: ReceitaDetalhe | null;
  receitas: ReceitaResumo[];
  despensa: ItemDespensa[];
}

function LinhaCusto({ rotulo, centavos, forte = false }: { rotulo: string; centavos: number; forte?: boolean }) {
  return (
    <div className={`flex items-center justify-between gap-3 py-2 ${forte ? 'border-t-2 border-dourado pt-3' : ''}`}>
      <dt className={forte ? 'text-base font-extrabold text-titulo' : 'text-sm font-semibold text-text-main'}>{rotulo}</dt>
      <dd className={forte ? 'font-marca text-3xl text-titulo' : 'text-sm font-extrabold text-text-main'}>{reais(centavos)}</dd>
    </div>
  );
}

interface PropsFicha extends Carregado {
  podeEscrever: boolean;
}

const Ficha: React.FC<PropsFicha> = ({ produto, receita: receitaInicial, receitas, despensa, podeEscrever }) => {
  const navegar = useNavigate();
  const confirmar = useConfirm();
  const { success, error } = useToast();

  const [nome, setNome] = useState(() => produto?.nome ?? receitaInicial?.nome ?? '');
  const [nomeReceitaAnterior, setNomeReceitaAnterior] = useState<string | null>(
    () => receitaInicial?.nome ?? produto?.receita_nome ?? null,
  );
  const [nomeEditadoManualmente, setNomeEditadoManualmente] = useState<boolean>(() => {
    if (!produto) return false;
    const nomeReceita = (produto.receita_nome ?? receitaInicial?.nome ?? '').trim();
    return nomeReceita === '' || produto.nome.trim() !== nomeReceita;
  });
  const [receitaId, setReceitaId] = useState<number | null>(produto?.receita_id ?? receitaInicial?.id ?? null);
  const [receita, setReceita] = useState<ReceitaDetalhe | null>(receitaInicial);
  const [foto, setFoto] = useState<string | null>(produto?.foto ?? null);
  const [fotoMudou, setFotoMudou] = useState(false);
  const [precoWhatsapp, setPrecoWhatsapp] = useState(produto?.preco_centavos ?? 0);
  const [igual99, setIgual99] = useState(produto ? produto.preco_99food_centavos === null : true);
  const [preco99, setPreco99] = useState(produto?.preco_99food_efetivo_centavos ?? 0);
  const [saldoUnidades, setSaldoUnidades] = useState(produto?.saldo_unidades ?? 0);
  const [estoqueMinimoTexto, setEstoqueMinimoTexto] = useState(
    () => (produto && produto.estoque_minimo > 0 ? String(produto.estoque_minimo) : ''),
  );
  const [estoqueMinimoMudou, setEstoqueMinimoMudou] = useState(false);
  const [ficha, setFicha] = useState<Ficha | null>(produto?.ficha ?? null);
  const [erroNome, setErroNome] = useState<string | undefined>();
  const [erroPreco, setErroPreco] = useState<string | undefined>();
  const [erroEstoqueMinimo, setErroEstoqueMinimo] = useState<string | undefined>();
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  const sugestoesReceitas = useMemo(() => receitas.map((r) => r.nome), [receitas]);

  // Ficha ao vivo: simula no servidor (sem gravar) enquanto a Camila digita os preços.
  const preco99Enviado = igual99 ? null : preco99;
  useEffect(() => {
    if (receitaId === null) return undefined;
    const controle = new AbortController();
    const relogio = window.setTimeout(() => {
      simularFicha(
        {
          receita_id: receitaId,
          preco: reaisParaEnvio(precoWhatsapp),
          preco_99food: preco99Enviado === null ? null : reaisParaEnvio(preco99Enviado),
        },
        controle.signal
      )
        .then(setFicha)
        .catch(() => {
          // Falha de rede ou receita inválida: mantém a última ficha boa na tela.
        });
    }, ATRASO_SIMULACAO_MS);
    return () => {
      window.clearTimeout(relogio);
      controle.abort();
    };
  }, [receitaId, precoWhatsapp, preco99Enviado]);

  const escolherReceita = async (valor: string) => {
    const id = valor === '' ? null : Number(valor);
    setReceitaId(id);
    setReceita(null);
    if (id === null) {
      setFicha(null);
      return;
    }
    const podeAtualizarNome =
      !nomeEditadoManualmente ||
      nome.trim() === '' ||
      (nomeReceitaAnterior !== null && nome.trim() === nomeReceitaAnterior.trim());
    const resumo = receitas.find((r) => r.id === id);
    if (resumo) {
      if (podeAtualizarNome) {
        setNome(resumo.nome);
        setErroNome(undefined);
        setNomeEditadoManualmente(false);
      }
      setNomeReceitaAnterior(resumo.nome);
    }
    try {
      const carregada = await buscarReceita(id);
      setReceita(carregada);
      if (!resumo) {
        if (podeAtualizarNome) {
          setNome(carregada.nome);
          setErroNome(undefined);
          setNomeEditadoManualmente(false);
        }
        setNomeReceitaAnterior(carregada.nome);
      }
    } catch {
      error('Não foi possível carregar a receita.');
    }
  };

  const aplicarSugestaoIA = (sugestao: SugestaoSaborIA) => {
    // Só preenche o que a cliente ainda não digitou.
    const nomeSugerido = nome.trim() === '' ? sugestao.nome.trim() : '';
    if (nomeSugerido !== '') {
      setNome(nomeSugerido);
      setErroNome(undefined);
      setNomeEditadoManualmente(true);
    }
    const precoWhats = centavosDaSugestao(sugestao.preco_whatsapp_centavos);
    const preco99Sug = centavosDaSugestao(sugestao.preco_99_centavos);
    if (precoWhatsapp <= 0 && precoWhats !== null) {
      setPrecoWhatsapp(precoWhats);
      setErroPreco(undefined);
    }
    // 99Food: só quando o preço do canal ainda está sem valor próprio (igual ao WhatsApp ou vazio).
    if (preco99Sug !== null && (igual99 || preco99 <= 0)) {
      const baseWhats = precoWhatsapp > 0 ? precoWhatsapp : precoWhats;
      setIgual99(baseWhats !== null && preco99Sug === baseWhats);
      setPreco99(preco99Sug);
    }
    if (!produto && receitaId === null && sugestao.receita_id !== null) {
      const receitaCasada = receitas.find((r) => r.id === sugestao.receita_id);
      if (receitaCasada) {
        setReceitaId(receitaCasada.id);
        setNomeReceitaAnterior(receitaCasada.nome);
        if (nome.trim() === '' && nomeSugerido === '') {
          setNome(receitaCasada.nome);
          setErroNome(undefined);
          setNomeEditadoManualmente(false);
        }
        void buscarReceita(receitaCasada.id)
          .then(setReceita)
          .catch(() => {
            error('Não foi possível carregar a receita.');
          });
      }
    }
  };

  const trocarFoto = async (arquivo: File | undefined) => {
    if (!arquivo) return;
    try {
      setFoto(await reduzirFoto(arquivo));
      setFotoMudou(true);
    } catch (erro) {
      error(mensagemDeErro(erro, 'Não foi possível usar esta foto.'));
    }
  };

  const salvar = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setErroGeral(null);
    const nomeLimpo = nome.trim();
    setErroNome(nomeLimpo === '' ? 'Digite o nome do sabor.' : undefined);
    setErroPreco(precoWhatsapp <= 0 ? 'Informe o preço no WhatsApp.' : undefined);
    if (nomeLimpo === '' || precoWhatsapp <= 0) return;
    if (receitaId === null) {
      setErroGeral('Escolha a receita deste sabor.');
      return;
    }
    let estoqueMinimoValido: number | undefined;
    if (estoqueMinimoMudou) {
      const textoLimpo = estoqueMinimoTexto.trim();
      const numeroEstoque = textoLimpo === '' ? 0 : Number(textoLimpo);
      if (!Number.isSafeInteger(numeroEstoque) || numeroEstoque < 0 || numeroEstoque > 100000) {
        setErroEstoqueMinimo('Use um número inteiro de 0 a 100000.');
        return;
      }
      setErroEstoqueMinimo(undefined);
      estoqueMinimoValido = numeroEstoque;
    }
    setSalvando(true);
    try {
      const corpo = {
        nome: nomeLimpo,
        receita_id: receitaId,
        preco: reaisParaEnvio(precoWhatsapp),
        preco_99food: preco99Enviado === null ? null : reaisParaEnvio(preco99Enviado),
        ...(fotoMudou ? { foto } : {}),
        ...(estoqueMinimoValido !== undefined ? { estoque_minimo: estoqueMinimoValido } : {}),
      };
      if (produto) {
        const salvo = await atualizarProduto(produto.id, corpo);
        setFicha(salvo.ficha);
        setSaldoUnidades(salvo.saldo_unidades);
        setFotoMudou(false);
        setEstoqueMinimoMudou(false);
        success(`${salvo.nome} atualizado.`);
      } else {
        const criado = await criarProduto(corpo);
        success(`${criado.nome} cadastrado.`);
        navegar(`/sabores/${criado.id}`, { replace: true });
      }
    } catch (erro) {
      const mensagem = mensagemDeErro(erro, 'Não foi possível salvar agora. Tente de novo.');
      setErroGeral(mensagem);
      error(mensagem);
    } finally {
      setSalvando(false);
    }
  };

  const desativar = async () => {
    if (!produto) return;
    const ok = await confirmar({
      variant: 'danger',
      title: 'Tirar este sabor da lista?',
      message: `${produto.nome} deixa de aparecer nas vendas. A receita e o histórico continuam guardados.`,
      confirmText: 'Sim, tirar',
      cancelText: 'Cancelar',
    });
    if (!ok) return;
    try {
      await desativarProduto(produto.id);
      success(`${produto.nome} saiu da lista.`);
      navegar('/sabores', { replace: true });
    } catch (erro) {
      error(mensagemDeErro(erro, 'Não foi possível tirar o sabor agora.'));
    }
  };

  const partes = ficha?.partes ?? null;
  const estoqueMinimoAtual = estoqueMinimoTexto.trim() === '' ? 0 : Number(estoqueMinimoTexto.trim());
  const estoqueBaixoAtual = produto !== null && estoqueMinimoAtual > 0 && saldoUnidades <= estoqueMinimoAtual;
  const orcamento =
    receita && partes
      ? linkWhatsApp(
          textoOrcamento({
            nome: nome.trim() || receita.nome,
            rendimento: receita.rendimento_unidades,
            custoUnitarioCentavos: partes.custo_unitario_centavos,
            precoCentavos: precoWhatsapp,
          })
        )
      : null;

  return (
    <form onSubmit={salvar} noValidate className="space-y-5">
      {erroGeral && <p role="alert" className="rounded-card border-2 border-danger bg-surface p-3 text-sm font-bold text-text-main">{erroGeral}</p>}

      {podeEscrever && <AssistenteIA tipo="sabor" aoAplicar={aplicarSugestaoIA} />}

      <CartaoMarca className="space-y-4">
        <div className="flex items-center gap-4">
          <FotoSabor foto={foto} nome={nome || 'sabor'} tamanho="h-24 w-24" />
          {podeEscrever && (
            <label className="inline-flex min-h-12 cursor-pointer items-center gap-2 rounded-pilula border-2 border-coral-claro bg-surface px-4 text-sm font-bold text-text-main">
              <Camera size={18} aria-hidden="true" />
              {foto ? 'Trocar foto' : 'Adicionar foto'}
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                aria-label="Foto do sabor"
                onChange={(e) => void trocarFoto(e.target.files?.[0])}
              />
            </label>
          )}
        </div>
        <CampoSaborAutocomplete
          id="sabor-nome"
          rotulo="Nome do sabor"
          placeholder="Ex.: Dindin de Ninho"
          valor={nome}
          disabled={!podeEscrever}
          erro={erroNome}
          sugestoesExtras={sugestoesReceitas}
          onChange={(novoValor) => {
            setNome(novoValor);
            setErroNome(undefined);
            setNomeEditadoManualmente(novoValor.trim() !== '');
          }}
          onSelecionarSugestao={() => {
            setErroNome(undefined);
            setNomeEditadoManualmente(true);
          }}
        />
        <div className="space-y-1.5">
          <label htmlFor="sabor-receita" className="block px-4 text-sm font-bold text-text-main">Receita</label>
          <select
            id="sabor-receita"
            value={receitaId ?? ''}
            disabled={!podeEscrever || produto !== null}
            onChange={(e) => void escolherReceita(e.target.value)}
            className="min-h-12 w-full rounded-pilula border-2 border-coral-claro bg-surface px-4 text-base text-text-main outline-none focus:border-vinho"
          >
            <option value="">Escolha a receita</option>
            {receitas.map((r) => (
              <option key={r.id} value={r.id}>{r.nome}</option>
            ))}
            {produto && produto.receita_id !== null && !receitas.some((r) => r.id === produto.receita_id) && (
              <option value={produto.receita_id}>{produto.receita_nome ?? 'Receita'}</option>
            )}
          </select>
        </div>
        {produto && (
          <div
            role="status"
            className={`flex flex-wrap items-center justify-between gap-2 rounded-card border-2 px-4 py-3 text-sm font-bold ${
              estoqueBaixoAtual
                ? 'border-danger bg-danger text-danger-contrast'
                : 'border-border-subtle bg-background text-text-main'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <Snowflake size={16} aria-hidden="true" />
              {`${saldoUnidades} ${saldoUnidades === 1 ? 'unidade' : 'unidades'} no freezer`}
            </span>
            {estoqueBaixoAtual && <span>Abaixo do mínimo ({estoqueMinimoAtual})</span>}
          </div>
        )}
        <CampoPilula
          id="sabor-estoque-minimo"
          rotulo="Estoque mínimo no freezer"
          rotuloVisivel
          inputMode="numeric"
          placeholder="Ex.: 10"
          autoComplete="off"
          value={estoqueMinimoTexto}
          disabled={!podeEscrever}
          erro={erroEstoqueMinimo}
          ajuda="Opcional. Destacamos o sabor quando o freezer chegar nesse número ou abaixo."
          onChange={(e) => {
            setEstoqueMinimoTexto(e.target.value.replace(/\D/g, '').slice(0, 6));
            setEstoqueMinimoMudou(true);
            setErroEstoqueMinimo(undefined);
          }}
        />
      </CartaoMarca>

      <CartaoMarca aria-labelledby="ficha-custo" className="space-y-1">
        <TituloMarca como="h2" tamanho="md" id="ficha-custo">Custo por unidade</TituloMarca>
        {partes ? (
          <dl className="divide-y divide-border-subtle">
            <LinhaCusto rotulo="Ingredientes" centavos={partes.ingredientes_centavos} />
            <LinhaCusto rotulo="Embalagem" centavos={partes.embalagem_centavos} />
            <LinhaCusto rotulo="Mão de obra" centavos={partes.mao_de_obra_centavos} />
            <LinhaCusto rotulo="Gás, luz e água" centavos={partes.indireto_centavos} />
            <LinhaCusto rotulo="Custo por unidade" centavos={partes.custo_unitario_centavos} forte />
          </dl>
        ) : (
          <p className="text-sm text-text-muted">Escolha a receita para ver quanto custa cada unidade.</p>
        )}
        {receita && receita.alergenos.length > 0 && (
          <p className="pt-2 text-sm text-text-main">
            <strong>Contém:</strong> {receita.alergenos.map(rotuloAlergeno).join(', ')}
            {receita.validade_dias ? ` · Validade: ${receita.validade_dias} dias` : ''}
          </p>
        )}
      </CartaoMarca>

      <ComparacaoCanais
        ficha={ficha}
        precoWhatsapp={precoWhatsapp}
        preco99={preco99}
        igual99={igual99}
        podeEscrever={podeEscrever}
        onPrecoWhatsapp={(c) => {
          setPrecoWhatsapp(c);
          setErroPreco(undefined);
        }}
        onPreco99={(c) => {
          // Escolher um preço para a 99 (digitado ou o sugerido) desfaz o "mesmo preço do WhatsApp".
          setIgual99(false);
          setPreco99(c);
        }}
        onIgual99={setIgual99}
      />
      {erroPreco && <p role="alert" className="px-4 text-sm font-bold text-danger">{erroPreco}</p>}

      {receita && <Escalonar receita={receita} despensa={despensa} />}

      <div className="space-y-3">
        {podeEscrever && (
          <BotaoPilula type="submit" carregando={salvando} textoCarregando="Salvando...">
            {produto ? 'Salvar sabor' : 'Cadastrar sabor'}
          </BotaoPilula>
        )}
        {orcamento && (
          <a
            href={orcamento}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-pilula bg-dourado px-6 text-base font-bold text-tinta shadow-marca"
          >
            <MessageCircle size={20} aria-hidden="true" />
            Orçamento no WhatsApp
          </a>
        )}
        {podeEscrever && produto && (
          <BotaoPilula variante="secundaria" seta={false} onClick={() => void desativar()}>Tirar este sabor da lista</BotaoPilula>
        )}
      </div>
    </form>
  );
};

/** Carrega o necessário (produto, receita, receitas e despensa) e monta a ficha. */
const FichaProduto: React.FC = () => {
  const { id } = useParams();
  const [params] = useSearchParams();
  const { papel } = useCasca();
  const podeEscrever = papel === 'owner' || papel === 'manager';
  const [carregado, setCarregado] = useState<Carregado | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [tentativa, setTentativa] = useState(0);
  const idProduto = id && id !== 'novo' ? Number(id) : null;
  const receitaDaUrl = Number(params.get('receita')) || null;

  useEffect(() => {
    const controle = new AbortController();
    const { signal } = controle;
    (async () => {
      const [despensa, pagina] = await Promise.all([
        listarDespensa(signal),
        listarReceitas({ page: 1, limit: 100, ordem: 'nome', direcao: 'asc', incluir_inativos: false }, signal),
      ]);
      const produto = idProduto === null ? null : await buscarProduto(idProduto, signal);
      const idReceita = produto?.receita_id ?? receitaDaUrl;
      const receita = idReceita === null ? null : await buscarReceita(idReceita, signal);
      setCarregado({ produto, receita, receitas: pagina.items, despensa });
      setFalhou(false);
    })().catch(() => {
      if (!signal.aborted) setFalhou(true);
    });
    return () => controle.abort();
  }, [idProduto, receitaDaUrl, tentativa]);

  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <TituloMarca>{idProduto === null ? 'Novo sabor' : (carregado?.produto?.nome ?? 'Sabor')}</TituloMarca>
        <p className="text-sm text-text-muted">Ficha do produto: custo, preço e lucro em cada canal.</p>
      </header>
      {falhou && (
        <CartaoMarca className="space-y-3">
          <p role="alert" className="text-sm font-bold text-text-main">Não foi possível carregar este sabor.</p>
          <BotaoPilula variante="secundaria" seta={false} onClick={() => setTentativa((t) => t + 1)}>Tentar de novo</BotaoPilula>
        </CartaoMarca>
      )}
      {carregado === null && !falhou && <SkeletonList count={3} />}
      {carregado && <Ficha key={carregado.produto?.id ?? 'novo'} {...carregado} podeEscrever={podeEscrever} />}
    </div>
  );
};

export default FichaProduto;
