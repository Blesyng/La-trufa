import React, { useMemo, useRef, useState } from 'react';
import { mensagemDeErro } from '../../../utils/apiError';
import { ALERGENOS, UNIDADES_POR_FAMILIA, familiaDaUnidade, unidadeBaseDe, type UnidadeEmbalagem } from '../dominio';
import {
  custoEstimadoTexto,
  custoPorUnidadeParaExibir,
  exibirQuantidadeBase,
  tamanhoBaseMilesimos,
} from '../formatacao';
import {
  centavosDoPreco,
  decimalParaMilesimos,
  mascararPreco,
  milesimosDeNumero,
  normalizarDigitosPreco,
} from '../../../utils/entradaNumerica';
import { atualizarInsumo, criarInsumo, statusDoErro, type Insumo } from '../api';
import { MSG_NOME_EM_USO, mensagemDeFalhaAoSalvar } from '../mensagens';
import { validarInsumo, type CampoErro, type CamposInsumo, type ErrosInsumo } from '../validacao';

// Formulário de criar e editar insumo. Fica dentro de um Modal (na tela de Insumos).
// Erros do servidor: 400 mostra o texto dele; 409 de nome vai junto do campo; 402, 403 e 404
// têm texto próprio. Rede e 5xx o apiClient já mostra num toast.

const IDS: Record<CampoErro, string> = {
  nome: 'insumo-nome',
  quantidade: 'insumo-quantidade',
  preco: 'insumo-preco',
  estoque: 'insumo-estoque-quantidade',
};
const ORDEM_CAMPOS: readonly CampoErro[] = ['nome', 'quantidade', 'preco', 'estoque'];
const TODAS_UNIDADES: readonly UnidadeEmbalagem[] = ['g', 'kg', 'ml', 'L', 'un'];

const CLASSE_CAMPO = 'w-full min-h-11 px-4 rounded-button border border-border-subtle bg-background text-text-main';
const CLASSE_ROTULO = 'block text-sm font-bold text-text-main';
const CLASSE_AJUDA = 'text-xs text-text-muted';
const CLASSE_ERRO = 'text-sm font-bold text-danger';

function camposIniciais(insumo: Insumo | null): CamposInsumo {
  if (insumo === null) {
    return {
      nome: '',
      quantidadeEmbalagem: '',
      unidadeEmbalagem: 'g',
      precoDigitos: '',
      alergenos: [],
      quantidadeEstoque: '',
      unidadeEstoque: 'g',
    };
  }
  // A API guarda a unidade base; aqui se volta à forma que a pessoa conhece (1,5 kg, não 1500 g).
  const embalagem = exibirQuantidadeBase(milesimosDeNumero(insumo.tamanho_embalagem_base), insumo.unidade_base);
  const minimo = milesimosDeNumero(insumo.estoque_minimo_base);
  const estoque = minimo === 0n ? null : exibirQuantidadeBase(minimo, insumo.unidade_base);
  return {
    nome: insumo.nome,
    quantidadeEmbalagem: embalagem.valor,
    unidadeEmbalagem: embalagem.unidade,
    precoDigitos: String(insumo.preco_embalagem_centavos),
    alergenos: [...insumo.alergenos],
    quantidadeEstoque: estoque ? estoque.valor : '',
    unidadeEstoque: estoque ? estoque.unidade : UNIDADES_POR_FAMILIA[familiaDaUnidade(embalagem.unidade)][0],
  };
}

function focarPrimeiroErro(erros: ErrosInsumo): void {
  const primeiro = ORDEM_CAMPOS.find((campo) => erros[campo] !== undefined);
  if (primeiro) document.getElementById(IDS[primeiro])?.focus();
}

interface PropsFormulario {
  /** null para criar; o insumo atual para editar. */
  insumo: Insumo | null;
  onSalvo: (salvo: Insumo, criado: boolean) => void;
  onCancelar: () => void;
  /** Chamado quando o servidor diz que o insumo não existe mais (404). */
  onAtualizarLista: () => void;
}

const FormularioInsumo: React.FC<PropsFormulario> = ({ insumo, onSalvo, onCancelar, onAtualizarLista }) => {
  const edicao = insumo !== null;
  const [campos, setCampos] = useState<CamposInsumo>(() => camposIniciais(insumo));
  const [erros, setErros] = useState<ErrosInsumo>({});
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  // Ref além do estado: impede dois envios seguidos antes de o botão desabilitar.
  const enviandoRef = useRef(false);

  const familia = familiaDaUnidade(campos.unidadeEmbalagem);
  // Na edição a família não muda (o servidor recusa trocar massa por volume).
  const unidadesEmbalagem = edicao ? UNIDADES_POR_FAMILIA[familia] : TODAS_UNIDADES;
  const unidadesEstoque = UNIDADES_POR_FAMILIA[familia];

  const previa = useMemo(() => {
    const quantidade = decimalParaMilesimos(campos.quantidadeEmbalagem);
    if (quantidade === null || quantidade === 0n || campos.precoDigitos === '') return null;
    const tamanho = tamanhoBaseMilesimos(quantidade, campos.unidadeEmbalagem);
    return custoPorUnidadeParaExibir(
      custoEstimadoTexto(centavosDoPreco(campos.precoDigitos), tamanho),
      unidadeBaseDe(campos.unidadeEmbalagem)
    );
  }, [campos.quantidadeEmbalagem, campos.unidadeEmbalagem, campos.precoDigitos]);

  const limparErro = (campo: CampoErro) => setErros((atuais) => ({ ...atuais, [campo]: undefined }));

  const trocarUnidadeEmbalagem = (nova: UnidadeEmbalagem) => {
    if (familiaDaUnidade(nova) !== familia) {
      // Trocou a família (massa, volume ou unidades): o estoque mínimo não faz mais sentido. Limpa e avisa.
      setCampos((atuais) => ({
        ...atuais,
        unidadeEmbalagem: nova,
        quantidadeEstoque: '',
        unidadeEstoque: UNIDADES_POR_FAMILIA[familiaDaUnidade(nova)][0],
      }));
      setAviso('Você trocou a família da embalagem. O estoque mínimo foi limpo: informe de novo, na nova unidade.');
    } else {
      setCampos((atuais) => ({ ...atuais, unidadeEmbalagem: nova }));
    }
  };

  const alternarAlergeno = (chave: string) => {
    setCampos((atuais) => ({
      ...atuais,
      alergenos: atuais.alergenos.includes(chave)
        ? atuais.alergenos.filter((item) => item !== chave)
        : [...atuais.alergenos, chave],
    }));
  };

  const enviar = async (evento: React.FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    if (enviandoRef.current) return;
    setErroGeral(null);
    const resultado = validarInsumo(campos, { edicao });
    setErros(resultado.erros);
    if (resultado.corpo === null) {
      focarPrimeiroErro(resultado.erros);
      return;
    }

    enviandoRef.current = true;
    setEnviando(true);
    try {
      const salvo = insumo ? await atualizarInsumo(insumo.id, resultado.corpo) : await criarInsumo(resultado.corpo);
      onSalvo(salvo, insumo === null);
    } catch (erro) {
      const status = statusDoErro(erro);
      if (status === 409) {
        const porNome: ErrosInsumo = { nome: MSG_NOME_EM_USO };
        setErros(porNome);
        focarPrimeiroErro(porNome);
      } else if (status === 400) {
        setErroGeral(mensagemDeErro(erro, 'Confira os dados do insumo.'));
      } else {
        setErroGeral(mensagemDeFalhaAoSalvar(status));
        if (status === 404) onAtualizarLista();
      }
    } finally {
      enviandoRef.current = false;
      setEnviando(false);
    }
  };

  return (
    <form onSubmit={enviar} noValidate className="p-6 md:p-8 space-y-6">
      <h2 className="text-xl font-black text-text-main">{edicao ? 'Editar insumo' : 'Novo insumo'}</h2>

      {erroGeral && <p role="alert" className={CLASSE_ERRO}>{erroGeral}</p>}
      {aviso && <p role="status" className="text-sm font-bold text-text-main">{aviso}</p>}

      <div className="space-y-1">
        <label htmlFor={IDS.nome} className={CLASSE_ROTULO}>Nome do insumo</label>
        <input
          id={IDS.nome}
          type="text"
          autoComplete="off"
          value={campos.nome}
          onChange={(e) => {
            const { value } = e.target;
            setCampos((atuais) => ({ ...atuais, nome: value }));
            limparErro('nome');
          }}
          aria-invalid={erros.nome ? true : undefined}
          aria-describedby={erros.nome ? `${IDS.nome}-erro` : undefined}
          className={CLASSE_CAMPO}
        />
        {erros.nome && <p id={`${IDS.nome}-erro`} role="alert" className={CLASSE_ERRO}>{erros.nome}</p>}
      </div>

      <fieldset className="space-y-2">
        <legend className={CLASSE_ROTULO}>Embalagem que você compra</legend>
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="flex-1 space-y-1">
            <label htmlFor={IDS.quantidade} className="block text-sm font-bold text-text-main">Quantidade</label>
            <input
              id={IDS.quantidade}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={campos.quantidadeEmbalagem}
              onChange={(e) => {
                const { value } = e.target;
                setCampos((atuais) => ({ ...atuais, quantidadeEmbalagem: value }));
                limparErro('quantidade');
              }}
              aria-invalid={erros.quantidade ? true : undefined}
              aria-describedby={`${IDS.quantidade}-ajuda${erros.quantidade ? ` ${IDS.quantidade}-erro` : ''}`}
              className={CLASSE_CAMPO}
            />
          </div>
          <div className="space-y-1 sm:w-40">
            <label htmlFor="insumo-unidade" className="block text-sm font-bold text-text-main">Unidade</label>
            <select
              id="insumo-unidade"
              value={campos.unidadeEmbalagem}
              onChange={(e) => trocarUnidadeEmbalagem(e.target.value as UnidadeEmbalagem)}
              className={CLASSE_CAMPO}
            >
              {unidadesEmbalagem.map((unidade) => (
                <option key={unidade} value={unidade}>{unidade}</option>
              ))}
            </select>
          </div>
        </div>
        <p id={`${IDS.quantidade}-ajuda`} className={CLASSE_AJUDA}>
          Use vírgula ou ponto no decimal, como 1,5 ou 1.5. Sem separador de milhar: 1500 g se escreve 1500.
        </p>
        {erros.quantidade && <p id={`${IDS.quantidade}-erro`} role="alert" className={CLASSE_ERRO}>{erros.quantidade}</p>}
      </fieldset>

      <div className="space-y-1">
        <label htmlFor={IDS.preco} className={CLASSE_ROTULO}>Preço da embalagem (R$)</label>
        <input
          id={IDS.preco}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={mascararPreco(campos.precoDigitos)}
          onChange={(e) => {
            const digitos = normalizarDigitosPreco(e.target.value);
            setCampos((atuais) => ({ ...atuais, precoDigitos: digitos }));
            limparErro('preco');
          }}
          aria-invalid={erros.preco ? true : undefined}
          aria-describedby={`${IDS.preco}-ajuda${erros.preco ? ` ${IDS.preco}-erro` : ''}`}
          className={CLASSE_CAMPO}
        />
        <p id={`${IDS.preco}-ajuda`} className={CLASSE_AJUDA}>Digite só os números: 1250 vira 12,50.</p>
        {erros.preco && <p id={`${IDS.preco}-erro`} role="alert" className={CLASSE_ERRO}>{erros.preco}</p>}
      </div>

      <div
        aria-live="polite"
        className="rounded-button border border-border-subtle bg-background p-4 space-y-1"
      >
        {previa ? (
          <p className="text-sm font-bold text-text-main">Custo por unidade: {previa}</p>
        ) : (
          <p className="text-sm text-text-muted">Preencha a embalagem e o preço para ver a estimativa.</p>
        )}
        <p className={CLASSE_AJUDA}>Estimativa; o valor oficial vem do servidor</p>
      </div>

      <fieldset className="space-y-2">
        <legend className={CLASSE_ROTULO}>Alérgenos (se houver)</legend>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {ALERGENOS.map((alergeno) => (
            <label
              key={alergeno.chave}
              className="flex items-center gap-3 min-h-11 px-3 rounded-button border border-border-subtle text-sm font-bold text-text-main"
            >
              <input
                type="checkbox"
                checked={campos.alergenos.includes(alergeno.chave)}
                onChange={() => alternarAlergeno(alergeno.chave)}
                className="w-5 h-5 accent-primary"
              />
              <span>{alergeno.rotulo}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="space-y-2">
        <legend className={CLASSE_ROTULO}>Estoque mínimo (opcional)</legend>
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="flex-1 space-y-1">
            <label htmlFor={IDS.estoque} className="block text-sm font-bold text-text-main">Quantidade mínima</label>
            <input
              id={IDS.estoque}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={campos.quantidadeEstoque}
              onChange={(e) => {
                const { value } = e.target;
                setCampos((atuais) => ({ ...atuais, quantidadeEstoque: value }));
                limparErro('estoque');
              }}
              aria-invalid={erros.estoque ? true : undefined}
              aria-describedby={`${IDS.estoque}-ajuda${erros.estoque ? ` ${IDS.estoque}-erro` : ''}`}
              className={CLASSE_CAMPO}
            />
          </div>
          <div className="space-y-1 sm:w-40">
            <label htmlFor="insumo-estoque-unidade" className="block text-sm font-bold text-text-main">Unidade do mínimo</label>
            <select
              id="insumo-estoque-unidade"
              value={campos.unidadeEstoque}
              onChange={(e) => setCampos((atuais) => ({ ...atuais, unidadeEstoque: e.target.value as UnidadeEmbalagem }))}
              className={CLASSE_CAMPO}
            >
              {unidadesEstoque.map((unidade) => (
                <option key={unidade} value={unidade}>{unidade}</option>
              ))}
            </select>
          </div>
        </div>
        <p id={`${IDS.estoque}-ajuda`} className={CLASSE_AJUDA}>
          Deixe vazio para não definir um mínimo. A unidade segue a família da embalagem.
        </p>
        {erros.estoque && <p id={`${IDS.estoque}-erro`} role="alert" className={CLASSE_ERRO}>{erros.estoque}</p>}
      </fieldset>

      <div className="flex flex-col sm:flex-row gap-3 justify-end">
        <button
          type="button"
          onClick={onCancelar}
          className="min-h-11 px-5 rounded-button border border-border-subtle text-text-main font-bold"
        >
          Cancelar
        </button>
        <button
          type="submit"
          disabled={enviando}
          className="min-h-11 px-5 rounded-button bg-primary text-primary-contrast font-bold disabled:opacity-60"
        >
          {enviando ? 'Salvando...' : edicao ? 'Salvar alterações' : 'Cadastrar insumo'}
        </button>
      </div>
    </form>
  );
};

export default FormularioInsumo;
