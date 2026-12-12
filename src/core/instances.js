// Zick Launcher - instâncias criadas pelo jogador.
// Uma instância liga um nome/ícone a uma versão instalada (vanilla ou loader) e
// a uma pasta de jogo própria, para separar saves, mods, configs e resource packs.
// A pasta usa um nome legível (ex.: "1.20.1-forge"), não o UUID interno.
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

const ICONS = ['🧱', '⛏️', '🌿', '🔥', '⚙️', '🧪', '🐉', '🌌', '🍀', '💎'];
const DEFAULT_ICON = ICONS[0];
const NAME_MAX = 40;
const ID_RE = /^[0-9a-f-]{36}$/i;
const LOADERS = new Set(['forge', 'neoforge', 'fabric', 'quilt']);

/** Mantém apenas caracteres seguros para exibir e para compor nomes de pasta. */
function cleanName(name) {
  return String(name == null ? '' : name)
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NAME_MAX);
}

function cleanIcon(icon) {
  const value = String(icon == null ? '' : icon).trim();
  return ICONS.includes(value) ? value : DEFAULT_ICON;
}

/** Configurações opcionais que sobrescrevem as globais ao iniciar esta instância. */
function cleanSettings(input) {
  if (!input || typeof input !== 'object') return {};
  const out = {};
  if (input.memoryMb !== undefined && input.memoryMb !== null && input.memoryMb !== '') {
    const mem = Math.round(Number(input.memoryMb));
    if (Number.isFinite(mem) && mem > 0) out.memoryMb = Math.max(512, Math.min(32768, mem));
  }
  if (input.width !== undefined && input.width !== null && input.width !== '') {
    const w = Math.round(Number(input.width));
    if (Number.isFinite(w) && w > 0) out.width = Math.max(320, Math.min(7680, w));
  }
  if (input.height !== undefined && input.height !== null && input.height !== '') {
    const h = Math.round(Number(input.height));
    if (Number.isFinite(h) && h > 0) out.height = Math.max(240, Math.min(4320, h));
  }
  if (input.extraJvmArgs !== undefined) out.extraJvmArgs = String(input.extraJvmArgs || '').trim().slice(0, 4000);
  if (input.javaPath !== undefined) out.javaPath = String(input.javaPath || '').trim().slice(0, 500);
  if (input.fullscreen !== undefined) out.fullscreen = !!input.fullscreen;
  if (input.server !== undefined) out.server = String(input.server || '').trim().slice(0, 200);
  return out;
}

/** Um nome de pasta deve ser um único segmento, sem caracteres proibidos no Windows. */
function isSafeFolder(value) {
  const folder = String(value == null ? '' : value);
  return !!folder
    && folder !== '.'
    && folder !== '..'
    && folder === path.basename(folder)
    && !/[<>:"/\\|?*\u0000-\u001f]/.test(folder);
}

function folderPart(value) {
  let part = String(value == null ? '' : value)
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-. ]+|[-. ]+$/g, '')
    .slice(0, 80);
  if (!part) part = 'minecraft';
  if (/^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(part)) part += '-instance';
  return part;
}

function inferBaseGame(instance) {
  const base = String(instance && instance.baseGame || '').trim();
  if (base) return base;
  const versionId = String(instance && instance.versionId || '');
  const match = versionId.match(/^(\d+(?:\.\d+){1,3})/);
  return match ? match[1] : (versionId || 'minecraft');
}

function inferLoader(instance) {
  const loader = String(instance && instance.loader || '').toLowerCase();
  if (LOADERS.has(loader)) return loader;
  const versionId = String(instance && instance.versionId || '').toLowerCase();
  if (versionId.includes('neoforge')) return 'neoforge';
  if (versionId.includes('forge')) return 'forge';
  if (versionId.includes('fabric')) return 'fabric';
  if (versionId.includes('quilt')) return 'quilt';
  return 'vanilla';
}

/** Ex.: 1.20.1 + forge => "1.20.1-forge"; 1.20.1 sem loader => "1.20.1-vanilla". */
function folderLabel(instance) {
  return `${folderPart(inferBaseGame(instance))}-${inferLoader(instance)}`;
}

class InstanceStore {
  constructor(root, { log } = {}) {
    this.root = root;
    this.file = path.join(root, 'instances.json');
    this.instancesDir = path.join(root, 'instances');
    this.log = typeof log === 'function' ? log : () => {};
    this.folders = new Map();
    this.ready = this._migrate().catch((err) => {
      this.log(`[instances] falha ao preparar pastas: ${(err && err.message) || err}`);
    });
  }

  async _exists(target) {
    try { await fsp.access(target); return true; } catch { return false; }
  }

  async _readFile() {
    try {
      const data = JSON.parse(await fsp.readFile(this.file, 'utf8'));
      const list = Array.isArray(data) ? data : data && data.instances;
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  /** Migra pastas UUID antigas para nomes legíveis, uma única vez por processo. */
  async _migrate() {
    await fsp.mkdir(this.instancesDir, { recursive: true });
    const all = await this._readFile();
    const valid = all.filter(x => x && ID_RE.test(String(x.id || '')));
    if (!valid.length) return;

    const used = new Set();
    const pending = [];
    for (const inst of valid) {
      const folder = String(inst.folder || '');
      if (folder && folder !== inst.id && isSafeFolder(folder) && !used.has(folder.toLowerCase())) {
        const folderPath = path.join(this.instancesDir, folder);
        const idPath = path.join(this.instancesDir, String(inst.id));
        const folderExists = await this._exists(folderPath);
        const idExists = await this._exists(idPath);
        // Dados ainda na pasta UUID (migração anterior interrompida) => migra de novo.
        if (folderExists || !idExists) {
          used.add(folder.toLowerCase());
          this.folders.set(inst.id, folder);
          continue;
        }
        inst.folder = String(inst.id);
      }
      pending.push(inst);
    }

    pending.sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));
    let changed = false;
    for (const inst of pending) {
      const base = folderLabel(inst);
      let candidate = base;
      let n = 1;
      while (used.has(candidate.toLowerCase()) || await this._exists(path.join(this.instancesDir, candidate))) {
        n += 1;
        candidate = `${base}-${n}`;
      }

      const currentFolder = isSafeFolder(inst.folder) ? String(inst.folder) : '';
      const idPath = path.join(this.instancesDir, String(inst.id));
      const folderPath = currentFolder && currentFolder !== inst.id ? path.join(this.instancesDir, currentFolder) : '';
      const source = folderPath && await this._exists(folderPath) ? folderPath : idPath;
      const target = path.join(this.instancesDir, candidate);
      const sourceExists = await this._exists(source);

      if (sourceExists && source !== target) {
        try {
          await fsp.rename(source, target);
          this.log(`[instances] pasta migrada: ${path.basename(source)} -> ${candidate}`);
        } catch (err) {
          // Pasta em uso (jogo/Explorer aberto): mantém o UUID e tenta de novo no próximo boot.
          inst.folder = currentFolder || String(inst.id);
          used.add(inst.folder.toLowerCase());
          this.folders.set(inst.id, inst.folder);
          changed = true;
          this.log(`[instances] não foi possível renomear a pasta de "${inst.name || inst.id}": ${err.message}`);
          continue;
        }
      } else if (!sourceExists) {
        await fsp.mkdir(target, { recursive: true }).catch(() => {});
      }

      inst.folder = candidate;
      used.add(candidate.toLowerCase());
      this.folders.set(inst.id, candidate);
      changed = true;
    }

    if (changed) {
      // Preserva entradas desconhecidas que outros formatos antigos possam ter no arquivo.
      const byId = new Map(valid.map(x => [x.id, x]));
      const merged = all.map(x => (x && byId.get(x.id)) || x);
      await this._write(merged);
    }
  }

  async _read() {
    await this.ready;
    const list = (await this._readFile()).filter(x => x && ID_RE.test(String(x.id || '')));
    for (const item of list) {
      const folder = String(item.folder || '');
      const safe = isSafeFolder(folder) ? folder : String(item.id);
      item.folder = safe;
      this.folders.set(item.id, safe);
    }
    return list;
  }

  async _write(list) {
    await fsp.mkdir(this.root, { recursive: true });
    const tmp = this.file + '.tmp';
    await fsp.writeFile(tmp, JSON.stringify({ version: 1, instances: list }, null, 2));
    await fsp.rename(tmp, this.file);
  }

  async list() {
    const list = await this._read();
    list.sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
    return list;
  }

  async get(id) {
    const wanted = String(id || '');
    return (await this._read()).find(x => x.id === wanted) || null;
  }

  gameDir(id) {
    const key = String(id || '');
    if (!ID_RE.test(key)) throw new Error('id de instância inválido');
    const folder = this.folders.get(key) || key;
    return path.join(this.instancesDir, folder);
  }

  async _uniqueFolder(base) {
    const used = new Set([...this.folders.values()].map(x => x.toLowerCase()));
    let candidate = base;
    let n = 1;
    while (used.has(candidate.toLowerCase()) || await this._exists(path.join(this.instancesDir, candidate))) {
      n += 1;
      candidate = `${base}-${n}`;
    }
    return candidate;
  }

  async create({ name, versionId, baseGame, loader, loaderVersion, icon }) {
    const list = await this._read();
    const clean = cleanName(name);
    if (!clean) throw new Error('Dê um nome para a instância.');
    if (!/^[\w.+\-]+$/.test(String(versionId || ''))) throw new Error('Versão da instância inválida.');
    if (!/^[\w.+\-]+$/.test(String(baseGame || ''))) throw new Error('Versão do Minecraft inválida.');
    const dup = list.some(x => String(x.name || '').toLowerCase() === clean.toLowerCase());
    if (dup) throw new Error('Já existe uma instância com esse nome.');

    const id = crypto.randomUUID();
    const folder = await this._uniqueFolder(folderLabel({ baseGame, versionId, loader }));
    const instance = {
      id,
      name: clean,
      versionId: String(versionId),
      baseGame: String(baseGame),
      loader: loader ? String(loader) : null,
      loaderVersion: loaderVersion ? String(loaderVersion) : null,
      icon: cleanIcon(icon),
      folder,
      createdAt: Date.now(),
      lastPlayedAt: null,
      playtimeMs: 0,
      settings: {}
    };
    list.push(instance);
    await this._write(list);
    this.folders.set(id, folder);
    await fsp.mkdir(this.gameDir(id), { recursive: true });
    return instance;
  }

  async remove(id) {
    const wanted = String(id || '');
    const list = await this._read();
    const next = list.filter(x => x.id !== wanted);
    if (next.length === list.length) throw new Error('Instância não encontrada.');
    await this._write(next);
    this.folders.delete(wanted);
    return true;
  }

  async touch(id) {
    const list = await this._read();
    const item = list.find(x => x.id === String(id || ''));
    if (!item) return;
    item.lastPlayedAt = Date.now();
    await this._write(list);
  }

  async addPlaytime(id, ms) {
    const value = Math.max(0, Math.round(Number(ms) || 0));
    if (!value) return null;
    const list = await this._read();
    const item = list.find(x => x.id === String(id || ''));
    if (!item) return null;
    item.playtimeMs = Math.max(0, Number(item.playtimeMs) || 0) + value;
    await this._write(list);
    return item.playtimeMs;
  }

  async update(id, patch = {}) {
    const wanted = String(id || '');
    const list = await this._read();
    const item = list.find(x => x.id === wanted);
    if (!item) throw new Error('Instância não encontrada.');
    if (patch.name !== undefined) {
      const clean = cleanName(patch.name);
      if (!clean) throw new Error('Dê um nome para a instância.');
      if (list.some(x => x.id !== wanted && String(x.name || '').toLowerCase() === clean.toLowerCase())) {
        throw new Error('Já existe uma instância com esse nome.');
      }
      item.name = clean;
    }
    if (patch.icon !== undefined) item.icon = cleanIcon(patch.icon);
    if (patch.settings !== undefined) {
      const current = { ...(patch.settings || {}) };
      const next = { ...(item.settings || {}) };
      // null/'' remove a sobrescrita e devolve o valor global; demais campos são validados.
      for (const key of ['memoryMb', 'width', 'height', 'extraJvmArgs', 'javaPath', 'fullscreen', 'server']) {
        if (current[key] === null || current[key] === '') delete next[key];
        delete current[key];
      }
      item.settings = { ...next, ...cleanSettings(current) };
    }
    await this._write(list);
    return item;
  }

  async duplicate(id) {
    const wanted = String(id || '');
    const list = await this._read();
    const source = list.find(x => x.id === wanted);
    if (!source) throw new Error('Instância não encontrada.');
    let name = `Cópia de ${source.name}`.slice(0, NAME_MAX);
    let n = 1;
    while (list.some(x => String(x.name || '').toLowerCase() === name.toLowerCase())) {
      n += 1;
      name = `Cópia ${n} de ${source.name}`.slice(0, NAME_MAX);
    }
    const newId = crypto.randomUUID();
    const folder = await this._uniqueFolder(folderLabel(source));
    const sourceDir = this.gameDir(source.id);
    const targetDir = path.join(this.instancesDir, folder);
    await fsp.cp(sourceDir, targetDir, { recursive: true, force: true, errorOnExist: false });
    const copy = {
      ...source,
      id: newId,
      name,
      folder,
      createdAt: Date.now(),
      lastPlayedAt: null,
      playtimeMs: 0,
      settings: { ...(source.settings || {}) }
    };
    list.push(copy);
    await this._write(list);
    this.folders.set(newId, folder);
    return copy;
  }
}

module.exports = { InstanceStore, ICONS, DEFAULT_ICON, cleanName, cleanIcon };
