import React, { useContext, useState } from 'react';
import { BotaoPilula, CampoPilula, CartaoMarca } from '../../componentes/marca';
import { AuthContext } from '../../context/AuthContextValue';
import { buscarPedido, cancelarPedido, erroDaApi, listarPedidos, type PedidoDetalhe, type PedidoResumo } from './api';
import { formatarReais, ROTULO_CANAL, type Canal } from './dominio';

/** Últimas vendas entregues, para cancelar a que foi registrada errada. Só dona e gerente. */
const UltimasVendas: React.FC = () => {
  const papel = useContext(AuthContext)?.user?.papel;
  const [vendas, setVendas] = useState<PedidoResumo[] | null>(null);
  const [escolhida, setEscolhida] = useState<PedidoDetalhe | null>(null);
  const [motivo, setMotivo] = useState('');
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState(false);

  if (papel !== 'owner' && papel !== 'manager') return null;

  const executar = async (acao: () => Promise<void>, falha: string) => {
    setErro('');
    setOcupado(true);
    try {
      await acao();
    } catch (e) {
      setErro(erroDaApi(e, falha));
    } finally {
      setOcupado(false);
    }
  };
  const carregar = async () => {
    const { items } = await listarPedidos({ status: 'entregue', ordem: 'criado', direcao: 'desc', limit: 10 });
    setVendas(items);
  };
  const cancelar = () => {
    if (!escolhida) return;
    if (motivo.trim().length < 3) return setErro('Conte o motivo (mínimo 3 letras).');
    void executar(async () => {
      await cancelarPedido(escolhida.id, motivo.trim());
      setAviso(`Venda nº ${escolhida.numero} cancelada. Ela saiu do faturamento e o estoque voltou. Se o cliente pagou, devolva o dinheiro.`);
      setEscolhida(null);
      setMotivo('');
      await carregar();
    }, 'Não foi possível cancelar.');
  };

  return (
    <section aria-label="Últimas vendas" className="space-y-3">
      {vendas === null ? (
        <button type="button" disabled={ocupado} onClick={() => void executar(carregar, 'Não foi possível carregar as vendas.')}
          className="min-h-12 px-1 text-sm font-bold text-vinho underline underline-offset-4">
          Registrou errado? Ver últimas vendas
        </button>
      ) : (
        <CartaoMarca compacto className="space-y-2">
          <h2 className="text-sm font-bold text-text-main">Últimas vendas</h2>
          {vendas.length === 0 && <p className="text-sm text-text-muted">Nenhuma venda entregue.</p>}
          <ul className="divide-y divide-border-subtle">
            {vendas.map((v) => (
              <li key={v.id} className="space-y-2 py-2">
                <div className="flex items-center justify-between gap-2 text-sm text-text-main">
                  <span className="min-w-0">
                    <strong>nº {v.numero}</strong> · {ROTULO_CANAL[v.canal as Canal] ?? v.canal} · {formatarReais(v.total_centavos)}
                    <span className="block text-xs text-text-muted">
                      {new Date(v.created_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                      {v.cliente && ` · ${v.cliente.nome}`}
                    </span>
                  </span>
                  {escolhida?.id !== v.id && (
                    <button type="button" disabled={ocupado} aria-label={`Cancelar venda nº ${v.numero}`}
                      onClick={() => void executar(async () => { setAviso(''); setMotivo(''); setEscolhida(await buscarPedido(v.id)); }, 'Não foi possível abrir a venda.')}
                      className="min-h-12 shrink-0 rounded-pilula px-3 font-bold text-danger">
                      Cancelar
                    </button>
                  )}
                </div>
                {escolhida?.id === v.id && (
                  <div className="space-y-2 rounded-card border border-border-subtle p-3 text-sm text-text-main">
                    <p>{escolhida.itens.map((i) => `${i.quantidade}x ${i.nome_produto}`).join(', ')}</p>
                    <CampoPilula id="motivo-venda" rotulo="Motivo do cancelamento" placeholder="Motivo do cancelamento" value={motivo} maxLength={300} onChange={(e) => setMotivo(e.target.value)} />
                    <BotaoPilula variante="secundaria" seta={false} carregando={ocupado} textoCarregando="Cancelando…" onClick={cancelar}>Confirmar cancelamento</BotaoPilula>
                    <button type="button" onClick={() => setEscolhida(null)} className="min-h-12 w-full font-bold text-text-muted">Voltar</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </CartaoMarca>
      )}
      {aviso && <p role="status" className="text-sm font-semibold text-text-main">{aviso}</p>}
      {erro && <p role="alert" className="text-sm font-semibold text-danger">{erro}</p>}
    </section>
  );
};

export default UltimasVendas;
