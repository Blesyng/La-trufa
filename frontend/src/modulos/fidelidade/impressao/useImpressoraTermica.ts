import { useCallback, useState, useSyncExternalStore } from 'react';
import {
  assinarEstadoImpressora,
  conectarImpressoraBluetooth,
  conectarImpressoraSerial,
  desconectarImpressora,
  obterEstadoImpressora,
  suportaBluetooth,
  suportaSerial,
} from './impressoraTermica';

function mensagemErroImpressora(erro: unknown, padrao: string): string {
  if (erro instanceof Error && erro.message.trim()) return erro.message;
  return padrao;
}

/**
 * Hook reativo para conectar/desconectar impressora térmica (Bluetooth ou USB/Serial).
 * Usa `useSyncExternalStore` para sincronizar todas as telas que compartilham a conexão.
 */
export function useImpressoraTermica() {
  const estado = useSyncExternalStore(assinarEstadoImpressora, obterEstadoImpressora, obterEstadoImpressora);
  const [erro, setErro] = useState('');

  const limparErro = useCallback(() => setErro(''), []);

  const conectarBluetooth = useCallback(async () => {
    setErro('');
    try {
      await conectarImpressoraBluetooth();
    } catch (e) {
      setErro(mensagemErroImpressora(e, 'Não foi possível conectar à impressora Bluetooth.'));
    }
  }, []);

  const conectarSerial = useCallback(async () => {
    setErro('');
    try {
      await conectarImpressoraSerial();
    } catch (e) {
      setErro(mensagemErroImpressora(e, 'Não foi possível conectar à impressora USB.'));
    }
  }, []);

  const desconectar = useCallback(async () => {
    setErro('');
    await desconectarImpressora();
  }, []);

  return {
    estado,
    erro,
    conectando: estado.status === 'conectando',
    bluetoothSuportado: suportaBluetooth(),
    serialSuportado: suportaSerial(),
    conectarBluetooth,
    conectarSerial,
    desconectar,
    limparErro,
  };
}
