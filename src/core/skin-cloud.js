// Zick Launcher - catálogo de skins na nuvem (Supabase + Discord)
//
// Fluxo:
//   1. O usuário conecta o Discord uma única vez (PKCE, sem senha no launcher).
//   2. A sessão é guardada criptografada com o safeStorage do Electron.
//   3. Ao aplicar uma skin, o PNG sobe para o bucket público "skins" e a
//      função publish_skin registra o nome do jogador como dono.
//   4. Os outros launchers leem a tabela pública e aplicam a textura.
const fsp = require('fs/promises');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { shell, safeStorage } = require('electron');
const {
  SUPABASE_URL,
  SUPABASE_KEY,
  STORAGE_BUCKET,
  CALLBACK_PORT,
  CALLBACK_PATH,
  REDIRECT_URL
} = require('./skin-cloud-config');

const SESSION_VERSION = 1;
const LOGIN_TIMEOUT_MS = 10 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 20000;
const CATALOG_LIMIT = 500;

function b64url(buf) {
  return Buffer.from(buf).toString('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function publicUser(user) {
  const meta = (user && user.user_metadata) || {};
  const name = meta.global_name || meta.full_name || meta.name
    || meta.user_name || meta.preferred_username || meta.username || 'Jogador';
  return {
    id: String((user && user.id) || ''),
    name: String(name).slice(0, 48),
    avatar: String(meta.avatar_url || '')
  };
}

function errorText(json, fallback) {
  if (!json || typeof json !== 'object') return fallback;
  const msg = json.message || json.error_description || json.msg || json.error;
  if (typeof msg === 'string' && msg.trim()) return msg.trim();
  if (msg && typeof msg === 'object' && typeof msg.message === 'string') return msg.message;
  return fallback;
}

function friendlyError(message) {
  const text = String(message || '');
  if (/username_taken/i.test(text)) {
    return 'Este nome de jogador já pertence a outra conta. A skin não foi publicada.';
  }
  if (/not_authenticated|invalid.*token|jwt expired|refresh_token/i.test(text)) {
    return 'Sua conexão com o Discord expirou. Conecte novamente.';
  }
  if (/invalid_texture_path|invalid_username|invalid_display_name|invalid_model/i.test(text)) {
    return 'O nome ou a textura não passaram na validação do catálogo.';
  }
  if (/row-level security|permission denied|unauthorized/i.test(text)) {
    return 'O catálogo recusou a publicação. Entre novamente com o Discord.';
  }
  if (/payload too large|too large|maximum/i.test(text)) {
    return 'A textura é muito grande para o catálogo.';
  }
  return text || 'Não foi possível falar com o catálogo de skins.';
}

class SkinCloud {
  constructor(root, log) {
    this.root = root;
    this.log = log || (() => {});
    this.file = path.join(root, 'cache', 'skin-cloud.json');
    this.session = null;
    this._loaded = false;
    this._loginPromise = null;
  }

  // ---------------- sessão ----------------

  _canEncrypt() {
    try {
      return !!(safeStorage && safeStorage.isEncryptionAvailable());
    } catch {
      return false;
    }
  }

  async load() {
    if (this._loaded) return this.session;
    this._loaded = true;
    if (!this._canEncrypt()) return null;
    try {
      const raw = JSON.parse(await fsp.readFile(this.file, 'utf8'));
      if (!raw || raw.v !== SESSION_VERSION || !raw.encrypted || !raw.data) return null;
      const json = safeStorage.decryptString(Buffer.from(String(raw.data), 'base64'));
      const parsed = JSON.parse(json);
      if (parsed && parsed.access_token && parsed.refresh_token) this.session = parsed;
    } catch {
      this.session = null;
    }
    return this.session;
  }

  async _persist(session) {
    this.session = session;
    if (!this._canEncrypt()) {
      this.log('[skins] aviso: armazenamento seguro indisponível; a sessão do Discord não será salva.');
      return;
    }
    try {
      const data = safeStorage.encryptString(JSON.stringify(session)).toString('base64');
      await fsp.mkdir(path.dirname(this.file), { recursive: true });
      await fsp.writeFile(this.file, JSON.stringify({ v: SESSION_VERSION, encrypted: true, data }, null, 2));
    } catch (err) {
      this.log('[skins] aviso: não foi possível salvar a sessão do Discord: ' + ((err && err.message) || err));
    }
  }

  async logout() {
    this.session = null;
    this._loaded = true;
    try { await fsp.rm(this.file, { force: true }); } catch { /* já não existe */ }
  }

  _expired(session) {
    const at = Number(session && session.expires_at) || 0;
    return !at || Date.now() > at - 60 * 1000;
  }

  async _applyToken(json) {
    const now = Date.now();
    const session = {
      access_token: String(json.access_token || ''),
      refresh_token: String(json.refresh_token || ''),
      token_type: String(json.token_type || 'bearer'),
      expires_at: now + (Number(json.expires_in) || 3600) * 1000,
      user: json.user || (this.session && this.session.user) || null
    };
    if (!session.access_token || !session.refresh_token) {
      throw new Error('O Discord não devolveu uma sessão válida.');
    }
    await this._persist(session);
    return session;
  }

  async _refresh(session) {
    const json = await this._request('/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      body: { refresh_token: session.refresh_token },
      timeoutMs: 15000
    });
    return this._applyToken(json);
  }

  /** Sessão válida (renova se estiver perto de expirar) ou null. */
  async ensureSession() {
    await this.load();
    if (!this.session) return null;
    if (!this._expired(this.session)) return this.session;
    try {
      return await this._refresh(this.session);
    } catch (err) {
      if (err && err.status >= 400 && err.status < 500) {
        await this.logout();
        return null;
      }
      throw err;
    }
  }

  async status() {
    try {
      const session = await this.ensureSession();
      if (!session) {
        return { configured: true, loggedIn: false, user: null, expiresAt: 0 };
      }
      return {
        configured: true,
        loggedIn: true,
        user: publicUser(session.user),
        expiresAt: session.expires_at || 0
      };
    } catch (err) {
      return {
        configured: true,
        loggedIn: false,
        user: this.session ? publicUser(this.session.user) : null,
        expiresAt: 0,
        error: friendlyError(err && err.message)
      };
    }
  }

  // ---------------- HTTP ----------------

  async _request(pathname, opts = {}) {
    const url = /^https?:\/\//i.test(pathname) ? pathname : SUPABASE_URL + pathname;
    const method = opts.method || 'GET';
    const headers = {
      apikey: SUPABASE_KEY,
      Accept: 'application/json',
      ...(opts.headers || {})
    };
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    let body = opts.body;
    if (body !== undefined && body !== null && !Buffer.isBuffer(body) && typeof body !== 'string') {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(body);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(1000, Number(opts.timeoutMs) || REQUEST_TIMEOUT_MS));
    let res;
    try {
      res = await fetch(url, { method, headers, body, signal: controller.signal });
    } catch (err) {
      const reason = err && err.name === 'AbortError'
        ? 'O catálogo demorou demais para responder.'
        : 'Não foi possível conectar ao catálogo de skins.';
      const e = new Error(reason);
      e.status = 0;
      throw e;
    } finally {
      clearTimeout(timer);
    }

    const text = await res.text().catch(() => '');
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* resposta em texto */ }
    if (!res.ok) {
      const e = new Error(errorText(json, text || `HTTP ${res.status}`));
      e.status = res.status;
      e.json = json;
      throw e;
    }
    return json;
  }

  // ---------------- login (Discord via Supabase) ----------------

  async login() {
    if (this._loginPromise) return this._loginPromise;
    this._loginPromise = this._loginFlow().finally(() => { this._loginPromise = null; });
    return this._loginPromise;
  }

  async _loginFlow() {
    const existing = await this.ensureSession().catch(() => null);
    if (existing) return { loggedIn: true, user: publicUser(existing.user) };

    const verifier = b64url(crypto.randomBytes(48));
    const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());

    let resolveCode;
    let rejectCode;
    const codePromise = new Promise((resolve, reject) => {
      resolveCode = resolve;
      rejectCode = reject;
    });

    const server = http.createServer((req, res) => {
      let url;
      try { url = new URL(req.url, REDIRECT_URL); } catch { return res.writeHead(400).end(); }
      this.log('[skins] login: requisição local em ' + url.pathname + '.');
      if (url.pathname !== CALLBACK_PATH) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('not found');
      }
      const send = (title, detail) => {
        const html = `<!doctype html><html lang="pt-BR"><meta charset="utf-8">
<title>Zick Launcher</title>
<style>
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0713;color:#f2ecff;
    font-family:Segoe UI,system-ui,sans-serif}
  main{max-width:420px;padding:40px 32px;text-align:center}
  h1{font-size:20px;margin:0 0 10px}
  p{color:#b9a8d9;line-height:1.6;margin:0}
  .dot{width:52px;height:52px;border-radius:16px;margin:0 auto 18px;display:grid;place-items:center;
    background:linear-gradient(135deg,#8b5cf6,#d946ef);font-size:24px}
</style>
<main><div class="dot">✓</div><h1>${title}</h1><p>${detail}</p></main></html>`;
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(html);
      };

      const err = url.searchParams.get('error');
      if (err) {
        const desc = url.searchParams.get('error_description') || err;
        this.log('[skins] login: o provedor devolveu um erro: ' + desc);
        send('Não foi possível conectar', 'Volte ao Zick Launcher e tente novamente.');
        rejectCode(new Error('Login cancelado: ' + desc));
        return;
      }
      // O Supabase usa o próprio "state" interno; a proteção contra
      // interceptação fica por conta do PKCE (code_verifier local).
      const code = url.searchParams.get('code');
      this.log('[skins] login: retorno recebido do Supabase (código ' + (code ? 'presente' : 'ausente') + ').');
      if (!code) {
        send('Código ausente', 'Volte ao Zick Launcher e tente novamente.');
        rejectCode(new Error('O Discord não devolveu o código de login.'));
        return;
      }
      send('Discord conectado', 'Pode fechar esta aba e voltar ao Zick Launcher.');
      resolveCode(code);
    });

    const closeServer = () => new Promise((resolve) => {
      try { server.close(() => resolve()); } catch { resolve(); }
      const t = setTimeout(resolve, 1200);
      if (t.unref) t.unref();
    });

    await new Promise((resolve, reject) => {
      server.once('error', (err) => {
        if (err && err.code === 'EADDRINUSE') {
          reject(new Error(`A porta ${CALLBACK_PORT} está ocupada. Feche o outro programa e tente novamente.`));
        } else {
          reject(new Error('Não foi possível abrir o retorno do login: ' + ((err && err.message) || err)));
        }
      });
      server.listen(CALLBACK_PORT, '127.0.0.1', resolve);
    });

    const authUrl = `${SUPABASE_URL}/auth/v1/authorize?provider=discord`
      + `&redirect_to=${encodeURIComponent(REDIRECT_URL)}`
      + `&code_challenge=${encodeURIComponent(challenge)}`
      + `&code_challenge_method=s256`;

    let timeout = null;
    try {
      this.log('[skins] login: abrindo o Discord no navegador...');
      await shell.openExternal(authUrl);
      const code = await Promise.race([
        codePromise,
        new Promise((_, reject) => {
          timeout = setTimeout(() => reject(new Error('O login demorou demais. Tente novamente.')), LOGIN_TIMEOUT_MS);
        })
      ]);
      const json = await this._request('/auth/v1/token?grant_type=pkce', {
        method: 'POST',
        body: { auth_code: code, code_verifier: verifier },
        timeoutMs: 20000
      });
      const session = await this._applyToken(json);
      if (!session.user) {
        try {
          session.user = await this._request('/auth/v1/user', { token: session.access_token });
          await this._persist(session);
        } catch { /* o login já funciona sem os dados extras */ }
      }
      this.log('[skins] Discord conectado' + (session.user ? ': ' + publicUser(session.user).name : '') + '.');
      return { loggedIn: true, user: publicUser(session.user) };
    } catch (err) {
      throw new Error(friendlyError(err && err.message));
    } finally {
      if (timeout) clearTimeout(timeout);
      await closeServer();
    }
  }

  // ---------------- catálogo ----------------

  /** Lê a tabela pública. Não precisa de login. */
  async fetchCatalog(opts = {}) {
    const qs = new URLSearchParams({
      select: 'username,display_name,texture_path,model,updated_at',
      order: 'updated_at.desc',
      limit: String(CATALOG_LIMIT)
    });
    const rows = await this._request(`/rest/v1/skins?${qs.toString()}`, {
      timeoutMs: Math.max(2000, Number(opts.timeoutMs) || 8000)
    });
    return Array.isArray(rows) ? rows : [];
  }

  // ---------------- publicação ----------------

  /**
   * Sobe o PNG e registra o nome como dono no catálogo.
   * @returns {Promise<{url:string,path:string,hash:string,at:number}>}
   */
  async publish({ username, displayName, model, png }) {
    const name = String(username || '').trim();
    const display = String(displayName || username || '').trim();
    if (!/^[A-Za-z0-9_]{1,16}$/.test(name)) throw new Error('Nome de jogador inválido para publicação.');
    if (!display || display.length > 16) throw new Error('O nome de exibição deve ter até 16 caracteres.');
    const buf = Buffer.isBuffer(png) ? png : Buffer.from(png || []);
    if (buf.length < 100) throw new Error('A textura da skin está vazia.');
    if (buf.length > 10 * 1024 * 1024) throw new Error('A textura da skin é muito grande.');
    if (buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) {
      throw new Error('A textura não é um PNG válido.');
    }

    const session = await this.ensureSession();
    if (!session) throw new Error('Conecte o Discord para publicar sua skin.');
    const uid = session.user && session.user.id;
    if (!uid) throw new Error('A sessão do Discord não tem um usuário. Conecte novamente.');

    const variant = model === 'slim' ? 'slim' : 'classic';
    const hash = crypto.createHash('sha256').update(buf).digest('hex');
    const texturePath = `${uid}/${hash}.png`;

    try {
      await this._request(`/storage/v1/object/${STORAGE_BUCKET}/${encodeURIComponent(uid)}/${hash}.png`, {
        method: 'POST',
        token: session.access_token,
        headers: {
          'Content-Type': 'image/png',
          'x-upsert': 'true',
          'cache-control': 'public, max-age=31536000'
        },
        body: buf,
        timeoutMs: 30000
      });

      await this._request('/rest/v1/rpc/publish_skin', {
        method: 'POST',
        token: session.access_token,
        body: {
          p_username: name,
          p_display_name: display,
          p_texture_path: texturePath,
          p_model: variant
        },
        timeoutMs: 15000
      });
    } catch (err) {
      const e = new Error(friendlyError(err && err.message));
      e.status = err && err.status;
      e.code = err && err.status === 409 ? 'username_taken' : '';
      throw e;
    }

    const url = `${SUPABASE_URL}/storage/v1/object/public/${STORAGE_BUCKET}/${texturePath}`;
    return { url, path: texturePath, hash, variant, at: Date.now() };
  }
}

module.exports = { SkinCloud, publicUser };
