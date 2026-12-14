import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Cake, MapPin, Phone, Plus, Search, User } from 'lucide-react';
import { BotaoPilula, CampoPilula, TituloMarca } from '../../componentes/marca';
import { Chip } from '../fidelidade/painel/ui';
import CartaoCliente from './CartaoCliente';
import {
  atualizarCliente,
  criarCliente,
  enderecoEmTexto,
  erroDaApi,
  listarPerfis,
  salvarEndereco,
  type Cliente,
  type FiltroClientes,
  type OrdemClientes,
  type PerfilCliente,
  type Promocao,
} from './api';
import { formatarTelefone } from './dominio';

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

const FILTROS: [FiltroClientes, string][] = [
  ['todos', 'Todos'],
  ['premio', 'Prêmio pronto'],
  ['sumidos', 'Sumidos'],
  ['aniversario', 'Aniversário do mês'],
  ['cartao', 'Com cartão'],
];
const ORDENS: [OrdemClientes, string][] = [
  ['nome', 'Nome'],
  ['recentes', 'Compra mais recente'],
  ['gasto', 'Quem mais comprou'],
  ['selos', 'Mais selos'],
];

const VAZIO: Record<FiltroClientes, string> = {
  todos: 'Nenhum cliente cadastrado ainda.',
  premio: 'Ninguém com o cartão completo agora.',
  sumidos: 'Nenhum cliente há mais de 30 dias sem comprar.',
  aniversario: 'Nenhum aniversário neste mês.',
  cartao: 'Ninguém se cadastrou no cartão fidelidade ainda.',
};

/** Clientes: ficha única com contato, compras, preferências e cartão fidelidade. */
const Clientes: React.FC = () => {
  const [params] = useSearchParams();
  const [busca, setBusca] = useState('');
  const [consulta, setConsulta] = useState<{ q: string; filtro: FiltroClientes; ordem: OrdemClientes; page: number }>(() => ({
    q: '',
    filtro: FILTROS.find(([f]) => f === params.get('filtro'))?.[0] ?? 'todos',
    ordem: 'nome',
    page: 1,
  }));
  const [clientes, setClientes] = useState<PerfilCliente[] | null>(null);
  const [total, setTotal] = useState(0);
  const [promocao, setPromocao] = useState<Promocao>({ selos_necessarios: 10, descricao_premio: '' });
  const [erro, setErro] = useState('');
  const [formulario, setFormulario] = useState<{ cliente: Cliente | null } | null>(null);

  // Todo filtro novo volta para a primeira página.
  const filtrar = (mudanca: Partial<Omit<typeof consulta, 'page'>>) => setConsulta((c) => ({ ...c, ...mudanca, page: 1 }));

  useEffect(() => {
    const id = window.setTimeout(() => setConsulta((c) => (c.q === busca.trim() ? c : { ...c, q: busca.trim(), page: 1 })), 300);
    return () => window.clearTimeout(id);
  }, [busca]);

  useEffect(() => {
    let vivo = true;
    listarPerfis({ ...consulta, q: consulta.q || undefined })
      .then((pagina) => {
        if (!vivo) return;
        setClientes((atual) => (consulta.page === 1 ? pagina.items : [...(atual ?? []), ...pagina.items]));
        setTotal(pagina.total);
        setPromocao(pagina.fidelidade);
        setErro('');
      })
      .catch((e) => {
        if (vivo) setErro(erroDaApi(e, 'Não foi possível carregar os clientes.'));
      });
    return () => {
      vivo = false;
    };
  }, [consulta]);

  // Objeto novo com a mesma consulta = buscar de novo.
  const recarregar = useCallback(() => setConsulta((c) => ({ ...c, page: 1 })), []);
  const salvo = useCallback(() => {
    setFormulario(null);
    recarregar();
  }, [recarregar]);

  if (formulario) return <FormCliente inicial={formulario.cliente} onSalvo={salvo} onCancelar={() => setFormulario(null)} />;

  return (
    <div className="space-y-4">
      <header className="space-y-1">
        <TituloMarca>Clientes</TituloMarca>
        <p className="text-sm text-text-muted">Contato, compras, gostos e selos de cada pessoa, num lugar só.</p>
      </header>
      <CampoPilula id="busca-cliente" rotulo="Buscar cliente" icone={<Search size={20} />} placeholder="Buscar por nome ou WhatsApp" value={busca} onChange={(e) => setBusca(e.target.value)} />
      <div role="group" aria-label="Filtrar clientes" className="flex flex-wrap gap-2">
        {FILTROS.map(([id, rotulo]) => (
          <Chip key={id} ativo={consulta.filtro === id} onClick={() => filtrar({ filtro: id })}>{rotulo}</Chip>
        ))}
      </div>
      <label className="flex items-center gap-3 text-sm font-bold text-text-main">
        Ordenar
        <select
          value={consulta.ordem}
          onChange={(e) => filtrar({ ordem: e.target.value as OrdemClientes })}
          className="min-h-12 min-w-0 flex-1 rounded-pilula border-2 border-coral-claro bg-surface px-4 text-base font-normal text-text-main outline-none focus:border-vinho"
        >
          {ORDENS.map(([id, rotulo]) => <option key={id} value={id}>{rotulo}</option>)}
        </select>
      </label>
      <BotaoPilula icone={<Plus size={20} />} onClick={() => setFormulario({ cliente: null })}>
        Novo cliente
      </BotaoPilula>
      {erro && <p role="alert" className="text-sm font-semibold text-danger">{erro}</p>}
      {clientes === null && !erro && <p role="status" className="text-sm text-text-muted">Carregando…</p>}
      {clientes?.length === 0 && <p className="text-sm text-text-muted">{consulta.q ? 'Nenhum cliente encontrado.' : VAZIO[consulta.filtro]}</p>}
      <ul className="space-y-3" aria-label="Clientes">
        {clientes?.map((c) => (
          <CartaoCliente key={c.id} cliente={c} promocao={promocao} onEditar={(cli) => setFormulario({ cliente: cli })} aoMudar={recarregar} />
        ))}
      </ul>
      {clientes && clientes.length < total && (
        <BotaoPilula variante="secundaria" seta={false} onClick={() => setConsulta((c) => ({ ...c, page: c.page + 1 }))}>
          Mostrar mais ({total - clientes.length})
        </BotaoPilula>
      )}
    </div>
  );
};

export default Clientes;
