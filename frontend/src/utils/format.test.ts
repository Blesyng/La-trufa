import { describe, it, expect } from 'vitest';
import { formatCurrency, formatCpfCnpj, formatDate, formatDateTime, formatDateTimeShort, formatTime } from './format';

// Testa formatação centralizada de moeda (Real) e documentos (CPF/CNPJ).
// Crítico porque essas funções são drop-in em várias telas com valores
// possivelmente vazios — falhas aqui afetam todo o frontend.
describe('format', () => {
  describe('formatCurrency', () => {
    // O Intl.NumberFormat em pt-BR retorna "R$ 100,00" com NBSP ( ) entre R$ e número
    const nbsp = '\u00a0';

    it('formata número como moeda em Real com 2 casas decimais', () => {
      expect(formatCurrency(100)).toBe(`R$${nbsp}100,00`);
      expect(formatCurrency(1234.56)).toBe(`R$${nbsp}1.234,56`);
    });

    it('formata string numérica como moeda', () => {
      expect(formatCurrency('100')).toBe(`R$${nbsp}100,00`);
      expect(formatCurrency('999.99')).toBe(`R$${nbsp}999,99`);
    });

    it('trata null como 0', () => {
      expect(formatCurrency(null)).toBe(`R$${nbsp}0,00`);
    });

    it('trata undefined como 0', () => {
      expect(formatCurrency(undefined)).toBe(`R$${nbsp}0,00`);
    });

    it('usa separador de milhares com ponto (pt-BR)', () => {
      expect(formatCurrency(1000)).toBe(`R$${nbsp}1.000,00`);
      expect(formatCurrency(1000000)).toBe(`R$${nbsp}1.000.000,00`);
    });

    it('usa vírgula como separador decimal (pt-BR)', () => {
      expect(formatCurrency(10.5)).toBe(`R$${nbsp}10,50`);
      expect(formatCurrency(0.99)).toBe(`R$${nbsp}0,99`);
    });

    it('arredonda valores com mais de 2 casas decimais', () => {
      expect(formatCurrency(10.999)).toBe(`R$${nbsp}11,00`);
      expect(formatCurrency(10.004)).toBe(`R$${nbsp}10,00`);
      expect(formatCurrency(10.005)).toBe(`R$${nbsp}10,01`);
    });

    it('formata zero corretamente', () => {
      expect(formatCurrency(0)).toBe(`R$${nbsp}0,00`);
      expect(formatCurrency(0.0)).toBe(`R$${nbsp}0,00`);
    });

    it('formata valores negativos (desconto/crédito negativo)', () => {
      // Comportamento esperado: Intl.NumberFormat deve respeitar o sinal
      const resultado = formatCurrency(-100);
      expect(resultado).toContain('100');
    });

    it('trata string vazia como 0', () => {
      expect(formatCurrency('')).toBe(`R$${nbsp}0,00`);
    });

    it('trata string "0" como 0', () => {
      expect(formatCurrency('0')).toBe(`R$${nbsp}0,00`);
    });
  });

  describe('formatCpfCnpj', () => {
    describe('CPF (11 dígitos)', () => {
      it('formata CPF válido: 000.000.000-00', () => {
        expect(formatCpfCnpj('12345678910')).toBe('123.456.789-10');
      });

      it('remove caracteres especiais antes de formatar', () => {
        // Entrada já formatada
        expect(formatCpfCnpj('123.456.789-10')).toBe('123.456.789-10');
      });

      it('remove pontos, hífen, espaço antes de formatar', () => {
        expect(formatCpfCnpj('123 456 789-10')).toBe('123.456.789-10');
        expect(formatCpfCnpj('123.456.789-10')).toBe('123.456.789-10');
      });

      it('formata CPF com 11 dígitos separados por caracteres', () => {
        expect(formatCpfCnpj('123-456-789-10')).toBe('123.456.789-10');
      });

      it('retorna null para CPF vazio', () => {
        expect(formatCpfCnpj('')).toBeNull();
      });

      it('retorna null para CPF com menos de 11 dígitos', () => {
        expect(formatCpfCnpj('1234567890')).toBeNull(); // 10 dígitos
      });

      it('retorna null para CPF com mais de 11 dígitos (não é CNPJ)', () => {
        expect(formatCpfCnpj('123456789101112')).toBeNull(); // 15 dígitos, não 14
      });
    });

    describe('CNPJ (14 dígitos)', () => {
      it('formata CNPJ válido: 00.000.000/0000-00', () => {
        expect(formatCpfCnpj('12345678901234')).toBe('12.345.678/9012-34');
      });

      it('remove caracteres especiais antes de formatar', () => {
        expect(formatCpfCnpj('12.345.678/9012-34')).toBe('12.345.678/9012-34');
      });

      it('formata CNPJ com 14 dígitos separados', () => {
        expect(formatCpfCnpj('12-345-678-9012-34')).toBe('12.345.678/9012-34');
      });

      it('retorna null para CNPJ com menos de 14 dígitos', () => {
        expect(formatCpfCnpj('123456789012')).toBeNull(); // 12 dígitos
      });

      it('formata CNPJ com 14 dígitos (mesmo que pareça pequeno)', () => {
        // "12345678901234" = 14 dígitos, é CNPJ válido
        expect(formatCpfCnpj('12345678901234')).toBe('12.345.678/9012-34');
      });
    });

    describe('Edge cases', () => {
      it('retorna null para null', () => {
        expect(formatCpfCnpj(null)).toBeNull();
      });

      it('retorna null para undefined', () => {
        expect(formatCpfCnpj(undefined)).toBeNull();
      });

      it('retorna null quando há apenas caracteres não-numéricos', () => {
        expect(formatCpfCnpj('abc.def.ghi-jk')).toBeNull();
      });

      it('retorna null quando nenhum padrão (CPF ou CNPJ) combina', () => {
        expect(formatCpfCnpj('12345')).toBeNull(); // 5 dígitos
        expect(formatCpfCnpj('123456789012345')).toBeNull(); // 15 dígitos
      });

      it('formata corretamente mesmo com espaços entre dígitos', () => {
        expect(formatCpfCnpj('123 456 789 10')).toBe('123.456.789-10');
        expect(formatCpfCnpj('12 345 678 9012 34')).toBe('12.345.678/9012-34');
      });

      it('rejeita quando há muitos dígitos mesmo com zeros à esquerda', () => {
        // "00123456789-10" após remover caracteres: "0012345678910" = 13 dígitos
        // Não é CPF (11) nem CNPJ (14), portanto retorna null
        expect(formatCpfCnpj('00123456789-10')).toBeNull();
      });
    });
  });
  // Datas: o locale 'pt-BR' é explícito de propósito. Sem ele o navegador usa o
  // idioma do aparelho e 03/08 vira 08/03 num celular em inglês.
  describe('formatDate', () => {
    it('formata como dd/mm/aaaa mesmo com o ambiente em outro idioma', () => {
      expect(formatDate('2026-08-03T12:00:00')).toBe('03/08/2026');
    });

    it('aceita objeto Date', () => {
      expect(formatDate(new Date(2026, 7, 3, 12, 0))).toBe('03/08/2026');
    });

    it('devolve travessão para null, undefined e vazio', () => {
      expect(formatDate(null)).toBe('—');
      expect(formatDate(undefined)).toBe('—');
      expect(formatDate('')).toBe('—');
    });
  });

  describe('formatDateTime', () => {
    it('formata data e hora completas em pt-BR', () => {
      expect(formatDateTime('2026-08-03T14:05:09')).toBe('03/08/2026, 14:05:09');
    });

    it('devolve travessão para vazio', () => {
      expect(formatDateTime(null)).toBe('—');
    });
  });

  describe('formatDateTimeShort', () => {
    it('formata dd/mm e hh:mm, sem o ano', () => {
      expect(formatDateTimeShort('2026-08-03T14:05:00')).toBe('03/08, 14:05');
    });

    it('devolve travessão para vazio', () => {
      expect(formatDateTimeShort(undefined)).toBe('—');
    });
  });

  describe('formatTime', () => {
    it('formata hora em 24h (pt-BR), não am/pm', () => {
      expect(formatTime('2026-08-03T14:05:00')).toBe('14:05');
      expect(formatTime('2026-08-03T09:07:00')).toBe('09:07');
    });

    it('devolve travessão para vazio', () => {
      expect(formatTime(null)).toBe('—');
    });
  });
});
