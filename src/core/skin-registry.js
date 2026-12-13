// Zick Launcher - catálogo de skins para servidores offline.
//
// O cliente do jogo pergunta ao authlib-injector quem é cada jogador. O
// authlib-injector repassa essa consulta para o servidor Yggdrasil local do
// launcher. Este catálogo diz qual textura cada UUID offline deve receber,
// então a skin aparece para todos que usam o Zick Launcher, sem plugin.
//
// O catálogo é público e fica nas issues abertas do repositório do site:
//   título: [skin] NomeDoJogador
//   corpo:  <!-- samu-skin { "url": "...", "variant": "classic" } -->
//
// Publicar = abrir uma issue. Remover = fechar a issue. O GitHub é usado como
// backend público para não precisarmos de um servidor próprio.
const fsp = require('fs/promises');
const path = require('path');
const { fetchBuffer } = require('./download');
const { offlineUuid } = require('./accounts');
const { STORAGE_PUBLIC_PREFIX, isCloudTextureUrl } = require('./skin-cloud-config');

const REPO = 'ZickLabs/zick-launcher-site';
const ISSUES_URL = `https://api.github.com/repos/${REPO}/issues?state=open&per_page=100&sort=created&direction=desc`;
const NEW_ISSUE_URL = `https://github.com/${REPO}/issues/new`;
const TITLE_PREFIX = '[skin]';
const CACHE_VERSION = 2;
const CACHE_MAX_AGE = 30 * 60 * 1000;
const USERNAME_RE = /^[A-Za-z0-9_]{1,16}$/;
const TEXTURE_RE = /^https:\/\/textures\.minecraft\.net\/texture\/[0-9a-f]{64}$/;
const CLOUD_PATH_RE = /^[0-9a-f-]{36}\/[A-Za-z0-9._-]+\.png$/;
const HASH_RE = /^[0-9a-f]{64}$/;
const MAX_ISSUE_PAGES = 2;

function rawUuid(uuid) {
  return String(uuid || '').replace(/-/g, '').toLowerCase();
}

function normalizeEntry(username, raw, source = 'github') {
  if (!raw || typeof raw !== 'object') return null;
  const name = String(raw.username || username || '').trim();
  if (!USERNAME_RE.test(name)) return null;
  const url = String(raw.url || '').trim().replace(/^http:\/\//i, 'https://').toLowerCase();
  if (!TEXTURE_RE.test(url) && !isCloudTextureUrl(url)) return null;
  const variant = raw.variant === 'slim' ? 'slim' : 'classic';
  return {
    username: name,
    variant,
    url,
    hash: HASH_RE.test(String(raw.hash || '').toLowerCase()) ? String(raw.hash).toLowerCase() : '',
    // O UUID é sempre o offline (MD5 de "OfflinePlayer:" + nome), o mesmo que
    // o servidor manda para os clientes em online-mode=false.
    uuid: rawUuid(offlineUuid(name)),
    at: Number(raw.at) || 0,
    source: source === 'pending' ? 'pending' : (source === 'supabase' ? 'supabase' : 'github')
  };
}

/** Converte uma linha da tabela public.skins na entrada do catálogo. */
function normalizeCloudRow(row) {
  if (!row || typeof row !== 'object') return null;
  const display = String(row.display_name || '').trim();
  const fallback = String(row.username || '').trim();
  const name = USERNAME_RE.test(display) ? display : (USERNAME_RE.test(fallback) ? fallback : '');
  if (!name) return null;
  const texturePath = String(row.texture_path || '').trim();
  if (!CLOUD_PATH_RE.test(texturePath)) return null;
  return normalizeEntry(name, {
    username: name,
    variant: row.model === 'slim' ? 'slim' : 'classic',
    url: `${STORAGE_PUBLIC_PREFIX}${texturePath}`,
    at: Date.parse(row.updated_at || '') || 0
  }, 'supabase');
}

function extractIssueJson(body) {
  const text = String(body || '');
  const block = text.match(/<!--\s*samu-skin\s*([\s\S]*?)-->/i);
  if (!block) return null;
  try {
    const data = JSON.parse(block[1].trim());
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

function parseIssue(issue) {
  if (!issue || typeof issue !== 'object' || issue.pull_request) return null;
  const title = String(issue.title || '').trim();
  const titleMatch = title.match(/^\[skin\]\s+([A-Za-z0-9_]{1,16})$/i);
  if (!titleMatch) return null;
  const data = extractIssueJson(issue.body);
  if (!data) return null;
  const at = Number(data.at) || Date.parse(issue.created_at || '') || 0;
  // O nome do título é o canônico; o JSON só complementa textura/modelo.
  return normalizeEntry(titleMatch[1], { ...data, username: titleMatch[1], at }, 'github');
}

function normalizeList(data) {
  const out = new Map();
  const entries = data && typeof data === 'object' && data.entries && typeof data.entries === 'object'
    ? data.entries
    : (data && typeof data === 'object' && !Array.isArray(data) ? data : {});
  for (const [key, value] of Object.entries(entries)) {
    if (!value || typeof value !== 'object') continue;
    const source = value.source === 'pending'
      ? 'pending'
      : (value.source === 'supabase' || isCloudTextureUrl(value.url) ? 'supabase' : 'github');
    const entry = normalizeEntry(key, value, source);
    if (entry) out.set(entry.username.toLowerCase(), entry);
  }
  return out;
}

async function fetchJsonTimeout(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1000, timeoutMs));
  try {
    const buf = await fetchBuffer(url, 1, controller.signal);
    return JSON.parse(buf.toString('utf8'));
  } finally {
    clearTimeout(timer);
  }
}

class SkinRegistry {
  constructor(root, log, opts = {}) {
    this.root = root;
    this.log = log || (() => {});
    this.cloud = opts.cloud || null;
    this.file = path.join(root, 'cache', 'multiplayer-skins.json');
    this.entriesMap = new Map();
    this.byUuid = new Map();
    this.updatedAt = 0;
    this.lastError = '';
    this.source = 'none';
    this._loaded = false;
    this._loading = null;
    this._lastAttempt = 0;
  }

  async load() {
    if (this._loaded) return this;
    try {
      const parsed = JSON.parse(await fsp.readFile(this.file, 'utf8'));
      this.entriesMap = normalizeList(parsed);
      this.updatedAt = Number(parsed && parsed.updatedAt) || 0;
    } catch {
      this.entriesMap = new Map();
      this.updatedAt = 0;
    }
    this.source = this.entriesMap.size ? 'cache' : 'none';
    this._rebuildIndex();
    this._loaded = true;
    return this;
  }

  async ensureLoaded() {
    if (!this._loaded) await this.load();
    return this;
  }

  _rebuildIndex() {
    this.byUuid = new Map();
    for (const entry of this.entriesMap.values()) {
      this.byUuid.set(entry.uuid || rawUuid(offlineUuid(entry.username)), entry);
    }
  }

  async _save() {
    const entries = {};
    for (const [key, entry] of this.entriesMap) entries[key] = entry;
    const data = {
      version: CACHE_VERSION,
      updatedAt: this.updatedAt || Date.now(),
      entries
    };
    try {
      await fsp.mkdir(path.dirname(this.file), { recursive: true });
      await fsp.writeFile(this.file, JSON.stringify(data, null, 2));
    } catch (err) {
      this.log('[skins] aviso: não foi possível salvar o catálogo local: ' + ((err && err.message) || err));
    }
  }

  /**
   * Busca o catálogo novo no Supabase e, durante a transição da beta.1, também
   * as issues abertas do repositório do site. Entradas do Supabase têm
   * prioridade sobre uma issue antiga com o mesmo nome.
   */
  async refresh(opts = {}) {
    if (this._loading) return this._loading;
    const timeoutMs = Math.max(2000, Math.min(15000, Number(opts.timeoutMs) || 8000));
    this._lastAttempt = Date.now();
    this._loading = (async () => {
      await this.ensureLoaded();
      let cloudError = null;
      let githubError = null;

      const cloudTask = (async () => {
        if (!this.cloud) return null;
        const rows = await this.cloud.fetchCatalog({ timeoutMs });
        const map = new Map();
        for (const row of rows) {
          const entry = normalizeCloudRow(row);
          if (entry) map.set(entry.username.toLowerCase(), entry);
        }
        return map;
      })().catch((err) => { cloudError = err; return null; });

      const githubTask = (async () => {
        const map = new Map();
        for (let page = 1; page <= MAX_ISSUE_PAGES; page++) {
          const data = await fetchJsonTimeout(`${ISSUES_URL}&page=${page}`, timeoutMs);
          if (!Array.isArray(data)) throw new Error('resposta inesperada do GitHub');
          for (const issue of data) {
            const entry = parseIssue(issue);
            if (entry) map.set(entry.username.toLowerCase(), entry);
          }
          if (data.length < 100) break;
        }
        return map;
      })().catch((err) => { githubError = err; return null; });

      const [cloudMap, githubMap] = await Promise.all([cloudTask, githubTask]);

      if (!cloudMap && !githubMap) {
        this.lastError = 'Não foi possível atualizar o catálogo de skins. Usando a última cópia local.';
        this.source = this.entriesMap.size ? 'cache' : 'none';
        this.log('[skins] aviso: catálogo multiplayer indisponível: '
          + ((cloudError && cloudError.message) || (githubError && githubError.message) || 'sem resposta'));
        return this.status();
      }

      const pending = new Map();
      for (const [key, entry] of this.entriesMap) {
        if (entry.source === 'pending') pending.set(key, entry);
      }
      this.entriesMap = pending;
      if (githubMap) for (const [key, entry] of githubMap) this.entriesMap.set(key, entry);
      // O Supabase é a fonte oficial; sobrescreve a issue antiga do mesmo nome.
      if (cloudMap) for (const [key, entry] of cloudMap) this.entriesMap.set(key, entry);

      this.updatedAt = Date.now();
      this.lastError = '';
      this.source = cloudMap ? 'supabase' : 'github';
      this._rebuildIndex();
      await this._save();
      this.log(`[skins] catálogo multiplayer atualizado (${this.entriesMap.size} skin(s); fonte: ${this.source}).`);
      return this.status();
    })().finally(() => {
      if (this._loading) this._loading = null;
    });
    return this._loading;
  }

  /** Atualiza no máximo uma vez por janela; usa o cache se estiver recente. */
  async refreshIfStale(opts = {}) {
    await this.ensureLoaded();
    const maxAge = Math.max(0, Number(opts.maxAgeMs) || CACHE_MAX_AGE);
    const fresh = this.entriesMap.size > 0 && this.updatedAt && Date.now() - this.updatedAt < maxAge;
    if (fresh) return this.status();
    if (this.lastError && Date.now() - this._lastAttempt < 60 * 1000) return this.status();
    return this.refresh(opts);
  }

  entries() {
    return Array.from(this.entriesMap.values());
  }

  getForUsername(username) {
    return this.entriesMap.get(String(username || '').trim().toLowerCase()) || null;
  }

  getForUuid(uuid) {
    return this.byUuid.get(rawUuid(uuid)) || null;
  }

  /** Monta a entrada pública a partir da textura já publicada na conta. */
  buildEntry(account, source = 'supabase') {
    if (!account || !account.username || !account.skin) return null;
    // O catálogo do Zick (Supabase) tem prioridade sobre a antiga textura do
    // MineSkin usada pela beta.1.
    const cloud = account.skin.cloud;
    if (cloud && cloud.url) {
      return normalizeEntry(account.username, {
        username: account.username,
        variant: cloud.variant,
        url: cloud.url,
        hash: cloud.hash,
        at: cloud.at || Date.now()
      }, 'supabase');
    }
    const mp = account.skin.multiplayer;
    if (!mp) return null;
    return normalizeEntry(account.username, {
      username: account.username,
      variant: mp.variant,
      url: mp.url,
      hash: mp.hash,
      at: mp.at || Date.now()
    }, source === 'supabase' ? 'github' : source);
  }

  /** Guarda a skin localmente enquanto a issue não é confirmada no GitHub. */
  addPending(account) {
    const entry = this.buildEntry(account, 'pending');
    if (!entry) return null;
    this.entriesMap.set(entry.username.toLowerCase(), entry);
    // Força uma nova consulta na próxima tela/inicialização para confirmar se
    // a issue já foi criada e transformar o "pending" em "published".
    this.updatedAt = 0;
    this._rebuildIndex();
    this._save().catch(() => {});
    return entry;
  }

  status(account) {
    const own = account ? this.buildEntry(account) : null;
    const entry = account && account.username ? this.getForUsername(account.username) : null;
    let published = false;
    let pending = false;
    let stale = false;
    if (entry && own) {
      const same = entry.url === own.url && entry.variant === own.variant;
      published = same && entry.source !== 'pending';
      pending = same && entry.source === 'pending';
      stale = !same;
    } else if (entry && !own) {
      stale = true;
    }
    return {
      count: this.entriesMap.size,
      updatedAt: this.updatedAt,
      error: this.lastError,
      source: this.source,
      entry,
      published,
      pending,
      stale
    };
  }

  buildIssueData(account) {
    const entry = this.buildEntry(account, 'github');
    if (!entry) return null;
    return {
      username: entry.username,
      variant: entry.variant,
      url: entry.url,
      hash: entry.hash
    };
  }

  buildIssueBody(account) {
    const data = this.buildIssueData(account);
    if (!data) return '';
    return [
      'Skin publicada pelo Zick Launcher.',
      '',
      '<!-- samu-skin',
      JSON.stringify(data, null, 2),
      '-->',
      '',
      'Ao enviar esta issue, a skin entra no catálogo do Zick Launcher.',
      'Feche a issue para remover a skin do catálogo.'
    ].join('\n');
  }

  buildIssueUrl(account) {
    const body = this.buildIssueBody(account);
    if (!body) return '';
    const title = `${TITLE_PREFIX} ${account.username}`;
    return `${NEW_ISSUE_URL}?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
  }

  buildIssueJson(account) {
    const data = this.buildIssueData(account);
    return data ? JSON.stringify(data, null, 2) : '';
  }
}

module.exports = {
  SkinRegistry,
  REPO,
  NEW_ISSUE_URL,
  TITLE_PREFIX,
  normalizeEntry,
  normalizeCloudRow,
  parseIssue,
  extractIssueJson,
  rawUuid
};
