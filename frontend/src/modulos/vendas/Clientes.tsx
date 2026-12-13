import React, { useCallback, useEffect, useState } from 'react';
import { Cake, ChevronDown, ChevronUp, MapPin, MessageCircle, Pencil, Phone, Plus, Search, User } from 'lucide-react';
import { BotaoPilula, CampoPilula, CartaoMarca, TituloMarca } from '../../componentes/marca';
import {
  atualizarCliente,
  buscarCliente,
  criarCliente,
  enderecoEmTexto,
  erroDaApi,
  listarClientes,
  listarPedidos,
  salvarEndereco,
  type Cliente,
  type PedidoResumo,
} from './api';
import { dataNascimentoBr, formatarData, formatarReais, formatarTelefone, rotuloEncomenda } from './dominio';
import ModelosWhatsApp from '../../componentes/ModelosWhatsApp';

const CLASSE_AREA =
  'min-h-24 w-full rounded-card border-2 border-coral-claro bg-surface p-3 text-base text-text-main outline-none focus:border-vinho';

interface FormClienteProps {
  inicial: Cliente | null;
  onSalvo: () => void;
  onCancelar: () => void;
}

const FormCliente: React.FC<FormClienteProps> = ({ inicial, onSalvo, onCancelar }) => {
  const [nome, setNome] = useState(inicial?.nome ?? '');
  const [telefone, setTelefone] = useState(formatarTelefone(inicial?.telefone));
  const [nascimento, setNascimento] = useState(inicial?.data_nascimento ?? '');
  const [endereco, setEndereco] = useState(enderecoEmTexto(inicial));
  const [observacoes, setObservacoes] = useState(inicial?.observacoes ?? '');
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  const salvar = async (evento: React.FormEvent) => {
    evento.preventDefault();
    if (nome.trim().length < 2) {
      setErro('Informe o nome do cliente.');
      return;
    }
    setErro('');
    setSalvando(true);
    try {
      let cliente: Cliente;
      if (inicial) {
        cliente = await atualizarCliente(inicial.id, {
          nome: nome.trim(),
          telefone: telefone.trim() || null,
          data_nascimento: nascimento || null,
          observacoes: observacoes.trim() || null,
        });
      } else {
        cliente = await criarCliente({
          nome: nome.trim(),
          ...(telefone.trim() ? { telefone: telefone.trim() } : {}),
          ...(nascimento ? { data_nascimento: nascimento } : {}),
          ...(observacoes.trim() ? { observacoes: observacoes.trim() } : {}),
        });
      }
      await salvarEndereco(cliente.id, inicial?.enderecos?.[0], endereco);
      onSalvo();
    } catch (e) {
      setErro(erroDaApi(e, 'Não foi possível salvar o cliente.'));
    } finally {
      setSalvando(false);
    }
  };

  return (
    <form onSubmit={salvar} className="space-y-4" aria-label={inicial ? 'Editar cliente' : 'Novo cliente'}>
      <TituloMarca tamanho="lg">{inicial ? 'Editar cliente' : 'Novo cliente'}</TituloMarca>
      <CampoPilula id="cli-nome" rotulo="Nome" icone={<User size={20} />} placeholder="Nome" value={nome} maxLength={120} onChange={(e) => setNome(e.target.value)} />
      <CampoPilula
        id="cli-whatsapp"
        rotulo="WhatsApp"
        icone={<Phone size={20} />}
        placeholder="WhatsApp (com DDD)"
        inputMode="tel"
        value={telefone}
        onChange={(e) => setTelefone(e.target.value)}
      />
      <CampoPilula
        id="cli-nascimento"
        rotulo="Data de nascimento"
        rotuloVisivel
        icone={<Cake size={20} />}
        type="date"
        value={nascimento}
        max={new Date().toISOString().slice(0, 10)}
        onChange={(e) => setNascimento(e.target.value)}
      />
      <CampoPilula id="cli-endereco" rotulo="Endereço" icone={<MapPin size={20} />} placeholder="Endereço" value={endereco} maxLength={200} onChange={(e) => setEndereco(e.target.value)} />
      <div className="space-y-1.5">
        <label htmlFor="cli-obs" className="sr-only">Observações</label>
        <textarea id="cli-obs" className={CLASSE_AREA} placeholder="Observações (alergias, gostos…)" maxLength={1000} value={observacoes} onChange={(e) => setObservacoes(e.target.value)} />
      </div>
      {erro && <p role="alert" className="text-sm font-semibold text-danger">{erro}</p>}
      <div className="space-y-2">
        <BotaoPilula type="submit" carregando={salvando} textoCarregando="Salvando…">Salvar cliente</BotaoPilula>
        <BotaoPilula variante="secundaria" seta={false} onClick={onCancelar}>Cancelar</BotaoPilula>
      </div>
    </form>
  );
};

const CartaoCliente: React.FC<{ cliente: Cliente; onEditar: (c: Cliente) => void }> = ({ cliente, onEditar }) => {
  const [aberto, setAberto] = useState(false);
  const [mensagem, setMensagem] = useState(false);
  const [detalhe, setDetalhe] = useState<Cliente | null>(null);
  const [pedidos, setPedidos] = useState<PedidoResumo[] | null>(null);
  const [erro, setErro] = useState('');

  const alternar = async () => {
    const abrindo = !aberto;
    setAberto(abrindo);
    if (!abrindo || detalhe) return;
    try {
      const [dados, historico] = await Promise.all([buscarCliente(cliente.id), listarPedidos({ customer_id: cliente.id, limit: 10 })]);
      setDetalhe(dados);
      setPedidos(historico.items);
    } catch (e) {
      setErro(erroDaApi(e, 'Não foi possível carregar o histórico.'));
    }
  };

  // Editar precisa do endereço atual: busca o detalhe se o cartão ainda não foi aberto.
  const editar = async () => {
    try {
      onEditar(detalhe ?? (await buscarCliente(cliente.id)));
    } catch (e) {
      setAberto(true);
      setErro(erroDaApi(e, 'Não foi possível abrir o cliente.'));
    }
  };

  const nasc = dataNascimentoBr(cliente.data_nascimento);
  return (
    <CartaoMarca como="li" compacto className="space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-bold text-text-main">{cliente.nome}</p>
          {cliente.telefone && (
            <button
              type="button"
              onClick={() => setMensagem(true)}
              aria-label={`Abrir WhatsApp de ${cliente.nome}`}
              className="inline-flex min-h-12 items-center gap-1.5 text-sm font-semibold text-titulo"
            >
              <MessageCircle aria-hidden="true" size={18} /> {formatarTelefone(cliente.telefone)}
            </button>
          )}
          {nasc && (
            <p className="flex items-center gap-1.5 text-sm text-text-muted">
              <Cake aria-hidden="true" size={16} /> {nasc}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={editar}
          aria-label={`Editar ${cliente.nome}`}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-creme-claro text-vinho"
        >
          <Pencil aria-hidden="true" size={20} />
        </button>
      </div>
      <button
        type="button"
        onClick={alternar}
        aria-expanded={aberto}
        className="flex min-h-12 w-full items-center justify-between rounded-pilula bg-creme-claro px-4 text-sm font-bold text-vinho"
      >
        Endereço, observações e pedidos
        {aberto ? <ChevronUp aria-hidden="true" size={20} /> : <ChevronDown aria-hidden="true" size={20} />}
      </button>
      {aberto && (
        <div className="space-y-2 px-1 text-sm">
          {erro && <p role="alert" className="font-semibold text-danger">{erro}</p>}
          {!detalhe && !erro && <p role="status" className="text-text-muted">Carregando…</p>}
          {detalhe && (
            <>
              <p><span className="font-bold">Endereço: </span>{enderecoEmTexto(detalhe) || 'Não informado'}</p>
              <p><span className="font-bold">Observações: </span>{detalhe.observacoes || 'Nenhuma'}</p>
              <div>
                <p className="font-bold">Histórico de pedidos</p>
                {pedidos && pedidos.length === 0 && <p className="text-text-muted">Ainda não comprou.</p>}
                <ul className="space-y-1">
                  {pedidos?.map((p) => (
                    <li key={p.id} className="flex justify-between gap-2">
                      <span>#{p.numero} · {formatarData(p.created_at)} · {rotuloEncomenda(p.status)}</span>
                      <span className="font-semibold">{formatarReais(p.total_centavos)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}
        </div>
      )}
      {mensagem && cliente.telefone && (
        <ModelosWhatsApp nome={cliente.nome} telefone={cliente.telefone} onFechar={() => setMensagem(false)} />
      )}
    </CartaoMarca>
  );
};

/** Clientes: busca, lista, histórico de pedidos e cadastro. */
const Clientes: React.FC = () => {
  const [busca, setBusca] = useState('');
  const [termo, setTermo] = useState('');
  const [clientes, setClientes] = useState<Cliente[] | null>(null);
  const [erro, setErro] = useState('');
  const [recarga, setRecarga] = useState(0);
  const [formulario, setFormulario] = useState<{ cliente: Cliente | null } | null>(null);

  useEffect(() => {
    const id = window.setTimeout(() => setTermo(busca.trim()), 300);
    return () => window.clearTimeout(id);
  }, [busca]);

  useEffect(() => {
    let vivo = true;
    listarClientes(termo)
      .then((pagina) => {
        if (vivo) {
          setClientes(pagina.items);
          setErro('');
        }
      })
      .catch((e) => {
        if (vivo) setErro(erroDaApi(e, 'Não foi possível carregar os clientes.'));
      });
    return () => {
      vivo = false;
    };
  }, [termo, recarga]);

  const salvo = useCallback(() => {
    setFormulario(null);
    setRecarga((r) => r + 1);
  }, []);

  if (formulario) return <FormCliente inicial={formulario.cliente} onSalvo={salvo} onCancelar={() => setFormulario(null)} />;

  return (
    <div className="space-y-4">
      <header className="space-y-1">
        <TituloMarca>Clientes</TituloMarca>
        <p className="text-sm text-text-muted">Quem compra de você. Toque no WhatsApp para conversar.</p>
      </header>
      <CampoPilula id="busca-cliente" rotulo="Buscar cliente" icone={<Search size={20} />} placeholder="Buscar por nome ou WhatsApp" value={busca} onChange={(e) => setBusca(e.target.value)} />
      <BotaoPilula icone={<Plus size={20} />} onClick={() => setFormulario({ cliente: null })}>
        Novo cliente
      </BotaoPilula>
      {erro && <p role="alert" className="text-sm font-semibold text-danger">{erro}</p>}
      {clientes === null && !erro && <p role="status" className="text-sm text-text-muted">Carregando…</p>}
      {clientes?.length === 0 && <p className="text-sm text-text-muted">{termo ? 'Nenhum cliente encontrado.' : 'Nenhum cliente cadastrado ainda.'}</p>}
      <ul className="space-y-3" aria-label="Clientes">
        {clientes?.map((c) => (
          <CartaoCliente key={c.id} cliente={c} onEditar={(cli) => setFormulario({ cliente: cli })} />
        ))}
      </ul>
    </div>
  );
};

export default Clientes;
