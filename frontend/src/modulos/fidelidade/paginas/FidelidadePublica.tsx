import { useEffect, useState } from 'react';
import axios from 'axios';
import { MessageCircle, User } from 'lucide-react';
import { BotaoPilula, BrilhoDourado, CaldaChocolate, CampoPilula, CartaoMarca, Coracao, LogoMarca, SeloFidelidade, TituloMarca } from '../../../componentes/marca';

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

/** Lê o cliente guardado neste aparelho (nome e WhatsApp). Storage ausente ou inválido vira vazio. */
function lerSalvo(): { nome?: string; whatsapp?: string } {
  try {
    const salvo = localStorage.getItem(CHAVE_STORAGE);
    return salvo ? (JSON.parse(salvo) as { nome?: string; whatsapp?: string }) : {};
  } catch {
    return {};
  }
}

export default function FidelidadePublica() {
  const [config, setConfig] = useState<ConfigFidelidade | null>(null);
  const [cliente, setCliente] = useState<ClienteFidelidade | null>(null);
  const [nome, setNome] = useState(() => lerSalvo().nome ?? '');
  const [whatsapp, setWhatsapp] = useState(() => lerSalvo().whatsapp ?? '');
  const [codigo, setCodigo] = useState('');
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [sucesso, setSucesso] = useState('');

  useEffect(() => {
    const salvo = lerSalvo();
    if (salvo.whatsapp) {
      axios
        .get('/api/fidelidade/publico/cartao', { params: { whatsapp: salvo.whatsapp } })
        .then((r) => {
          setConfig(r.data.config);
          if (r.data.cliente) setCliente(r.data.cliente);
        })
        .catch(() => {});
      return;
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

  const faltam = Math.max(totalSelos - selosAtuais, 0);

  return (
    <div className="relative min-h-screen bg-background text-text-main flex flex-col overflow-hidden">
      <CaldaChocolate altura={72} className="absolute inset-x-0 top-0" />

      <header className="relative flex flex-col items-center px-5 pt-14 text-center">
        <LogoMarca variante="positiva" largura={150} />
        <h1 className="sr-only">La Truffa Doces</h1>
        <div className="mt-1 flex items-center gap-2">
          <BrilhoDourado tamanho={28} />
          <TituloMarca como="p" tamanho="lg">{config?.nome_promocao || 'Cartão Fidelidade'}</TituloMarca>
          <Coracao tamanho={22} />
        </div>
      </header>

      <main className="relative flex-1 max-w-md w-full mx-auto px-4 py-5 space-y-5">
        <CartaoMarca>
          <div className="flex items-center justify-between gap-2 mb-3">
            <TituloMarca como="h2" tamanho="sm">Seu cartão</TituloMarca>
            <span className="rounded-pilula bg-dourado px-3 py-1 text-xs font-bold text-tinta">
              {selosAtuais} / {totalSelos} selos
            </span>
          </div>
          <p className="text-sm text-text-muted mb-4">
            Complete {totalSelos} selos e ganhe: <strong className="text-text-main">{config?.descricao_premio || '1 Dindim Gourmet Grátis'}</strong>
          </p>

          <div className="grid grid-cols-5 gap-2.5 justify-items-center">
            {Array.from({ length: totalSelos }).map((_, i) => {
              const ultimo = i === totalSelos - 1;
              const preenchido = i < selosAtuais;
              return (
                <SeloFidelidade
                  key={i}
                  estado={preenchido ? 'cheio' : ultimo ? 'numero' : 'vazio'}
                  numero={totalSelos}
                />
              );
            })}
          </div>
          {faltam > 0 && (
            <p className="mt-4 text-center text-sm font-semibold">
              Faltam {faltam} {faltam === 1 ? 'compra' : 'compras'} para ganhar seu <span className="rounded-pilula bg-dourado/30 px-2 py-0.5 font-bold text-titulo">dindin GRÁTIS!</span>
            </p>
          )}
        </CartaoMarca>

        <CartaoMarca como="form" onSubmit={aoPontuar} className="space-y-4">
          <TituloMarca como="h2" tamanho="sm">Registrar compra</TituloMarca>

          <CampoPilula
            id="fid-nome"
            rotulo="Seu Nome"
            icone={<User size={20} />}
            type="text"
            required
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            placeholder="Seu nome"
          />

          <CampoPilula
            id="fid-whatsapp"
            rotulo="WhatsApp (com DDD)"
            icone={<MessageCircle size={20} />}
            type="tel"
            required
            value={whatsapp}
            onChange={(e) => setWhatsapp(e.target.value)}
            placeholder="Seu WhatsApp"
          />

          <div className="space-y-1.5">
            <label className="block px-4 text-sm font-bold" htmlFor="fid-codigo">Código da embalagem (4 dígitos)</label>
            <input
              id="fid-codigo"
              type="text"
              required
              maxLength={4}
              value={codigo}
              onChange={(e) => setCodigo(e.target.value.toUpperCase())}
              placeholder="EX: K7M9"
              className="min-h-14 w-full rounded-pilula border-2 border-vinho bg-surface px-3 text-center font-marca text-2xl uppercase tracking-[0.3em] text-titulo placeholder:font-sans placeholder:text-base placeholder:tracking-normal placeholder:text-text-muted"
            />
          </div>

          {erro && <p role="alert" className="rounded-card border border-danger bg-surface p-3 text-sm font-semibold text-text-main">{erro}</p>}
          {sucesso && <p role="status" className="rounded-card border border-dourado bg-dourado/20 p-3 text-sm font-semibold text-text-main">{sucesso}</p>}

          <BotaoPilula type="submit" carregando={carregando} textoCarregando="Validando...">
            Pontuar agora
          </BotaoPilula>
        </CartaoMarca>
      </main>

      <footer className="relative rounded-t-[1.75rem] border-t-4 border-dourado bg-vinho px-4 py-4 text-center text-xs text-creme">
        La Truffa Doces · Uma identidade feita para adoçar momentos.
      </footer>
    </div>
  );
}
