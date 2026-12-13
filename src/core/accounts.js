// Zick Launcher - contas offline (nome + UUID determinístico)
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

function offlineUuid(name) {
  // UUID determinístico estilo "offline mode" (md5 de "OfflinePlayer:"+name, versão 3)
  const hash = crypto.createHash('md5').update('OfflinePlayer:' + name).digest();
  hash[6] = (hash[6] & 0x0f) | 0x30; // versão 3
  hash[8] = (hash[8] & 0x3f) | 0x80; // variante
  const hex = hash.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function emptyData() {
  return { accounts: [], activeId: null };
}

/** Aceita arquivos antigos/corrompidos sem derrubar a interface. */
function normalizeData(d) {
  if (!d || typeof d !== 'object' || !Array.isArray(d.accounts)) return emptyData();
  const accounts = [];
  for (const a of d.accounts) {
    if (!a || typeof a !== 'object') continue;
    const id = typeof a.id === 'string' ? a.id : '';
    const username = typeof a.username === 'string' ? a.username.trim() : '';
    if (!id || !username) continue;
    accounts.push({
      ...a,
      id,
      username,
      uuid: typeof a.uuid === 'string' && a.uuid ? a.uuid : offlineUuid(username),
      type: typeof a.type === 'string' && a.type ? a.type : 'offline',
      skin: normAccountSkin(a.skin) || undefined
    });
  }
  let activeId = typeof d.activeId === 'string' ? d.activeId : null;
  if (!accounts.some(a => a.id === activeId)) activeId = accounts[0] ? accounts[0].id : null;
  return { ...d, accounts, activeId };
}

function normSkinName(s) {
  return String(s || '').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '_');
}

/** Textura publicada no catálogo do Zick (Supabase). */
function normCloud(c) {
  if (!c || typeof c !== 'object') return null;
  const url = typeof c.url === 'string' ? c.url.trim() : '';
  if (!/^https:\/\//i.test(url)) return null;
  const hash = typeof c.hash === 'string' ? c.hash.trim().toLowerCase() : '';
  return {
    url,
    hash: /^[0-9a-f]{64}$/.test(hash) ? hash : '',
    variant: c.variant === 'slim' ? 'slim' : 'classic',
    at: Number(c.at) || Date.now()
  };
}

/** Textura pública preparada no MineSkin (URL + propriedade assinada). */
function normMultiplayer(m) {
  if (!m || typeof m !== 'object') return null;
  const url = typeof m.url === 'string' ? m.url.trim() : '';
  const value = typeof m.value === 'string' ? m.value.trim() : '';
  const signature = typeof m.signature === 'string' ? m.signature.trim() : '';
  if (!/^https?:\/\//i.test(url) || !value || !signature) return null;
  return {
    url,
    value,
    signature,
    hash: typeof m.hash === 'string' ? m.hash : '',
    variant: m.variant === 'slim' ? 'slim' : 'classic',
    uuid: typeof m.uuid === 'string' ? m.uuid : '',
    at: Number(m.at) || Date.now()
  };
}

function normAccountSkin(skin) {
  if (!skin || typeof skin !== 'object' || !skin.name) return null;
  const out = {
    name: String(skin.name).replace(/[^\w\-]/g, '_'),
    variant: skin.variant === 'slim' ? 'slim' : 'classic'
  };
  const mp = normMultiplayer(skin.multiplayer);
  if (mp) out.multiplayer = mp;
  const cloud = normCloud(skin.cloud);
  if (cloud) out.cloud = cloud;
  return out;
}

class AccountStore {
  constructor(root) {
    this.file = path.join(root, 'accounts.json');
  }

  async load() {
    try {
      return normalizeData(JSON.parse(await fsp.readFile(this.file, 'utf8')));
    } catch {
      return emptyData();
    }
  }

  async save(data) {
    await fsp.mkdir(path.dirname(this.file), { recursive: true });
    await fsp.writeFile(this.file, JSON.stringify(normalizeData(data), null, 2));
  }

  async list() {
    const d = await this.load();
    return {
      accounts: d.accounts.map(a => ({
        id: a.id,
        username: a.username,
        uuid: a.uuid,
        type: a.type,
        skin: a.skin && a.skin.name ? {
          name: a.skin.name,
          variant: a.skin.variant === 'slim' ? 'slim' : 'classic',
          multiplayer: a.skin.multiplayer ? {
            url: a.skin.multiplayer.url,
            variant: a.skin.multiplayer.variant === 'slim' ? 'slim' : 'classic',
            uuid: a.skin.multiplayer.uuid || '',
            at: a.skin.multiplayer.at || 0
          } : null,
          cloud: a.skin.cloud ? {
            url: a.skin.cloud.url,
            hash: a.skin.cloud.hash || '',
            variant: a.skin.cloud.variant === 'slim' ? 'slim' : 'classic',
            at: a.skin.cloud.at || 0
          } : null
        } : null
      })),
      activeId: d.activeId
    };
  }

  async addOffline(name) {
    const clean = String(name || '').trim().replace(/[^A-Za-z0-9_]/g, '');
    if (clean.length < 3 || clean.length > 16) throw new Error('Nome deve ter 3-16 caracteres (letras, números e _)');
    const d = await this.load();
    const exists = d.accounts.find(a => a.username.toLowerCase() === clean.toLowerCase());
    if (exists) {
      d.activeId = exists.id;
      await this.save(d);
      return { id: exists.id, username: exists.username, uuid: exists.uuid };
    }
    const account = {
      id: crypto.randomUUID(),
      username: clean,
      uuid: offlineUuid(clean),
      type: 'offline',
      accessToken: '0',
      createdAt: new Date().toISOString()
    };
    d.accounts.push(account);
    d.activeId = account.id;
    await this.save(d);
    return { id: account.id, username: account.username, uuid: account.uuid };
  }

  async remove(id) {
    const d = await this.load();
    d.accounts = d.accounts.filter(a => a.id !== id);
    if (d.activeId === id) d.activeId = d.accounts[0] ? d.accounts[0].id : null;
    await this.save(d);
    return true;
  }

  async setActive(id) {
    const d = await this.load();
    if (!d.accounts.find(a => a.id === id)) throw new Error('Conta não encontrada');
    d.activeId = id;
    await this.save(d);
    return true;
  }

  /** Define a skin ativa da conta (nome do arquivo em skins/, sem .png). */
  async setActiveSkin(skinName, variant) {
    const d = await this.load();
    const acc = d.accounts.find(a => a.id === d.activeId) || d.accounts[0];
    if (!acc) throw new Error('Nenhuma conta ativa');
    const name = String(skinName || '').replace(/[^\w\-]/g, '_');
    const model = variant === 'slim' ? 'slim' : 'classic';
    // Reaplicar a mesma skin preserva a textura pública já preparada; trocar de
    // skin/modelo invalida o cache para não usar uma textura antiga.
    const same = !!acc.skin && normSkinName(acc.skin.name) === normSkinName(name)
      && (acc.skin.variant === 'slim' ? 'slim' : 'classic') === model;
    const multiplayer = same ? normMultiplayer(acc.skin.multiplayer) : null;
    const cloud = same ? normCloud(acc.skin.cloud) : null;
    acc.skin = { name, variant: model };
    if (multiplayer) acc.skin.multiplayer = multiplayer;
    if (cloud) acc.skin.cloud = cloud;
    await this.save(d);
    return true;
  }

  /** Guarda a textura publicada no catálogo do Zick. */
  async setSkinCloud(cloud) {
    const c = normCloud(cloud);
    if (!c) throw new Error('Textura publicada inválida.');
    const d = await this.load();
    const acc = d.accounts.find(a => a.id === d.activeId) || d.accounts[0];
    if (!acc || !acc.skin || !acc.skin.name) throw new Error('Nenhuma skin ativa');
    acc.skin.cloud = c;
    await this.save(d);
    return c;
  }

  /** Guarda a textura pública (MineSkin) associada à skin ativa. */
  async setSkinMultiplayer(multiplayer) {
    const mp = normMultiplayer(multiplayer);
    if (!mp) throw new Error('Textura pública inválida.');
    const d = await this.load();
    const acc = d.accounts.find(a => a.id === d.activeId) || d.accounts[0];
    if (!acc || !acc.skin || !acc.skin.name) throw new Error('Nenhuma skin ativa');
    acc.skin.multiplayer = mp;
    await this.save(d);
    return mp;
  }

  /** Remove a referência a uma skin que foi apagada do disco. */
  async clearSkin(skinName) {
    const want = normSkinName(skinName);
    if (!want) return false;
    const d = await this.load();
    const acc = d.accounts.find(a => a.id === d.activeId) || d.accounts[0];
    if (!acc || !acc.skin || !acc.skin.name) return false;
    if (normSkinName(acc.skin.name) !== want) return false;
    delete acc.skin;
    await this.save(d);
    return true;
  }

  async getActive() {
    const d = await this.load();
    const acc = d.accounts.find(a => a.id === d.activeId) || d.accounts[0];
    if (!acc) return null;
    return {
      id: acc.id,
      username: acc.username,
      uuid: acc.uuid,
      accessToken: acc.accessToken,
      type: acc.type,
      skin: acc.skin && acc.skin.name ? {
        name: acc.skin.name,
        variant: acc.skin.variant === 'slim' ? 'slim' : 'classic',
        multiplayer: normMultiplayer(acc.skin.multiplayer),
        cloud: normCloud(acc.skin.cloud)
      } : null
    };
  }
}

module.exports = { AccountStore, offlineUuid, normalizeData };
