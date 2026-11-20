import { describe, it, expect } from 'vitest';
import {
  onlyDigits,
  maskPhone,
  maskCpfCnpj,
  maskCpfOrPhone,
} from './masks';

describe('masks.ts', () => {
  describe('onlyDigits', () => {
    it('remove tudo que não é dígito', () => {
      expect(onlyDigits('123.456.789-00')).toBe('12345678900');
    });

    it('trata string vazia', () => {
      expect(onlyDigits('')).toBe('');
    });

    it('trata null/undefined como vazio', () => {
      expect(onlyDigits(null as unknown as string)).toBe('');
      expect(onlyDigits(undefined as unknown as string)).toBe('');
    });

    it('mantém apenas dígitos', () => {
      expect(onlyDigits('abc123def456')).toBe('123456');
    });

    it('remove caracteres especiais', () => {
      expect(onlyDigits('(11) 98765-4321')).toBe('11987654321');
    });

    it('remove espaços (tudo que não é dígito)', () => {
      expect(onlyDigits('1 1 9 8 7 6 5')).toBe('1198765');
    });
  });

  describe('maskPhone', () => {
    it('formata celular completo (11 dígitos): (00) 00000-0000', () => {
      expect(maskPhone('11987654321')).toBe('(11) 98765-4321');
    });

    it('formata fixo completo (10 dígitos): (00) 0000-0000', () => {
      expect(maskPhone('1133334444')).toBe('(11) 3333-4444');
    });

    it('formata parcialmente enquanto usuário digita', () => {
      expect(maskPhone('1')).toBe('(1');
      expect(maskPhone('11')).toBe('(11');
      expect(maskPhone('119')).toBe('(11) 9');
      expect(maskPhone('1198')).toBe('(11) 98');
      expect(maskPhone('11987')).toBe('(11) 987');
      expect(maskPhone('119876')).toBe('(11) 9876');
      expect(maskPhone('1198765')).toBe('(11) 9876-5');
      expect(maskPhone('11987654')).toBe('(11) 9876-54');
      expect(maskPhone('119876543')).toBe('(11) 9876-543');
    });

    it('trata string vazia', () => {
      expect(maskPhone('')).toBe('');
    });

    it('limita a 11 dígitos (celular máximo)', () => {
      // Digitar 12 dígitos deve manter só 11
      expect(maskPhone('119876543211')).toBe('(11) 98765-4321');
    });

    it('remove caracteres não-dígito antes de formatar', () => {
      expect(maskPhone('(11) 98765-4321')).toBe('(11) 98765-4321');
    });

    it('trata null/undefined como vazio', () => {
      expect(maskPhone(null as unknown as string)).toBe('');
      expect(maskPhone(undefined as unknown as string)).toBe('');
    });

    it('preserva DDD em qualquer estado', () => {
      expect(maskPhone('85987654321')).toBe('(85) 98765-4321');
      expect(maskPhone('21987654321')).toBe('(21) 98765-4321');
    });
  });

  describe('maskCpfCnpj', () => {
    it('formata CPF completo (11 dígitos): 000.000.000-00', () => {
      expect(maskCpfCnpj('12345678900')).toBe('123.456.789-00');
    });

    it('formata CNPJ completo (14 dígitos): 00.000.000/0000-00', () => {
      expect(maskCpfCnpj('12345678901234')).toBe('12.345.678/9012-34');
    });

    it('formata CPF parcialmente enquanto usuário digita', () => {
      // Máscara só aplica quando há um dígito após a posição que ativa o regex
      expect(maskCpfCnpj('1')).toBe('1');
      expect(maskCpfCnpj('12')).toBe('12');
      expect(maskCpfCnpj('123')).toBe('123');
      expect(maskCpfCnpj('1234')).toBe('123.4');
      expect(maskCpfCnpj('123456')).toBe('123.456');
      expect(maskCpfCnpj('1234567')).toBe('123.456.7');
      expect(maskCpfCnpj('123456789')).toBe('123.456.789');
      expect(maskCpfCnpj('1234567890')).toBe('123.456.789-0');
    });

    it('formata CNPJ parcialmente após atingir 12 dígitos', () => {
      expect(maskCpfCnpj('123456789012')).toBe('12.345.678/9012');
      expect(maskCpfCnpj('1234567890123')).toBe('12.345.678/9012-3');
    });

    it('trata string vazia', () => {
      expect(maskCpfCnpj('')).toBe('');
    });

    it('limita a 14 dígitos (CNPJ máximo)', () => {
      expect(maskCpfCnpj('123456789012345')).toBe('12.345.678/9012-34');
    });

    it('remove caracteres não-dígito antes de formatar', () => {
      expect(maskCpfCnpj('123.456.789-00')).toBe('123.456.789-00');
      expect(maskCpfCnpj('12.345.678/9012-34')).toBe('12.345.678/9012-34');
    });

    it('trata null/undefined como vazio', () => {
      expect(maskCpfCnpj(null as unknown as string)).toBe('');
      expect(maskCpfCnpj(undefined as unknown as string)).toBe('');
    });
  });

  describe('maskCpfOrPhone', () => {
    it('detecta celular quando "9" está na 3ª posição (DDD + 9)', () => {
      // 11 9 xxxxx-xxxx = celular
      expect(maskCpfOrPhone('11987654321')).toBe('(11) 98765-4321');
    });

    it('trata como CPF/CNPJ quando não tem "9" na 3ª posição', () => {
      // 11 1 3333-4444 = 10 dígitos, trata como CPF (fixo)
      // Sem um 11º dígito, não fecha com o hífen ainda
      expect(maskCpfOrPhone('1113334444')).toBe('111.333.444-4');
    });

    it('detecta celular de outro DDD com "9" na 3ª posição', () => {
      expect(maskCpfOrPhone('85987654321')).toBe('(85) 98765-4321');
      expect(maskCpfOrPhone('21987654321')).toBe('(21) 98765-4321');
    });

    it('trata como CPF quando tem menos de 3 dígitos', () => {
      expect(maskCpfOrPhone('1')).toBe('1');
      expect(maskCpfOrPhone('12')).toBe('12');
    });

    it('trata como CPF quando tem mais de 11 dígitos (CNPJ)', () => {
      // 14 dígitos sempre é CNPJ
      expect(maskCpfOrPhone('12345678901234')).toBe('12.345.678/9012-34');
    });

    it('trata CPF com 11 dígitos sem "9" na 3ª posição', () => {
      // 111 primeiros dígitos com . depois (cpf mask)
      expect(maskCpfOrPhone('12345678900')).toBe('123.456.789-00');
    });

    it('trata string vazia', () => {
      expect(maskCpfOrPhone('')).toBe('');
    });

    it('trata null/undefined como vazio', () => {
      expect(maskCpfOrPhone(null as unknown as string)).toBe('');
      expect(maskCpfOrPhone(undefined as unknown as string)).toBe('');
    });

    it('remove caracteres não-dígito antes de processar', () => {
      expect(maskCpfOrPhone('(11) 98765-4321')).toBe('(11) 98765-4321');
      expect(maskCpfOrPhone('123.456.789-00')).toBe('123.456.789-00');
    });

    it('detecta celular parcial com até 11 dígitos', () => {
      // Até 11 dígitos, se tem "9" na 3ª posição, é phone
      expect(maskCpfOrPhone('119')).toBe('(11) 9');
      expect(maskCpfOrPhone('1198765')).toBe('(11) 9876-5');
    });

    it('ignora "9" na 3ª posição quando já passou de 11 dígitos', () => {
      // 12+ dígitos sempre é CNPJ, não importa onde está o "9"
      expect(maskCpfOrPhone('119876543212')).toBe('11.987.654/3212');
    });
  });
});
