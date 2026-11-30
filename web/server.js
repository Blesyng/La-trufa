const express = require('express');
const { Pool } = require('pg');
const path = require('path');
const cors = require('cors');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3001;

// Configurações do Telegram
const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const CHAT_ID = process.env.TELEGRAM_CHAT_ID;

async function notifyTelegram(message) {
    if (!TELEGRAM_TOKEN) return;
    try {
        await fetch(`https://api.telegram.org/bot${TELEGRAM_TOKEN}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                chat_id: CHAT_ID,
                text: message,
                parse_mode: 'Markdown'
            })
        });
    } catch (err) {
        console.error("Erro ao enviar notificação Telegram:", err.message);
    }
}

// Configuração do PostgreSQL
const pool = new Pool({
  user: process.env.DB_USER,
  host: process.env.DB_HOST,
  database: process.env.DB_NAME,
  password: process.env.DB_PASSWORD,
  port: process.env.DB_PORT,
});

app.use(express.json({ limit: '10mb' }));
app.use(cors());

// Inicializar tabelas (Fase 2 - Multi-tenant SaaS)
const initDb = async (retries = 5) => {
  while (retries) {
    try {
      // 1. Tabela de Tenants (Empresas/Lojas)
      await pool.query(`CREATE TABLE IF NOT EXISTS tenants (
        id SERIAL PRIMARY KEY,
        name TEXT UNIQUE NOT NULL,
        active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )`);

      // Criar Tenant padrão se não existir
      const defaultTenant = await pool.query("SELECT id FROM tenants WHERE name = 'La-Doces Original'");
      let tenantId;
      if (defaultTenant.rows.length === 0) {
        const result = await pool.query("INSERT INTO tenants (name) VALUES ('La-Doces Original') RETURNING id");
        tenantId = result.rows[0].id;
        console.log('🏢 Tenant padrão criado.');
      } else {
        tenantId = defaultTenant.rows[0].id;
      }

      // 2. Tabela de Usuários (Multi-tenant)
      await pool.query(`CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE,
        username TEXT UNIQUE NOT NULL,
        password TEXT NOT NULL,
        role TEXT DEFAULT 'user',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )`);
      // Migração: Adicionar tenant_id se a tabela já existir sem ele
      await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE`);

      // Criar usuário superadmin padrão se não existir
      const adminExists = await pool.query("SELECT * FROM users WHERE username = 'admin'");
      if (adminExists.rows.length === 0) {
        const hashedPassword = await bcrypt.hash(process.env.ADMIN_PASSWORD || 'admin123', 10);
        await pool.query(
          "INSERT INTO users (tenant_id, username, password, role) VALUES ($1, $2, $3, $4)",
          [tenantId, 'admin', hashedPassword, 'superadmin']
        );
        console.log('👤 Usuário SuperAdmin criado.');
      }

      // 3. Tabela genérica para compatibilidade (pedidos, gastos) - Agora Multi-tenant
      // Nota: Como mudamos a Primary Key, pode ser necessário recriar ou ajustar
      await pool.query(`CREATE TABLE IF NOT EXISTS store (
        tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE,
        key TEXT,
        value JSONB,
        PRIMARY KEY (tenant_id, key)
      )`);
      await pool.query(`ALTER TABLE store ADD COLUMN IF NOT EXISTS tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE`);

      // 4. Tabela de Clientes (CRM) - Adicionando tenant_id
      await pool.query(`CREATE TABLE IF NOT EXISTS clients (
        id SERIAL PRIMARY KEY,
        tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        phone TEXT,
        birthday DATE,
        address TEXT,
        notes TEXT,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )`);
      await pool.query(`ALTER TABLE clients ADD COLUMN IF NOT EXISTS tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE`);

      // 5. Tabela de Despensa (Ingredientes) - Adicionando tenant_id
      await pool.query(`CREATE TABLE IF NOT EXISTS ingredients (
        id SERIAL PRIMARY KEY,
        tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        price DECIMAL(10,2) NOT NULL,
        package_size DECIMAL(10,2) NOT NULL,
        unit TEXT NOT NULL,
        min_stock DECIMAL(10,2) DEFAULT 0,
        current_stock DECIMAL(10,2) DEFAULT 0,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (tenant_id, name)
      )`);
      await pool.query(`ALTER TABLE ingredients ADD COLUMN IF NOT EXISTS tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE`);

      // 6. Tabela de Histórico de Preços
      await pool.query(`CREATE TABLE IF NOT EXISTS price_history (
        id SERIAL PRIMARY KEY,
        ingredient_id INTEGER REFERENCES ingredients(id) ON DELETE CASCADE,
        price DECIMAL(10,2) NOT NULL,
        package_size DECIMAL(10,2) NOT NULL,
        recorded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )`);

      // 7. Tabela de Receitas (Multi-tenant)
      await pool.query(`CREATE TABLE IF NOT EXISTS recipes (
        id SERIAL PRIMARY KEY,
        tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        category TEXT DEFAULT 'Outros',
        prep_time INTEGER DEFAULT 0,
        hourly_rate DECIMAL(10,2) DEFAULT 0,
        indirect_cost_pct DECIMAL(10,2) DEFAULT 10,
        profit_margin DECIMAL(10,2) DEFAULT 100,
        allergens TEXT DEFAULT '',
        calories INTEGER DEFAULT 0,
        shelf_life_days INTEGER DEFAULT 7,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (tenant_id, name)
      )`);
      await pool.query(`ALTER TABLE recipes ADD COLUMN IF NOT EXISTS tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE`);

      // 8. Itens da Receita
      await pool.query(`CREATE TABLE IF NOT EXISTS recipe_items (
        id SERIAL PRIMARY KEY,
        recipe_id INTEGER REFERENCES recipes(id) ON DELETE CASCADE,
        ingredient_id INTEGER REFERENCES ingredients(id),
        amount DECIMAL(10,2) NOT NULL,
        unit TEXT NOT NULL,
        price_at_time DECIMAL(10,2) NOT NULL,
        package_size_at_time DECIMAL(10,2) NOT NULL
      )`);

      // Garantir que dados órfãos (de versões anteriores) sejam vinculados ao tenant padrão
      const orphans = [
        { table: 'clients', col: 'tenant_id' },
        { table: 'ingredients', col: 'tenant_id' },
        { table: 'recipes', col: 'tenant_id' },
        { table: 'store', col: 'tenant_id' }
      ];
      for (const item of orphans) {
        await pool.query(`UPDATE ${item.table} SET ${item.col} = $1 WHERE ${item.col} IS NULL`, [tenantId]);
      }

      console.log('✅ Banco de Dados Multi-tenant inicializado.');
      break;
    } catch (err) {
      console.error(`❌ Erro ao inicializar banco (Tentativa ${6-retries}/5):`, err.message);
      retries -= 1;
      await new Promise(res => setTimeout(res, 5000));
    }
  }
};

initDb();

// Middleware de Autenticação (JWT + SaaS Isolation + Status Check)
const authenticate = (req, res, next) => {
    const token = req.headers['authorization'];
    if (!token) return res.status(401).json({ error: 'Não autorizado' });

    jwt.verify(token, process.env.TOKEN_SECRET, async (err, decoded) => {
        if (err) return res.status(403).json({ error: 'Token inválido ou expirado' });
        
        // Verificar se o tenant está ativo
        try {
            const tenantResult = await pool.query('SELECT active FROM tenants WHERE id = $1', [decoded.tenant_id]);
            if (tenantResult.rows.length === 0 || !tenantResult.rows[0].active) {
                return res.status(403).json({ error: 'Loja inativa ou bloqueada. Entre em contato com o suporte.' });
            }
            req.user = decoded;
            next();
        } catch (dbErr) {
            res.status(500).json({ error: 'Erro ao verificar status da loja' });
        }
    });
};

// --- Rotas da API (v1.1 SaaS) ---

// Rota de Login (JWT + Multi-tenant + Status Check)
app.post('/api/login', async (req, res) => {
    const { username, password } = req.body;
    try {
        const result = await pool.query(`
            SELECT u.*, t.active as tenant_active 
            FROM users u 
            JOIN tenants t ON u.tenant_id = t.id 
            WHERE u.username = $1`, 
            [username]
        );
        
        if (result.rows.length > 0) {
            const user = result.rows[0];
            
            if (!user.tenant_active && user.role !== 'superadmin') {
                return res.status(403).json({ success: false, message: 'Loja inativa ou bloqueada.' });
            }

            const match = await bcrypt.compare(password, user.password);
            
            if (match) {
                const token = jwt.sign({ 
                    id: user.id, 
                    username: user.username, 
                    role: user.role,
                    tenant_id: user.tenant_id 
                }, process.env.TOKEN_SECRET, { expiresIn: '24h' });

                res.json({ 
                    success: true, 
                    token: token, 
                    role: user.role,
                    user: user.username,
                    tenant_id: user.tenant_id
                });
            } else {
                res.status(401).json({ success: false, message: 'Senha incorreta' });
            }
        } else {
            res.status(401).json({ success: false, message: 'Usuário não encontrado' });
        }
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// --- Rotas de Usuários (Admin Only within Tenant) ---
app.get('/api/users', authenticate, async (req, res) => {
    try {
        const result = await pool.query(
            'SELECT id, username, role, created_at FROM users WHERE tenant_id = $1 ORDER BY username',
            [req.user.tenant_id]
        );
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/users', authenticate, async (req, res) => {
    const { username, password, role } = req.body;
    try {
        const hashedPassword = await bcrypt.hash(password, 10);
        await pool.query(
            'INSERT INTO users (tenant_id, username, password, role) VALUES ($1, $2, $3, $4)',
            [req.user.tenant_id, username, hashedPassword, role || 'user']
        );
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/users/:id', authenticate, async (req, res) => {
    const id = req.params.id;
    try {
        await pool.query(
            'DELETE FROM users WHERE id = $1 AND tenant_id = $2 AND username != $3', 
            [id, req.user.tenant_id, 'admin']
        );
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// --- Rotas de Compatibilidade (Store - Isolated) ---
app.get('/api/store/:key', authenticate, async (req, res) => {
    const key = req.params.key;
    try {
        const result = await pool.query(
            "SELECT value FROM store WHERE tenant_id = $1 AND key = $2", 
            [req.user.tenant_id, key]
        );
        if (result.rows.length > 0) {
            res.json(result.rows[0].value);
        } else {
            res.json(null);
        }
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/store/:key', authenticate, async (req, res) => {
    const key = req.params.key;
    const value = req.body;
    try {
        await pool.query(
            "INSERT INTO store (tenant_id, key, value) VALUES ($1, $2, $3) ON CONFLICT (tenant_id, key) DO UPDATE SET value = $3",
            [req.user.tenant_id, key, JSON.stringify(value)]
        );
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// --- Rotas de Clientes (CRM - Isolated) ---
app.get('/api/clients', authenticate, async (req, res) => {
    try {
        const result = await pool.query(
            'SELECT * FROM clients WHERE tenant_id = $1 ORDER BY name',
            [req.user.tenant_id]
        );
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/clients', authenticate, async (req, res) => {
    const { name, phone, birthday, address, notes } = req.body;
    try {
        const result = await pool.query(
            'INSERT INTO clients (tenant_id, name, phone, birthday, address, notes) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
            [req.user.tenant_id, name, phone, birthday || null, address, notes]
        );
        res.json(result.rows[0]);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/clients/:id', authenticate, async (req, res) => {
    const id = req.params.id;
    try {
        await pool.query('DELETE FROM clients WHERE id = $1 AND tenant_id = $2', [id, req.user.tenant_id]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// --- Rotas de Despensa (Isolated) ---
app.get('/api/ingredients', authenticate, async (req, res) => {
    try {
        const result = await pool.query(
            'SELECT * FROM ingredients WHERE tenant_id = $1 ORDER BY name',
            [req.user.tenant_id]
        );
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/ingredients', authenticate, async (req, res) => {
    const { name, price, package_size, unit, min_stock, current_stock } = req.body;
    try {
        const result = await pool.query(
            'INSERT INTO ingredients (tenant_id, name, price, package_size, unit, min_stock, current_stock) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (tenant_id, name) DO UPDATE SET price = $3, package_size = $4, unit = $5, min_stock = $6, current_stock = $7 RETURNING *',
            [req.user.tenant_id, name, price, package_size, unit, min_stock || 0, current_stock || 0]
        );
        const newIng = result.rows[0];
        
        await pool.query(
            'INSERT INTO price_history (ingredient_id, price, package_size) VALUES ($1, $2, $3)',
            [newIng.id, price, package_size]
        );
        
        res.json(newIng);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/ingredients/:id', authenticate, async (req, res) => {
    const id = req.params.id;
    try {
        await pool.query('DELETE FROM ingredients WHERE id = $1 AND tenant_id = $2', [id, req.user.tenant_id]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.patch('/api/ingredients/:id/stock', authenticate, async (req, res) => {
    const id = req.params.id;
    const { amount } = req.body;
    try {
        await pool.query(
            'UPDATE ingredients SET current_stock = current_stock - $1 WHERE id = $2 AND tenant_id = $3',
            [amount, id, req.user.tenant_id]
        );
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// --- Rotas de Receitas (Relacional v1.2 - Isolated) ---
app.get('/api/recipes', authenticate, async (req, res) => {
    try {
        const recipesResult = await pool.query(
            'SELECT * FROM recipes WHERE tenant_id = $1 ORDER BY name',
            [req.user.tenant_id]
        );
        const recipes = recipesResult.rows;

        for (let recipe of recipes) {
            const itemsResult = await pool.query(`
                SELECT ri.*, i.name as ingredient_name 
                FROM recipe_items ri 
                LEFT JOIN ingredients i ON ri.ingredient_id = i.id 
                WHERE ri.recipe_id = $1 AND i.tenant_id = $2`, 
                [recipe.id, req.user.tenant_id]
            );
            recipe.ingredients = itemsResult.rows;
        }
        
        res.json(recipes);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/recipes', authenticate, async (req, res) => {
    const { 
        name, category, prep_time, hourly_rate, indirect_cost_pct, 
        profit_margin, allergens, calories, shelf_life_days, ingredients 
    } = req.body;

    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        const recipeResult = await client.query(`
            INSERT INTO recipes (
                tenant_id, name, category, prep_time, hourly_rate, indirect_cost_pct, 
                profit_margin, allergens, calories, shelf_life_days
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
            ON CONFLICT (tenant_id, name) DO UPDATE SET 
                category = $3, prep_time = $4, hourly_rate = $5, 
                indirect_cost_pct = $6, profit_margin = $7, allergens = $8, 
                calories = $9, shelf_life_days = $10
            RETURNING id`,
            [req.user.tenant_id, name, category, prep_time, hourly_rate, indirect_cost_pct, profit_margin, allergens, calories, shelf_life_days]
        );

        const recipeId = recipeResult.rows[0].id;
        await client.query('DELETE FROM recipe_items WHERE recipe_id = $1', [recipeId]);

        if (ingredients && ingredients.length > 0) {
            for (let item of ingredients) {
                let ingredientId = item.ingredient_id;
                if (!ingredientId) {
                    const ingLookup = await client.query('SELECT id FROM ingredients WHERE name = $1 AND tenant_id = $2', [item.nome, req.user.tenant_id]);
                    if (ingLookup.rows.length > 0) ingredientId = ingLookup.rows[0].id;
                }

                if (ingredientId) {
                    await client.query(`
                        INSERT INTO recipe_items (
                            recipe_id, ingredient_id, amount, unit, 
                            price_at_time, package_size_at_time
                        ) VALUES ($1, $2, $3, $4, $5, $6)`,
                        [recipeId, ingredientId, item.qtdUsada || item.amount, item.unidadeUsada || item.unit, item.precoEmb || item.price_at_time, item.pesoEmb || item.package_size_at_time]
                    );
                }
            }
        }

        await client.query('COMMIT');
        res.json({ success: true, id: recipeId });
    } catch (err) {
        await client.query('ROLLBACK');
        res.status(500).json({ error: err.message });
    } finally {
        client.release();
    }
});

app.delete('/api/recipes/:id', authenticate, async (req, res) => {
    const id = req.params.id;
    try {
        await pool.query('DELETE FROM recipes WHERE id = $1 AND tenant_id = $2', [id, req.user.tenant_id]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// --- Servir arquivos do PWA ---
app.get('/manifest.json', (req, res) => res.sendFile(path.join(__dirname, 'manifest.json')));
app.get('/sw.js', (req, res) => res.sendFile(path.join(__dirname, 'sw.js')));
app.get('/la-doces-app.html', (req, res) => res.sendFile(path.join(__dirname, 'la-doces-app.html')));
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'la-doces-app.html')));

// --- Rotas de Gestão de Tenants (Super Admin Only) ---
app.get('/api/admin/metrics', authenticate, async (req, res) => {
    if (req.user.role !== 'superadmin') return res.status(403).json({ error: 'Acesso negado' });
    try {
        const tenants = await pool.query('SELECT COUNT(*) as total, COUNT(*) FILTER (WHERE active) as active FROM tenants');
        const users = await pool.query('SELECT COUNT(*) as total FROM users');
        const recipes = await pool.query('SELECT COUNT(*) as total FROM recipes');
        
        res.json({
            tenants: {
                total: parseInt(tenants.rows[0].total),
                active: parseInt(tenants.rows[0].active)
            },
            users: parseInt(users.rows[0].total),
            recipes: parseInt(recipes.rows[0].total)
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/admin/tenants', authenticate, async (req, res) => {
    if (req.user.role !== 'superadmin') return res.status(403).json({ error: 'Acesso negado' });
    try {
        const result = await pool.query(`
            SELECT t.*, COUNT(u.id) as user_count 
            FROM tenants t 
            LEFT JOIN users u ON t.id = u.tenant_id 
            GROUP BY t.id 
            ORDER BY t.name`);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/admin/tenants', authenticate, async (req, res) => {
    if (req.user.role !== 'superadmin') return res.status(403).json({ error: 'Acesso negado' });
    const { name, admin_username, admin_password } = req.body;
    
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        
        const tenantResult = await client.query('INSERT INTO tenants (name) VALUES ($1) RETURNING *', [name]);
        const tenant = tenantResult.rows[0];

        if (admin_username && admin_password) {
            const hashedPassword = await bcrypt.hash(admin_password, 10);
            await client.query(
                'INSERT INTO users (tenant_id, username, password, role) VALUES ($1, $2, $3, $4)',
                [tenant.id, admin_username, hashedPassword, 'admin']
            );
        }

        await client.query('COMMIT');
        res.json(tenant);
    } catch (err) {
        await client.query('ROLLBACK');
        res.status(500).json({ error: err.message });
    } finally {
        client.release();
    }
});

app.patch('/api/admin/tenants/:id/status', authenticate, async (req, res) => {
    if (req.user.role !== 'superadmin') return res.status(403).json({ error: 'Acesso negado' });
    const id = req.params.id;
    const { active } = req.body;
    try {
        await pool.query('UPDATE tenants SET active = $1 WHERE id = $2', [active, id]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/admin/tenants/:id/users', authenticate, async (req, res) => {
    if (req.user.role !== 'superadmin') return res.status(403).json({ error: 'Acesso negado' });
    const id = req.params.id;
    try {
        const result = await pool.query('SELECT id, username, role, created_at FROM users WHERE tenant_id = $1 ORDER BY username', [id]);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/admin/tenants/:id/users', authenticate, async (req, res) => {
    if (req.user.role !== 'superadmin') return res.status(403).json({ error: 'Acesso negado' });
    const tenant_id = req.params.id;
    const { username, password, role } = req.body;
    try {
        const hashedPassword = await bcrypt.hash(password, 10);
        await pool.query(
            'INSERT INTO users (tenant_id, username, password, role) VALUES ($1, $2, $3, $4)',
            [tenant_id, username, hashedPassword, role || 'user']
        );
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/admin/users/:id', authenticate, async (req, res) => {
    if (req.user.role !== 'superadmin') return res.status(403).json({ error: 'Acesso negado' });
    const id = req.params.id;
    try {
        // Impedir que o superadmin delete a si mesmo via esta rota (embora ele provavelmente use outra)
        if (parseInt(id) === req.user.id) return res.status(400).json({ error: 'Não é possível deletar seu próprio usuário' });
        
        await pool.query('DELETE FROM users WHERE id = $1', [id]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Porta de escuta e log final
app.listen(PORT, () => {
    console.log(`\n=========================================`);
    console.log(`🚀 La-Doces v1.1 (SaaS) rodando na porta ${PORT}`);
    console.log(`=========================================\n`);
    notifyTelegram(`🚀 *La-trufa Online!* \nO servidor foi iniciado com sucesso na porta ${PORT}.`);
});
