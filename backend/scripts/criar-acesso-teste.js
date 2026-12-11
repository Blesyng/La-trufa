'use strict';
/**
 * Script local de desenvolvimento: cria (ou atualiza) uma loja e conta owner confirmada
 * com massa de dados fictícios completa para testar todas as funcionalidades no localhost.
 * Uso dentro do container:
 *   docker compose exec backend node scripts/criar-acesso-teste.js
 */
const bcrypt = require('bcrypt');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const { atribuirPlanoInicial } = require('../modulos/planos/servico');

function arg(nome, padrao) {
  const pref = `--${nome}=`;
  const achado = process.argv.slice(2).find((a) => a.startsWith(pref));
  return achado ? achado.slice(pref.length) : padrao;
}

async function principal() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL não definida.');
    process.exit(1);
  }

  const email = arg('email', 'camila@latruffa.local').trim().toLowerCase();
  const senha = arg('senha', 'Teste1234!');
  const nomeLoja = arg('loja', 'La Truffa Doces');
  const slug = arg('slug', 'la-truffa-doces');

  const pool = new Pool({ connectionString: url });
  const cliente = await pool.connect();

  try {
    await cliente.query('BEGIN');
    const hash = await bcrypt.hash(senha, 10);

    let orgId;
    const orgExistente = await cliente.query(
      'SELECT id FROM organizations WHERE slug = $1 LIMIT 1',
      [slug]
    );
    if (orgExistente.rows[0]) {
      orgId = Number(orgExistente.rows[0].id);
    } else {
      const orgNova = await cliente.query(
        'INSERT INTO organizations (nome, slug, ativa) VALUES ($1, $2, true) RETURNING id',
        [nomeLoja, slug]
      );
      orgId = Number(orgNova.rows[0].id);
      await atribuirPlanoInicial(cliente, orgId);
    }

    const userExistente = await cliente.query(
      'SELECT id FROM users WHERE lower(email) = $1 LIMIT 1',
      [email]
    );
    let userId;
    if (userExistente.rows[0]) {
      userId = Number(userExistente.rows[0].id);
      await cliente.query(
        `UPDATE users
            SET senha_hash = $2,
                email_confirmado_em = COALESCE(email_confirmado_em, now()),
                ativo = true,
                papel = 'owner'
          WHERE id = $1`,
        [userId, hash]
      );
    } else {
      const userNovo = await cliente.query(
        `INSERT INTO users (organization_id, email, senha_hash, nome, papel, email_confirmado_em, ativo)
         VALUES ($1, $2, $3, $4, 'owner', now(), true)
         RETURNING id`,
        [orgId, email, hash, 'Camila']
      );
      userId = Number(userNovo.rows[0].id);
    }

    await cliente.query(
      `INSERT INTO fidelidade_config (
         organization_id, nome_promocao, selos_necessarios, descricao_premio,
         validade_codigo_dias, ativo, whatsapp_loja, instagram_loja, horario_funcionamento, mensagem_cliente
       )
       VALUES ($1, 'Clube La Truffa', 10, '1 Dindin Gourmet Grátis', 15, true,
               '5511999999999', '@latruffadoces', 'Ter a Dom, 13h às 20h',
               'Bem-vindo(a) ao nosso cantinho doce! Faça seu pedido ou junte selos.')
       ON CONFLICT (organization_id) DO NOTHING`,
      [orgId]
    );

    await cliente.query(
      `INSERT INTO cost_settings (
         organization_id, valor_hora_centavos, gas_luz_agua_bp, taxa_pagamento_bp,
         entrega_propria_centavos, unidades_por_pedido, margem_desejada_bp,
         comissao_99_bp, taxa_pagamento_99_bp, taxa_fixa_99_centavos, mensalidade_99_centavos, cupom_99_bp
       ) VALUES ($1, 2500, 1200, 300, 500, 4, 4000, 2300, 350, 0, 0, 0)
       ON CONFLICT (organization_id) DO NOTHING`,
      [orgId]
    );

    const { rows: prodCount } = await cliente.query(
      'SELECT count(*)::int AS total FROM products WHERE organization_id = $1 AND ativo = true',
      [orgId]
    );

    if (prodCount[0].total === 0) {
      // 1. Despensa: ingredientes, embalagens e utensílios
      const insRes = await cliente.query(
        `INSERT INTO ingredients (
           organization_id, nome, tipo, unidade_compra, tamanho_embalagem,
           unidade_base, tamanho_embalagem_base, preco_embalagem_centavos, estoque_minimo_base
         ) VALUES
           ($1, 'Leite integral', 'ingrediente', 'L', 1, 'ml', 1000, 540, 2000),
           ($1, 'Leite condensado', 'ingrediente', 'un', 395, 'g', 395, 690, 790),
           ($1, 'Creme de leite', 'ingrediente', 'un', 200, 'g', 200, 380, 400),
           ($1, 'Leite em pó Ninho', 'ingrediente', 'g', 380, 'g', 380, 1890, 380),
           ($1, 'Creme de avelã Nutella', 'ingrediente', 'g', 350, 'g', 350, 2690, 350),
           ($1, 'Polpa de morango', 'ingrediente', 'g', 400, 'g', 400, 890, 800),
           ($1, 'Paçoca rolha', 'ingrediente', 'un', 20, 'un', 20, 1400, 10),
           ($1, 'Saquinho para dindin', 'embalagem', 'un', 100, 'un', 100, 1200, 50),
           ($1, 'Etiqueta adesiva La Truffa', 'embalagem', 'un', 100, 'un', 100, 1800, 40),
           ($1, 'Espátula de silicone', 'utensilio', 'un', 1, 'un', 1, 2800, 1),
           ($1, 'Funil inox para dindin', 'utensilio', 'un', 1, 'un', 1, 3490, 1)
         RETURNING id, nome, tipo, tamanho_embalagem_base`,
        [orgId]
      );
      const ins = new Map(insRes.rows.map((r) => [r.nome, r]));
      for (const item of insRes.rows) {
        // Nutella fica com estoque baixo propositalmente para testar o alerta
        const mult = item.nome === 'Creme de avelã Nutella' ? 0.5 : 3;
        const delta = Math.round(Number(item.tamanho_embalagem_base) * 1000 * mult);
        await cliente.query(
          `INSERT INTO stock_movements (organization_id, item_tipo, item_id, tipo, delta_milesimos, motivo, criado_por)
           VALUES ($1, 'insumo', $2, 'entrada', $3, 'Estoque inicial fictício', $4)`,
          [orgId, item.id, delta, userId]
        );
      }

      // 2. Receitas
      const recRes = await cliente.query(
        `INSERT INTO recipes (
           organization_id, nome, categoria, rendimento_unidades, horas, minutos,
           valor_hora_centavos, indiretos_percentual, markup_percentual,
           embalagem_por_unidade_centavos, custo_unitario_ultimo_centavos, validade_dias, ativo
         ) VALUES
           ($1, 'Dindin de Ninho com Nutella', 'Dindins — Especiais', 15, 0, 45, 2500, 12, 40, 30, 315, 30, true),
           ($1, 'Dindin de Morango Cremoso', 'Dindins — Tradicionais', 15, 0, 35, 2500, 12, 40, 30, 210, 30, true),
           ($1, 'Dindin de Paçoca', 'Dindins — Tradicionais', 15, 0, 35, 2500, 12, 40, 30, 225, 30, true)
         RETURNING id, nome`,
        [orgId]
      );
      const rec = new Map(recRes.rows.map((r) => [r.nome, Number(r.id)]));

      const itensReceitas = [
        ['Dindin de Ninho com Nutella', 'Leite integral', 1000, 'ml'],
        ['Dindin de Ninho com Nutella', 'Leite condensado', 395, 'g'],
        ['Dindin de Ninho com Nutella', 'Creme de leite', 200, 'g'],
        ['Dindin de Ninho com Nutella', 'Leite em pó Ninho', 100, 'g'],
        ['Dindin de Ninho com Nutella', 'Creme de avelã Nutella', 150, 'g'],
        ['Dindin de Ninho com Nutella', 'Saquinho para dindin', 1, 'un'],
        ['Dindin de Morango Cremoso', 'Leite integral', 1000, 'ml'],
        ['Dindin de Morango Cremoso', 'Leite condensado', 395, 'g'],
        ['Dindin de Morango Cremoso', 'Polpa de morango', 300, 'g'],
        ['Dindin de Morango Cremoso', 'Saquinho para dindin', 1, 'un'],
        ['Dindin de Paçoca', 'Leite integral', 1000, 'ml'],
        ['Dindin de Paçoca', 'Leite condensado', 395, 'g'],
        ['Dindin de Paçoca', 'Paçoca rolha', 6, 'un'],
        ['Dindin de Paçoca', 'Saquinho para dindin', 1, 'un'],
      ];
      for (const [rNome, iNome, qtd, un] of itensReceitas) {
        await cliente.query(
          `INSERT INTO recipe_items (organization_id, recipe_id, ingredient_id, quantidade, unidade, perda_percentual)
           VALUES ($1, $2, $3, $4, $5, 0)`,
          [orgId, rec.get(rNome), ins.get(iNome).id, qtd, un]
        );
      }

      // 3. Produtos / Sabores + estoque de dindin pronto no freezer
      const prodRes = await cliente.query(
        `INSERT INTO products (
           organization_id, recipe_id, nome, descricao, categoria, preco_centavos,
           preco_99food_centavos, publicado_loja, estoque_minimo, ativo
         ) VALUES
           ($1, $2, 'Ninho com Nutella', 'Dindin gourmet super cremoso de Ninho com camada generosa de Nutella.', 'Dindins — Especiais', 800, 1100, true, 5, true),
           ($1, $3, 'Morango Cremoso', 'Feito com polpa natural de morango e leite condensado.', 'Dindins — Tradicionais', 600, 850, true, 5, true),
           ($1, $4, 'Paçoca Cremosa', 'Sabor de festa junina o ano todo, bem cremoso.', 'Dindins — Tradicionais', 600, 850, true, 6, true),
           ($1, NULL, 'Maracujá Trufado', 'Mousse de maracujá com casquinha de chocolate meio amargo.', 'Dindins — Esquimós', 900, 1200, true, 4, true)
         RETURNING id, nome, preco_centavos`,
        [orgId, rec.get('Dindin de Ninho com Nutella'), rec.get('Dindin de Morango Cremoso'), rec.get('Dindin de Paçoca')]
      );
      const prods = new Map(prodRes.rows.map((p) => [p.nome, p]));
      const saldosIniciais = [
        ['Ninho com Nutella', 14],
        ['Morango Cremoso', 10],
        ['Paçoca Cremosa', 3], // abaixo do mínimo (6) para testar alerta no freezer
        ['Maracujá Trufado', 8],
      ];
      for (const [pNome, qtd] of saldosIniciais) {
        await cliente.query(
          `INSERT INTO stock_movements (organization_id, item_tipo, item_id, tipo, delta_milesimos, motivo, criado_por)
           VALUES ($1, 'produto', $2, 'producao', $3, 'Lote inicial no freezer', $4)`,
          [orgId, prods.get(pNome).id, qtd * 1000, userId]
        );
      }

      // 4. Clientes + Fidelidade + Pedidos fictícios
      const custRes = await cliente.query(
        `INSERT INTO customers (organization_id, nome, telefone, aceita_marketing)
         VALUES
           ($1, 'Mariana Silva', '5511988881111', true),
           ($1, 'Lucas Oliveira', '5511977772222', true),
           ($1, 'Beatriz Costa', '5511966663333', false)
         RETURNING id, nome, telefone`,
        [orgId]
      );
      const mariana = custRes.rows[0];
      const lucas = custRes.rows[1];
      const beatriz = custRes.rows[2];

      const tokenMariana = crypto.createHash('sha256').update('token-demo-mariana').digest('hex');
      const fidRes = await cliente.query(
        `INSERT INTO fidelidade_clientes (
           organization_id, nome, whatsapp, selos_atuais, total_selos_historico,
           total_resgates, ultima_pontuacao_em, token_hash, customer_id
         ) VALUES
           ($1, $2, $3, 8, 18, 1, now() - interval '2 days', $4, $5),
           ($1, $6, $7, 10, 10, 0, now() - interval '1 day', NULL, $8),
           ($1, $9, $10, 3, 3, 0, now() - interval '12 days', NULL, $11)
         RETURNING id, nome`,
        [
          orgId,
          mariana.nome, mariana.telefone, tokenMariana, mariana.id,
          lucas.nome, lucas.telefone, lucas.id,
          beatriz.nome, beatriz.telefone, beatriz.id,
        ]
      );
      const fidMarianaId = Number(fidRes.rows[0].id);

      await cliente.query(
        `INSERT INTO order_counters (organization_id, ultimo) VALUES ($1, 4)
         ON CONFLICT (organization_id) DO UPDATE SET ultimo = 4`,
        [orgId]
      );

      const ninho = prods.get('Ninho com Nutella');
      const morango = prods.get('Morango Cremoso');
      const maracuja = prods.get('Maracujá Trufado');

      const pedRes = await cliente.query(
        `INSERT INTO orders (
           organization_id, numero, customer_id, canal, status, tipo_entrega,
           subtotal_centavos, desconto_centavos, total_centavos, pago_centavos,
           custo_total_centavos, criado_por, created_at
         ) VALUES
           ($1, 1, $2, 'whatsapp', 'entregue', 'retirada', 2800, 0, 2800, 2800, 1050, $3, now() - interval '2 days'),
           ($1, 2, $4, '99food',   'entregue', 'entrega',  3300, 0, 3300, 3300, 945,  $3, now() - interval '1 day'),
           ($1, 3, $2, 'whatsapp', 'entregue', 'entrega',  2400, 0, 2400, 2400, 840,  $3, now() - interval '5 days'),
           ($1, 4, NULL, '99food', 'entregue', 'entrega',  2050, 0, 2050, 2050, 630,  $3, now() - interval '35 days')
         RETURNING id, numero`,
        [orgId, mariana.id, userId, lucas.id]
      );
      const p1 = Number(pedRes.rows[0].id);
      const p2 = Number(pedRes.rows[1].id);
      const p3 = Number(pedRes.rows[2].id);
      const p4 = Number(pedRes.rows[3].id);

      await cliente.query(
        `INSERT INTO order_items (
           organization_id, order_id, product_id, nome_produto, quantidade,
           preco_unitario_centavos, custo_unitario_centavos, custo_total_centavos, total_centavos, tipo_venda
         ) VALUES
           ($1, $2, $3, 'Ninho com Nutella', 2, 800, 315, 630, 1600, 'pronta_entrega'),
           ($1, $2, $4, 'Morango Cremoso',   2, 600, 210, 420, 1200, 'pronta_entrega'),
           ($1, $5, $3, 'Ninho com Nutella', 3, 1100, 315, 945, 3300, 'pronta_entrega'),
           ($1, $6, $7, 'Maracujá Trufado',  2, 900, 320, 640, 1800, 'pronta_entrega'),
           ($1, $6, $4, 'Morango Cremoso',   1, 600, 200, 200, 600,  'pronta_entrega'),
           ($1, $8, $4, 'Morango Cremoso',   1, 850, 210, 210, 850,  'pronta_entrega'),
           ($1, $8, $7, 'Maracujá Trufado',  1, 1200, 420, 420, 1200, 'pronta_entrega')`,
        [orgId, p1, ninho.id, morango.id, p2, p3, maracuja.id, p4]
      );

      // Códigos de fidelidade (1 validado pela Mariana e 1 em aberto para testar)
      const codRes = await cliente.query(
        `INSERT INTO fidelidade_codigos (
           organization_id, codigo, gerado_em, expira_em, usado_em, usado_por_cliente_id, pedido_id, observacao
         ) VALUES
           ($1, 'TRUF', now() - interval '2 days', now() + interval '13 days', now() - interval '2 days', $2, $3, 'Pedido #1'),
           ($1, 'DOCE', now(), now() + interval '15 days', NULL, NULL, NULL, 'Código aberto de teste')
         RETURNING id`,
        [orgId, fidMarianaId, p1]
      );
      await cliente.query(
        `INSERT INTO fidelidade_movimentos (organization_id, cliente_id, tipo, quantidade, codigo_id, motivo)
         VALUES ($1, $2, 'ganho', 1, $3, 'Compra validada #1')`,
        [orgId, fidMarianaId, codRes.rows[0].id]
      );

      // 5. Financeiro: compras de insumos/utensílios + gastos extras
      await cliente.query(
        `INSERT INTO gastos_extras (organization_id, data, descricao, categoria, valor_centavos, criado_por, origem_tipo, origem_id)
         VALUES
           ($1, (now() AT TIME ZONE 'America/Sao_Paulo')::date - 3, 'Compra: Leite condensado e Ninho', 'Insumos', 6450, $2, 'estoque_movimento', 1),
           ($1, (now() AT TIME ZONE 'America/Sao_Paulo')::date - 2, 'Compra: Funil inox para dindin', 'Utensílios', 3490, $2, 'insumo', 11),
           ($1, (now() AT TIME ZONE 'America/Sao_Paulo')::date - 5, 'Gás de cozinha', 'Gás, luz e água', 11500, $2, NULL, NULL),
           ($1, (now() AT TIME ZONE 'America/Sao_Paulo')::date - 1, 'Impulsionamento Instagram', 'Divulgação', 4000, $2, NULL, NULL)`,
        [orgId, userId]
      );
    }

    await cliente.query('COMMIT');
    console.log('Acesso e massa de dados fictícios prontos:');
    console.log('  URL Painel:    http://localhost:5180/entrar');
    console.log(`  URL Cliente:   http://localhost:5180/fidelidade?l=${slug}`);
    console.log(`  E-mail:        ${email}`);
    console.log(`  Senha:         ${senha}`);
  } catch (erro) {
    await cliente.query('ROLLBACK').catch(() => {});
    console.error('Erro ao criar acesso de teste:', erro.message);
    process.exitCode = 1;
  } finally {
    cliente.release();
    await pool.end();
  }
}

principal();
