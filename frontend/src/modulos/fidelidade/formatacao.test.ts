import { describe, it, expect } from 'vitest';
import {
  dinheiro,
  exibirInstagram,
  exibirWhatsapp,
  linkInstagram,
  linkWhatsapp,
  mascararWhatsapp,
  mensagemPedidoWhatsapp,
  mensagemWhatsappCliente,
  nomeStatusPedido,
  urlFotoSegura,
  whatsappValido,
} from './formatacao';

describe('formatação da fidelidade', () => {
  it('mascara o WhatsApp enquanto digita', () => {
    expect(mascararWhatsapp('1')).toBe('(1');
    expect(mascararWhatsapp('11987')).toBe('(11) 987');
    expect(mascararWhatsapp('11987654321')).toBe('(11) 98765-4321');
    expect(mascararWhatsapp('1198765432199')).toBe('(11) 98765-4321');
    expect(mascararWhatsapp('5511987654321')).toBe('(11) 98765-4321');
  });

  it('exibe o número guardado e monta o link do WhatsApp com texto', () => {
    expect(exibirWhatsapp('5511987654321')).toBe('(11) 98765-4321');
    expect(linkWhatsapp('5511987654321', 'Oi, Ana!')).toBe('https://wa.me/5511987654321?text=Oi%2C%20Ana!');
    expect(linkWhatsapp('11987654321')).toBe('https://wa.me/5511987654321');
    expect(linkWhatsapp('')).toBeNull();
    expect(linkWhatsapp('55999998888')).toBe('https://wa.me/5555999998888');
  });

  it('formata dinheiro vindo em centavos (string do Postgres ou número)', () => {
    expect(dinheiro('2500').replace(/\s/g, ' ')).toBe('R$ 25,00');
    expect(dinheiro(null).replace(/\s/g, ' ')).toBe('R$ 0,00');
    expect(dinheiro(123456).replace(/\s/g, ' ')).toBe('R$ 1.234,56');
  });

  it('valida WhatsApp, Instagram, status de pedido e foto segura', () => {
    expect(whatsappValido('5511999998888')).toBe(true);
    expect(whatsappValido('11999')).toBe(false);
    expect(whatsappValido(null)).toBe(false);

    expect(exibirInstagram('@@latruffadoces')).toBe('@latruffadoces');
    expect(linkInstagram('@latruffadoces')).toBe('https://instagram.com/latruffadoces');
    expect(linkInstagram('https://instagram.com/latruffadoces/')).toBe('https://instagram.com/latruffadoces');
    expect(linkInstagram('   ')).toBeNull();

    expect(nomeStatusPedido('em_producao')).toBe('Em preparo');
    expect(nomeStatusPedido('entregue')).toBe('Entregue');

    expect(urlFotoSegura('https://cdn.exemplo.com/foto.jpg')).toBe('https://cdn.exemplo.com/foto.jpg');
    expect(urlFotoSegura('/uploads/dindin.png')).toBe('/uploads/dindin.png');
    expect(urlFotoSegura('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA');
    expect(urlFotoSegura('javascript:alert(1)')).toBeNull();
  });

  it('monta mensagem de pedido rápido pelo WhatsApp com total exato em centavos', () => {
    const texto = mensagemPedidoWhatsapp({
      loja: 'La Truffa Doces',
      itens: [
        { nome: 'Ninho com Nutella', quantidade: 2, precoCentavos: 800 },
        { nome: 'Maracujá', quantidade: 1, precoCentavos: 650 },
      ],
      totalCentavos: 2250,
    });
    expect(texto).toContain('La Truffa Doces');
    expect(texto).toContain('2x Ninho com Nutella (R$ 16,00)');
    expect(texto).toContain('1x Maracujá (R$ 6,50)');
    expect(texto).toContain('*Total estimado:* R$ 22,50');
  });
});

describe('mensagemWhatsappCliente', () => {
  it('comemora quando o cliente já completou o cartão fidelidade (com prêmio configurado ou padrão)', () => {
    const comPremio = mensagemWhatsappCliente({
      nome: 'Maria Eduarda Silva',
      selosAtuais: 10,
      selosNecessarios: 10,
      saborFavorito: 'Ninho com Nutella',
      descricaoPremio: '1 Dindin Gourmet Grátis',
    });
    expect(comPremio).toContain('Oi, Maria!');
    expect(comPremio).not.toContain('Eduarda');
    expect(comPremio).toContain('completou seu Cartão Fidelidade');
    expect(comPremio).toContain('1 Dindin Gourmet Grátis');
    expect(comPremio).toContain('Já temos Ninho com Nutella fresquinho por aqui 😋');

    const padrao = mensagemWhatsappCliente({
      nome: 'João',
      selosAtuais: 12,
      selosNecessarios: 10,
      descricaoPremio: null,
    });
    expect(padrao).toContain('dindin grátis');
  });

  it('informa selos atuais, quantos faltam e sabor favorito quando tem selos em andamento', () => {
    const msg = mensagemWhatsappCliente({
      nome: '  Ana Clara  ',
      selosAtuais: 7,
      selosNecessarios: 10,
      saborFavorito: 'Morango com Leite Condensado',
      descricaoPremio: '1 Dindin Gourmet Grátis',
    });
    expect(msg).toContain('Oi, Ana!');
    expect(msg).toContain('La Truffa Doces');
    expect(msg).toContain('7 selos');
    expect(msg).toContain('faltam só 3 compras');
    expect(msg).toContain('1 Dindin Gourmet Grátis');
    expect(msg).toContain('Já temos Morango com Leite Condensado fresquinho por aqui 😋');
  });

  it('usa singular corretamente quando tem 1 selo ou falta 1 compra, e funciona sem sabor favorito', () => {
    const umSelo = mensagemWhatsappCliente({
      nome: 'Carla',
      selosAtuais: 1,
      selosNecessarios: 2,
      saborFavorito: null,
      descricaoPremio: '1 dindin grátis',
    });
    expect(umSelo).toContain('1 selo');
    expect(umSelo).toContain('falta só 1 compra');
    expect(umSelo).not.toContain('fresquinho por aqui');
  });

  it('envia boas-vindas calorosas ao Clube La Truffa Doces quando tem 0 selos', () => {
    const boasVindas = mensagemWhatsappCliente({
      nome: 'Beatriz Oliveira',
      selosAtuais: 0,
      selosNecessarios: 10,
      saborFavorito: null,
      descricaoPremio: '1 Dindin Gourmet Grátis',
    });
    expect(boasVindas).toContain('Oi, Beatriz!');
    expect(boasVindas).toContain('Clube La Truffa Doces');
    expect(boasVindas).toContain('dindins gourmet');
  });
});
