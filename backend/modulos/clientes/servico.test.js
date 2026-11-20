'use strict';
/**
 * Testes da regra de clientes: normalização (pura) e casos de banco (Postgres descartável).
 * Cada bloco de banco usa uma loja nova, para que um teste não enxergue os dados do outro.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizarTelefone,
  normalizarEmail,
  normalizarCep,
  normalizarData,
  normalizarUf,
  escaparLike,
  validarDadosCliente,
  validarDadosEndereco,
  validarConsulta,
  listarClientes,
  buscarCliente,
  criarCliente,
  atualizarCliente,
  anonimizarCliente,
  criarEndereco,
  atualizarEndereco,
  removerEndereco,
  importarClientes,
  exportarClientes,
  MSG_TELEFONE_EM_USO,
  NOME_ANONIMIZADO,
  UFS,
} = require('./servico');
const { criarBanco, criarOrganizacao } = require('../../tests/tenant/ambiente');

async function erroDe(promessa) {
  try {
    await promessa;
  } catch (erro) {
    return erro;
  }
  assert.fail('esperava que a operação falhasse');
  return null;
}

// ---------------------------------------------------------------------------
// Normalização pura
// ---------------------------------------------------------------------------

describe('clientes: normalização de telefone', () => {
  it('celular com máscara vira 55 + DDD + número (11 dígitos com o 9)', () => {
    assert.equal(normalizarTelefone('(11) 99999-9999'), '5511999999999');
  });

  it('aceita o prefixo 55 e o sinal de mais, sem duplicar o país', () => {
    assert.equal(normalizarTelefone('+55 11 99999-9999'), '5511999999999');
    assert.equal(normalizarTelefone('55 (11) 99999-9999'), '5511999999999');
  });

  it('tira zero à esquerda antes de montar o número (interurbano 011)', () => {
    assert.equal(normalizarTelefone('011 99999-9999'), '5511999999999');
    assert.equal(normalizarTelefone('0 (11) 99999-9999'), '5511999999999');
  });

  it('fixo de 10 dígitos (DDD + número) é aceito', () => {
    assert.equal(normalizarTelefone('(11) 3333-4444'), '551133334444');
  });

  it('não confunde DDD 55 de um fixo com o prefixo do país', () => {
    assert.equal(normalizarTelefone('5533334444'), '555533334444');
  });

  it('8 ou 9 dígitos (sem DDD) são inválidos', () => {
    assert.equal(normalizarTelefone('99999999'), null);
    assert.equal(normalizarTelefone('999999999'), null);
  });

  it('celular de 11 dígitos sem o 9 depois do DDD é inválido, e DDD abaixo de 11 também', () => {
    assert.equal(normalizarTelefone('(11) 89999-9999'), null);
    assert.equal(normalizarTelefone('(10) 99999-9999'), null);
  });

  it('texto sem número e entrada longa demais são inválidos', () => {
    assert.equal(normalizarTelefone('abc'), null);
    assert.equal(normalizarTelefone('1'.repeat(41)), null);
    assert.equal(normalizarTelefone(11999999999), null, 'número JSON não é aceito');
  });
});

describe('clientes: e-mail, CEP, UF e data de nascimento', () => {
  it('e-mail vira minúsculo, sem espaços; formato e tamanho são conferidos', () => {
    assert.equal(normalizarEmail('  Ana@Exemplo.COM '), 'ana@exemplo.com');
    assert.equal(normalizarEmail('ana@'), null);
    assert.equal(normalizarEmail(`${'a'.repeat(250)}@x.com`), null, 'mais de 254 caracteres');
  });

  it('CEP aceita máscara e exige 8 dígitos', () => {
    assert.equal(normalizarCep('01234-567'), '01234567');
    assert.equal(normalizarCep('0123456'), null);
  });

  it('UF aceita as 27 siglas em qualquer caixa e recusa o resto', () => {
    assert.equal(UFS.length, 27);
    assert.equal(normalizarUf(' sp '), 'SP');
    assert.equal(normalizarUf('XX'), null);
  });

  it('data aceita AAAA-MM-DD e DD/MM/AAAA, e recusa data inexistente, futura, antiga ou com hora', () => {
    assert.equal(normalizarData('2000-02-29'), '2000-02-29', 'ano bissexto existe');
    assert.equal(normalizarData('31/12/1999'), '1999-12-31');
    assert.equal(normalizarData('2001-02-29'), null, 'não existe 29 de fevereiro de 2001');
    assert.equal(normalizarData('2100-01-01'), null, 'data futura');
    assert.equal(normalizarData('1899-01-01'), null, 'antes de 1900');
    assert.equal(normalizarData('2024-13-01'), null);
    assert.equal(normalizarData('1999-12-31T10:00'), null, 'só dia, mês e ano');
  });

  it('escaparLike torna literais o %, o _ e o próprio escape', () => {
    assert.equal(escaparLike('50%_!'), '50!%!_!!');
  });
});

describe('clientes: validação do corpo e da consulta', () => {
  it('criação exige nome; nome só com espaço também é recusado', () => {
    assert.throws(() => validarDadosCliente({}, { criacao: true }), { status: 400 });
    assert.throws(() => validarDadosCliente({ nome: '   ' }, { criacao: true }), { status: 400 });
  });

  it('campos desconhecidos (organization_id, id, anonimizado_em) são ignorados, nunca gravados', () => {
    const dados = validarDadosCliente(
      { nome: 'Ana', organization_id: 99, id: 5, anonimizado_em: '2020-01-01', ativo: false },
      { criacao: true }
    );
    assert.deepEqual(Object.keys(dados).sort(), [
      'aceita_marketing', 'data_nascimento', 'email', 'nome', 'observacoes', 'telefone',
    ]);
    assert.equal(dados.telefone, null);
    assert.equal(dados.aceita_marketing, false);
  });

  it('edição sem nenhum campo válido para alterar é 400', () => {
    assert.throws(() => validarDadosCliente({ organization_id: 2 }, { criacao: false }), /Nada para alterar/);
  });

  it('telefone, e-mail, data e aceite inválidos são 400', () => {
    assert.throws(() => validarDadosCliente({ nome: 'A', telefone: '123' }, { criacao: true }), { status: 400 });
    assert.throws(() => validarDadosCliente({ nome: 'A', email: 'x@' }, { criacao: true }), { status: 400 });
    assert.throws(() => validarDadosCliente({ nome: 'A', data_nascimento: '2001-02-30' }, { criacao: true }), { status: 400 });
    assert.throws(() => validarDadosCliente({ nome: 'A', aceita_marketing: 'sim' }, { criacao: true }), { status: 400 });
  });

  it('endereço: logradouro é obrigatório na criação; UF, CEP e principal são conferidos', () => {
    assert.throws(() => validarDadosEndereco({ cidade: 'Campinas' }, { criacao: true }), { status: 400 });
    assert.throws(() => validarDadosEndereco({ logradouro: 'Rua A', uf: 'XX' }, { criacao: true }), { status: 400 });
    assert.throws(() => validarDadosEndereco({ logradouro: 'Rua A', cep: '1234567' }, { criacao: true }), { status: 400 });
    const dados = validarDadosEndereco({ logradouro: 'Rua A' }, { criacao: true });
    assert.equal(dados.principal, false, 'principal é falso por padrão');
  });

  it('consulta: limite passa do teto de 100 para 100; parâmetros fora da lista são 400', () => {
    assert.equal(validarConsulta({ limit: '500' }).limit, 100);
    assert.equal(validarConsulta({}).limit, 20);
    assert.throws(() => validarConsulta({ limit: 'abc' }), { status: 400 });
    assert.throws(() => validarConsulta({ ordem: 'organization_id' }), { status: 400 });
    assert.throws(() => validarConsulta({ q: ['a', 'b'] }), { status: 400 });
    assert.throws(() => validarConsulta({ direcao: 'up' }), { status: 400 });
  });
});

// ---------------------------------------------------------------------------
// Banco: duplicidade, anonimização, endereços, importação e exportação
// ---------------------------------------------------------------------------

describe('clientes: regra no banco', () => {
  let banco;
  let pool;
  let contador = 0;

  before(async () => {
    banco = await criarBanco('clientes_servico');
    pool = banco.pool;
  });

  after(async () => {
    if (banco) await banco.derrubar();
  });

  async function novaLoja() {
    contador += 1;
    return criarOrganizacao(pool, { nome: `Loja ${contador}`, slug: `loja-servico-${contador}` });
  }

  async function contar(org) {
    const { rows } = await pool.query(
      'SELECT count(*)::int AS n FROM customers WHERE organization_id = $1',
      [org]
    );
    return rows[0].n;
  }

  describe('duplicidade de telefone', () => {
    it('mesmo telefone na mesma loja responde 409 com mensagem genérica (sem nome nem e-mail)', async () => {
      const org = await novaLoja();
      await criarCliente(pool, org, { nome: 'Ana Souza', telefone: '(11) 99999-9999', email: 'ana@x.com' }, null);
      const erro = await erroDe(criarCliente(pool, org, { nome: 'Outra Pessoa', telefone: '11999999999' }, null));
      assert.equal(erro.status, 409);
      assert.equal(erro.message, MSG_TELEFONE_EM_USO);
      assert.ok(!erro.message.includes('Ana') && !erro.message.includes('ana@'));
    });

    it('o mesmo telefone pode existir em outra loja (a unicidade é por loja)', async () => {
      const lojaA = await novaLoja();
      const lojaB = await novaLoja();
      await criarCliente(pool, lojaA, { nome: 'Ana', telefone: '11999990000' }, null);
      const criado = await criarCliente(pool, lojaB, { nome: 'Ana', telefone: '11999990000' }, null);
      assert.equal(criado.telefone, '5511999990000');
    });

    it('depois de anonimizar, o telefone pode ser usado de novo na mesma loja', async () => {
      const org = await novaLoja();
      const antigo = await criarCliente(pool, org, { nome: 'Bia', telefone: '11988887777' }, null);
      await anonimizarCliente(pool, org, antigo.id, null);
      const novo = await criarCliente(pool, org, { nome: 'Carla', telefone: '11988887777' }, null);
      assert.equal(novo.telefone, '5511988887777');
    });

    it('edição que coloca telefone de outro cliente da loja também responde 409', async () => {
      const org = await novaLoja();
      await criarCliente(pool, org, { nome: 'Dani', telefone: '11977776666' }, null);
      const outro = await criarCliente(pool, org, { nome: 'Eva' }, null);
      const erro = await erroDe(atualizarCliente(pool, org, outro.id, { telefone: '11977776666' }, null));
      assert.equal(erro.status, 409);
    });
  });

  describe('anonimização (LGPD)', () => {
    it('apaga dados pessoais e endereços, marca anonimizado_em e desativa o cliente', async () => {
      const org = await novaLoja();
      const cliente = await criarCliente(
        pool, org,
        { nome: 'Fabi', telefone: '11966665555', email: 'fabi@x.com', data_nascimento: '1990-05-10', observacoes: 'alérgica a nozes', aceita_marketing: true },
        null
      );
      await criarEndereco(pool, org, cliente.id, { logradouro: 'Rua das Flores', numero: '10', principal: true }, null);

      await anonimizarCliente(pool, org, cliente.id, null);

      const { rows } = await pool.query(
        'SELECT nome, telefone, email, data_nascimento, observacoes, aceita_marketing, ativo, anonimizado_em FROM customers WHERE id = $1',
        [cliente.id]
      );
      assert.equal(rows[0].nome, NOME_ANONIMIZADO);
      assert.equal(rows[0].telefone, null);
      assert.equal(rows[0].email, null);
      assert.equal(rows[0].data_nascimento, null);
      assert.equal(rows[0].observacoes, null);
      assert.equal(rows[0].aceita_marketing, false);
      assert.equal(rows[0].ativo, false);
      assert.notEqual(rows[0].anonimizado_em, null);
      const { rows: enderecos } = await pool.query(
        'SELECT id FROM customer_addresses WHERE customer_id = $1',
        [cliente.id]
      );
      assert.equal(enderecos.length, 0, 'endereços são apagados');
    });

    it('é idempotente: repetir não muda nada e não registra a ação de novo', async () => {
      const org = await novaLoja();
      const cliente = await criarCliente(pool, org, { nome: 'Gabi', telefone: '11955554444' }, null);
      assert.deepEqual(await anonimizarCliente(pool, org, cliente.id, null), { ok: true });
      assert.deepEqual(await anonimizarCliente(pool, org, cliente.id, null), { ok: true });
      const { rows } = await pool.query(
        "SELECT count(*)::int AS n FROM activity_logs WHERE organization_id = $1 AND acao = 'cliente_anonimizado'",
        [org]
      );
      assert.equal(rows[0].n, 1);
    });

    it('cliente anonimizado some da lista, não abre pelo id e não pode ser editado (404)', async () => {
      const org = await novaLoja();
      const cliente = await criarCliente(pool, org, { nome: 'Helena', telefone: '11944443333' }, null);
      await anonimizarCliente(pool, org, cliente.id, null);

      const pagina = await listarClientes(pool, org, validarConsulta({}));
      assert.equal(pagina.total, 0);
      assert.equal(await buscarCliente(pool, org, cliente.id), null);
      const erro = await erroDe(atualizarCliente(pool, org, cliente.id, { nome: 'Nova' }, null));
      assert.equal(erro.status, 404);
    });

    it('o banco recusa dado pessoal em cliente anonimizado (CHECK da migração 0008)', async () => {
      const org = await novaLoja();
      const cliente = await criarCliente(pool, org, { nome: 'Irene' }, null);
      await anonimizarCliente(pool, org, cliente.id, null);
      await assert.rejects(
        pool.query('UPDATE customers SET telefone = $1 WHERE id = $2', ['5511911112222', cliente.id]),
        (erro) => erro.code === '23514'
      );
    });

    it('o registro de atividade da anonimização não traz nome nem telefone', async () => {
      const org = await novaLoja();
      const cliente = await criarCliente(pool, org, { nome: 'Joana Pereira', telefone: '11933332222' }, null);
      await anonimizarCliente(pool, org, cliente.id, null);
      const { rows } = await pool.query(
        'SELECT detalhes FROM activity_logs WHERE organization_id = $1 AND acao = $2',
        [org, 'cliente_anonimizado']
      );
      const texto = JSON.stringify(rows[0].detalhes);
      assert.ok(!texto.includes('Joana') && !texto.includes('11933332222'));
    });

    it('anonimizar cliente de outra loja não encontra nada (404)', async () => {
      const lojaA = await novaLoja();
      const lojaB = await novaLoja();
      const cliente = await criarCliente(pool, lojaA, { nome: 'Kátia' }, null);
      const erro = await erroDe(anonimizarCliente(pool, lojaB, cliente.id, null));
      assert.equal(erro.status, 404);
    });
  });

  describe('endereços', () => {
    it('no máximo um endereço principal por cliente: o novo principal tira o anterior', async () => {
      const org = await novaLoja();
      const cliente = await criarCliente(pool, org, { nome: 'Lia' }, null);
      await criarEndereco(pool, org, cliente.id, { logradouro: 'Rua A', principal: true }, null);
      await criarEndereco(pool, org, cliente.id, { logradouro: 'Rua B', principal: true }, null);
      const { enderecos } = await buscarCliente(pool, org, cliente.id);
      assert.equal(enderecos.filter((e) => e.principal).length, 1);
      assert.equal(enderecos.find((e) => e.principal).logradouro, 'Rua B');
    });

    it('o índice único também barra dois principais direto no banco (23505)', async () => {
      const org = await novaLoja();
      const cliente = await criarCliente(pool, org, { nome: 'Mara' }, null);
      await pool.query(
        'INSERT INTO customer_addresses (organization_id, customer_id, logradouro, principal) VALUES ($1, $2, $3, true)',
        [org, cliente.id, 'Rua X']
      );
      await assert.rejects(
        pool.query(
          'INSERT INTO customer_addresses (organization_id, customer_id, logradouro, principal) VALUES ($1, $2, $3, true)',
          [org, cliente.id, 'Rua Y']
        ),
        (erro) => erro.code === '23505'
      );
    });

    it('FK composta: endereço de uma loja não pode apontar para cliente de outra (23503)', async () => {
      const lojaA = await novaLoja();
      const lojaB = await novaLoja();
      const clienteA = await criarCliente(pool, lojaA, { nome: 'Nina' }, null);
      await assert.rejects(
        pool.query(
          'INSERT INTO customer_addresses (organization_id, customer_id, logradouro) VALUES ($1, $2, $3)',
          [lojaB, clienteA.id, 'Rua Z']
        ),
        (erro) => erro.code === '23503'
      );
    });

    it('editar e remover endereço de outro cliente ou de outra loja responde 404', async () => {
      const lojaA = await novaLoja();
      const lojaB = await novaLoja();
      const clienteA = await criarCliente(pool, lojaA, { nome: 'Olga' }, null);
      const clienteA2 = await criarCliente(pool, lojaA, { nome: 'Paula' }, null);
      const endereco = await criarEndereco(pool, lojaA, clienteA.id, { logradouro: 'Rua C' }, null);

      const e1 = await erroDe(atualizarEndereco(pool, lojaA, clienteA2.id, endereco.id, { cidade: 'X' }, null));
      assert.equal(e1.status, 404, 'endereço de outro cliente da mesma loja');
      const e2 = await erroDe(atualizarEndereco(pool, lojaB, clienteA.id, endereco.id, { cidade: 'X' }, null));
      assert.equal(e2.status, 404, 'cliente de outra loja');
      const e3 = await erroDe(removerEndereco(pool, lojaB, clienteA.id, endereco.id, null));
      assert.equal(e3.status, 404, 'remoção de outra loja');
    });
  });

  describe('importação CSV', () => {
    it('simular relata o que seria criado e não grava nada', async () => {
      const org = await novaLoja();
      const relatorio = await importarClientes(pool, org, 'nome,telefone\nAna,11999990001\nBia,11999990002', { simular: true });
      assert.deepEqual(relatorio, { criados: 2, ignorados: [], simulado: true });
      assert.equal(await contar(org), 0);
    });

    it('aceita separador ; e , e campo com aspas; linha inválida é relatada pelo número', async () => {
      const org = await novaLoja();
      const texto = [
        'nome;telefone;email;data_nascimento',
        '"Souza; Ana";(11) 99999-0001;ANA@X.COM;10/05/1990',
        'Bia;11 99999-0002;;',
        ';11999990003;;',
        'Carla;123;;',
      ].join('\n');
      const relatorio = await importarClientes(pool, org, texto, { simular: false, usuarioId: null });
      assert.equal(relatorio.criados, 2);
      assert.deepEqual(relatorio.ignorados.map((i) => i.linha), [4, 5]);
      assert.equal(relatorio.ignorados[0].motivo, 'Nome obrigatório (até 120 caracteres).');
      assert.equal(relatorio.ignorados[1].motivo, 'Telefone inválido.');
      const { rows } = await pool.query(
        'SELECT nome, email, to_char(data_nascimento, \'YYYY-MM-DD\') AS nascimento FROM customers WHERE organization_id = $1 ORDER BY id',
        [org]
      );
      assert.deepEqual(rows[0], { nome: 'Souza; Ana', email: 'ana@x.com', nascimento: '1990-05-10' });
    });

    it('telefone repetido no arquivo e telefone já cadastrado na loja são ignorados, não derrubam o lote', async () => {
      const org = await novaLoja();
      await criarCliente(pool, org, { nome: 'Já existe', telefone: '11999990010' }, null);
      const texto = 'nome,telefone\nDani,11999990011\nEva,11999990011\nFran,11999990010';
      const relatorio = await importarClientes(pool, org, texto, {});
      assert.equal(relatorio.criados, 1);
      assert.deepEqual(relatorio.ignorados.map((i) => [i.linha, i.motivo]), [
        [3, 'Telefone repetido no arquivo.'],
        [4, 'Telefone já cadastrado nesta loja.'],
      ]);
    });

    it('lote com falha no banco não grava nenhuma linha (uma transação só)', async () => {
      const org = await novaLoja();
      await pool.query(`CREATE OR REPLACE FUNCTION falha_teste_clientes() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.nome = 'FALHA' THEN RAISE EXCEPTION 'falha simulada'; END IF;
          RETURN NEW;
        END $$`);
      await pool.query(
        'CREATE TRIGGER falha_teste_clientes BEFORE INSERT ON customers FOR EACH ROW EXECUTE FUNCTION falha_teste_clientes()'
      );
      try {
        await assert.rejects(
          importarClientes(pool, org, 'nome\nAna\nBia\nFALHA\nDora', {}),
          (erro) => erro.message === 'falha simulada'
        );
        assert.equal(await contar(org), 0, 'nem as linhas anteriores ao erro ficaram gravadas');
      } finally {
        await pool.query('DROP TRIGGER IF EXISTS falha_teste_clientes ON customers');
      }
    });

    it('mais de 2000 linhas é recusado (400) antes de gravar', async () => {
      const org = await novaLoja();
      const linhas = ['nome'];
      for (let i = 0; i < 2001; i++) linhas.push(`Cliente ${i}`);
      const erro = await erroDe(importarClientes(pool, org, linhas.join('\n'), {}));
      assert.equal(erro.status, 400);
      assert.equal(await contar(org), 0);
    });

    it('arquivo acima de 1 MB é recusado com 413', async () => {
      const org = await novaLoja();
      const texto = `nome\n${'a'.repeat(1024 * 1024)}`;
      const erro = await erroDe(importarClientes(pool, org, texto, {}));
      assert.equal(erro.status, 413);
    });

    it('cabeçalho sem a coluna nome é 400', async () => {
      const org = await novaLoja();
      const erro = await erroDe(importarClientes(pool, org, 'telefone;email\n11999990020;a@x.com', {}));
      assert.equal(erro.status, 400);
    });
  });

  describe('exportação CSV', () => {
    it('neutraliza injeção de fórmula, escapa aspas e registra a exportação sem dados', async () => {
      const org = await novaLoja();
      await criarCliente(pool, org, { nome: '=HYPERLINK("http://x")', telefone: '11999990030' }, null);
      await criarCliente(pool, org, { nome: '+SOMA(1)', email: 'bia@x.com' }, null);
      await criarCliente(pool, org, { nome: 'Carla; "Doce"' }, null);

      const csv = await exportarClientes(pool, org, null);
      const linhas = csv.replace(/^﻿/, '').split('\r\n').filter((l) => l !== '');
      assert.ok(linhas[1].startsWith('"\'=HYPERLINK'), 'fórmula com apóstrofo e entre aspas');
      assert.ok(linhas[2].startsWith("'+SOMA"), 'fórmula com + ganha apóstrofo');
      assert.ok(linhas[3].startsWith('"Carla; ""Doce"""'), 'separador e aspas escapados');

      const { rows } = await pool.query(
        "SELECT detalhes FROM activity_logs WHERE organization_id = $1 AND acao = 'clientes_exportados'",
        [org]
      );
      assert.deepEqual(rows[0].detalhes, { quantidade: 3 });
    });
  });
});
