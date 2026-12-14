import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ConfigPainel } from '../api';

vi.mock('../api', () => ({
  darBaixaResgate: vi.fn(),
  lerConfigPainel: vi.fn(),
  listarLeads: vi.fn(),
  listarResgates: vi.fn(),
  salvarConfigPainel: vi.fn(),
  ajustarSelos: vi.fn(),
}));

import * as api from '../api';
import Ajustes from './Ajustes';

const configInicial: ConfigPainel = {
  codigo_por: 'venda',
  nome_promocao: 'Clube La Truffa',
  selos_necessarios: 10,
  descricao_premio: '1 Dindin Gourmet Grátis',
  validade_codigo_dias: 15,
  ativo: true,
  url_publica: 'https://latruffa.exemplo/fidelidade',
  whatsapp_loja: '5511999998888',
  instagram_loja: 'latruffadoces',
  avaliacao_google_url: 'https://g.page/r/abc/review',
  horario_funcionamento: 'Ter a Dom, 13h às 20h',
  mensagem_cliente: 'Bem-vindos!',
};

describe('aba Ajustes da fidelidade', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(api.listarLeads).mockResolvedValue([]);
    vi.mocked(api.listarResgates).mockResolvedValue([]);
    vi.mocked(api.lerConfigPainel).mockResolvedValue(configInicial);
  });

  it('troca o código por venda pelo código em cada dindin e salva', async () => {
    vi.mocked(api.salvarConfigPainel).mockResolvedValue({ ...configInicial, codigo_por: 'unidade' });
    render(<Ajustes versao={0} aoMudar={vi.fn()} />);
    expect(await screen.findByRole('radio', { name: 'Um código por venda' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'Um código em cada dindin' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(api.salvarConfigPainel).toHaveBeenCalledWith(expect.objectContaining({ codigo_por: 'unidade' })));
  });

  it('edita a seção Página do cliente', async () => {
    vi.mocked(api.salvarConfigPainel).mockResolvedValue({
      ...configInicial,
      whatsapp_loja: '5521988887777',
      instagram_loja: 'latruffarj',
      horario_funcionamento: 'Seg a Sáb, 14h às 21h',
      mensagem_cliente: 'Peça seu dindin fresquinho!',
    });

    render(<Ajustes versao={0} aoMudar={vi.fn()} />);

    expect(await screen.findByText('Página do cliente (Cardápio e contato)')).toBeInTheDocument();
    const campoWhats = screen.getByLabelText('WhatsApp da loja');
    const campoInsta = screen.getByLabelText('Instagram');
    const campoHorario = screen.getByLabelText('Horário de atendimento');
    const campoMsg = screen.getByLabelText('Mensagem de boas-vindas');

    expect(campoWhats).toHaveValue('(11) 99999-8888');
    expect(campoInsta).toHaveValue('@latruffadoces');
    expect(campoHorario).toHaveValue('Ter a Dom, 13h às 20h');
    expect(campoMsg).toHaveValue('Bem-vindos!');

    fireEvent.change(campoWhats, { target: { value: '21988887777' } });
    expect(campoWhats).toHaveValue('(21) 98888-7777');
    fireEvent.change(campoInsta, { target: { value: '@latruffarj' } });
    fireEvent.change(campoHorario, { target: { value: 'Seg a Sáb, 14h às 21h' } });
    fireEvent.change(campoMsg, { target: { value: 'Peça seu dindin fresquinho!' } });
    const campoGoogle = screen.getByLabelText('Link de avaliação no Google');
    expect(campoGoogle).toHaveValue('https://g.page/r/abc/review');
    fireEvent.change(campoGoogle, { target: { value: '  ' } });

    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() =>
      expect(api.salvarConfigPainel).toHaveBeenCalledWith(
        expect.objectContaining({
          whatsapp_loja: '(21) 98888-7777',
          instagram_loja: '@latruffarj',
          horario_funcionamento: 'Seg a Sáb, 14h às 21h',
          mensagem_cliente: 'Peça seu dindin fresquinho!',
          avaliacao_google_url: null,
        })
      )
    );
    expect(await screen.findByText('Configurações salvas.')).toBeInTheDocument();
  });

  it('recusa WhatsApp incompleto na seção Página do cliente antes de chamar a API', async () => {
    render(<Ajustes versao={0} aoMudar={vi.fn()} />);

    const campoWhats = await screen.findByLabelText('WhatsApp da loja');
    fireEvent.change(campoWhats, { target: { value: '11999' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/WhatsApp da loja válido com DDD/);
    expect(api.salvarConfigPainel).not.toHaveBeenCalled();
  });
});
