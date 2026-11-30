import { useState } from 'react';
import { Mail, MessageCircle, User } from 'lucide-react';
import {
  BotaoPilula, BrilhoDourado, OndaRodape, CaixasCodigo, CaldaChocolate, CampoPilula, CartaoMarca, Coracao, LogoMarca, SeloFidelidade, TituloMarca,
} from '../../../componentes/marca';

/** Página de desenvolvimento: todos os componentes de marca juntos, para conferir contra as referências. */
export default function VitrineMarca() {
  const [codigo, setCodigo] = useState('');
  return (
    <div className="relative min-h-screen overflow-hidden bg-background text-text-main">
      <CaldaChocolate altura={72} className="absolute inset-x-0 top-0" />
      <main className="relative mx-auto max-w-md space-y-6 px-5 pt-14 pb-10">
        <div className="flex flex-col items-center gap-1">
          <LogoMarca largura={150} />
          <div className="flex items-center gap-2">
            <BrilhoDourado />
            <TituloMarca tamanho="lg">Vitrine <Coracao tamanho={22} /></TituloMarca>
            <BrilhoDourado lado="direita" />
          </div>
        </div>

        <CartaoMarca className="space-y-3">
          <TituloMarca como="h2" tamanho="md">Bem-vinda de volta!</TituloMarca>
          <CampoPilula id="v-nome" rotulo="Seu nome" placeholder="Seu nome" icone={<User size={20} />} />
          <CampoPilula id="v-wpp" rotulo="Seu WhatsApp" placeholder="Seu WhatsApp" icone={<MessageCircle size={20} />} />
          <CampoPilula id="v-erro" rotulo="E-mail" placeholder="E-mail" icone={<Mail size={20} />} erro="Confira o e-mail." />
          <BotaoPilula>Cadastrar e continuar</BotaoPilula>
          <BotaoPilula variante="secundaria">Secundária</BotaoPilula>
          <BotaoPilula variante="dourada" seta={false}>Dourada</BotaoPilula>
        </CartaoMarca>

        <CartaoMarca className="space-y-4 text-center">
          <TituloMarca como="h2" tamanho="md" centralizado>Digite o código da compra</TituloMarca>
          <CaixasCodigo modo="entrada" valor={codigo} onChange={setCodigo} focoAutomatico={false} />
          <p className="text-sm text-text-muted">Código para anotar no dindin:</p>
          <CaixasCodigo modo="leitura" valor="K7M9" />
        </CartaoMarca>

        <CartaoMarca className="space-y-3">
          <TituloMarca como="h2" tamanho="md">Seu progresso</TituloMarca>
          <div className="grid grid-cols-5 justify-items-center gap-2.5">
            {Array.from({ length: 10 }, (_, i) => (
              <SeloFidelidade key={i} estado={i < 9 ? 'cheio' : 'numero'} numero={10} />
            ))}
          </div>
          <div className="flex gap-2">
            <SeloFidelidade estado="vazio" />
            <SeloFidelidade estado="numero" numero={7} />
          </div>
        </CartaoMarca>

        <div className="flex justify-around rounded-card bg-vinho p-4">
          <LogoMarca variante="negativa" largura={140} />
        </div>
        <CartaoMarca className="flex justify-center">
          <LogoMarca variante="mono" largura={140} />
        </CartaoMarca>
        <OndaRodape />
      </main>
    </div>
  );
}
