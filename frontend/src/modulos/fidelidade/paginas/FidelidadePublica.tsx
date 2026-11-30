import { useEffect, useState } from 'react';
import axios from 'axios';

interface ConfigFidelidade {
  nome_promocao: string;
  selos_necessarios: number;
  descricao_premio: string;
  ativo: boolean;
}

interface ClienteFidelidade {
  id: number;
  nome: string;
  whatsapp: string;
  selos_atuais: number;
  total_selos_historico: number;
  total_resgates: number;
}

const CHAVE_STORAGE = 'latruffa_fidelidade_cliente';

export default function FidelidadePublica() {
  const [config, setConfig] = useState<ConfigFidelidade | null>(null);
  const [cliente, setCliente] = useState<ClienteFidelidade | null>(null);
  const [nome, setNome] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [codigo, setCodigo] = useState('');
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [sucesso, setSucesso] = useState('');

  useEffect(() => {
    const salvo = localStorage.getItem(CHAVE_STORAGE);
    if (salvo) {
      try {
        const parsed = JSON.parse(salvo) as { nome?: string; whatsapp?: string };
        if (parsed.nome) setNome(parsed.nome);
        if (parsed.whatsapp) {
          setWhatsapp(parsed.whatsapp);
          axios
            .get('/api/fidelidade/publico/cartao', { params: { whatsapp: parsed.whatsapp } })
            .then((r) => {
              setConfig(r.data.config);
              if (r.data.cliente) setCliente(r.data.cliente);
            })
            .catch(() => {});
          return;
        }
      } catch {
        // ignora storage inválido
      }
    }
    axios
      .get('/api/fidelidade/publico/config')
      .then((r) => setConfig(r.data.config))
      .catch(() => {});
  }, []);

  async function aoPontuar(e: React.FormEvent) {
    e.preventDefault();
    setErro('');
    setSucesso('');
    setCarregando(true);
    try {
      const { data } = await axios.post('/api/fidelidade/publico/pontuar', {
        nome,
        whatsapp,
        codigo: codigo.trim().toUpperCase(),
      });
      setConfig(data.config);
      setCliente(data.cliente);
      setCodigo('');
      localStorage.setItem(CHAVE_STORAGE, JSON.stringify({ nome: data.cliente.nome, whatsapp: data.cliente.whatsapp }));
      setSucesso(
        data.premio_disponivel
          ? `Parabéns! Você completou ${data.config.selos_necessarios} selos e ganhou: ${data.config.descricao_premio}!`
          : 'Selo registrado com sucesso!'
      );
    } catch (err: unknown) {
      if (axios.isAxiosError(err) && err.response?.data?.error) {
        setErro(String(err.response.data.error));
      } else {
        setErro('Não foi possível validar o código agora. Tente novamente.');
      }
    } finally {
      setCarregando(false);
    }
  }

  const totalSelos = config?.selos_necessarios ?? 10;
  const selosAtuais = cliente?.selos_atuais ?? 0;

  return (
    <div className="min-h-screen bg-[#FFE7D6] text-[#4d1420] font-sans flex flex-col">
      <header className="bg-gradient-to-r from-[#7A0019] to-[#9e1734] text-white px-5 py-6 text-center shadow-md">
        <h1 className="text-2xl font-serif font-bold tracking-wide">La Truffa Doces</h1>
        <p className="text-sm opacity-90 mt-1">{config?.nome_promocao || 'Clube Fidelidade'}</p>
      </header>

      <main className="flex-1 max-w-md w-full mx-auto px-4 py-6 space-y-5">
        <section className="bg-[#fff8f1] border border-[#f3bba5] rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="font-serif text-lg font-bold text-[#7A0019]">Seu Cartão</h2>
            <span className="text-xs font-semibold bg-[#F4A300] text-[#4d1420] px-2.5 py-1 rounded-full">
              {selosAtuais} / {totalSelos} selos
            </span>
          </div>
          <p className="text-xs text-[#5A2E1F] mb-4">
            Complete {totalSelos} selos e ganhe: <strong>{config?.descricao_premio || '1 Dindim Gourmet Grátis'}</strong>
          </p>

          <div className="grid grid-cols-5 gap-2.5">
            {Array.from({ length: totalSelos }).map((_, i) => {
              const preenchido = i < selosAtuais;
              return (
                <div
                  key={i}
                  className={`h-11 rounded-xl border flex items-center justify-center text-sm font-bold transition ${
                    preenchido
                      ? 'bg-[#7A0019] border-[#7A0019] text-[#F4A300] shadow-inner'
                      : 'bg-white border-[#f3bba5] text-[#f3bba5]'
                  }`}
                >
                  {preenchido ? '★' : i + 1}
                </div>
              );
            })}
          </div>
        </section>

        <form onSubmit={aoPontuar} className="bg-[#fff8f1] border border-[#f3bba5] rounded-2xl p-5 shadow-sm space-y-4">
          <h2 className="font-serif text-lg font-bold text-[#7A0019]">Registrar Compra</h2>

          <div>
            <label className="block text-xs font-semibold mb-1" htmlFor="fid-nome">Seu Nome</label>
            <input
              id="fid-nome"
              type="text"
              required
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              placeholder="Ex.: Maria Silva"
              className="w-full rounded-xl border border-[#f3bba5] bg-white px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#7A0019]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1" htmlFor="fid-whatsapp">WhatsApp (com DDD)</label>
            <input
              id="fid-whatsapp"
              type="tel"
              required
              value={whatsapp}
              onChange={(e) => setWhatsapp(e.target.value)}
              placeholder="(11) 99999-8888"
              className="w-full rounded-xl border border-[#f3bba5] bg-white px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#7A0019]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1" htmlFor="fid-codigo">Código da embalagem (4 dígitos)</label>
            <input
              id="fid-codigo"
              type="text"
              required
              maxLength={4}
              value={codigo}
              onChange={(e) => setCodigo(e.target.value.toUpperCase())}
              placeholder="Ex.: K7M9"
              className="w-full rounded-xl border-2 border-[#7A0019] bg-white px-3 py-3 text-center text-xl font-bold tracking-[0.35em] uppercase focus:outline-none"
            />
          </div>

          {erro && <p className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">{erro}</p>}
          {sucesso && <p className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg p-2.5">{sucesso}</p>}

          <button
            type="submit"
            disabled={carregando}
            className="w-full rounded-xl bg-[#7A0019] text-white font-semibold py-3 text-sm hover:bg-[#9e1734] disabled:opacity-60 cursor-pointer"
          >
            {carregando ? 'Validando...' : 'Pontuar Agora'}
          </button>
        </form>
      </main>

      <footer className="bg-[#7A0019] text-white text-center text-xs py-3 px-4">
        La Truffa Doces · Uma identidade feita para adoçar momentos.
      </footer>
    </div>
  );
}
