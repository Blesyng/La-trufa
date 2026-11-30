const { Pool } = require('pg');
const bcrypt = require('bcrypt');
require('dotenv').config();

const pool = new Pool({
  user: process.env.DB_USER,
  host: process.env.DB_HOST,
  database: process.env.DB_NAME,
  password: process.env.DB_PASSWORD,
  port: process.env.DB_PORT,
});

async function resetAdmin() {
    try {
        const hashedPassword = await bcrypt.hash('admin123', 10);
        const result = await pool.query(
            "UPDATE users SET password = $1 WHERE username = 'admin' RETURNING id",
            [hashedPassword]
        );
        
        if (result.rows.length > 0) {
            console.log('✅ Senha do admin redefinida para: admin123');
        } else {
            console.log('❌ Usuário admin não encontrado.');
        }
    } catch (err) {
        console.error('❌ Erro:', err.message);
    } finally {
        await pool.end();
    }
}

resetAdmin();
