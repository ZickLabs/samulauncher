// Zick Launcher - skins: upload para contas Mojang + preview local para offline
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const https = require('https');
const { fetchBuffer } = require('./download');

const MINECRAFT_SERVICES = 'https://api.minecraftservices.com';
const MINESKIN_API = 'https://api.mineskin.org/v2/generate';
const MINESKIN_UA = 'ZickLauncher/2.0.0 (+https://github.com/ZickLabs/zick-launcher)';

function mineSkinCommand(entry) {
  const variant = entry && entry.variant === 'slim' ? 'slim' : 'classic';
  return `/skin url "${entry.url}" ${variant}`;
}

function cleanMineSkinEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const url = String(raw.url || '').trim();
  const value = String(raw.value || '').trim();
  const signature = String(raw.signature || '').trim();
  if (!/^https?:\/\//i.test(url) || !value || !signature) return null;
  return {
    url,
    value,
    signature,
    variant: raw.variant === 'slim' ? 'slim' : 'classic',
    uuid: typeof raw.uuid === 'string' ? raw.uuid : '',
    hash: typeof raw.hash === 'string' ? raw.hash : '',
    at: Number(raw.at) || Date.now()
  };
}

/**
 * Envia o PNG ao MineSkin e devolve a textura pública assinada. O MineSkin é o
 * serviço usado pelo próprio SkinsRestorer para transformar um PNG em uma URL
 * que qualquer cliente Minecraft consegue baixar.
 */
function uploadToMineSkin(buf, variant, name) {
  return new Promise((resolve, reject) => {
    const boundary = '----SamuSkin' + crypto.randomBytes(12).toString('hex');
    const field = (key, value) => Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`
    );
    const body = Buffer.concat([
      field('variant', variant === 'slim' ? 'slim' : 'classic'),
      field('name', String(name || 'Zick Launcher').slice(0, 48)),
      field('visibility', 'public'),
      Buffer.from(
        `--${boundary}\r\n` +
        'Content-Disposition: form-data; name="file"; filename="skin.png"\r\n' +
        'Content-Type: image/png\r\n\r\n'
      ),
      buf,
      Buffer.from(`\r\n--${boundary}--\r\n`)
    ]);

    const req = https.request(MINESKIN_API, {
      method: 'POST',
      headers: {
        'User-Agent': MINESKIN_UA,
        Accept: 'application/json',
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        'Content-Length': body.length
      },
      timeout: 60000
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = text ? JSON.parse(text) : null; } catch { /* resposta inválida */ }
        if (res.statusCode < 200 || res.statusCode >= 300) {
          if (res.statusCode === 429) {
            return reject(new Error('O MineSkin está limitando os envios agora. Tente novamente em alguns minutos.'));
          }
          const detail = json && (json.message || (json.error && json.error.message));
          return reject(new Error(`MineSkin recusou a skin (HTTP ${res.statusCode})${detail ? ': ' + detail : '.'}`));
        }

        const skin = json && json.skin;
        const data = skin && skin.texture && skin.texture.data;
        let url = skin && skin.texture && skin.texture.url && skin.texture.url.skin;
        if (!url && data && data.value) {
          try {
            const decoded = JSON.parse(Buffer.from(data.value, 'base64').toString('utf8'));
            url = decoded && decoded.textures && decoded.textures.SKIN && decoded.textures.SKIN.url;
          } catch { /* valor sem JSON */ }
        }
        if (!data || !data.value || !data.signature || !url) {
          return reject(new Error('O MineSkin respondeu sem uma textura válida.'));
        }
        resolve({
          url: String(url).replace(/^http:\/\//i, 'https://'),
          value: String(data.value),
          signature: String(data.signature),
          variant: skin.variant === 'slim' ? 'slim' : (variant === 'slim' ? 'slim' : 'classic'),
          uuid: typeof skin.uuid === 'string' ? skin.uuid : '',
          at: Date.now()
        });
      });
    });
    req.on('timeout', () => req.destroy(new Error('Tempo esgotado ao enviar a skin ao MineSkin.')));
    req.on('error', (err) => reject(err));
    req.write(body);
    req.end();
  });
}

class SkinManager {
  constructor(root) {
    this.skinsDir = path.join(root, 'skins');
    this.cacheDir = path.join(root, 'cache', 'skins');
    this.mineSkinFile = path.join(root, 'cache', 'mineskin.json');
    this._mineSkinCache = null;
    this._mineSkinPending = new Map();
    this._mineSkinSave = Promise.resolve();
  }

  /** Lista skins locais salvas (para contas offline / uso futuro). */
  async listLocal() {
    try {
      const files = await fsp.readdir(this.skinsDir);
      return files.filter(f => /\.(png)$/i.test(f)).map(f => ({
        name: f.replace(/\.png$/i, ''),
        path: path.join(this.skinsDir, f)
      })).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    } catch {
      return [];
    }
  }

  /** Salva uma skin (PNG 64x64, formatos classic/slim) enviada pelo usuário. */
  async saveLocal(name, pngDataBase64) {
    const b64 = String(pngDataBase64 || '').replace(/^data:image\/png;base64,/, '');
    if (!b64) throw new Error('Dados da skin vazios');
    const buf = Buffer.from(b64, 'base64');
    if (buf.length < 100 || buf.length > 10 * 1024 * 1024) throw new Error('PNG inválido ou muito grande');
    // valida assinatura PNG
    if (buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) {
      throw new Error('Arquivo não é um PNG');
    }
    await fsp.mkdir(this.skinsDir, { recursive: true });
    const safe = String(name || 'skin').replace(/[^\w\-]/g, '_').slice(0, 40) || 'skin';
    const dest = path.join(this.skinsDir, `${safe}.png`);
    await fsp.writeFile(dest, buf);
    return { name: safe, path: dest };
  }

  async removeLocal(name) {
    const raw = String(name || '').trim();
    const safe = raw.replace(/[^\w\-]/g, '_');
    let target = path.join(this.skinsDir, `${safe}.png`);
    // Nomes de arquivo podem ter espaços/acentos; remove o arquivo exato que a
    // lista mostrou em vez de tentar adivinhar pelo nome sanitizado.
    try {
      const files = await fsp.readdir(this.skinsDir);
      const byDisplay = files.find(f => f.replace(/\.png$/i, '').toLowerCase() === raw.toLowerCase());
      const byFile = files.find(f => f.toLowerCase() === `${safe}.png`.toLowerCase());
      const hit = byDisplay || byFile;
      if (hit) target = path.join(this.skinsDir, hit);
    } catch { /* pasta ainda não existe */ }
    await fsp.rm(target, { force: true });
    return true;
  }

  /**
   * Aplica skin numa conta Mojang (requer accessToken real de login Microsoft/Mojang).
   * variant: 'classic' | 'slim'
   */
  async applyToMojangAccount(accessToken, uuid, skinPath, variant = 'classic') {
    const buf = await fsp.readFile(skinPath);
    const boundary = 'SamuBoundary' + Date.now();
    const model = variant === 'slim' ? 'slim' : 'classic';
    const head = Buffer.from(
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="variant"\r\n\r\n${model}\r\n` +
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="file"; filename="skin.png"\r\n` +
      `Content-Type: image/png\r\n\r\n`
    );
    const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
    const body = Buffer.concat([head, buf, tail]);

    const res = await new Promise((resolve, reject) => {
      const req = require('https').request(
        `${MINECRAFT_SERVICES}/minecraft/profile/skins`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': `multipart/form-data; boundary=${boundary}`,
            'Content-Length': body.length
          },
          timeout: 30000
        },
        (res) => {
          const chunks = [];
          res.on('data', c => chunks.push(c));
          res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
        }
      );
      req.on('error', reject);
      req.on('timeout', () => req.destroy(new Error('timeout')));
      req.write(body);
      req.end();
    });

    // A Mojang responde 200 ou 204 dependendo do endpoint/versão da API.
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`Mojang recusou a skin (HTTP ${res.status}). É preciso conta original logada.`);
    }
    return true;
  }

  async _readMineSkinCache() {
    if (this._mineSkinCache) return this._mineSkinCache;
    try {
      const parsed = JSON.parse(await fsp.readFile(this.mineSkinFile, 'utf8'));
      this._mineSkinCache = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      this._mineSkinCache = {};
    }
    return this._mineSkinCache;
  }

  _saveMineSkinCache() {
    const data = JSON.stringify(this._mineSkinCache || {}, null, 2);
    this._mineSkinSave = this._mineSkinSave.then(async () => {
      await fsp.mkdir(path.dirname(this.mineSkinFile), { recursive: true });
      await fsp.writeFile(this.mineSkinFile, data);
    }).catch(() => {});
    return this._mineSkinSave;
  }

  /** Lê a textura pública já preparada para um arquivo (sem enviar nada). */
  async getMultiplayerSkin(skinPath, variant = 'classic') {
    const buf = await fsp.readFile(skinPath);
    const hash = crypto.createHash('sha256').update(buf).digest('hex');
    const entry = cleanMineSkinEntry((await this._readMineSkinCache())[`${hash}:${variant === 'slim' ? 'slim' : 'classic'}`]);
    if (!entry) return null;
    return { ...entry, hash, command: mineSkinCommand(entry), cached: true };
  }

  /**
   * Garante que o PNG tenha uma textura pública (MineSkin) para o multiplayer.
   * O cache é por conteúdo + modelo, então reaplicar a mesma skin não envia de novo.
   */
  async ensureMultiplayerSkin(skinPath, variant = 'classic', opts = {}) {
    const buf = await fsp.readFile(skinPath);
    if (buf.length < 100) throw new Error('Arquivo de skin vazio ou inválido.');
    if (buf.length > 5 * 1024 * 1024) throw new Error('Skin muito grande para o MineSkin (máximo 5 MB).');
    if (buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) {
      throw new Error('Arquivo não é um PNG.');
    }

    const hash = crypto.createHash('sha256').update(buf).digest('hex');
    const model = variant === 'slim' ? 'slim' : 'classic';
    const key = `${hash}:${model}`;
    const cache = await this._readMineSkinCache();
    const cached = cleanMineSkinEntry(cache[key]);
    if (cached && !opts.force) {
      return { ...cached, hash, command: mineSkinCommand(cached), cached: true };
    }
    if (this._mineSkinPending.has(key)) return this._mineSkinPending.get(key);

    const label = (() => {
      try { return path.basename(skinPath, path.extname(skinPath)); } catch { return 'Zick Launcher'; }
    })();

    const attempt = (async () => {
      const uploaded = await uploadToMineSkin(buf, model, label);
      const entry = cleanMineSkinEntry({ ...uploaded, hash, variant: model, at: Date.now() });
      if (!entry) throw new Error('O MineSkin não devolveu uma textura válida.');
      cache[key] = entry;
      await this._saveMineSkinCache();
      return { ...entry, hash, command: mineSkinCommand(entry), cached: false };
    })().finally(() => {
      this._mineSkinPending.delete(key);
    });

    this._mineSkinPending.set(key, attempt);
    return attempt;
  }

  /** Baixa a skin de um jogador original (por uuid) para exibir no launcher. */
  async fetchSkinOf(uuid) {
    const url = `https://crafatar.com/skins/${uuid}`;
    const buf = await fetchBuffer(url);
    await fsp.mkdir(this.cacheDir, { recursive: true });
    const dest = path.join(this.cacheDir, `${uuid}.png`);
    await fsp.writeFile(dest, buf);
    return dest;
  }
}

module.exports = { SkinManager };
