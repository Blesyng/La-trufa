import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download, LogOut, Share, Smartphone } from 'lucide-react';
import { BotaoPilula, CampoPilula, CartaoMarca, TituloMarca } from '../../componentes/marca';
import { useToast } from '../../context/ToastContextValue';
import { api } from '../../services/apiClient';
import { mensagemDeErro } from '../../utils/apiError';
import { useCasca } from '../casca/contextos';
import { encerrarSessao } from '../casca/sessao';
import Impressora from './Impressora';
import { UNIDADES, converter, lerNumero, numeroParaExibir } from './conversor';

// Ferramentas: instalar o app (PWA), conversor de unidades, backup em JSON, tema e sair.

interface EventoInstalacao extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const ehIphone = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const jaInstalado = () =>
  window.matchMedia?.('(display-mode: standalone)').matches === true ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

const TEMAS = [
  { valor: 'light', rotulo: 'Claro' },
  { valor: 'dark', rotulo: 'Escuro' },
  { valor: 'contrast', rotulo: 'Alto contraste' },
] as const;

function baixarJson(nome: string, dados: unknown) {
  const blob = new Blob([JSON.stringify(dados, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = nome;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

const Ferramentas: React.FC = () => {
  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <TituloMarca>Ferramentas</TituloMarca>
        <p className="text-sm text-text-muted">Pequenos ajudantes para o dia a dia.</p>
      </header>
      <InstalarApp />
      <Impressora />
      <Conversor />
      <Backup />
      <Tema />
      <Sair />
    </div>
  );
};

const InstalarApp: React.FC = () => {
  const [evento, setEvento] = useState<EventoInstalacao | null>(null);
  const [instalado, setInstalado] = useState(jaInstalado);

  useEffect(() => {
    const antes = (e: Event) => {
      e.preventDefault();
      setEvento(e as EventoInstalacao);
    };
    const depois = () => setInstalado(true);
    window.addEventListener('beforeinstallprompt', antes);
    window.addEventListener('appinstalled', depois);
    return () => {
      window.removeEventListener('beforeinstallprompt', antes);
      window.removeEventListener('appinstalled', depois);
    };
  }, []);

  const instalar = async () => {
    if (!evento) return;
    await evento.prompt();
    const { outcome } = await evento.userChoice;
    if (outcome === 'accepted') setInstalado(true);
    setEvento(null);
  };

  return (
    <CartaoMarca aria-labelledby="ferr-instalar" className="space-y-3">
      <TituloMarca como="h2" tamanho="md" id="ferr-instalar">Instalar o app</TituloMarca>
      {instalado ? (
        <p className="text-sm font-bold text-text-main">O app já está instalado neste aparelho.</p>
      ) : evento ? (
        <>
          <p className="text-sm text-text-muted">Coloque o La Truffa na tela inicial do celular e abra como um aplicativo.</p>
          <BotaoPilula icone={<Smartphone size={20} aria-hidden="true" />} onClick={() => void instalar()}>Instalar app</BotaoPilula>
        </>
      ) : ehIphone() ? (
        <p className="flex items-start gap-2 text-sm text-text-main">
          <Share size={20} aria-hidden="true" className="mt-0.5 shrink-0 text-titulo" />
          <span>No iPhone: toque em <strong>Compartilhar</strong> e depois em <strong>Adicionar à Tela de Início</strong>.</span>
        </p>
      ) : (
        <p className="text-sm text-text-muted">
          Se o seu navegador permitir, abra o menu dele e escolha <strong>Instalar app</strong> (ou <strong>Adicionar à tela inicial</strong>).
        </p>
      )}
    </CartaoMarca>
  );
};

const Conversor: React.FC = () => {
  const [texto, setTexto] = useState('1');
  const [de, setDe] = useState('kg');
  const [para, setPara] = useState('g');
  const valor = lerNumero(texto);
  const resultado = valor === null ? null : converter(valor, de, para);
  const naturezaDe = UNIDADES.find((u) => u.id === de)?.natureza;
  const aproximada = [de, para].some((id) => UNIDADES.find((u) => u.id === id)?.aproximada);

  return (
    <CartaoMarca aria-labelledby="ferr-conversor" className="space-y-3">
      <TituloMarca como="h2" tamanho="md" id="ferr-conversor">Conversor de unidades</TituloMarca>
      <CampoPilula id="conv-valor" rotulo="Quantidade" rotuloVisivel inputMode="decimal" autoComplete="off" value={texto}
        onChange={(e) => setTexto(e.target.value.replace(/[^\d.,]/g, '').slice(0, 14))} />
      <div className="grid grid-cols-1 gap-3">
        <Seletor id="conv-de" rotulo="De" valor={de} onChange={setDe} />
        <Seletor id="conv-para" rotulo="Para" valor={para} onChange={setPara} />
      </div>
      <div aria-live="polite" className="rounded-card bg-creme p-3 text-tinta">
        {valor === null ? (
          <p className="text-sm font-bold">Digite um número, como 1,5.</p>
        ) : resultado === null ? (
          <p className="text-sm font-bold">
            Não dá para converter {naturezaDe === 'peso' ? 'peso em volume' : 'volume em peso'}: depende do ingrediente. Escolha unidades do mesmo tipo.
          </p>
        ) : (
          <p className="font-marca text-2xl" data-testid="resultado-conversao">
            {numeroParaExibir(valor)} {rotuloCurto(de)} = {numeroParaExibir(resultado)} {rotuloCurto(para)}
          </p>
        )}
      </div>
      {aproximada && <p className="text-xs text-text-muted">Xícara e colher são medidas aproximadas (xícara de chá = 240 ml; colher de sopa = 15 ml).</p>}
    </CartaoMarca>
  );
};

const rotuloCurto = (id: string) => (id === 'xicara' ? 'xíc.' : id === 'colher' ? 'colher(es)' : id);

const Seletor: React.FC<{ id: string; rotulo: string; valor: string; onChange: (v: string) => void }> = ({ id, rotulo, valor, onChange }) => (
  <div className="space-y-1.5">
    <label htmlFor={id} className="block px-4 text-sm font-bold text-text-main">{rotulo}</label>
    <select id={id} value={valor} onChange={(e) => onChange(e.target.value)}
      className="min-h-12 w-full rounded-pilula border-2 border-coral-claro bg-surface px-4 text-base text-text-main focus:border-vinho focus:outline-none">
      {UNIDADES.map((u) => <option key={u.id} value={u.id}>{u.rotulo}</option>)}
    </select>
  </div>
);

const Backup: React.FC = () => {
  const { success, error } = useToast();
  const [baixando, setBaixando] = useState(false);

  const baixar = async () => {
    setBaixando(true);
    try {
      const { data } = await api.get('/ferramentas/backup');
      baixarJson(`backup-la-truffa-${new Date().toISOString().slice(0, 10)}.json`, data);
      success('Backup baixado. Guarde o arquivo em um lugar seguro.');
    } catch (e) {
      error(mensagemDeErro(e, 'Não foi possível gerar o backup agora.'));
    } finally {
      setBaixando(false);
    }
  };

  return (
    <CartaoMarca aria-labelledby="ferr-backup" className="space-y-3">
      <TituloMarca como="h2" tamanho="md" id="ferr-backup">Backup</TituloMarca>
      <p className="text-sm text-text-muted">Uma cópia de tudo da sua loja (receitas, vendas, clientes, fidelidade e gastos) em um arquivo.</p>
      <BotaoPilula seta={false} icone={<Download size={20} aria-hidden="true" />} carregando={baixando} textoCarregando="Preparando..." onClick={() => void baixar()}>
        Baixar backup (JSON)
      </BotaoPilula>
    </CartaoMarca>
  );
};

const Tema: React.FC = () => {
  const { tema } = useCasca();
  return (
    <CartaoMarca aria-labelledby="ferr-tema" className="space-y-3">
      <TituloMarca como="h2" tamanho="md" id="ferr-tema">Tema</TituloMarca>
      <div role="group" aria-label="Escolha o tema" className="grid grid-cols-3 gap-2">
        {TEMAS.map((o) => {
          const ativo = tema.theme === o.valor;
          return (
            <button key={o.valor} type="button" aria-pressed={ativo} onClick={() => tema.setTheme(o.valor)}
              className={`min-h-12 rounded-pilula border-2 px-2 text-sm font-bold ${ativo ? 'border-vinho bg-vinho text-white' : 'border-coral-claro bg-surface text-titulo'}`}>
              {o.rotulo}
            </button>
          );
        })}
      </div>
    </CartaoMarca>
  );
};

const Sair: React.FC = () => {
  const navigate = useNavigate();
  const sair = async () => {
    await encerrarSessao();
    navigate('/entrar', { replace: true });
  };
  return (
    <BotaoPilula variante="secundaria" seta={false} icone={<LogOut size={20} aria-hidden="true" />} onClick={() => void sair()}>Sair</BotaoPilula>
  );
};

export default Ferramentas;
