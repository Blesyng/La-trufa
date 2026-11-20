import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { SkeletonList } from '../../../components/ui/Skeleton';
import { useConfirm } from '../../../context/ConfirmContextValue';
import { useToast } from '../../../context/ToastContextValue';
import { mensagemDeErro } from '../../../utils/apiError';
import { useCasca } from '../../casca/contextos';
import { useTituloPagina } from '../../casca/useTituloPagina';
import {
  atualizarReceita,
  buscarReceita,
  calcularPrevia,
  criarReceita,
  statusDoErro,
  type FichaReceita,
  type InsumoBusca,
} from '../api';
import { ATRASO_PREVIA_MS, MAX_ITENS, UNIDADES_POR_BASE, type UnidadeEmbalagem } from '../dominio';
import { ehCancelamento } from '../ganchos';
import { campoDeReceita, camposVazios, chaveDoCorpo, linhaIngredienteVazia, linhaOpcaoVazia } from '../editorCampos';
import {
  EXPLICACAO_PLANO,
  EXPLICACAO_VER_PLANOS,
  MSG_ERRO_PREVIA,
  MSG_FALHA_CARREGAR,
  MSG_FALHA_SALVAR,
  MSG_NAO_ENCONTRADA,
  MSG_NOME_EM_USO,
  MSG_PLANO,
  MSG_SEM_PERMISSAO_CRIAR,
  MSG_SEM_PERMISSAO_SALVAR,
  MSG_SUMIU,
} from '../mensagens';
import { CampoReais, CampoTexto, CLASSE_AJUDA } from '../componentes/Campos';
import PainelFicha, { type PreviaVisual } from '../componentes/PainelFicha';
import SecaoIngredientes, { ID_BOTAO_ADICIONAR_INGREDIENTE } from '../componentes/SecaoIngredientes';
import SecaoOpcoes, { ID_BOTAO_ADICIONAR_OPCAO } from '../componentes/SecaoOpcoes';
import {
  idCampoIngrediente,
  idCampoOpcao,
  validarReceita,
  type CamposReceita,
  type ErrosReceita,
  type LinhaIngrediente,
  type LinhaOpcao,
} from '../validacao';

// Editor de receita (criar e editar). Seções na ordem de uso da confeiteira: Dados, Ingredientes,
// Tempo e custos, Preço, Opções de bolo. A ficha ao vivo vem SEMPRE do servidor (POST /calcular).
// Staff vê tudo desabilitado: sem edição, sem prévia (a API responderia 403).

type Estado = 'carregando' | 'ok' | 'nao_encontrada' | 'erro';

interface Salva {
  chave: string | null;
  ficha: FichaReceita | null;
  nome: string;
}

interface ResultadoPrevia {
  chave: string;
  tentativa: number;
  ficha: FichaReceita | null;
  mensagem: string | null;
}

/** Erro que veio do servidor, guardado com a versão do formulário que o causou. */
interface ErroServidor {
  assinatura: string;
  erros: ErrosReceita;
}

const CLASSE_BOTAO = 'min-h-11 px-5 rounded-button border border-border-subtle text-text-main font-bold disabled:opacity-60';
const CLASSE_BOTAO_PRIMARIO = 'min-h-11 px-5 rounded-button bg-primary text-primary-contrast font-bold disabled:opacity-60';
const CLASSE_SECAO = 'bg-surface rounded-card border border-border-subtle p-5 md:p-6 space-y-5 min-w-0';

/** Id de rota (/receitas/:id) válido ou null. */
function idDeRota(valor: string | undefined): number | null {
  if (valor === undefined || !/^\d{1,15}$/.test(valor)) return null;
  const numero = Number(valor);
  return numero > 0 ? numero : null;
}

function mensagemDePrevia(erro: unknown): string {
  return statusDoErro(erro) === 400 ? mensagemDeErro(erro, MSG_ERRO_PREVIA) : MSG_ERRO_PREVIA;
}

function focarPrimeiroCampo(erros: ErrosReceita): void {
  const primeiro = Object.keys(erros)[0];
  if (primeiro !== undefined) document.getElementById(primeiro)?.focus();
}

const EditorReceita: React.FC = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { papel } = useCasca();
  const confirmar = useConfirm();
  const { success } = useToast();
  const podeEscrever = papel === 'owner' || papel === 'manager';
  const novo = id === undefined;
  const idNumero = novo ? null : idDeRota(id);

  const [estado, setEstado] = useState<Estado>(() => {
    if (novo) return 'ok';
    return idNumero === null ? 'nao_encontrada' : 'carregando';
  });
  const [recargaCarga, setRecargaCarga] = useState(0);
  const [campos, setCampos] = useState<CamposReceita>(camposVazios);
  const [snapshot, setSnapshot] = useState<string>(() => JSON.stringify(camposVazios()));
  const [salva, setSalva] = useState<Salva>({ chave: null, ficha: null, nome: '' });
  const [tentouSalvar, setTentouSalvar] = useState(false);
  const [erroServidor, setErroServidor] = useState<ErroServidor | null>(null);
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [bloqueioPlano, setBloqueioPlano] = useState(false);
  const [explicaPlanos, setExplicaPlanos] = useState(false);
  const [enviando, setEnviando] = useState(false);
  // Ref além do estado: impede dois envios seguidos antes de o botão desabilitar.
  const enviandoRef = useRef(false);
  const [tentativa, setTentativa] = useState(0);
  const [resultadoPrevia, setResultadoPrevia] = useState<ResultadoPrevia | null>(null);
  const [recolhido, setRecolhido] = useState(false);
  const [avisoIngredientes, setAvisoIngredientes] = useState('');
  const [avisoOpcoes, setAvisoOpcoes] = useState('');
  // Elemento que recebe o foco depois da próxima renderização (linha nova ou removida).
  const focoPendente = useRef<string | null>(null);

  const resultado = useMemo(() => validarReceita(campos), [campos]);
  const corpo = resultado.corpo;
  const chave = useMemo(() => (corpo === null ? null : JSON.stringify(corpo)), [corpo]);
  const assinatura = useMemo(() => JSON.stringify(campos), [campos]);
  const erros: ErrosReceita = {
    ...(tentouSalvar ? resultado.erros : {}),
    ...(erroServidor !== null && erroServidor.assinatura === assinatura ? erroServidor.erros : {}),
  };
  const sujo = estado === 'ok' && podeEscrever && assinatura !== snapshot;
  const titulo = novo ? 'Nova receita' : (estado === 'ok' && salva.nome) || 'Receita';
  useTituloPagina(titulo);

  const pronta = estado === 'ok' && podeEscrever;
  const salvaChave = salva.chave;

  // Carrega a receita (edição). `vivo` descarta a resposta se a tela já saiu.
  useEffect(() => {
    if (novo || idNumero === null) return;
    let vivo = true;
    buscarReceita(idNumero)
      .then((receita) => {
        if (!vivo) return;
        const doFormulario = campoDeReceita(receita);
        setCampos(doFormulario);
        setSnapshot(JSON.stringify(doFormulario));
        setSalva({ chave: chaveDoCorpo(doFormulario), ficha: receita.ficha, nome: receita.nome });
        setEstado('ok');
      })
      .catch((falha: unknown) => {
        if (!vivo) return;
        setEstado(statusDoErro(falha) === 404 ? 'nao_encontrada' : 'erro');
      });
    return () => {
      vivo = false;
    };
  }, [novo, idNumero, recargaCarga]);

  // Ficha ao vivo: 600 ms depois da última mudança, com AbortController. Resposta de um corpo
  // antigo nunca aparece (o resultado guarda a chave do corpo que pediu).
  useEffect(() => {
    if (!pronta || corpo === null || chave === null || chave === salvaChave) return;
    const controle = new AbortController();
    const timer = window.setTimeout(() => {
      calcularPrevia(corpo, controle.signal)
        .then((ficha) => {
          if (!controle.signal.aborted) setResultadoPrevia({ chave, tentativa, ficha, mensagem: null });
        })
        .catch((falha: unknown) => {
          if (controle.signal.aborted || ehCancelamento(falha)) return;
          setResultadoPrevia({ chave, tentativa, ficha: null, mensagem: mensagemDePrevia(falha) });
        });
    }, ATRASO_PREVIA_MS);
    return () => {
      window.clearTimeout(timer);
      controle.abort();
    };
  }, [pronta, corpo, chave, tentativa, salvaChave]);

  // Foco para a linha criada ou para o vizinho da linha removida.
  useEffect(() => {
    const alvo = focoPendente.current;
    if (alvo === null) return;
    focoPendente.current = null;
    document.getElementById(alvo)?.focus();
  }, [campos.ingredientes, campos.opcoes]);

  // Dados não salvos: aviso do navegador ao fechar ou recarregar a aba.
  useEffect(() => {
    if (!sujo) return;
    const aoSair = (evento: BeforeUnloadEvent) => {
      evento.preventDefault();
      evento.returnValue = '';
    };
    window.addEventListener('beforeunload', aoSair);
    return () => window.removeEventListener('beforeunload', aoSair);
  }, [sujo]);

  const previa: PreviaVisual = (() => {
    if (!podeEscrever) return { status: 'ok', ficha: salva.ficha };
    if (corpo === null) return { status: 'invalido' };
    if (chave === salvaChave) return { status: 'ok', ficha: salva.ficha };
    if (resultadoPrevia !== null && resultadoPrevia.chave === chave && resultadoPrevia.tentativa === tentativa) {
      return resultadoPrevia.ficha !== null
        ? { status: 'ok', ficha: resultadoPrevia.ficha }
        : { status: 'erro', mensagem: resultadoPrevia.mensagem ?? MSG_ERRO_PREVIA };
    }
    return { status: 'calculando' };
  })();

  // ---- Alterações do formulário ----------------------------------------------------------

  const alterarTexto = (campo: 'nome' | 'rendimento' | 'peso' | 'horas' | 'minutos' | 'indiretos' | 'markup') =>
    (valor: string) => setCampos((atual) => ({ ...atual, [campo]: valor }));

  const alterarDigitos = (campo: 'valorHoraDigitos' | 'embalagemDigitos') =>
    (digitos: string) => setCampos((atual) => ({ ...atual, [campo]: digitos }));

  const alterarIngrediente = (chaveLinha: string, patch: Partial<LinhaIngrediente>) =>
    setCampos((atual) => ({
      ...atual,
      ingredientes: atual.ingredientes.map((linha) => (linha.chave === chaveLinha ? { ...linha, ...patch } : linha)),
    }));

  const escolherInsumo = (chaveLinha: string, insumo: InsumoBusca) =>
    setCampos((atual) => ({
      ...atual,
      ingredientes: atual.ingredientes.map((linha) => {
        if (linha.chave !== chaveLinha) return linha;
        const permitidas = UNIDADES_POR_BASE[insumo.unidade_base];
        // Unidade já escolhida só fica se for da mesma família do insumo novo.
        const unidade: UnidadeEmbalagem | '' = linha.unidade === ''
          ? ''
          : permitidas.includes(linha.unidade) ? linha.unidade : permitidas[0];
        return {
          ...linha,
          ingredienteId: insumo.id,
          nome: insumo.nome,
          base: insumo.unidade_base,
          ativo: true,
          unidade,
        };
      }),
    }));

  const trocarInsumo = (chaveLinha: string) => {
    focoPendente.current = idCampoIngrediente(chaveLinha, 'insumo');
    alterarIngrediente(chaveLinha, { ingredienteId: null, nome: '', base: null, ativo: true });
  };

  const adicionarIngrediente = () => {
    const nova = linhaIngredienteVazia();
    focoPendente.current = idCampoIngrediente(nova.chave, 'insumo');
    setAvisoIngredientes('Ingrediente adicionado.');
    setCampos((atual) => ({ ...atual, ingredientes: [...atual.ingredientes, nova] }));
  };

  const removerIngrediente = (chaveLinha: string) => {
    const indice = campos.ingredientes.findIndex((linha) => linha.chave === chaveLinha);
    const restantes = campos.ingredientes.filter((linha) => linha.chave !== chaveLinha);
    const vizinho = restantes[Math.max(0, indice - 1)];
    focoPendente.current = vizinho ? idCampoIngrediente(vizinho.chave, 'remover') : ID_BOTAO_ADICIONAR_INGREDIENTE;
    setAvisoIngredientes('Ingrediente removido.');
    setCampos((atual) => ({ ...atual, ingredientes: restantes }));
  };

  const alterarOpcao = (chaveLinha: string, patch: Partial<LinhaOpcao>) =>
    setCampos((atual) => ({
      ...atual,
      opcoes: atual.opcoes.map((linha) => (linha.chave === chaveLinha ? { ...linha, ...patch } : linha)),
    }));

  const adicionarOpcao = () => {
    const nova = linhaOpcaoVazia();
    focoPendente.current = idCampoOpcao(nova.chave, 'nome');
    setAvisoOpcoes('Opção adicionada.');
    setCampos((atual) => ({ ...atual, opcoes: [...atual.opcoes, nova] }));
  };

  const removerOpcao = (chaveLinha: string) => {
    const indice = campos.opcoes.findIndex((linha) => linha.chave === chaveLinha);
    const restantes = campos.opcoes.filter((linha) => linha.chave !== chaveLinha);
    const vizinho = restantes[Math.max(0, indice - 1)];
    focoPendente.current = vizinho ? idCampoOpcao(vizinho.chave, 'remover') : ID_BOTAO_ADICIONAR_OPCAO;
    setAvisoOpcoes('Opção removida.');
    setCampos((atual) => ({ ...atual, opcoes: restantes }));
  };

  // ---- Salvar -----------------------------------------------------------------------------

  const salvar = async (evento: React.FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    if (!podeEscrever || enviandoRef.current) return;
    setTentouSalvar(true);
    setErroGeral(null);
    setBloqueioPlano(false);
    setExplicaPlanos(false);
    if (corpo === null || chave === null) {
      focarPrimeiroCampo(resultado.erros);
      return;
    }

    const assinaturaEnviada = assinatura;
    enviandoRef.current = true;
    setEnviando(true);
    try {
      const gravada = idNumero === null ? await criarReceita(corpo) : await atualizarReceita(idNumero, corpo);
      setSnapshot(assinaturaEnviada);
      setSalva({ chave, ficha: gravada.ficha, nome: gravada.nome });
      success(novo ? 'Receita cadastrada.' : 'Receita salva.');
      if (novo) navigate(`/receitas/${gravada.id}`, { replace: true });
    } catch (falha) {
      const status = statusDoErro(falha);
      if (status === 409) {
        setErroServidor({ assinatura: assinaturaEnviada, erros: { 'receita-nome': MSG_NOME_EM_USO } });
        document.getElementById('receita-nome')?.focus();
      } else if (status === 402) {
        setBloqueioPlano(true);
      } else if (status === 400) {
        setErroGeral(mensagemDeErro(falha, 'Confira os dados da receita.'));
      } else if (status === 403) {
        setErroGeral(MSG_SEM_PERMISSAO_SALVAR);
      } else if (status === 404) {
        setErroGeral(MSG_SUMIU);
      } else {
        setErroGeral(MSG_FALHA_SALVAR);
      }
    } finally {
      enviandoRef.current = false;
      setEnviando(false);
    }
  };

  /** Sair pelos botões da tela: com dados não salvos, pede confirmação antes. */
  const sairDaTela = (destino: string) => {
    if (!sujo) {
      navigate(destino);
      return;
    }
    void confirmar({
      variant: 'danger',
      title: 'Sair sem salvar?',
      message: 'As alterações desta receita ainda não foram salvas. Se você sair agora, elas se perdem.',
      confirmText: 'Sair sem salvar',
      cancelText: 'Continuar editando',
    }).then((ok) => {
      if (ok) navigate(destino);
    });
  };

  const tentarCarregarDeNovo = () => {
    setEstado('carregando');
    setRecargaCarga((n) => n + 1);
  };

  // ---- Renderização -----------------------------------------------------------------------

  if (novo && !podeEscrever) {
    return (
      <section aria-labelledby="titulo-sem-permissao" className="max-w-lg mx-auto bg-surface rounded-card border border-border-subtle p-8 text-center space-y-4">
        <h1 id="titulo-sem-permissao" className="text-2xl font-black text-text-main">Nova receita</h1>
        <p className="text-sm text-text-main">{MSG_SEM_PERMISSAO_CRIAR}</p>
        <Link to="/receitas" className={`${CLASSE_BOTAO_PRIMARIO} inline-flex items-center`}>Voltar às receitas</Link>
      </section>
    );
  }

  const cabecalho = (
    <header className="space-y-2 min-w-0">
      <Link
        to="/receitas"
        onClick={(evento) => {
          evento.preventDefault();
          sairDaTela('/receitas');
        }}
        className="inline-flex min-h-11 items-center gap-2 text-sm font-bold text-text-main"
      >
        <ArrowLeft size={18} aria-hidden="true" />
        Voltar às receitas
      </Link>
      <h1 className="text-2xl md:text-3xl font-black tracking-tight text-text-main break-words">{titulo}</h1>
    </header>
  );

  if (estado === 'carregando') {
    return (
      <div className="space-y-6">
        {cabecalho}
        <SkeletonList count={3} />
      </div>
    );
  }

  if (estado === 'nao_encontrada') {
    return (
      <div className="space-y-6">
        {cabecalho}
        <section className="bg-surface rounded-card border border-border-subtle p-6 space-y-3">
          <p role="alert" className="text-sm font-bold text-text-main">{MSG_NAO_ENCONTRADA}</p>
          <Link to="/receitas" className={`${CLASSE_BOTAO} inline-flex items-center`}>Voltar à lista</Link>
        </section>
      </div>
    );
  }

  if (estado === 'erro') {
    return (
      <div className="space-y-6">
        {cabecalho}
        <section className="bg-surface rounded-card border border-border-subtle p-6 space-y-3">
          <p role="alert" className="text-sm font-bold text-text-main">{MSG_FALHA_CARREGAR}</p>
          <button type="button" onClick={tentarCarregarDeNovo} className={CLASSE_BOTAO}>Tentar de novo</button>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6 min-w-0">
      {cabecalho}
      {!podeEscrever && (
        <p role="status" className={CLASSE_AJUDA}>
          Você pode consultar esta receita. Só o dono ou o gerente altera receitas.
        </p>
      )}

      <div className="md:grid md:grid-cols-[minmax(0,1fr)_340px] md:gap-6 md:items-start min-w-0">
        <form onSubmit={salvar} noValidate aria-label="Receita" className="space-y-6 min-w-0 pb-44 md:pb-0">
          {erroGeral && <p role="alert" className="text-sm font-bold text-danger">{erroGeral}</p>}
          {bloqueioPlano && (
            <div className="rounded-card border border-danger p-4 space-y-2">
              <p role="alert" className="font-black text-danger">{MSG_PLANO}</p>
              <p className="text-sm text-text-main">{EXPLICACAO_PLANO}</p>
              {explicaPlanos ? (
                <p className="text-sm text-text-main">{EXPLICACAO_VER_PLANOS}</p>
              ) : (
                <button type="button" onClick={() => setExplicaPlanos(true)} className={CLASSE_BOTAO}>
                  Ver planos
                </button>
              )}
            </div>
          )}

          <fieldset disabled={!podeEscrever} className="space-y-6 min-w-0">
            <section aria-labelledby="secao-dados" className={CLASSE_SECAO}>
              <h2 id="secao-dados" className="text-xl font-black text-text-main">Dados</h2>
              <div className="grid gap-4 sm:grid-cols-2 min-w-0">
                <div className="sm:col-span-2">
                  <CampoTexto
                    id="receita-nome"
                    rotulo="Nome da receita"
                    valor={campos.nome}
                    onChange={alterarTexto('nome')}
                    erro={erros['receita-nome']}
                  />
                </div>
                <CampoTexto
                  id="receita-rendimento"
                  rotulo="Rendimento (quantas unidades rende)"
                  valor={campos.rendimento}
                  onChange={alterarTexto('rendimento')}
                  erro={erros['receita-rendimento']}
                  ajuda="Ex.: 25 trufas. Use vírgula ou ponto para fração."
                  inputMode="decimal"
                />
                <CampoTexto
                  id="receita-peso"
                  rotulo="Peso por unidade (g), opcional"
                  valor={campos.peso}
                  onChange={alterarTexto('peso')}
                  erro={erros['receita-peso']}
                  ajuda="Use só se quiser conferir o peso de cada unidade."
                  inputMode="decimal"
                />
              </div>
            </section>

            <SecaoIngredientes
              linhas={campos.ingredientes}
              erros={erros}
              desabilitado={!podeEscrever}
              aviso={avisoIngredientes}
              limiteAtingido={campos.ingredientes.length >= MAX_ITENS}
              onEscolher={escolherInsumo}
              onTrocar={trocarInsumo}
              onAlterar={alterarIngrediente}
              onAdicionar={adicionarIngrediente}
              onRemover={removerIngrediente}
            />

            <section aria-labelledby="secao-tempo" className={CLASSE_SECAO}>
              <h2 id="secao-tempo" className="text-xl font-black text-text-main">Tempo e custos</h2>
              <div className="grid gap-4 sm:grid-cols-2 min-w-0">
                <CampoTexto
                  id="receita-horas"
                  rotulo="Horas de preparo"
                  valor={campos.horas}
                  onChange={alterarTexto('horas')}
                  erro={erros['receita-horas']}
                  inputMode="numeric"
                />
                <CampoTexto
                  id="receita-minutos"
                  rotulo="Minutos de preparo (0 a 59)"
                  valor={campos.minutos}
                  onChange={alterarTexto('minutos')}
                  erro={erros['receita-minutos']}
                  inputMode="numeric"
                />
                <CampoReais
                  id="receita-valor-hora"
                  rotulo="Valor da sua hora (R$)"
                  digitos={campos.valorHoraDigitos}
                  onDigitos={alterarDigitos('valorHoraDigitos')}
                  ajuda="Digite só os números: 1500 vira 15,00."
                />
                <CampoTexto
                  id="receita-indiretos"
                  rotulo="Custos indiretos (%)"
                  valor={campos.indiretos}
                  onChange={alterarTexto('indiretos')}
                  erro={erros['receita-indiretos']}
                  ajuda="Luz, gás, água e aluguel, em % sobre ingredientes e mão de obra."
                  inputMode="decimal"
                />
                <CampoReais
                  id="receita-embalagem"
                  rotulo="Embalagem por unidade (R$)"
                  digitos={campos.embalagemDigitos}
                  onDigitos={alterarDigitos('embalagemDigitos')}
                  ajuda="Pote, caixa ou papel de cada unidade."
                />
              </div>
            </section>

            <section aria-labelledby="secao-preco" className={CLASSE_SECAO}>
              <h2 id="secao-preco" className="text-xl font-black text-text-main">Preço</h2>
              <CampoTexto
                id="receita-markup"
                rotulo="Markup (%)"
                valor={campos.markup}
                onChange={alterarTexto('markup')}
                erro={erros['receita-markup']}
                ajuda="Quanto o preço sobe em cima do custo. Ex.: 100 dobra o custo de cada unidade."
                inputMode="decimal"
              />
            </section>

            <SecaoOpcoes
              linhas={campos.opcoes}
              erros={erros}
              desabilitado={!podeEscrever}
              aviso={avisoOpcoes}
              onAlterar={alterarOpcao}
              onAdicionar={adicionarOpcao}
              onRemover={removerOpcao}
            />
          </fieldset>

          {podeEscrever && (
            <div className="flex flex-col sm:flex-row gap-3 sm:justify-end">
              <button type="button" onClick={() => sairDaTela('/receitas')} className={CLASSE_BOTAO}>
                Cancelar
              </button>
              <button type="submit" disabled={enviando} className={CLASSE_BOTAO_PRIMARIO}>
                {enviando ? 'Salvando...' : 'Salvar receita'}
              </button>
            </div>
          )}
        </form>

        <PainelFicha
          previa={previa}
          recolhido={recolhido}
          onAlternar={() => setRecolhido((atual) => !atual)}
          onTentarDeNovo={() => setTentativa((atual) => atual + 1)}
        />
      </div>
    </div>
  );
};

export default EditorReceita;
