// Zick Launcher - Discord Rich Presence
// Conecta no Discord Desktop (IPC local) e publica o status do launcher.
// Nao precisa de bot, token ou servidor: so o Application ID publico.
const { Client } = require('@xhayper/discord-rpc');

// Application ID do Zick Launcher no Discord Developer Portal.
// Pode ser sobrescrito por ZICKLAUNCHER_DISCORD_CLIENT_ID em desenvolvimento.
const DEFAULT_CLIENT_ID = '1581088000228728986';
const CLIENT_ID = String(process.env.ZICKLAUNCHER_DISCORD_CLIENT_ID || DEFAULT_CLIENT_ID).trim();
const SITE_URL = 'https://zicklabs.github.io/zick-launcher-site/';
// Nome exibido e imagem grande vêm daqui, não do asset "logo" do portal: o app
// do Discord tem username de bot antigo ("SamuLauncher") e asset desatualizado.
const APP_NAME = 'Zick Launcher';
const ICON_URL = 'https://zicklabs.github.io/zick-launcher-site/assets/img/icon-512.png';

const TAB_LABELS = {
  home: 'No menu inicial',
  instances: 'Escolhendo uma instância',
  instance: 'Preparando uma instância',
  content: 'Explorando mods',
  mods: 'Explorando mods',
  skins: 'Personalizando skins',
  accounts: 'Gerenciando contas',
  settings: 'Ajustando o launcher',
  console: 'Vendo o console'
};

const LOADER_LABELS = {
  fabric: 'Fabric',
  forge: 'Forge',
  neoforge: 'NeoForge',
  quilt: 'Quilt'
};

function friendlyError(err) {
  const raw = String((err && err.message) || err || '').trim();
  const code = err && err.code;
  if (code === 'CONNECTION_TIMEOUT' || /ENOENT|could not connect|connect.*pipe|pipe.*connect/i.test(raw)) {
    return 'Não encontrei o Discord aberto. Abra o Discord Desktop e tente de novo.';
  }
  if (/connection ended|connection closed|connection ended|connection reset/i.test(raw)) {
    return 'O Discord fechou a conexão. Confira se o Discord Desktop está aberto e com a conta conectada.';
  }
  if (/user logged out|logged out/i.test(raw)) {
    return 'O Discord Desktop está desconectado da sua conta. Entre no Discord e clique em conectar de novo.';
  }
  if (/access is denied|EACCES|EPERM/i.test(raw)) {
    return 'O Discord bloqueou a conexão. Verifique se o Discord Desktop está aberto e atualizado.';
  }
  if (!raw) return 'Não foi possível conectar ao Discord.';
  return raw.slice(0, 220);
}

function cleanText(value, max = 128) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

class DiscordPresence {
  constructor({ clientId = CLIENT_ID, log = () => {}, onStatus = () => {} } = {}) {
    this.clientId = String(clientId || '').trim();
    this.log = typeof log === 'function' ? log : () => {};
    this.onStatus = typeof onStatus === 'function' ? onStatus : () => {};
    this.client = null;
    this.pending = null;
    this.connected = false;
    this.lastError = null;
    this.startedAt = Date.now();
    this.connectedAt = null;
    this.tab = 'home';
    this.game = null;
    this.destroyed = false;
    this.loggedActivityName = false;
  }

  get available() {
    return /^\d{15,22}$/.test(this.clientId);
  }

  status() {
    return {
      available: this.available,
      connected: !!this.connected,
      connecting: !!this.pending,
      lastError: this.lastError,
      startedAt: this.startedAt,
      connectedAt: this.connectedAt
    };
  }

  emitStatus() {
    try { this.onStatus(this.status()); } catch { /* ignora */ }
  }

  /** Campos comuns a todo estado: nome, ícone e link do site. */
  baseActivity() {
    return {
      // O Discord usa o username do bot como título da atividade; o campo `name`
      // sobrescreve isso sem depender de renomear o aplicativo no portal.
      name: APP_NAME,
      statusDisplayType: 0,
      largeImageKey: ICON_URL,
      largeImageUrl: SITE_URL,
      largeImageText: `${APP_NAME} · launcher de Minecraft`,
      buttons: [{ label: 'Site do Zick Launcher', url: SITE_URL }]
    };
  }

  /** Atividade exibida no perfil do Discord. */
  buildActivity() {
    if (this.game && this.game.running) {
      const version = cleanText(this.game.versionId || 'Minecraft', 48);
      const loader = LOADER_LABELS[String(this.game.loader || '').toLowerCase()] || '';
      const instance = cleanText(this.game.instanceName || '', 64);
      const parts = [];
      if (instance) parts.push(`Instância: ${instance}`);
      if (loader) parts.push(loader);
      return {
        ...this.baseActivity(),
        details: `Jogando Minecraft ${version}`,
        state: parts.join(' · ') || 'No jogo',
        startTimestamp: this.game.startedAt || this.startedAt
      };
    }
    return {
      ...this.baseActivity(),
      details: TAB_LABELS[this.tab] || TAB_LABELS.home,
      state: `${APP_NAME} · launcher de Minecraft`,
      startTimestamp: this.startedAt
    };
  }

  async applyActivity() {
    if (!this.connected || !this.client || !this.client.user) return;
    try {
      const activity = await this.client.user.setActivity(this.buildActivity());
      if (!this.loggedActivityName) {
        this.loggedActivityName = true;
        this.log('[discord] atividade publicada como "' + ((activity && activity.name) || '?') + '"');
      }
    } catch (err) {
      this.log('[discord] falha ao atualizar status: ' + ((err && err.message) || err));
    }
  }

  /** Atualiza a aba atual (ignorado durante o jogo). */
  setTab(tab) {
    const next = TAB_LABELS[String(tab || '').toLowerCase()] ? String(tab).toLowerCase() : 'home';
    if (next === this.tab) return;
    this.tab = next;
    if (!this.game || !this.game.running) this.applyActivity();
  }

  /** Estado do jogo (null/parado volta para o menu). */
  setGame(game) {
    const running = !!(game && game.running);
    if (!running) {
      if (!this.game) return;
      this.game = null;
    } else {
      this.game = {
        running: true,
        versionId: cleanText(game.versionId || '', 64),
        instanceName: cleanText(game.instanceName || '', 80),
        loader: cleanText(game.loader || '', 24),
        startedAt: Number(game.startedAt) || Date.now()
      };
    }
    this.applyActivity();
  }

  async connect() {
    if (this.destroyed) throw new Error('Discord Rich Presence encerrado.');
    if (!this.available) throw new Error('Discord Rich Presence ainda não foi configurado neste build.');
    if (this.connected) {
      await this.applyActivity();
      return this.status();
    }
    if (this.pending) return this.pending;

    this.lastError = null;
    const attempt = (async () => {
      const client = new Client({ clientId: this.clientId });
      client.on('disconnected', () => {
        if (this.client === client) {
          this.connected = false;
          this.client = null;
          this.connectedAt = null;
          this.log('[discord] desconectado');
          this.emitStatus();
        }
      });
      await client.login();
      if (this.destroyed) {
        try { await client.destroy(); } catch { /* ignora */ }
        throw new Error('Discord Rich Presence encerrado.');
      }
      this.client = client;
      this.connected = true;
      this.connectedAt = Date.now();
      await this.applyActivity();
      this.log('[discord] conectado');
      return this.status();
    })();

    this.pending = attempt;
    this.emitStatus();
    try {
      return await attempt;
    } catch (err) {
      this.connected = false;
      this.client = null;
      this.connectedAt = null;
      this.lastError = friendlyError(err);
      this.log('[discord] falha ao conectar: ' + ((err && err.message) || err));
      throw new Error(this.lastError);
    } finally {
      if (this.pending === attempt) this.pending = null;
      this.emitStatus();
    }
  }

  async disconnect() {
    const client = this.client;
    this.client = null;
    this.connected = false;
    this.connectedAt = null;
    this.lastError = null;
    if (client) {
      try { await client.user?.clearActivity(); } catch { /* ignora */ }
      try { await client.destroy(); } catch { /* ignora */ }
    }
    this.log('[discord] desconectado pelo usuário');
    this.emitStatus();
    return this.status();
  }

  destroy() {
    this.destroyed = true;
    const client = this.client;
    this.client = null;
    this.connected = false;
    if (client) {
      try { client.user?.clearActivity(); } catch { /* ignora */ }
      try { client.destroy(); } catch { /* ignora */ }
    }
  }
}

module.exports = { DiscordPresence, CLIENT_ID, SITE_URL };
