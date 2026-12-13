// Zick Launcher - catálogo de mods (Modrinth + CurseForge via api.curse.tools).
// Toda a rede/fs roda assíncrona no processo principal; a interface só recebe
// resultados paginados e eventos de progresso leves.
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { fetchBuffer, downloadFile } = require('./download');
const { readZipJson, extractZip, safeJoin } = require('./zip');

const MODRINTH = 'https://api.modrinth.com/v2';
const CF = 'https://api.curse.tools/v1/cf';
const UA = 'ZickLauncher/2.0.0 (+https://github.com/ZickLabs/zick-launcher)';
const TYPES = ['mod', 'modpack', 'resourcepack', 'shader'];
const CF_CLASS = { mod: 6, modpack: 4471, resourcepack: 12, shader: 6552 };
const CF_LOADER = { forge: 1, fabric: 4, quilt: 5, neoforge: 6 };
const TYPE_LABEL = { mod: 'Mod', modpack: 'Modpack', resourcepack: 'Resource pack', shader: 'Shader' };
const FOLDERS = { mod: 'mods', resourcepack: 'resourcepacks', shader: 'shaderpacks' };
const LOADER_KEYS = { forge: 'forge', neoforge: 'neoforge', 'fabric-loader': 'fabric', 'quilt-loader': 'quilt' };
const MAX_ACTIVE = 2;

function abortError() {
  const e = new Error('Download cancelado.');
  e.aborted = true;
  return e;
}

function isAbort(err) {
  return !!(err && (err.aborted || err.name === 'AbortError'));
}

function stripHtml(value) {
  return String(value == null ? '' : value)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function safeFileName(name, fallbackExt) {
  const base = path.basename(String(name || ''))
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/g, '')
    .trim()
    .slice(0, 180);
  return base || ('download' + (fallbackExt || '.bin'));
}

function releaseLabel(value) {
  const key = String(value || '').toLowerCase();
  if (key === 'beta' || key === '2') return 'beta';
  if (key === 'alpha' || key === '3') return 'alpha';
  return 'release';
}

function loaderFamily(value) {
  const id = String(value || '').toLowerCase();
  if (id.startsWith('neoforge')) return 'neoforge';
  if (id.startsWith('forge')) return 'forge';
  if (id.startsWith('fabric')) return 'fabric';
  if (id.startsWith('quilt')) return 'quilt';
  return '';
}

const MOD_LOADERS = new Set(['forge', 'neoforge', 'fabric', 'quilt']);
const CF_LOADER_LABEL = { forge: 'Forge', neoforge: 'NeoForge', fabric: 'Fabric', quilt: 'Quilt' };

/** Versão e loader efetivos da instância, incluindo instâncias antigas sem baseGame. */
function instanceContext(inst) {
  if (!inst) return { gameVersion: null, loader: '' };
  let gameVersion = String(inst.baseGame || '').trim();
  if (!gameVersion) {
    const match = String(inst.versionId || '').match(/^(\d+(?:\.\d+){1,3})/);
    gameVersion = match ? match[1] : '';
  }
  let loader = String(inst.loader || '').toLowerCase();
  if (!MOD_LOADERS.has(loader)) {
    loader = loaderFamily(inst.versionId) || loaderFamily(String(inst.versionId || '').replace(/^\d+(?:\.\d+){1,3}-/, ''));
  }
  return { gameVersion: gameVersion || null, loader: MOD_LOADERS.has(loader) ? loader : '' };
}

/** A versão fixada pela dependência só serve se for da versão e do loader da instância. */
function modrinthVersionMatches(data, ctx) {
  if (!data) return false;
  const versions = Array.isArray(data.game_versions) ? data.game_versions.map(String) : [];
  if (ctx.gameVersion && versions.length && !versions.includes(String(ctx.gameVersion))) return false;
  const loaders = Array.isArray(data.loaders) ? data.loaders.map(v => String(v).toLowerCase()) : [];
  if (ctx.loader && loaders.length && !loaders.includes(ctx.loader)) return false;
  return true;
}

function cfFileMatches(file, ctx) {
  if (!file) return false;
  const versions = Array.isArray(file.gameVersions) ? file.gameVersions.map(String) : [];
  if (ctx.gameVersion && versions.length && !versions.includes(String(ctx.gameVersion))) return false;
  const wanted = CF_LOADER_LABEL[ctx.loader];
  if (wanted && versions.length) {
    return versions.some(v => v.toLowerCase() === wanted.toLowerCase());
  }
  return true;
}

function versionNumberFromFile(fileName) {
  return String(fileName || '').replace(/\.(jar|zip|mrpack)$/i, '');
}

async function requestJson(url, signal) {
  const buf = await fetchBuffer(url, 3, signal);
  if (!buf || !buf.length) return null;
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    throw new Error('A API de mods devolveu uma resposta inválida.');
  }
}

function modrinthFacets(type, gameVersion, loader) {
  const facets = [[`project_type:${type}`]];
  if (gameVersion) facets.push([`versions:${gameVersion}`]);
  if (loader && (type === 'mod' || type === 'modpack')) facets.push([`categories:${loader}`]);
  return JSON.stringify(facets);
}

function modrinthSort(sort) {
  if (sort === 'downloads') return 'downloads';
  if (sort === 'updated') return 'updated';
  if (sort === 'newest') return 'newest';
  return 'relevance';
}

function cfSort(sort) {
  if (sort === 'downloads') return 6;
  if (sort === 'updated') return 3;
  if (sort === 'newest') return 11;
  return 2;
}

function publicModrinthHit(h, type) {
  const section = type === 'modpack' ? 'modpack' : type === 'resourcepack' ? 'resourcepack' : type === 'shader' ? 'shader' : 'mod';
  return {
    id: h.project_id,
    source: 'modrinth',
    type,
    slug: h.slug || '',
    title: h.title || h.slug || h.project_id,
    author: h.author || '',
    description: stripHtml(h.description),
    iconUrl: h.icon_url || '',
    downloads: Number(h.downloads) || 0,
    follows: Number(h.follows) || 0,
    categories: Array.isArray(h.display_categories) && h.display_categories.length ? h.display_categories : (h.categories || []),
    gameVersions: Array.isArray(h.versions) ? h.versions.slice(0, 8) : [],
    latestVersion: h.latest_version || '',
    updatedAt: h.date_modified || '',
    url: `https://modrinth.com/${section}/${h.slug || h.project_id}`
  };
}

function publicCfHit(h, type) {
  const author = (h.authors && h.authors[0] && h.authors[0].name) || '';
  const icon = (h.logo && (h.logo.thumbnailUrl || h.logo.url)) || '';
  const latest = (h.latestFilesIndexes && h.latestFilesIndexes[0]) || null;
  const section = type === 'modpack' ? 'modpacks' : type === 'resourcepack' ? 'texture-packs' : type === 'shader' ? 'shaders' : 'mc-mods';
  return {
    id: String(h.id),
    source: 'curseforge',
    type,
    slug: h.slug || '',
    title: h.name || h.slug || String(h.id),
    author,
    description: stripHtml(h.summary),
    iconUrl: icon,
    downloads: Number(h.downloadCount) || 0,
    follows: Number(h.favoriteCount) || 0,
    categories: (h.categories || []).map(c => c && c.name).filter(Boolean),
    gameVersions: latest && latest.gameVersion ? [latest.gameVersion] : [],
    latestVersion: latest ? versionNumberFromFile(latest.fileName) : '',
    updatedAt: h.dateModified || '',
    url: (h.links && h.links.websiteUrl) || `https://www.curseforge.com/minecraft/${section}/${h.slug || h.id}`
  };
}

function publicModrinthVersion(v, projectId, type) {
  const file = (v.files || []).find(f => f && f.primary) || (v.files || [])[0];
  if (!file || !file.url) return null;
  return {
    id: v.id,
    source: 'modrinth',
    type,
    projectId: v.project_id || projectId,
    name: v.name || v.version_number || v.id,
    versionNumber: v.version_number || '',
    gameVersions: v.game_versions || [],
    loaders: v.loaders || [],
    releaseType: releaseLabel(v.version_type),
    date: v.date_published || '',
    downloads: Number(v.downloads) || 0,
    fileName: file.filename || '',
    fileSize: Number(file.size) || 0,
    downloadUrl: file.url,
    sha1: (file.hashes && file.hashes.sha1) || '',
    requiredDependencies: (v.dependencies || []).filter(d => d && d.dependency_type === 'required').length,
    deps: (v.dependencies || [])
      .filter(d => d && d.dependency_type === 'required')
      .map(d => ({
        projectId: d.project_id ? String(d.project_id) : '',
        versionId: d.version_id ? String(d.version_id) : '',
        fileName: d.file_name || ''
      }))
  };
}

function publicCfVersion(f, projectId, type) {
  if (!f) return null;
  const hash = (f.hashes || []).find(h => Number(h.algo) === 1);
  return {
    id: String(f.id),
    source: 'curseforge',
    type,
    projectId: String(f.modId || projectId),
    name: f.displayName || f.fileName || String(f.id),
    versionNumber: f.displayName || versionNumberFromFile(f.fileName),
    gameVersions: (f.gameVersions || []).filter(v => v !== 'Client' && v !== 'Server'),
    loaders: [],
    releaseType: releaseLabel(f.releaseType),
    date: f.fileDate || '',
    downloads: Number(f.downloadCount) || 0,
    fileName: f.fileName || '',
    fileSize: Number(f.fileLength) || 0,
    downloadUrl: f.downloadUrl || '',
    sha1: hash ? hash.value : '',
    requiredDependencies: (f.dependencies || []).filter(d => d && Number(d.relationType) === 3).length,
    deps: (f.dependencies || [])
      .filter(d => d && Number(d.relationType) === 3)
      .map(d => ({ projectId: d.modId ? String(d.modId) : '', versionId: d.fileId ? String(d.fileId) : '', fileName: '' }))
  };
}

class ModsService {
  constructor({ root, instances, onProgress, log }) {
    this.root = root;
    this.instances = instances;
    this.onProgress = typeof onProgress === 'function' ? onProgress : () => {};
    this.log = typeof log === 'function' ? log : () => {};
    this.jobs = new Map();
    this.cache = new Map();
    this.queue = [];
    this.active = 0;
    this.searchAbort = null;
    this.tempDir = path.join(root, 'downloads', 'mods');
    this._cleanupTemp().catch(() => {});
  }

  async _cleanupTemp() {
    let names = [];
    try { names = await fsp.readdir(this.tempDir); } catch { return; }
    const cutoff = Date.now() - 6 * 60 * 60 * 1000;
    for (const name of names) {
      const file = path.join(this.tempDir, name);
      try {
        const stat = await fsp.stat(file);
        if (stat.isFile() && stat.mtimeMs < cutoff) await fsp.rm(file, { force: true });
      } catch { /* ignora */ }
    }
  }

  _cacheGet(key) {
    const hit = this.cache.get(key);
    if (!hit) return null;
    if (Date.now() - hit.at > 45000) { this.cache.delete(key); return null; }
    return hit.data;
  }

  _cacheSet(key, data) {
    if (this.cache.size >= 80) {
      const oldest = this.cache.keys().next();
      if (!oldest.done) this.cache.delete(oldest.value);
    }
    this.cache.set(key, { at: Date.now(), data });
  }

  async _filters(instanceId) {
    const inst = instanceId ? await this.instances.get(instanceId) : null;
    const ctx = instanceContext(inst);
    return {
      instance: inst,
      gameVersion: ctx.gameVersion,
      loader: ctx.loader
    };
  }

  async search(input = {}) {
    const source = input.source === 'curseforge' ? 'curseforge' : 'modrinth';
    const type = TYPES.includes(input.type) ? input.type : 'mod';
    const sort = ['relevance', 'downloads', 'updated', 'newest'].includes(input.sort) ? input.sort : 'relevance';
    const page = Math.max(0, Math.min(400, Math.floor(Number(input.page) || 0)));
    const limit = Math.max(1, Math.min(24, Math.floor(Number(input.limit) || 16)));
    const query = String(input.query || '').trim().slice(0, 80);
    const { instance, gameVersion, loader } = await this._filters(input.instanceId);
    const cacheKey = JSON.stringify({ source, type, sort, page, limit, query, gameVersion, loader });
    const cached = this._cacheGet(cacheKey);
    if (cached) return { ...cached, cached: true };

    if (this.searchAbort) {
      try { this.searchAbort.abort(); } catch { /* ignora */ }
    }
    const controller = new AbortController();
    this.searchAbort = controller;
    try {
      const result = source === 'modrinth'
        ? await this._searchModrinth({ type, sort, page, limit, query, gameVersion, loader, signal: controller.signal })
        : await this._searchCurse({ type, sort, page, limit, query, gameVersion, loader, signal: controller.signal });
      result.instance = instance ? { id: instance.id, name: instance.name, gameVersion: instance.baseGame, loader: instance.loader } : null;
      result.source = source;
      result.type = type;
      result.page = page;
      result.limit = limit;
      this._cacheSet(cacheKey, result);
      return result;
    } finally {
      if (this.searchAbort === controller) this.searchAbort = null;
    }
  }

  async _searchModrinth({ type, sort, page, limit, query, gameVersion, loader, signal }) {
    const params = new URLSearchParams();
    params.set('query', query);
    params.set('limit', String(limit));
    params.set('offset', String(page * limit));
    params.set('index', modrinthSort(sort));
    params.set('facets', modrinthFacets(type, gameVersion, loader));
    const data = await requestJson(`${MODRINTH}/search?${params.toString()}`, signal);
    const hits = (data && data.hits) || [];
    return {
      results: hits.map(h => publicModrinthHit(h, type)).filter(x => x.id),
      total: Number(data && data.total_hits) || 0,
      hasMore: page * limit + hits.length < (Number(data && data.total_hits) || 0)
    };
  }

  async _searchCurse({ type, sort, page, limit, query, gameVersion, loader, signal }) {
    const params = new URLSearchParams();
    params.set('gameId', '432');
    params.set('classId', String(CF_CLASS[type]));
    params.set('index', String(page * limit));
    params.set('pageSize', String(limit));
    params.set('sortField', String(cfSort(sort)));
    params.set('sortOrder', 'desc');
    if (query) params.set('searchFilter', query);
    if (gameVersion) params.set('gameVersion', gameVersion);
    if (loader && CF_LOADER[loader] && (type === 'mod' || type === 'modpack')) {
      params.set('modLoaderType', String(CF_LOADER[loader]));
    }
    const data = await requestJson(`${CF}/mods/search?${params.toString()}`, signal);
    const list = (data && data.data) || [];
    const total = Number(data && data.pagination && data.pagination.totalCount) || 0;
    return {
      results: list.map(h => publicCfHit(h, type)).filter(x => x.id),
      total,
      hasMore: page * limit + list.length < total
    };
  }

  async versions(input = {}) {
    const source = input.source === 'curseforge' ? 'curseforge' : 'modrinth';
    const type = TYPES.includes(input.type) ? input.type : 'mod';
    const projectId = String(input.projectId || '').trim();
    if (!projectId) throw new Error('Projeto inválido.');
    const { instance, gameVersion, loader } = await this._filters(input.instanceId);
    if (!instance) throw new Error('Escolha uma instância para listar as versões compatíveis.');
    const cacheKey = JSON.stringify({ v: 1, source, type, projectId, gameVersion, loader });
    const cached = this._cacheGet(cacheKey);
    if (cached) return { ...cached, cached: true };

    let versions = [];
    if (source === 'modrinth') {
      const params = new URLSearchParams();
      if (gameVersion) params.set('game_versions', JSON.stringify([gameVersion]));
      if (loader && (type === 'mod' || type === 'modpack')) params.set('loaders', JSON.stringify([loader]));
      const data = await requestJson(`${MODRINTH}/project/${encodeURIComponent(projectId)}/version?${params.toString()}`);
      const list = Array.isArray(data) ? data : [];
      versions = list
        .map(v => publicModrinthVersion(v, projectId, type))
        .filter(Boolean)
        .sort((a, b) => String(b.date).localeCompare(String(a.date)));
    } else {
      const params = new URLSearchParams();
      params.set('pageSize', '50');
      params.set('index', '0');
      if (gameVersion) params.set('gameVersion', gameVersion);
      if (loader && CF_LOADER[loader] && (type === 'mod' || type === 'modpack')) {
        params.set('modLoaderType', String(CF_LOADER[loader]));
      }
      const data = await requestJson(`${CF}/mods/${encodeURIComponent(projectId)}/files?${params.toString()}`);
      const list = (data && data.data) || [];
      versions = list
        .map(f => publicCfVersion(f, projectId, type))
        .filter(v => v && v.fileName)
        .sort((a, b) => String(b.date).localeCompare(String(a.date)));
    }
    const result = {
      versions: versions.slice(0, 60),
      total: versions.length,
      instance: { id: instance.id, name: instance.name, gameVersion: instance.baseGame, loader: instance.loader }
    };
    this._cacheSet(cacheKey, result);
    return result;
  }

  async _resolveInstall(input) {
    const source = input.source === 'curseforge' ? 'curseforge' : 'modrinth';
    const type = TYPES.includes(input.type) ? input.type : 'mod';
    const projectId = String(input.projectId || '').trim();
    const versionId = String(input.versionId || '').trim();
    const instanceId = String(input.instanceId || '').trim();
    if (!projectId || !versionId) throw new Error('Escolha uma versão para instalar.');
    const instance = await this.instances.get(instanceId);
    if (!instance) throw new Error('Escolha uma instância de destino.');
    if (type === 'mod' || type === 'modpack') {
      if (!instance.loader) throw new Error('Esta instância é vanilla. Crie uma instância com Fabric, Forge, NeoForge ou Quilt para instalar mods.');
    }
    if (type === 'modpack' && instance.loader) {
      // compatibilidade é validada no manifesto baixado (versão exata do pack)
    }

    let meta;
    if (source === 'modrinth') {
      const data = await requestJson(`${MODRINTH}/version/${encodeURIComponent(versionId)}`);
      if (!data || !data.id) throw new Error('Versão não encontrada no Modrinth.');
      if (data.project_id && data.project_id !== projectId) throw new Error('A versão não pertence ao projeto escolhido.');
      const v = publicModrinthVersion(data, projectId, type);
      if (!v || !v.downloadUrl) throw new Error('Esta versão não tem arquivo para baixar.');
      meta = v;
    } else {
      const data = await requestJson(`${CF}/mods/${encodeURIComponent(projectId)}/files/${encodeURIComponent(versionId)}`);
      const f = data && data.data;
      if (!f || !f.id) throw new Error('Arquivo não encontrado no CurseForge.');
      if (String(f.modId) !== projectId) throw new Error('O arquivo não pertence ao projeto escolhido.');
      const v = publicCfVersion(f, projectId, type);
      if (!v || !v.downloadUrl) throw new Error('O CurseForge não liberou o download deste arquivo.');
      meta = v;
    }
    return {
      ...meta,
      source,
      type,
      projectId,
      versionId,
      instance,
      instanceId: instance.id,
      instanceName: instance.name,
      title: String(input.title || '').slice(0, 160) || meta.name,
      fileName: safeFileName(meta.fileName || path.basename(new URL(meta.downloadUrl).pathname), '.jar')
    };
  }

  async _fileAlreadyInstalled(instanceId, fileName) {
    if (!fileName) return false;
    try {
      const stat = await fsp.stat(path.join(this.instances.gameDir(instanceId), 'mods', fileName));
      return stat.isFile();
    } catch {
      return false;
    }
  }

  async _resolveModrinthDependency(dep, ctx) {
    let data = null;
    if (dep.versionId) {
      const pinned = await requestJson(`${MODRINTH}/version/${encodeURIComponent(dep.versionId)}`).catch(() => null);
      if (modrinthVersionMatches(pinned, ctx)) data = pinned;
    }
    if (!data && dep.projectId) {
      const params = new URLSearchParams();
      if (ctx.gameVersion) params.set('game_versions', JSON.stringify([ctx.gameVersion]));
      if (ctx.loader) params.set('loaders', JSON.stringify([ctx.loader]));
      const list = await requestJson(`${MODRINTH}/project/${encodeURIComponent(dep.projectId)}/version?${params.toString()}`).catch(() => []);
      const versions = Array.isArray(list) ? list.slice() : [];
      versions.sort((a, b) => String(b && b.date_published).localeCompare(String(a && a.date_published)));
      data = versions.find(v => modrinthVersionMatches(v, ctx)) || null;
    }
    if (!data || !data.id) return null;
    const meta = publicModrinthVersion(data, dep.projectId || data.project_id, 'mod');
    if (!meta || !meta.downloadUrl) return null;
    return {
      ...meta,
      projectId: String(meta.projectId || dep.projectId || ''),
      // O nome do arquivo resolve a versão de verdade; o nome declarado pode ser de outra build.
      fileName: safeFileName(meta.fileName, '.jar')
    };
  }

  async _resolveCurseDependency(dep, ctx) {
    let file = null;
    if (dep.versionId) {
      const data = await requestJson(`${CF}/mods/${encodeURIComponent(dep.projectId)}/files/${encodeURIComponent(dep.versionId)}`).catch(() => null);
      const pinned = data && data.data;
      if (cfFileMatches(pinned, ctx)) file = pinned;
    }
    if (!file && dep.projectId) {
      const params = new URLSearchParams();
      params.set('pageSize', '50');
      params.set('index', '0');
      if (ctx.gameVersion) params.set('gameVersion', ctx.gameVersion);
      if (ctx.loader && CF_LOADER[ctx.loader]) params.set('modLoaderType', String(CF_LOADER[ctx.loader]));
      const data = await requestJson(`${CF}/mods/${encodeURIComponent(dep.projectId)}/files?${params.toString()}`).catch(() => null);
      const files = ((data && data.data) || []).slice();
      files.sort((a, b) => String(b && b.fileDate).localeCompare(String(a && a.fileDate)));
      file = files.find(f => cfFileMatches(f, ctx)) || null;
    }
    if (!file || !file.downloadUrl) return null;
    const meta = publicCfVersion(file, dep.projectId, 'mod');
    if (!meta) return null;
    return {
      ...meta,
      projectId: String(dep.projectId || meta.projectId || ''),
      fileName: safeFileName(meta.fileName, '.jar')
    };
  }

  /**
   * Resolve as dependências obrigatórias (inclusive dependências de dependências)
   * para a versão exata do Minecraft e o loader da instância.
   */
  async _collectDependencies(spec) {
    if (spec.type !== 'mod' || !Array.isArray(spec.deps) || spec.deps.length === 0) return [];
    const instance = spec.instance;
    const ctx = instanceContext(instance);
    const seenProjects = new Set([String(spec.projectId)]);
    const seenFiles = new Set([String(spec.fileName || '').toLowerCase()]);
    const out = [];
    const queue = spec.deps.map((d) => ({ ...d, depth: 0 }));

    while (queue.length && out.length < 24) {
      const dep = queue.shift();
      const projectId = String(dep.projectId || '').trim();
      if (!projectId || seenProjects.has(projectId)) continue;
      seenProjects.add(projectId);

      let file = null;
      try {
        file = spec.source === 'modrinth'
          ? await this._resolveModrinthDependency(dep, ctx)
          : await this._resolveCurseDependency(dep, ctx);
      } catch (err) {
        this.log(`[mods] dependência ${projectId} não resolvida: ${(err && err.message) || err}`);
        continue;
      }
      if (!file || !file.downloadUrl) {
        this.log(`[mods] dependência ${projectId} sem arquivo compatível.`);
        continue;
      }

      const fileName = safeFileName(file.fileName || dep.fileName, '.jar');
      if (seenFiles.has(fileName.toLowerCase())) continue;
      if (await this._fileAlreadyInstalled(spec.instanceId, fileName)) {
        this.log(`[mods] dependência já instalada: ${fileName}`);
        continue;
      }
      seenFiles.add(fileName.toLowerCase());
      out.push({ ...file, fileName });

      if (Number(dep.depth) < 3) {
        for (const child of (file.deps || [])) queue.push({ ...child, depth: Number(dep.depth) + 1 });
      }
    }
    return out;
  }

  async install(input = {}) {
    const spec = await this._resolveInstall(input);
    let dependencies = [];
    if (spec.type === 'mod') {
      try {
        dependencies = await this._collectDependencies(spec);
      } catch (err) {
        this.log(`[mods] falha ao resolver dependências de "${spec.title}": ${(err && err.message) || err}`);
      }
    }
    spec.dependencies = dependencies;
    const totalSize = (Number(spec.fileSize) || 0) + dependencies.reduce((sum, d) => sum + (Number(d.fileSize) || 0), 0);
    const job = {
      id: crypto.randomUUID(),
      kind: 'install',
      source: spec.source,
      type: spec.type,
      title: spec.title,
      projectId: spec.projectId,
      versionId: spec.versionId,
      versionName: spec.versionNumber || spec.name,
      instanceId: spec.instanceId,
      instanceName: spec.instanceName,
      status: 'queued',
      pct: 0,
      detail: dependencies.length ? `Na fila · +${dependencies.length} dependência(s)` : 'Na fila...',
      error: null,
      filesDone: 0,
      filesTotal: 1 + dependencies.length,
      downloaded: 0,
      total: totalSize,
      dependencies: dependencies.length,
      depsInstalled: 0,
      depsFailed: 0,
      createdAt: Date.now(),
      finishedAt: null,
      _spec: spec,
      _controller: new AbortController(),
      _lastEmit: 0
    };
    this.jobs.set(job.id, job);
    this.queue.push(job);
    this._trimJobs();
    this._emit(job, true);
    this._pump();
    return this.publicJob(job);
  }

  _pump() {
    while (this.active < MAX_ACTIVE && this.queue.length) {
      const job = this.queue.shift();
      if (job._controller.signal.aborted) {
        job.status = 'canceled';
        job.detail = 'Cancelado';
        job.finishedAt = Date.now();
        this._emit(job, true);
        continue;
      }
      this.active++;
      this._runJob(job).finally(() => {
        this.active--;
        this._pump();
      });
    }
  }

  async _runJob(job) {
    job.status = 'running';
    job.startedAt = Date.now();
    job.detail = job.type === 'modpack' ? 'Preparando modpack...' : 'Baixando...';
    this._emit(job, true);
    const spec = job._spec;
    try {
      if (spec.type === 'modpack') {
        await this._installModpack(job, spec);
      } else {
        const folder = FOLDERS[spec.type] || 'mods';
        const gameDir = this.instances.gameDir(spec.instanceId);
        const dependencies = Array.isArray(spec.dependencies) ? spec.dependencies : [];
        const files = [
          { fileName: spec.fileName, downloadUrl: spec.downloadUrl, sha1: spec.sha1, fileSize: spec.fileSize, dep: false },
          ...dependencies.map(d => ({ fileName: d.fileName, downloadUrl: d.downloadUrl, sha1: d.sha1, fileSize: d.fileSize, dep: true }))
        ];
        const offsets = [];
        let bytes = 0;
        for (const f of files) { offsets.push(bytes); bytes += Number(f.fileSize) || 0; }
        job.total = bytes || job.total;
        job.filesTotal = files.length;
        let completed = 0;

        for (let i = 0; i < files.length; i++) {
          const item = files[i];
          const label = files.length > 1 ? `[${i + 1}/${files.length}] ` : '';
          const kind = item.dep ? 'Dependência: ' : '';
          const dest = path.join(gameDir, folder, item.fileName);
          job.detail = `${label}${kind}${item.fileName}`;
          try {
            await downloadFile(item.downloadUrl, dest, item.sha1, (got, total) => {
              const frac = total
                ? Math.min(1, got / total)
                : (item.fileSize ? Math.min(1, got / item.fileSize) : 0);
              job.pct = Math.min(99, Math.round(((completed + frac) / files.length) * 100));
              job.downloaded = offsets[i] + got;
              job.detail = `${label}${kind}${item.fileName} · ${Math.round(job.pct)}%`;
              this._emit(job);
            }, 3, { signal: job._controller.signal });
            completed++;
            job.filesDone = completed;
            if (item.dep) job.depsInstalled = (Number(job.depsInstalled) || 0) + 1;
          } catch (err) {
            if (isAbort(err) || job._controller.signal.aborted) throw err;
            if (!item.dep) throw err;
            // Uma dependência com problema não impede o mod principal de ser instalado.
            completed++;
            job.filesDone = completed;
            job.depsFailed = (Number(job.depsFailed) || 0) + 1;
            this.log(`[mods] dependência "${item.fileName}" falhou: ${(err && err.message) || err}`);
          }
        }
        job.pct = 100;
        const bits = [`Instalado em ${folder}`];
        if (job.depsInstalled) bits.push(`+${job.depsInstalled} dependência${job.depsInstalled > 1 ? 's' : ''}`);
        if (job.depsFailed) bits.push(`${job.depsFailed} dependência${job.depsFailed > 1 ? 's' : ''} com falha`);
        job.detail = bits.join(' · ');
      }
      job.status = 'done';
      job.pct = 100;
      job.finishedAt = Date.now();
    } catch (err) {
      if (isAbort(err) || job._controller.signal.aborted) {
        job.status = 'canceled';
        job.detail = 'Cancelado';
        job.error = null;
      } else {
        job.status = 'error';
        job.detail = 'Falhou';
        job.error = String((err && err.message) || err);
        this.log(`[mods] falha em "${spec.title}": ${job.error}`);
      }
      job.finishedAt = Date.now();
    } finally {
      job._spec = null;
      this._emit(job, true);
      this._trimJobs();
    }
  }

  async _installModpack(job, spec) {
    await fsp.mkdir(this.tempDir, { recursive: true });
    const archive = path.join(this.tempDir, `${job.id}-${spec.fileName}`);
    try {
      job.detail = 'Baixando modpack...';
      await downloadFile(spec.downloadUrl, archive, spec.sha1, (got, total) => {
        job.downloaded = got;
        job.total = total || spec.fileSize || 0;
        job.pct = total ? Math.min(25, Math.round((got / total) * 25)) : 8;
        job.detail = `Baixando modpack · ${total ? Math.round((got / total) * 100) : 0}%`;
        this._emit(job);
      }, 3, { signal: job._controller.signal });
      job.downloaded = 0;
      job.total = 0;
      if (spec.source === 'modrinth') await this._installMrpack(job, spec, archive);
      else await this._installCfpack(job, spec, archive);
    } finally {
      await fsp.rm(archive, { force: true }).catch(() => {});
    }
  }

  async _installMrpack(job, spec, archive) {
    const signal = job._controller.signal;
    const index = await readZipJson(archive, 'modrinth.index.json', { signal });
    if (!index || !Array.isArray(index.files)) throw new Error('Modpack inválido: modrinth.index.json ausente.');
    const deps = index.dependencies || {};
    this._checkModpackTarget(spec, deps.minecraft, deps);

    const gameDir = this.instances.gameDir(spec.instanceId);
    const files = index.files.filter(f => f && typeof f.path === 'string' && (!f.env || f.env.client !== 'unsupported'));
    job.filesTotal = files.length;
    job.filesDone = 0;
    job.detail = `Baixando ${files.length} arquivos do modpack...`;
    this._emit(job, true);

    const tasks = [];
    for (const f of files) {
      const dest = safeJoin(gameDir, f.path);
      if (!dest) continue;
      const url = Array.isArray(f.downloads) ? f.downloads[0] : f.downloads;
      if (!url) continue;
      tasks.push({ url, dest, sha1: (f.hashes && f.hashes.sha1) || '', size: Number(f.fileSize) || 0, name: f.path });
    }
    await this._downloadTasks(job, tasks, { basePct: 25, spanPct: 68 });

    job.detail = 'Aplicando overrides...';
    job.pct = 94;
    this._emit(job, true);
    await extractZip(archive, gameDir, {
      include: (e) => e.name.startsWith('overrides/'),
      mapName: (e) => e.name.slice('overrides/'.length),
      signal
    });
    await extractZip(archive, gameDir, {
      include: (e) => e.name.startsWith('client-overrides/'),
      mapName: (e) => e.name.slice('client-overrides/'.length),
      signal
    });
    job.detail = 'Modpack instalado';
    job.pct = 100;
  }

  async _installCfpack(job, spec, archive) {
    const signal = job._controller.signal;
    const manifest = await readZipJson(archive, 'manifest.json', { signal });
    if (!manifest || !manifest.minecraft) throw new Error('Modpack inválido: manifest.json ausente.');
    const mc = manifest.minecraft.version;
    const loaderEntry = (manifest.minecraft.modLoaders || [])[0] || {};
    const expectedLoader = loaderFamily(loaderEntry.id);
    const deps = {};
    if (expectedLoader) {
      const key = expectedLoader === 'fabric' ? 'fabric-loader' : expectedLoader === 'quilt' ? 'quilt-loader' : expectedLoader;
      deps[key] = loaderEntry.id;
    }
    this._checkModpackTarget(spec, mc, deps);

    const list = Array.isArray(manifest.files) ? manifest.files : [];
    job.filesTotal = list.length;
    job.filesDone = 0;
    job.detail = `Resolvendo ${list.length} arquivos do modpack...`;
    job.pct = 26;
    this._emit(job, true);

    const resolved = [];
    let cursor = 0;
    const workers = Array.from({ length: Math.min(3, list.length) }, async () => {
      while (cursor < list.length) {
        if (signal.aborted) throw abortError();
        const entry = list[cursor++];
        if (!entry || !entry.projectID || !entry.fileID) continue;
        const data = await requestJson(`${CF}/mods/${entry.projectID}/files/${entry.fileID}`, signal);
        const f = data && data.data;
        if (!f || !f.downloadUrl) {
          throw new Error(`O CurseForge não liberou o arquivo ${entry.fileID} do mod ${entry.projectID}.`);
        }
        const dest = path.join(this.instances.gameDir(spec.instanceId), 'mods', safeFileName(f.fileName, '.jar'));
        const hash = (f.hashes || []).find(h => Number(h.algo) === 1);
        resolved.push({ url: f.downloadUrl, dest, sha1: hash ? hash.value : '', size: Number(f.fileLength) || 0, name: f.fileName });
        job.filesDone = resolved.length;
        job.detail = `Resolvendo arquivos · ${resolved.length}/${list.length}`;
        this._emit(job);
      }
    });
    await Promise.all(workers);

    job.filesDone = 0;
    job.filesTotal = resolved.length;
    job.detail = `Baixando ${resolved.length} arquivos do modpack...`;
    job.pct = 30;
    this._emit(job, true);
    await this._downloadTasks(job, resolved, { basePct: 30, spanPct: 64 });

    job.detail = 'Aplicando overrides...';
    job.pct = 95;
    this._emit(job, true);
    await extractZip(archive, this.instances.gameDir(spec.instanceId), {
      include: (e) => e.name.startsWith('overrides/'),
      mapName: (e) => e.name.slice('overrides/'.length),
      signal
    });
    job.detail = 'Modpack instalado';
    job.pct = 100;
  }

  _checkModpackTarget(spec, mcVersion, deps) {
    if (mcVersion && String(mcVersion) !== String(spec.instance.baseGame)) {
      throw new Error(`Este modpack é para Minecraft ${mcVersion}, mas a instância "${spec.instance.name}" usa ${spec.instance.baseGame}.`);
    }
    const loaderMap = { 'fabric-loader': 'fabric', 'quilt-loader': 'quilt', forge: 'forge', neoforge: 'neoforge' };
    for (const key of Object.keys(loaderMap)) {
      if (!deps[key]) continue;
      const wanted = loaderMap[key];
      if (spec.instance.loader !== wanted) {
        throw new Error(`Este modpack exige ${wanted}, mas a instância "${spec.instance.name}" usa ${spec.instance.loader || 'vanilla'}.`);
      }
    }
  }

  async _downloadTasks(job, tasks, { basePct = 0, spanPct = 100, concurrency = 3 } = {}) {
    if (!tasks.length) return;
    const signal = job._controller.signal;
    const totalBytes = tasks.reduce((sum, t) => sum + (Number(t.size) || 0), 0);
    const received = new Array(tasks.length).fill(0);
    let cursor = 0;
    let done = 0;
    const failures = [];
    const refresh = () => {
      const bytes = received.reduce((a, b) => a + b, 0);
      const ratio = totalBytes ? Math.min(1, bytes / totalBytes) : done / tasks.length;
      job.filesDone = done;
      job.filesTotal = tasks.length;
      job.downloaded = bytes;
      job.total = totalBytes;
      job.pct = Math.max(0, Math.min(99, Math.round(basePct + spanPct * ratio)));
      job.detail = `${done}/${tasks.length} arquivos · ${Math.round(ratio * 100)}%`;
      this._emit(job);
    };
    const worker = async () => {
      while (cursor < tasks.length) {
        if (signal.aborted) throw abortError();
        const index = cursor++;
        const task = tasks[index];
        try {
          await downloadFile(task.url, task.dest, task.sha1, (got) => {
            received[index] = got;
            refresh();
          }, 3, { signal });
          received[index] = Number(task.size) || received[index] || 0;
          done++;
          refresh();
        } catch (err) {
          if (isAbort(err) || signal.aborted) throw abortError();
          failures.push(`${task.name || path.basename(task.dest)}: ${err.message}`);
          done++;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, worker));
    if (signal.aborted) throw abortError();
    if (failures.length) {
      throw new Error(`${failures.length} arquivo(s) do modpack falharam: ${failures.slice(0, 3).join(' | ')}`);
    }
    job.pct = Math.min(99, basePct + spanPct);
    this._emit(job, true);
  }

  publicJob(job) {
    return {
      id: job.id,
      kind: job.kind,
      source: job.source,
      type: job.type,
      title: job.title,
      projectId: job.projectId,
      versionId: job.versionId,
      versionName: job.versionName,
      instanceId: job.instanceId,
      instanceName: job.instanceName,
      status: job.status,
      pct: Math.round(job.pct || 0),
      detail: job.detail || '',
      error: job.error || null,
      filesDone: job.filesDone || 0,
      filesTotal: job.filesTotal || 0,
      downloaded: job.downloaded || 0,
      total: job.total || 0,
      createdAt: job.createdAt,
      finishedAt: job.finishedAt || null
    };
  }

  _emit(job, force) {
    const now = Date.now();
    if (!force && now - (job._lastEmit || 0) < 250) return;
    job._lastEmit = now;
    try { this.onProgress(this.publicJob(job)); } catch { /* a interface não pode quebrar o job */ }
  }

  _trimJobs() {
    const finished = [...this.jobs.values()]
      .filter(j => j.status !== 'queued' && j.status !== 'running')
      .sort((a, b) => (a.finishedAt || a.createdAt) - (b.finishedAt || b.createdAt));
    while (this.jobs.size > 40 && finished.length) {
      this.jobs.delete(finished.shift().id);
    }
  }

  listJobs() {
    return [...this.jobs.values()]
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 12)
      .map(j => this.publicJob(j));
  }

  hasActive() {
    return this.active > 0 || this.queue.length > 0;
  }

  cancel(jobId) {
    const job = this.jobs.get(String(jobId || ''));
    if (!job) throw new Error('Download não encontrado.');
    if (job.status === 'done' || job.status === 'error' || job.status === 'canceled') return this.publicJob(job);
    job._controller.abort();
    job.detail = 'Cancelando...';
    if (job.status === 'queued') {
      job.status = 'canceled';
      job.finishedAt = Date.now();
      job.detail = 'Cancelado';
    }
    this._emit(job, true);
    return this.publicJob(job);
  }

  async installed(instanceId) {
    const instance = await this.instances.get(instanceId);
    if (!instance) throw new Error('Escolha uma instância.');
    const gameDir = this.instances.gameDir(instance.id);
    const result = { mods: [], resourcepacks: [], shaderpacks: [], total: 0, disabledTotal: 0 };
    const kinds = [
      ['mods', 'mods', /\.(jar|zip)(\.disabled)?$/i],
      ['resourcepacks', 'resourcepacks', /\.zip(\.disabled)?$/i],
      ['shaderpacks', 'shaderpacks', /\.zip(\.disabled)?$/i]
    ];
    for (const [key, folder, ext] of kinds) {
      let entries = [];
      try { entries = await fsp.readdir(path.join(gameDir, folder), { withFileTypes: true }); } catch { continue; }
      for (const ent of entries) {
        if (!ent.isFile() || !ext.test(ent.name)) continue;
        let stat = null;
        try { stat = await fsp.stat(path.join(gameDir, folder, ent.name)); } catch { continue; }
        const enabled = !/\.disabled$/i.test(ent.name);
        const displayName = enabled ? ent.name : ent.name.replace(/\.disabled$/i, '');
        result[key].push({ name: displayName, file: ent.name, enabled, size: stat.size, mtime: stat.mtimeMs });
        if (!enabled) result.disabledTotal += 1;
      }
      result[key].sort((a, b) => a.name.localeCompare(b.name));
      result.total += result[key].length;
    }
    result.instance = { id: instance.id, name: instance.name, gameVersion: instance.baseGame, loader: instance.loader };
    return result;
  }

  async setEnabled(input = {}) {
    const instance = await this.instances.get(input.instanceId);
    if (!instance) throw new Error('Instância não encontrada.');
    const folder = FOLDERS[input.kind];
    if (!folder) throw new Error('Tipo de conteúdo inválido.');
    const name = String(input.name || '').replace(/\.disabled$/i, '');
    if (!name || name !== path.basename(name) || /[<>:"/\\|?*\u0000-\u001f]/.test(name)) {
      throw new Error('Nome de arquivo inválido.');
    }
    const ext = input.kind === 'mod' ? /\.(jar|zip)$/i : /\.zip$/i;
    if (!ext.test(name)) throw new Error('Extensão inválida.');
    const dir = path.join(this.instances.gameDir(instance.id), folder);
    const enabledPath = path.join(dir, name);
    const disabledPath = enabledPath + '.disabled';
    const wantEnabled = input.enabled !== false;
    const from = wantEnabled ? disabledPath : enabledPath;
    const to = wantEnabled ? enabledPath : disabledPath;
    try { await fsp.access(from); } catch { return { changed: false, enabled: wantEnabled }; }
    await fsp.rename(from, to);
    return { changed: true, enabled: wantEnabled };
  }

  async remove(input = {}) {
    const instance = await this.instances.get(input.instanceId);
    if (!instance) throw new Error('Instância não encontrada.');
    const folder = FOLDERS[input.kind];
    if (!folder) throw new Error('Tipo de conteúdo inválido.');
    const name = String(input.name || '').replace(/\.disabled$/i, '');
    if (!name || name !== path.basename(name) || /[<>:"/\\|?*\u0000-\u001f]/.test(name)) {
      throw new Error('Nome de arquivo inválido.');
    }
    const ext = input.kind === 'mod' ? /\.(jar|zip)$/i : /\.zip$/i;
    if (!ext.test(name)) throw new Error('Extensão inválida.');
    const dir = path.join(this.instances.gameDir(instance.id), folder);
    await fsp.rm(path.join(dir, name), { force: true });
    await fsp.rm(path.join(dir, name + '.disabled'), { force: true });
    return true;
  }
}

module.exports = { ModsService, TYPES, CF_CLASS, CF_LOADER, FOLDERS };
