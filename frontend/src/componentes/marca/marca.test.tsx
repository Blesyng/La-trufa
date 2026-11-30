import { describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { User } from 'lucide-react';
import {
  BotaoPilula, BrilhoDourado, CaixasCodigo, CaldaChocolate, CampoPilula, CartaoMarca, Coracao, LogoMarca, SeloFidelidade, TituloMarca,
} from './index';

describe('componentes de marca', () => {
  it('TituloMarca usa Pacifico e a tag pedida', () => {
    render(<TituloMarca como="h2">Olá</TituloMarca>);
    const t = screen.getByRole('heading', { level: 2, name: 'Olá' });
    expect(t.className).toContain('font-marca');
  });

  it('BotaoPilula mostra seta, respeita carregando e vira link com "to"', () => {
    const aoClicar = vi.fn();
    const { rerender } = render(<MemoryRouter><BotaoPilula onClick={aoClicar}>Entrar</BotaoPilula></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(aoClicar).toHaveBeenCalledTimes(1);
    rerender(<MemoryRouter><BotaoPilula carregando textoCarregando="Entrando...">Entrar</BotaoPilula></MemoryRouter>);
    expect(screen.getByRole('button', { name: 'Entrando...' })).toBeDisabled();
    rerender(<MemoryRouter><BotaoPilula to="/vender">Vender</BotaoPilula></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Vender' })).toHaveAttribute('href', '/vender');
  });

  it('LogoMarca auto traz o logo colorido e o branco (o CSS escolhe pelo tema)', () => {
    const { container } = render(<LogoMarca variante="auto" />);
    const imagens = Array.from(container.querySelectorAll('img'));
    expect(imagens).toHaveLength(2);
    expect(imagens.map((i) => i.getAttribute('src'))).toEqual(['/marca/logo.png', '/marca/logo-negativa.png']);
    expect(imagens[0].className).toContain('logo-tema-claro');
    expect(imagens[1].className).toContain('logo-tema-escuro');
  });

  it('CampoPilula e Coracao: foco na pílula e cor própria só quando pedida', () => {
    const { container } = render(<><CampoPilula id="x" rotulo="X" /><Coracao /><Coracao className="text-titulo" /></>);
    expect(container.querySelector('.campo-pilula')).not.toBeNull();
    const [padrao, propria] = Array.from(container.querySelectorAll('svg'));
    expect(padrao.getAttribute('class')).toContain('text-vinho');
    expect(propria.getAttribute('class')).toContain('text-titulo');
    expect(propria.getAttribute('class')).not.toContain('text-vinho');
  });

  it('CampoPilula associa o rótulo e mostra o erro', () => {
    render(<CampoPilula id="nome" rotulo="Seu nome" icone={<User />} erro="Informe o nome" />);
    expect(screen.getByLabelText('Seu nome')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Informe o nome');
  });

  it('SeloFidelidade descreve o estado', () => {
    render(<><SeloFidelidade estado="cheio" /><SeloFidelidade estado="vazio" /><SeloFidelidade estado="numero" numero={10} /></>);
    expect(screen.getByLabelText('Compra validada')).toBeInTheDocument();
    expect(screen.getByLabelText('Compra pendente')).toBeInTheDocument();
    expect(screen.getByLabelText('Selo 10')).toHaveTextContent('10');
  });

  it('CaixasCodigo em leitura mostra o código acessível', () => {
    render(<CaixasCodigo valor="LT7K" />);
    expect(screen.getByRole('img', { name: /L T 7 K/ })).toBeInTheDocument();
  });

  it('CaixasCodigo em entrada foca a primeira caixa, filtra e avisa ao completar', () => {
    const completo = vi.fn();
    const Teste = () => {
      const [v, setV] = useState('');
      return <CaixasCodigo modo="entrada" valor={v} onChange={setV} onCompleto={completo} />;
    };
    render(<Teste />);
    const caixas = screen.getAllByRole('textbox');
    expect(caixas).toHaveLength(4);
    expect(caixas[0]).toHaveFocus();
    fireEvent.change(caixas[0], { target: { value: 'a-b' } });
    expect(caixas[0]).toHaveValue('A');
    expect(caixas[1]).toHaveValue('B');
    fireEvent.change(caixas[2], { target: { value: '7' } });
    fireEvent.change(caixas[3], { target: { value: 'k' } });
    expect(completo).toHaveBeenCalledWith('AB7K');
  });

  it('elementos decorativos ficam escondidos do leitor de tela e o logo tem alt', () => {
    const { container } = render(<><CaldaChocolate /><Coracao /><BrilhoDourado /><LogoMarca variante="negativa" /><CartaoMarca>Oi</CartaoMarca></>);
    expect(container.querySelectorAll('svg[aria-hidden="true"]').length).toBe(3);
    expect(screen.getByAltText('La Truffa Doces')).toHaveAttribute('src', '/marca/logo-negativa.png');
    expect(screen.getByText('Oi').className).toContain('rounded-card');
  });
});
