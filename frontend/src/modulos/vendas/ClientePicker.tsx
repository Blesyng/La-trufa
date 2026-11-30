import React, { useEffect, useState } from 'react';
import { Phone, Search, User, UserPlus, X } from 'lucide-react';
import { BotaoPilula, CampoPilula } from '../../componentes/marca';
import { buscarCliente, criarCliente, erroDaApi, listarClientes, type Cliente } from './api';
import { formatarTelefone } from './dominio';

interface ClientePickerProps {
  selecionado: Cliente | null;
  onChange: (cliente: Cliente | null) => void;
}

/** Escolhe o cliente da encomenda: busca por nome/WhatsApp ou cria um novo na hora (nome + WhatsApp). */
const ClientePicker: React.FC<ClientePickerProps> = ({ selecionado, onChange }) => {
  const [busca, setBusca] = useState('');
  const [resultados, setResultados] = useState<Cliente[]>([]);
  const [criando, setCriando] = useState(false);
  const [nome, setNome] = useState('');
  const [telefone, setTelefone] = useState('');
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    const termo = busca.trim();
    if (termo.length < 2) return;
    let vivo = true;
    const espera = window.setTimeout(() => {
      listarClientes(termo, 5)
        .then((pagina) => {
          if (vivo) setResultados(pagina.items);
        })
        .catch(() => {
          if (vivo) setResultados([]);
        });
    }, 250);
    return () => {
      vivo = false;
      window.clearTimeout(espera);
    };
  }, [busca]);

  const escolher = async (cliente: Cliente) => {
    try {
      // O detalhe traz o endereço (necessário para a entrega).
      onChange(await buscarCliente(cliente.id));
    } catch {
      onChange(cliente);
    }
    setBusca('');
    setResultados([]);
  };

  const criar = async () => {
    if (nome.trim().length < 2) {
      setErro('Informe o nome do cliente.');
      return;
    }
    setErro('');
    setSalvando(true);
    try {
      const novo = await criarCliente({ nome: nome.trim(), ...(telefone.trim() ? { telefone: telefone.trim() } : {}) });
      onChange(novo);
      setCriando(false);
      setNome('');
      setTelefone('');
    } catch (e) {
      setErro(erroDaApi(e, 'Não foi possível criar o cliente.'));
    } finally {
      setSalvando(false);
    }
  };

  if (selecionado) {
    return (
      <div className="flex min-h-12 items-center justify-between gap-2 rounded-pilula border-2 border-vinho bg-surface px-4">
        <span className="min-w-0 truncate font-bold text-text-main">
          {selecionado.nome}
          {selecionado.telefone && <span className="ml-2 text-sm font-normal text-text-muted">{formatarTelefone(selecionado.telefone)}</span>}
        </span>
        <button type="button" onClick={() => onChange(null)} aria-label="Trocar cliente" className="flex h-12 w-12 items-center justify-center text-titulo">
          <X aria-hidden="true" size={20} />
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <CampoPilula id="enc-cliente" rotulo="Buscar cliente" icone={<Search size={20} />} placeholder="Buscar cliente por nome ou WhatsApp" value={busca} onChange={(e) => setBusca(e.target.value)} />
      {busca.trim().length >= 2 && resultados.length > 0 && (
        <ul className="space-y-1" aria-label="Clientes encontrados">
          {resultados.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => escolher(c)}
                className="flex min-h-12 w-full items-center justify-between rounded-pilula bg-creme-claro px-4 text-left text-sm font-bold text-titulo"
              >
                <span>{c.nome}</span>
                <span className="font-normal text-text-muted">{formatarTelefone(c.telefone)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {!criando ? (
        <BotaoPilula variante="secundaria" seta={false} icone={<UserPlus size={20} />} onClick={() => setCriando(true)}>
          Cadastrar novo cliente
        </BotaoPilula>
      ) : (
        <div className="space-y-2 rounded-card border border-border-subtle p-3">
          <CampoPilula id="enc-novo-nome" rotulo="Nome do novo cliente" icone={<User size={20} />} placeholder="Nome" value={nome} onChange={(e) => setNome(e.target.value)} />
          <CampoPilula id="enc-novo-whatsapp" rotulo="WhatsApp do novo cliente" icone={<Phone size={20} />} placeholder="WhatsApp (com DDD)" inputMode="tel" value={telefone} onChange={(e) => setTelefone(e.target.value)} />
          {erro && <p role="alert" className="text-sm font-semibold text-danger">{erro}</p>}
          <BotaoPilula onClick={criar} carregando={salvando} textoCarregando="Salvando…">Salvar cliente</BotaoPilula>
        </div>
      )}
    </div>
  );
};

export default ClientePicker;
