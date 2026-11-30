import { describe, it, expect } from 'vitest';
import { dinheiro, exibirWhatsapp, linkWhatsapp, mascararWhatsapp } from './formatacao';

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
  });

  it('formata dinheiro vindo em centavos (string do Postgres ou número)', () => {
    expect(dinheiro('2500').replace(/\s/g, ' ')).toBe('R$ 25,00');
    expect(dinheiro(null).replace(/\s/g, ' ')).toBe('R$ 0,00');
  });
});
