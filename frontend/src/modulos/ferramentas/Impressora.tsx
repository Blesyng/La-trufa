import React, { useState } from 'react';
import { Bluetooth, Printer, Unplug, Usb } from 'lucide-react';
import { BotaoPilula, CartaoMarca, TituloMarca } from '../../componentes/marca';
import { imprimirCodigoEscPos } from '../fidelidade/impressao/impressoraTermica';
import { useImpressoraTermica } from '../fidelidade/impressao/useImpressoraTermica';

const BOTAO_CONEXAO =
  'inline-flex min-h-12 items-center justify-center gap-1.5 rounded-pilula border-2 border-coral-claro bg-surface px-3 text-sm font-bold text-titulo disabled:opacity-60';

/** Ferramentas > Impressora: conectar (Bluetooth/USB), ver o estado e testar a impressão. */
const Impressora: React.FC = () => {
  const impressora = useImpressoraTermica();
  const [testando, setTestando] = useState(false);
  const [aviso, setAviso] = useState('');
  const [erroTeste, setErroTeste] = useState('');
  const conectada = impressora.estado.status === 'conectada';

  const testar = async () => {
    setAviso('');
    setErroTeste('');
    setTestando(true);
    try {
      await imprimirCodigoEscPos({ loja: 'Teste de impressão', codigo: 'TESTE', urlCartao: `${window.location.origin}/fidelidade` });
      setAviso('Teste enviado! Confira se o papel saiu.');
    } catch (e) {
      setErroTeste(e instanceof Error && e.message ? e.message : 'Não foi possível imprimir o teste.');
    } finally {
      setTestando(false);
    }
  };

  const mensagemErro = erroTeste || impressora.erro;

  return (
    <CartaoMarca aria-labelledby="ferr-impressora" className="space-y-3">
      <TituloMarca como="h2" tamanho="md" id="ferr-impressora">Impressora</TituloMarca>
      <p className="text-sm text-text-muted">Conecte a impressora de cupom para imprimir o código do cartão fidelidade.</p>
      <p
        role="status"
        data-testid="estado-impressora"
        className="inline-flex items-center gap-1.5 rounded-pilula bg-creme-claro px-3 py-1.5 text-sm font-bold text-vinho-escuro"
      >
        <Printer size={16} aria-hidden="true" />
        {conectada
          ? `Conectada: ${impressora.estado.nome ?? 'impressora'}`
          : impressora.conectando
            ? 'Conectando…'
            : 'Nenhuma impressora conectada'}
      </p>
      {conectada ? (
        <div className="space-y-2">
          <BotaoPilula seta={false} icone={<Printer size={20} />} carregando={testando} textoCarregando="Imprimindo…" onClick={testar}>
            Testar impressão
          </BotaoPilula>
          <button type="button" onClick={impressora.desconectar} className={`${BOTAO_CONEXAO} w-full`}>
            <Unplug size={16} aria-hidden="true" />
            Desconectar
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" disabled={impressora.conectando} onClick={() => void impressora.conectarBluetooth()} className={BOTAO_CONEXAO}>
            <Bluetooth size={16} aria-hidden="true" />
            Conectar Bluetooth
          </button>
          <button type="button" disabled={impressora.conectando} onClick={() => void impressora.conectarSerial()} className={BOTAO_CONEXAO}>
            <Usb size={16} aria-hidden="true" />
            Conectar USB
          </button>
        </div>
      )}
      {aviso && <p role="status" className="text-sm font-semibold text-titulo">{aviso}</p>}
      {mensagemErro && <p role="alert" className="text-sm font-semibold text-danger">{mensagemErro}</p>}
    </CartaoMarca>
  );
};

export default Impressora;
