const crypto = require('crypto');

// Criptografia em repouso para credenciais de terceiros que dão acesso de
// escrita a um sistema externo (ex.: token de integração com rede social).
// AES-256-GCM autenticado: sem a ENCRYPTION_KEY certa, o valor não decripta
// (authTag falha), então um dump de banco sozinho não vaza o segredo.
//
// SEM CHAVE PADRÃO: se ENCRYPTION_KEY não existir (ou estiver vazia), a função
// lança erro. Nunca há um fallback embutido no código.
//
// Formato armazenado: base64("iv:authTag:ciphertext" em hex).
const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
// Sal fixo só para derivar chave a partir de string crua; trocá-lo invalida
// os valores já cifrados.
const SALT_DERIVACAO = 'ladoces-encryption-salt';

function getKey() {
    const keyEnv = process.env.ENCRYPTION_KEY;
    if (!keyEnv || !keyEnv.trim()) {
        throw new Error(
            'ENCRYPTION_KEY não definida no .env. Gere uma com: ' +
            'node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"'
        );
    }
    if (keyEnv.length === 64) return Buffer.from(keyEnv, 'hex'); // 32 bytes em hex
    if (keyEnv.length === 43 || keyEnv.length === 44) return Buffer.from(keyEnv, 'base64');
    return crypto.scryptSync(keyEnv, SALT_DERIVACAO, 32); // string crua (dev)
}

function encrypt(plaintext) {
    if (!plaintext) return '';
    const iv = crypto.randomBytes(IV_LENGTH);
    const cipher = crypto.createCipheriv(ALGORITHM, getKey(), iv);
    let ciphertext = cipher.update(plaintext, 'utf8', 'hex');
    ciphertext += cipher.final('hex');
    const authTag = cipher.getAuthTag();
    const parts = [iv.toString('hex'), authTag.toString('hex'), ciphertext];
    return Buffer.from(parts.join(':')).toString('base64');
}

function decrypt(encrypted) {
    if (!encrypted) return '';
    const decoded = Buffer.from(encrypted, 'base64').toString('utf8');
    const parts = decoded.split(':');
    if (parts.length !== 3) throw new Error('Formato de ciphertext inválido');
    const [ivHex, authTagHex, cipherHex] = parts;
    const decipher = crypto.createDecipheriv(ALGORITHM, getKey(), Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));
    let plaintext = decipher.update(cipherHex, 'hex', 'utf8');
    plaintext += decipher.final('utf8');
    return plaintext;
}

module.exports = { encrypt, decrypt };
