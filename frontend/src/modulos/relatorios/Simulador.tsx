import React, { useEffect, useRef, useState } from 'react';
import { CartaoMarca, TituloMarca } from '../../componentes/marca';
import { reais, bpParaExibir } from '../custos/moeda';
import { simular, type RelatorioCanais, type Simulacao } from './api';

// Simulador "e se?": mexe na comissão, no cupom e no preço da 99 e vê o lucro do período mudar.
// Os números vêm de POST /relatorios/simular (o servidor calcula; nada é gravado). A chamada
// espera 350 ms depois do último toque no controle (debounce) e descarta resposta velha.

const ESPERA_MS = 350;

interface Props {
  relatorio: RelatorioCanais;
}

const Simulador: React.FC<Props> = ({ relatorio }) => {
  const taxas = relatorio.taxas_atuais;
  const n99 = relatorio.canais['99food'];
  const precoInicial = n99.preco_medio_centavos ?? 0;
  const [comissao, setComissao] = useState(taxas.comissao_99_bp);
  const [cupom, setCupom] = useState(taxas.cupom_99_bp);
  const [preco, setPreco] = useState(precoInicial);
  const [mexeu, setMexeu] = useState(false);
  const [resultado, setResultado] = useState<Simulacao | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [calculando, setCalculando] = useState(false);
  const pedido = useRef(0);

  useEffect(() => {
    if (!mexeu) return;
    const numero = ++pedido.current;
    const espera = setTimeout(() => {
      setCalculando(true);
      simular({
        de: relatorio.de,
        ate: relatorio.ate,
        comissao_bp: comissao,
        cupom_bp: cupom,
        preco_99_centavos: preco,
      })
        .then((r) => {
          if (numero !== pedido.current) return;
          setResultado(r);
          setErro(null);
        })
        .catch(() => {
          if (numero === pedido.current) setErro('Não foi possível simular agora. Tente de novo.');
        })
        .finally(() => {
          if (numero === pedido.current) setCalculando(false);
        });
    }, ESPERA_MS);
    return () => clearTimeout(espera);
  }, [mexeu, comissao, cupom, preco, relatorio.de, relatorio.ate]);

  const trocar = (definir: (v: number) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
    definir(Number(e.target.value));
    setMexeu(true);
  };

  if (n99.unidades === 0) {
    return (
      <CartaoMarca aria-labelledby="titulo-simulador" className="space-y-2">
        <TituloMarca como="h2" tamanho="md" id="titulo-simulador">E se...?</TituloMarca>
        <p className="text-sm text-text-muted">Sem vendas na 99 neste período, não há o que simular. Escolha um período com vendas da 99.</p>
      </CartaoMarca>
    );
  }

  const tetoPreco = Math.max(3000, precoInicial * 2);
  const lucro99 = resultado?.canais['99food'].lucro_por_unidade_centavos ?? null;

  return (
    <CartaoMarca aria-labelledby="titulo-simulador" className="space-y-5">
      <header className="space-y-1">
        <TituloMarca como="h2" tamanho="md" id="titulo-simulador">E se...?</TituloMarca>
        <p className="text-sm text-text-muted">Mude a comissão, o cupom ou o preço na 99 e veja o lucro do período.</p>
      </header>

      <Controle
        id="sim-comissao"
        rotulo="Comissão da 99"
        valorTexto={bpParaExibir(comissao)}
        min={0}
        max={4000}
        passo={50}
        valor={comissao}
        onChange={trocar(setComissao)}
      />
      <Controle
        id="sim-cupom"
        rotulo="Cupom que você banca"
        valorTexto={bpParaExibir(cupom)}
        min={0}
        max={3000}
        passo={50}
        valor={cupom}
        onChange={trocar(setCupom)}
      />
      <Controle
        id="sim-preco"
        rotulo="Preço do dindin na 99"
        valorTexto={reais(preco)}
        min={0}
        max={tetoPreco}
        passo={10}
        valor={preco}
        onChange={trocar(setPreco)}
      />

      <div aria-live="polite" className="space-y-1 rounded-card bg-vinho p-4 text-white">
        {erro ? (
          <p role="alert" className="text-sm font-bold">{erro}</p>
        ) : !resultado ? (
          <p className="text-sm">Mexa em um controle para ver o resultado.</p>
        ) : (
          <>
            <p className="text-sm">{calculando ? 'Calculando...' : 'Com esses números, o lucro do período seria'}</p>
            <p className="font-marca text-3xl text-dourado" data-testid="lucro-simulado">{reais(resultado.total.lucro_liquido_centavos)}</p>
            <p className="text-sm">
              Na 99: {lucro99 === null ? '—' : `${reais(lucro99)} por dindin`}. Hoje o período está em {reais(resultado.lucro_atual_centavos)}
              {' '}({resultado.diferenca_lucro_centavos >= 0 ? '+' : '-'}{reais(Math.abs(resultado.diferenca_lucro_centavos))}).
            </p>
          </>
        )}
      </div>
    </CartaoMarca>
  );
};

interface ControleProps {
  id: string;
  rotulo: string;
  valorTexto: string;
  min: number;
  max: number;
  passo: number;
  valor: number;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
}

const Controle: React.FC<ControleProps> = ({ id, rotulo, valorTexto, min, max, passo, valor, onChange }) => (
  <div className="space-y-1">
    <div className="flex items-baseline justify-between gap-3">
      <label htmlFor={id} className="text-sm font-bold text-text-main">{rotulo}</label>
      <output htmlFor={id} className="text-base font-extrabold text-titulo">{valorTexto}</output>
    </div>
    <input
      id={id}
      type="range"
      min={min}
      max={max}
      step={passo}
      value={valor}
      onChange={onChange}
      className="h-12 w-full accent-vinho"
    />
  </div>
);

export default Simulador;
