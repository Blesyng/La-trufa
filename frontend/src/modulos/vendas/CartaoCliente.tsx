import { useCallback, useState } from 'react';
import { Cake, ChevronDown, ChevronUp, MessageCircle, Pencil } from 'lucide-react';
import { CartaoMarca } from '../../componentes/marca';
import ModelosWhatsApp from '../../componentes/ModelosWhatsApp';
import { nomeCanal } from '../fidelidade/formatacao';
import CartaoDoCliente from '../fidelidade/painel/CartaoDoCliente';
import { buscarCliente, enderecoEmTexto, erroDaApi, lerFicha, type Cliente, type FichaCliente, type PerfilCliente, type Promocao } from './api';
import { dataNascimentoBr, formatarData, formatarReais, formatarTelefone, rotuloEncomenda } from './dominio';
import { sugestoesParaCliente } from './mensagens';

interface CartaoClienteProps {
  cliente: PerfilCliente;
  promocao: Promocao;
  onEditar: (c: Cliente) => void;
  aoMudar: () => void;
}

const TITULO = 'text-sm font-bold text-titulo';

function Dado({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-text-muted">{rotulo}</dt>
      <dd className="break-words text-sm font-bold text-text-main">{valor}</dd>
    </div>
  );
}

function Ficha({ ficha, aoMudar }: { ficha: FichaCliente; aoMudar: () => void }) {
  const { preferencias: pref } = ficha;
  const costume = [pref.dia_semana && `mais na ${pref.dia_semana}`.replace('na domingo', 'no domingo').replace('na sábado', 'no sábado'), pref.periodo && (pref.periodo === 'manhã' ? 'de manhã' : `à ${pref.periodo}`)]
    .filter(Boolean)
    .join(', ');
  return (
    <div className="space-y-5 text-sm">
      <section className="space-y-2">
        <h3 className={TITULO}>Preferências</h3>
        {pref.sabores.length > 0 ? (
          <ul aria-label="Sabores comprados" className="flex flex-wrap gap-2">
            {pref.sabores.map((s) => (
              <li key={s.sabor} className="rounded-pilula bg-coral-claro px-3 py-1 font-bold text-vinho-escuro">{s.quantidade}× {s.sabor}</li>
            ))}
          </ul>
        ) : <p className="text-text-muted">Aparecem depois da primeira compra.</p>}
        {ficha.compras > 0 && (
          <dl className="grid grid-cols-2 gap-3">
            <Dado rotulo="Gasto médio por compra" valor={ficha.ticket_medio_centavos === null ? '—' : formatarReais(ficha.ticket_medio_centavos)} />
            <Dado rotulo="Costuma comprar por" valor={nomeCanal(pref.canal) || '—'} />
            {costume && <Dado rotulo="Quando compra" valor={costume} />}
            {pref.intervalo_dias !== null && <Dado rotulo="Volta a cada" valor={pref.intervalo_dias === 1 ? '1 dia' : `${pref.intervalo_dias} dias`} />}
          </dl>
        )}
        <p><span className="font-bold">Observações: </span>{ficha.observacoes || 'Nenhuma'}</p>
      </section>

      <section className="space-y-2">
        <h3 className={TITULO}>Compras</h3>
        {ficha.compras_recentes.length === 0 && <p className="text-text-muted">Nenhuma venda registrada no nome desta pessoa.</p>}
        <ul className="max-h-96 space-y-2 overflow-y-auto" aria-label="Compras">
          {ficha.compras_recentes.map((c) => (
            <li key={c.id} className="rounded-2xl bg-creme-claro p-3 text-tinta">
              <div className="flex justify-between gap-2 font-bold">
                <span>#{c.numero} · {formatarData(c.created_at)} · {rotuloEncomenda(c.status)}</span>
                <span className="shrink-0">{formatarReais(c.total_centavos)}</span>
              </div>
              <p>{c.itens.map((i) => `${i.quantidade}x ${i.nome}`).join(', ')}</p>
              <p className="text-xs">{[nomeCanal(c.canal), c.lotes.length > 0 && `Lote ${c.lotes.join(', ')}`].filter(Boolean).join(' · ')}</p>
              {c.observacoes && <p className="text-xs">Obs.: {c.observacoes}</p>}
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-2">
        <h3 className={TITULO}>Cartão fidelidade</h3>
        {ficha.cartao ? (
          <>
            <p>
              Desde {formatarData(ficha.cartao.desde)} · {ficha.cartao.total_selos} {ficha.cartao.total_selos === 1 ? 'selo' : 'selos'} no total · {ficha.cartao.total_resgates}{' '}
              {ficha.cartao.total_resgates === 1 ? 'prêmio retirado' : 'prêmios retirados'}
            </p>
            <details className="rounded-card border border-border-subtle p-3">
              <summary className="min-h-8 cursor-pointer font-bold text-titulo">Histórico e ajuste de selos</summary>
              <div className="mt-3">
                <CartaoDoCliente lead={{ id: ficha.cartao.id, nome: ficha.nome, whatsapp: ficha.telefone ?? '' }} aoMudar={aoMudar} />
              </div>
            </details>
          </>
        ) : <p className="text-text-muted">Ainda não participa. O cartão é criado quando a pessoa se cadastra pelo QR da etiqueta.</p>}
      </section>

      <p><span className="font-bold">Endereço: </span>{enderecoEmTexto(ficha) || 'Não informado'}</p>
      {ficha.email && <p className="break-all"><span className="font-bold">E-mail: </span>{ficha.email}</p>}
    </div>
  );
}

/** Uma pessoa na lista: resumo sempre à vista e a ficha completa ao abrir. */
export default function CartaoCliente({ cliente, promocao, onEditar, aoMudar }: CartaoClienteProps) {
  const [aberto, setAberto] = useState(false);
  const [mensagem, setMensagem] = useState(false);
  const [ficha, setFicha] = useState<FichaCliente | null>(null);
  const [erro, setErro] = useState('');

  const carregar = useCallback(async () => {
    try {
      setFicha(await lerFicha(cliente.id));
      setErro('');
    } catch (e) {
      setErro(erroDaApi(e, 'Não foi possível carregar a ficha.'));
    }
  }, [cliente.id]);

  const alternar = () => {
    setAberto(!aberto);
    if (!aberto) void carregar();
  };

  // Editar usa o cadastro puro: o telefone da ficha pode ter vindo do cartão.
  const editar = async () => {
    try {
      onEditar(await buscarCliente(cliente.id));
    } catch (e) {
      setAberto(true);
      setErro(erroDaApi(e, 'Não foi possível abrir o cliente.'));
    }
  };

  const nasc = dataNascimentoBr(cliente.data_nascimento);
  const { cartao } = cliente;
  const premio = cartao !== null && cartao.selos_atuais >= promocao.selos_necessarios;
  return (
    <CartaoMarca como="li" compacto className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="break-words font-bold text-text-main">{cliente.nome}</p>
          {cliente.telefone && <p className="text-sm text-text-muted">{formatarTelefone(cliente.telefone)}</p>}
          {nasc && <p className="flex items-center gap-1.5 text-sm text-text-muted"><Cake aria-hidden="true" size={16} /> {nasc}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {cartao && (
            <span className="rounded-pilula bg-vinho px-3 py-1 text-sm font-extrabold text-dourado" aria-label={`${cartao.selos_atuais} de ${promocao.selos_necessarios} selos`}>
              {cartao.selos_atuais}/{promocao.selos_necessarios} ★
            </span>
          )}
          <button type="button" onClick={editar} aria-label={`Editar ${cliente.nome}`} className="flex h-12 w-12 items-center justify-center rounded-full bg-creme-claro text-vinho">
            <Pencil aria-hidden="true" size={20} />
          </button>
        </div>
      </div>
      {premio && <p className="rounded-2xl bg-dourado px-3 py-2 text-sm font-bold text-tinta">🎁 Cartão completo: tem prêmio para retirar</p>}
      <dl className="grid grid-cols-3 gap-2">
        <Dado rotulo="Última compra" valor={formatarData(cliente.ultima_compra) || '—'} />
        <Dado rotulo={cliente.compras === 1 ? '1 compra' : `${cliente.compras} compras`} valor={formatarReais(cliente.total_gasto_centavos)} />
        <Dado rotulo="Favorito" valor={cliente.sabor_favorito ?? '—'} />
      </dl>
      {cliente.telefone ? (
        <button type="button" onClick={() => setMensagem(true)} aria-label={`Abrir WhatsApp de ${cliente.nome}`} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-pilula bg-vinho px-5 text-sm font-bold text-white shadow-marca">
          <MessageCircle aria-hidden="true" size={18} /> Chamar no WhatsApp
        </button>
      ) : <p className="text-sm text-text-muted">Sem WhatsApp. Toque no lápis para adicionar.</p>}
      <button type="button" onClick={alternar} aria-expanded={aberto} className="flex min-h-12 w-full items-center justify-between rounded-pilula bg-creme-claro px-4 text-sm font-bold text-vinho">
        Compras, preferências e selos
        {aberto ? <ChevronUp aria-hidden="true" size={20} /> : <ChevronDown aria-hidden="true" size={20} />}
      </button>
      {aberto && (
        <div className="px-1">
          {erro && <p role="alert" className="text-sm font-semibold text-danger">{erro}</p>}
          {!ficha && !erro && <p role="status" className="text-sm text-text-muted">Carregando…</p>}
          {ficha && <Ficha ficha={ficha} aoMudar={() => { void carregar(); aoMudar(); }} />}
        </div>
      )}
      {mensagem && cliente.telefone && (
        <ModelosWhatsApp nome={cliente.nome} telefone={cliente.telefone} sugestoes={sugestoesParaCliente(cliente, promocao)} onFechar={() => setMensagem(false)} />
      )}
    </CartaoMarca>
  );
}
