// Zick Launcher - processo principal
// Fechou a janela, acabou o app. Sem tray, sem segundo plano, sem "Mostrar ícones ocultos".
const { app, BrowserWindow, ipcMain, dialog, shell, screen, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const crypto = require('crypto');

// ---- log de diagnóstico gravado em disco (útil p/ descobrir falhas silenciosas) ----
const LOG = path.join(os.tmpdir(), 'zicklauncher-boot.log');
function bootLog(msg) {
  try { fs.appendFileSync(LOG, `${new Date().toISOString()} ${msg}\n`); } catch {}
}
process.on('uncaughtException', (err) => { bootLog('UNCAUGHT: ' + (err && err.stack || err)); });
process.on('unhandledRejection', (err) => { bootLog('UNHANDLED: ' + (err && err.stack || err)); });
bootLog('--- boot: ' + process.versions.electron + ' | exe=' + process.execPath);

const { VersionManager } = require('./core/versions');
const { Installer } = require('./core/installer');
const { JavaManager } = require('./core/java');
const { GameLauncher } = require('./core/launch');
const { AccountStore } = require('./core/accounts');
const { SkinManager } = require('./core/skins');
const { SkinServer } = require('./core/skin-server');
const { SkinRegistry } = require('./core/skin-registry');
const { SkinCloud } = require('./core/skin-cloud');
const { LoaderManager } = require('./core/loaders');
const { InstanceStore, cleanName } = require('./core/instances');
const { ModsService } = require('./core/mods');
const { recommendResolution } = require('./core/resolution');
const updater = require('./core/updater');
const { DiscordPresence, CLIENT_ID: DISCORD_CLIENT_ID } = require('./core/rpc');

let win = null;
let RPC = null;
let discordRetryTimer = null;
let playSession = null;
let gameWasRunning = false;

// Uma instância só: duas janelas abertas podem disputar accounts.json/settings.json e
// iniciar dois jogos ao mesmo tempo.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
app.on('second-instance', () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
});

// ---- pasta de instalação (settings.json fica SEMPRE na pasta padrão, senão não dá para achá-lo de volta) ----
let customRoot = null;
function appDataBase() {
  return process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
}
function defaultRoot() {
  return path.join(appDataBase(), '.zicklauncher');
}
function legacyRoot() {
  return path.join(appDataBase(), '.samulauncher');
}
const settingsFile = () => path.join(defaultRoot(), 'settings.json');
function isDirectory(p) {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
}
const THEME_IDS = new Set(['roxo', 'neon', 'azul', 'rosa', 'verde', 'ambar', 'gelo']);
const THEME_ALIASES = { esmeralda: 'verde', ametista: 'roxo', oceano: 'azul', sakura: 'rosa', nebula: 'neon' };
const PERF_MODES = new Set(['auto', 'on', 'off']);
const UPDATE_CHANNELS = new Set(['stable', 'beta']);
function readSettings() {
  try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); }
  catch { return { memoryMb: 4096, extraJvmArgs: '', installDir: null, theme: 'roxo' }; }
}
function normalizeSettings(input) {
  const base = readSettings();
  const s = (input && typeof input === 'object') ? input : {};
  const out = { ...base, ...s };
  out.memoryMb = Math.max(512, Math.min(32768, Math.round(Number(out.memoryMb) || 4096)));
  out.extraJvmArgs = String(out.extraJvmArgs || '').trim();
  out.width = Math.max(320, Math.min(7680, Math.round(Number(out.width) || 854)));
  out.height = Math.max(240, Math.min(4320, Math.round(Number(out.height) || 480)));
  out.closeOnLaunch = !!out.closeOnLaunch;
  out.fullscreen = !!out.fullscreen;
  out.autoLaunch = !!out.autoLaunch;
  out.installDir = out.installDir ? String(out.installDir) : null;
  out.javaPath = out.javaPath ? String(out.javaPath) : '';
  const rawTheme = String(out.theme || 'roxo').toLowerCase();
  out.theme = THEME_IDS.has(THEME_ALIASES[rawTheme] || rawTheme) ? (THEME_ALIASES[rawTheme] || rawTheme) : 'roxo';
  out.performanceMode = PERF_MODES.has(String(out.performanceMode || '').toLowerCase()) ? String(out.performanceMode).toLowerCase() : 'auto';
  out.discordRpc = ['on', 'ask', 'off'].includes(String(out.discordRpc || '').toLowerCase()) ? String(out.discordRpc).toLowerCase() : 'ask';
  out.updateChannel = UPDATE_CHANNELS.has(String(out.updateChannel || '').toLowerCase())
    ? String(out.updateChannel).toLowerCase()
    : (/-(?:beta|rc|alpha)/i.test(String(app.getVersion())) ? 'beta' : 'stable');
  out.autoLaunch = app.isPackaged ? !!out.autoLaunch : false;
  out.language = 'pt-BR';
  return out;
}

/** Primeira execução do Zick Launcher: reaproveita a pasta de dados do SamuLauncher. */
function migrateLegacyData() {
  try {
    if (fs.existsSync(settingsFile())) return;
    const oldFile = path.join(legacyRoot(), 'settings.json');
    if (!fs.existsSync(oldFile)) return;
    let old = {};
    try { old = JSON.parse(fs.readFileSync(oldFile, 'utf8')); } catch { old = {}; }
    const next = normalizeSettings({
      ...old,
      // Reaproveita versões, bibliotecas, assets, contas e skins já baixadas.
      installDir: old.installDir || legacyRoot(),
      theme: 'roxo'
    });
    fs.mkdirSync(defaultRoot(), { recursive: true });
    fs.writeFileSync(settingsFile(), JSON.stringify(next, null, 2));
    bootLog('dados do SamuLauncher migrados para ' + next.installDir);
  } catch (err) {
    bootLog('migração do SamuLauncher falhou: ' + ((err && err.message) || err));
  }
}

// ---- Discord Rich Presence (preferência + conexão automática) ----
function saveDiscordPreference(value) {
  const pref = ['on', 'ask', 'off'].includes(String(value || '').toLowerCase()) ? String(value).toLowerCase() : 'ask';
  const next = normalizeSettings({ ...readSettings(), discordRpc: pref });
  fs.mkdirSync(defaultRoot(), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(next, null, 2));
  return pref;
}

function clearDiscordRetry() {
  if (discordRetryTimer) { clearTimeout(discordRetryTimer); discordRetryTimer = null; }
}

function scheduleDiscordRetry() {
  clearDiscordRetry();
  if (!RPC || RPC.connected) return;
  if (normalizeSettings(readSettings()).discordRpc !== 'on') return;
  discordRetryTimer = setTimeout(async () => {
    discordRetryTimer = null;
    if (!RPC || RPC.connected) return;
    if (normalizeSettings(readSettings()).discordRpc !== 'on') return;
    try {
      await RPC.connect();
    } catch (err) {
      bootLog('[discord] tentativa automática falhou: ' + ((err && err.message) || err));
      scheduleDiscordRetry();
    }
  }, 30000);
  if (discordRetryTimer.unref) discordRetryTimer.unref();
}

/** Leva o estado do jogo para o Rich Presence (parado = menu). */
let rpcGameToken = 0;
function syncDiscordGame(st) {
  if (!RPC) return;
  if (!st || !st.running) {
    rpcGameToken++;
    RPC.setGame(null);
    return;
  }
  const token = ++rpcGameToken;
  const base = { running: true, versionId: st.versionId, startedAt: Date.now() };
  RPC.setGame(base);
  if (!st.instanceId || !S) return;
  Promise.resolve()
    .then(async () => {
      try {
        const inst = await S.instances.get(st.instanceId);
        if (token !== rpcGameToken || !inst) return;
        RPC.setGame({ ...base, versionId: inst.baseGame || base.versionId, instanceName: inst.name, loader: inst.loader || null });
      } catch { /* instância removida */ }
    })
    .catch(() => {});
}
function loadCustomRoot() {
  const s = readSettings();
  customRoot = (s.installDir && isDirectory(s.installDir)) ? s.installDir : null;
}
const ROOT = () => customRoot || defaultRoot();

// ---- caches de dados lentos (varredura de disco e Java) ----
// storage:info e java:list custavam ~1,4 s e ~1,7 s e a página de Configurações
// esperava os dois a cada visita. O resultado é estável por minutos; cache de
// 60 s + aquecimento em segundo plano deixam a navegação instantânea.
const SLOW_CACHE_MS = 60 * 1000;
let storageCache = { root: '', at: 0, value: null };
let storageInFlight = null;
let javaListCache = { at: 0, value: null };
let javaInFlight = null;
function invalidateSlowCaches() {
  storageCache = { root: '', at: 0, value: null };
  javaListCache = { at: 0, value: null };
}
async function storageInfo(force = false) {
  const root = ROOT();
  const cached = storageCache.value && storageCache.root === root;
  if (!force && cached && Date.now() - storageCache.at < SLOW_CACHE_MS) return storageCache.value;
  // Já existe valor (mesmo vencido): devolve na hora e revalida em segundo
  // plano. A página de Configurações nunca espera a varredura de disco.
  if (!force && cached) {
    if (!storageInFlight) refreshStorage(root).catch(() => {});
    return storageCache.value;
  }
  return refreshStorage(root);
}
async function refreshStorage(root) {
  if (storageInFlight) return storageInFlight;
  storageInFlight = (async () => {
    const names = ['versions', 'libraries', 'assets', 'runtime', 'instances', 'game'];
    const found = await Promise.all(names.map(async (name) => {
      const dir = path.join(root, name);
      if (!isDirectory(dir)) return null;
      return { name, ...(await folderSize(dir)) };
    }));
    const items = found.filter(Boolean);
    const value = { root, items, total: items.reduce((sum, item) => sum + item.bytes, 0) };
    storageCache = { root, at: Date.now(), value };
    return value;
  })();
  try {
    return await storageInFlight;
  } finally {
    storageInFlight = null;
  }
}
async function javaList(force = false) {
  const cached = !!javaListCache.value;
  if (!force && cached && Date.now() - javaListCache.at < SLOW_CACHE_MS) return javaListCache.value;
  if (!force && cached) {
    if (!javaInFlight) refreshJavaList().catch(() => {});
    return javaListCache.value;
  }
  return refreshJavaList();
}
async function refreshJavaList() {
  if (javaInFlight) return javaInFlight;
  javaInFlight = (async () => {
    const status = await S.java.status();
    const settings = normalizeSettings(readSettings());
    let custom = null;
    if (settings.javaPath && fs.existsSync(settings.javaPath)) {
      try {
        custom = { path: settings.javaPath, major: await S.java.detectMajor(settings.javaPath) };
      } catch {
        custom = { path: settings.javaPath, major: null };
      }
    }
    const value = { ...status, custom };
    javaListCache = { at: Date.now(), value };
    return value;
  })();
  try {
    return await javaInFlight;
  } finally {
    javaInFlight = null;
  }
}
function warmSlowCaches() {
  if (!S || (S.launcher && S.launcher.getState().running)) return;
  storageInfo().catch(() => {});
  javaList().catch(() => {});
}

// ---- serviços (recriados quando a pasta de instalação muda) ----
let S = null;
function sendToRenderer(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}
function sendProgress(payload) {
  if (payload && (payload.stage === 'done' || payload.pct === 100 || payload.error)) {
    bootLog(`progresso: ${payload.stage} ${payload.pct}% ${payload.detail || ''}`);
  }
  sendToRenderer('zick:progress', payload);
}
// O jogo despeja centenas de linhas por segundo. Cada linha virava um IPC e
// um insertAdjacentHTML no renderer; agrupar em lotes de ~120 ms corta o custo
// sem mudar o console (o histórico continua completo e na ordem).
const logHistory = [];
const logQueue = [];
let logFlushTimer = null;
function flushLogs() {
  if (logFlushTimer) { clearTimeout(logFlushTimer); logFlushTimer = null; }
  if (!logQueue.length) return;
  const batch = logQueue.splice(0, logQueue.length);
  sendToRenderer('zick:log', batch);
}
function sendLog(line) {
  const text = String(line == null ? '' : line);
  const entry = { at: Date.now(), line: text };
  logHistory.push(entry);
  if (logHistory.length > 3000) logHistory.splice(0, logHistory.length - 3000);
  logQueue.push(entry);
  if (logQueue.length >= 500) { flushLogs(); return; }
  if (!logFlushTimer) {
    logFlushTimer = setTimeout(flushLogs, 120);
    if (logFlushTimer.unref) logFlushTimer.unref();
  }
}

// ---- notícias (GitHub Releases) ----
let newsCache = { at: 0, items: [], error: '', repo: '' };
async function fetchNews(force = false) {
  if (!force && newsCache.at && Date.now() - newsCache.at < 5 * 60 * 1000) return newsCache;
  const repos = ['ZickLabs/zick-launcher', 'ZickLabs/samulauncher'];
  let lastError = '';
  for (const repo of repos) {
    try {
      const res = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=8`, {
        headers: { 'User-Agent': 'ZickLauncher/2.0.0', Accept: 'application/vnd.github+json' }
      });
      if (!res.ok) { lastError = `GitHub respondeu ${res.status}`; continue; }
      const data = await res.json();
      if (!Array.isArray(data)) { lastError = 'Resposta inesperada do GitHub'; continue; }
      newsCache = {
        at: Date.now(),
        repo,
        error: '',
        items: data.map(r => ({
          id: r.id,
          tag: r.tag_name || '',
          name: r.name || r.tag_name || 'Release',
          body: String(r.body || '').slice(0, 12000),
          publishedAt: r.published_at || r.created_at || '',
          prerelease: !!r.prerelease,
          draft: !!r.draft,
          url: r.html_url || '',
          assets: (r.assets || []).map(a => ({ name: a.name, size: a.size, downloads: a.download_count }))
        })).filter(r => !r.draft)
      };
      return newsCache;
    } catch (err) {
      lastError = String((err && err.message) || err);
    }
  }
  newsCache = { at: Date.now(), repo: '', items: [], error: lastError || 'Não foi possível carregar as novidades.' };
  return newsCache;
}

// ---- tamanho das pastas (armazenamento) ----
async function folderSize(dir, budget = { files: 120000 }) {
  let total = 0;
  let files = 0;
  async function walk(current) {
    if (budget.files <= 0) return;
    let entries = [];
    try { entries = await fsp.readdir(current, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (budget.files <= 0) break;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.isFile()) {
        try {
          const st = await fsp.stat(full);
          total += st.size;
          files += 1;
          budget.files -= 1;
        } catch { /* ignora */ }
      }
    }
  }
  await walk(dir);
  return { bytes: total, files };
}

function autoLaunchStatus() {
  try {
    const st = app.getLoginItemSettings();
    return { enabled: !!st.openAtLogin, supported: app.isPackaged };
  } catch {
    return { enabled: false, supported: false };
  }
}

function applyAutoLaunch(enabled) {
  if (!app.isPackaged) throw new Error('A inicialização automática fica disponível na versão instalada.');
  app.setLoginItemSettings({
    openAtLogin: !!enabled,
    path: process.execPath,
    args: []
  });
  return autoLaunchStatus();
}

function safeRelative(base, rel) {
  const clean = String(rel || '').replace(/\\/g, '/');
  if (!clean || clean.includes('\0')) throw new Error('Caminho inválido.');
  const full = path.resolve(base, clean);
  const root = path.resolve(base);
  if (full !== root && !full.startsWith(root + path.sep)) throw new Error('Caminho fora da instância.');
  return full;
}

const INSTANCE_SUBDIRS = new Set(['', 'mods', 'resourcepacks', 'shaderpacks', 'saves', 'screenshots', 'logs', 'config', 'crash-reports', 'saves/backups']);
function buildServices() {
  if (S && S.skinServer) { try { S.skinServer.stop(); } catch { /* ignora */ } }
  invalidateSlowCaches();
  const root = ROOT();
  fs.mkdirSync(root, { recursive: true });
  const versions = new VersionManager(root);
  const installer = new Installer(root, versions, sendProgress);
  const java = new JavaManager(root, sendProgress);
  const loaders = new LoaderManager({ root, versions, installer, java, progress: sendProgress, log: sendLog });
  const accounts = new AccountStore(root);
  const skins = new SkinManager(root);
  const instances = new InstanceStore(root, { log: sendLog });
  const launcher = new GameLauncher({ root, log: sendLog, installer, getSettings: readSettings });
  launcher.onChange((st) => {
    if (!st.running && gameWasRunning && playSession) {
      const session = playSession;
      playSession = null;
      const elapsed = Math.max(0, Date.now() - session.startedAt);
      if (elapsed > 3000) S.instances.addPlaytime(session.id, elapsed).catch(() => {});
    }
    gameWasRunning = !!st.running;
    sendToRenderer('zick:game-state', st);
    syncDiscordGame(st);
  });
  const skinCloud = new SkinCloud(root, sendLog);
  const skinRegistry = new SkinRegistry(root, sendLog, { cloud: skinCloud });
  const skinServer = new SkinServer(root, sendLog, { registry: skinRegistry });
  const mods = new ModsService({
    root,
    instances,
    log: sendLog,
    onProgress: (job) => sendToRenderer('zick:mods-progress', job)
  });
  S = { root, versions, installer, java, loaders, accounts, skins, instances, launcher, skinRegistry, skinServer, skinCloud, mods };
  // Aquece o catálogo em segundo plano; a interface e o jogo aguardam se
  // precisarem de uma versão mais nova.
  skinRegistry.refreshIfStale().catch(() => {});
}

// uma operação pesada por vez (instalar / launch)
let busy = false;
async function exclusive(fn) {
  if (busy) throw new Error('Já existe uma instalação ou inicialização em andamento. Aguarde terminar.');
  busy = true;
  try { return await fn(); } finally { busy = false; }
}

function createWindow() {
  bootLog('createWindow chamado');
  win = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 1080,
    minHeight: 700,
    title: 'Zick Launcher',
    icon: path.join(__dirname, '..', 'assets', 'icon.ico'),
    backgroundColor: '#06060a',
    frame: false,
    thickFrame: true,
    hasShadow: true,
    roundedCorners: true,
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false
    }
  });
  win.setMenu(null);
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'))
    .then(() => bootLog('index.html carregado'))
    .catch(e => bootLog('ERRO loadFile: ' + e.message));
  win.once('ready-to-show', () => {
    if (win && !win.isDestroyed()) win.show();
    // A janela já pintou: os dados lentos de Configurações (varredura de disco
    // e Java) chegam antes de o usuário abrir a página.
    setTimeout(warmSlowCaches, 1500).unref?.();
  });
  const sendMax = () => { try { sendToRenderer('zick:window-maximized', win.isMaximized()); } catch { /* ignora */ } };
  win.on('maximize', sendMax);
  win.on('unmaximize', sendMax);
  win.on('enter-full-screen', sendMax);
  win.on('leave-full-screen', sendMax);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url).catch(() => {});
    return { action: 'deny' };
  });
  win.on('closed', () => { win = null; });
}

// ===== IPC =====
function wire(channel, handler) {
  ipcMain.handle(channel, async (_evt, ...args) => {
    try {
      return { ok: true, data: await handler(...args) };
    } catch (err) {
      bootLog(`IPC ${channel} FALHOU: ${err && err.stack || err}`);
      return { ok: false, error: String(err && err.message || err) };
    }
  });
}

app.whenReady().then(() => {
  if (!gotLock) return;
  bootLog('whenReady disparou');
  migrateLegacyData();
  if (process.platform === 'win32') app.setAppUserModelId('com.zicklabs.zicklauncher');
  loadCustomRoot();
  buildServices();
  RPC = new DiscordPresence({
    clientId: DISCORD_CLIENT_ID,
    log: bootLog,
    onStatus: (st) => {
      sendToRenderer('zick:discord-status', st);
      if (st && st.connected) clearDiscordRetry();
      // Queda espontânea (Discord fechou): tenta reconectar se a preferência for automática.
      if (st && !st.connected && !st.connecting && !st.lastError) {
        try {
          if (normalizeSettings(readSettings()).discordRpc === 'on') scheduleDiscordRetry();
        } catch { /* ignora */ }
      }
    }
  });

  /** O agente de skins só faz sentido em versões que usam authlib (1.6+). */
  function supportsSkinAgent(version) {
    return (version.libraries || []).some(l => /^com\.mojang:authlib:/.test(String(l.name || '')));
  }

  /** Resolve tudo que o jogo precisa e inicia. Usado pelo botão JOGAR e pelas instâncias. */
  async function startGame(versionId, opts = {}) {
    if (!versionId) throw new Error('Nenhuma versão selecionada.');
    const account = await S.accounts.getActive();
    if (!account) throw new Error('Nenhuma conta selecionada. Adicione um jogador na aba Contas.');
    const settings = normalizeSettings(readSettings());
    const instance = opts.instanceId ? await S.instances.get(opts.instanceId) : null;
    const instanceConfig = (instance && instance.settings && typeof instance.settings === 'object') ? instance.settings : {};
    const pre = await S.versions.resolve(versionId);

    let javaPath = '';
    const customJava = String(instanceConfig.javaPath || opts.javaPath || settings.javaPath || '').trim();
    if (customJava) {
      if (!fs.existsSync(customJava)) throw new Error('O Java personalizado configurado não existe mais: ' + customJava);
      javaPath = customJava;
    } else {
      javaPath = await S.java.ensureForMajor(pre.javaMajor);
    }

    const version = await S.installer.ensureReady(versionId);
    let launchAccount = account;
    const launchOpts = {
      ...opts,
      width: instanceConfig.width || opts.width || settings.width,
      height: instanceConfig.height || opts.height || settings.height,
      memoryMb: instanceConfig.memoryMb || opts.memoryMb || settings.memoryMb,
      extraJvmArgs: instanceConfig.extraJvmArgs !== undefined ? instanceConfig.extraJvmArgs : (opts.extraJvmArgs !== undefined ? opts.extraJvmArgs : settings.extraJvmArgs),
      fullscreen: instanceConfig.fullscreen !== undefined ? !!instanceConfig.fullscreen : (opts.fullscreen !== undefined ? !!opts.fullscreen : settings.fullscreen),
      server: instanceConfig.server || opts.server || ''
    };
    const hasLocalSkin = !!(account.skin && account.skin.name);
    if (account.type !== 'msa' && hasLocalSkin && supportsSkinAgent(version)) {
      try {
        const agent = await S.skinServer.prepareForAccount(account);
        launchAccount = { ...account, accessToken: agent.accessToken };
        launchOpts.skinAgent = agent;
        const skinLabel = account.skin && account.skin.name ? `skin "${account.skin.name}"` : 'skin padrão';
        sendLog(`[skins] ${account.username}: ${skinLabel} via servidor local.`);
      } catch (err) {
        sendLog('[skins] aviso: ' + ((err && err.message) || err) + '. O jogo vai iniciar sem a skin personalizada.');
      }
    }
    const result = await S.launcher.launch(version, launchAccount, javaPath, launchOpts);
    if (instance) {
      playSession = { id: instance.id, startedAt: Date.now() };
      await S.instances.touch(instance.id);
    }
    if (settings.closeOnLaunch) {
      if (launchOpts.skinAgent) {
        // O servidor local precisa continuar vivo para o jogo baixar a skin.
        sendLog('[skins] O launcher permanece aberto para manter o servidor de skins ativo durante o jogo.');
      } else {
        // fecha só depois de confirmar que o processo do jogo continua vivo
        setTimeout(() => {
          const st = S.launcher.getState();
          if (st.running && win && !win.isDestroyed()) win.close();
        }, 2000);
      }
    }
    return result;
  }

  /**
   * Publica a skin da conta ativa no catálogo do Zick (Supabase).
   * Chamado automaticamente ao aplicar uma skin e ao conectar o Discord.
   */
  async function publishActiveSkin(opts = {}) {
    const account = opts.account || await S.accounts.getActive();
    if (!account) return { ok: false, code: 'no-account', error: 'Nenhuma conta ativa.' };
    if (account.type === 'msa') {
      return { ok: false, code: 'msa', error: 'Contas originais usam a skin da Mojang; não precisam do catálogo.' };
    }
    const skinName = account.skin && account.skin.name;
    if (!skinName) return { ok: false, code: 'no-skin', error: 'Aplique uma skin antes de publicar.' };
    const session = await S.skinCloud.status();
    if (!session.loggedIn) {
      return { ok: false, code: 'login', error: 'Conecte o Discord para publicar sua skin automaticamente.' };
    }
    const local = await S.skins.listLocal();
    const skin = local.find(s => s.name === skinName);
    if (!skin) return { ok: false, code: 'missing-file', error: 'O arquivo da skin ativa não está mais no disco.' };
    const variant = account.skin.variant === 'slim' ? 'slim' : 'classic';
    try {
      const buf = await fsp.readFile(skin.path);
      const result = await S.skinCloud.publish({
        username: account.username,
        displayName: account.username,
        model: variant,
        png: buf
      });
      await S.accounts.setSkinCloud({
        url: result.url,
        hash: result.hash,
        variant: result.variant,
        at: result.at
      });
      // Atualiza o catálogo local para os próximos jogos/consultas.
      await S.skinRegistry.refresh({ timeoutMs: 8000 }).catch(() => {});
      sendLog(`[skins] ${account.username}: skin publicada no catálogo do Zick.`);
      return {
        ok: true,
        username: account.username,
        url: result.url,
        hash: result.hash,
        variant: result.variant,
        at: result.at
      };
    } catch (err) {
      const msg = String(err && err.message || err);
      sendLog(`[skins] aviso: não foi possível publicar a skin de ${account.username}: ${msg}`);
      return { ok: false, code: (err && err.code) || 'publish', error: msg };
    }
  }

  // Uma publicação por vez: se o usuário trocar de skin rápido, a segunda
  // entra na fila e lê a conta ativa de novo, evitando que uma textura antiga
  // termine depois e sobrescreva a nova.
  let skinPublishChain = Promise.resolve();
  function queueSkinPublish() {
    skinPublishChain = skinPublishChain.then(async () => {
      const result = await publishActiveSkin();
      sendToRenderer('zick:skin-cloud', result);
    }).catch((err) => {
      sendToRenderer('zick:skin-cloud', { ok: false, error: String(err && err.message || err) });
    });
    return skinPublishChain;
  }

  // ---- versões ----
  wire('versions:list', () => S.versions.listLocal());
  wire('versions:remote', (opts) => S.versions.listRemote(opts || {}));
  wire('versions:remove', async ({ id }) => {
    if (busy) throw new Error('Aguarde a instalação terminar antes de remover uma versão.');
    const st = S.launcher.getState();
    if (st.running && st.versionId === id) throw new Error('Feche o jogo antes de remover esta versão.');
    const used = (await S.instances.list()).find(i => i.versionId === id || i.baseGame === id);
    if (used) throw new Error(`A versão ${id} é usada pela instância "${used.name}". Remova a instância antes.`);
    return S.versions.removeLocal(id);
  });

  // ---- instalação (vanilla) ----
  wire('install:version', ({ id }) => exclusive(async () => { await S.installer.installVanilla(id); return true; }));

  // ---- loaders: fabric / forge / neoforge ----
  wire('loaders:list', ({ loader, gameVersion }) => S.loaders.list(loader, gameVersion));
  wire('loaders:install', ({ loader, gameVersion, loaderVersion }) =>
    exclusive(() => S.loaders.install(loader, gameVersion, loaderVersion)));

  // ---- java ----
  wire('java:status', () => S.java.status());
  wire('java:ensure', ({ major }) => S.java.ensureForMajor(major));

  // ---- contas (offline) ----
  wire('accounts:list', () => S.accounts.list());
  wire('accounts:addOffline', ({ name }) => S.accounts.addOffline(name));
  wire('accounts:remove', ({ id }) => S.accounts.remove(id));
  wire('accounts:setActive', ({ id }) => S.accounts.setActive(id));

  // ---- skins ----
  wire('skins:list', () => S.skins.listLocal());
  wire('skins:save', ({ name, pngBase64 }) => S.skins.saveLocal(name, pngBase64));
  wire('skins:remove', async ({ name }) => {
    const removed = await S.skins.removeLocal(name);
    await S.accounts.clearSkin(name);
    return removed;
  });
  wire('skins:apply', async ({ name, variant }) => {
    const account = await S.accounts.getActive();
    const local = await S.skins.listLocal();
    const skin = local.find(s => s.name === name);
    if (!skin) throw new Error('Skin não encontrada: ' + name);
    // Sem conta ativa a skin continua salva no disco. O renderer guarda a escolha
    // e aplica automaticamente depois que o usuário criar uma conta offline.
    if (!account) return { offline: true, skin: name, noAccount: true };
    if (account.type === 'msa' && account.accessToken && account.accessToken !== '0') {
      const uploaded = await S.skins.applyToMojangAccount(account.accessToken, account.uuid, skin.path, variant);
      // guarda também no launcher para o "em uso"/preview continuarem corretos
      await S.accounts.setActiveSkin(name, variant);
      return uploaded;
    }
    await S.accounts.setActiveSkin(name, variant);
    // A partir daqui a publicação é automática: sem botão, sem issue, sem
    // navegador. Se o Discord ainda não foi conectado, a interface mostra o
    // convite para conectar uma única vez.
    try {
      const cloud = await S.skinCloud.status();
      if (cloud.loggedIn) queueSkinPublish();
    } catch { /* a skin local já foi aplicada */ }
    return { offline: true, skin: name };
  });

  wire('skins:cloudStatus', async () => {
    const account = await S.accounts.getActive();
    const cloud = await S.skinCloud.status();
    try { await S.skinRegistry.refreshIfStale({ timeoutMs: 5000 }); } catch { /* usa o cache */ }
    let accountState = null;
    if (account) {
      let published = false;
      let stale = false;
      const cloudEntry = account.skin && account.skin.cloud;
      if (cloudEntry && account.skin.name) {
        try {
          const local = await S.skins.listLocal();
          const skin = local.find(s => s.name === account.skin.name);
          if (skin) {
            const hash = crypto.createHash('sha256').update(await fsp.readFile(skin.path)).digest('hex');
            published = cloudEntry.hash === hash
              && cloudEntry.variant === (account.skin.variant === 'slim' ? 'slim' : 'classic');
            stale = !published;
          }
        } catch { /* arquivo removido */ }
      }
      accountState = {
        username: account.username,
        type: account.type,
        hasSkin: !!(account.skin && account.skin.name),
        skinName: account.skin ? account.skin.name : '',
        variant: account.skin ? account.skin.variant : '',
        published,
        stale,
        url: cloudEntry ? cloudEntry.url : ''
      };
    }
    return { ...cloud, catalog: S.skinRegistry.status(account), account: accountState };
  });

  wire('skins:cloudLogin', async () => {
    const login = await S.skinCloud.login();
    const account = await S.accounts.getActive();
    let publish = null;
    if (account && account.type !== 'msa' && account.skin && account.skin.name) {
      publish = await publishActiveSkin({ account });
    }
    await S.skinRegistry.refresh({ timeoutMs: 8000 }).catch(() => {});
    return { ...login, publish, session: await S.skinCloud.status() };
  });

  wire('skins:cloudLogout', async () => {
    await S.skinCloud.logout();
    return { loggedIn: false };
  });

  wire('skins:cloudPublish', async () => {
    const result = await publishActiveSkin();
    await S.skinRegistry.refresh({ timeoutMs: 8000 }).catch(() => {});
    return result;
  });

  // ---- legado beta.1 (MineSkin + issue no GitHub) ----
  // Mantido apenas para contas que já tinham uma textura preparada. A
  // interface nova não usa mais estes canais.
  wire('skins:prepareMultiplayer', async ({ force } = {}) => {
    const account = await S.accounts.getActive();
    if (!account) throw new Error('Adicione uma conta offline antes de preparar a skin.');
    const skinName = account.skin && account.skin.name;
    if (!skinName) throw new Error('Aplique uma skin à conta ativa primeiro.');
    const local = await S.skins.listLocal();
    const skin = local.find(s => s.name === skinName);
    if (!skin) throw new Error('A skin ativa não foi encontrada no disco. Aplique outra skin.');
    const variant = account.skin.variant === 'slim' ? 'slim' : 'classic';
    const info = await S.skins.ensureMultiplayerSkin(skin.path, variant, { force: !!force });
    await S.accounts.setSkinMultiplayer(info);
    sendLog(`[skins] textura pública preparada para ${account.username}: ${info.url}`);
    return { ...info, username: account.username, skin: skinName };
  });
  wire('skins:multiplayerStatus', async () => {
    const account = await S.accounts.getActive();
    // A interface também usa esta chamada para mostrar o catálogo. Se o cache
    // estiver velho, atualiza antes de responder (com timeout curto).
    try { await S.skinRegistry.refreshIfStale({ timeoutMs: 6000 }); } catch { /* usa o cache */ }
    const catalog = S.skinRegistry.status(account);
    const out = (obj) => ({ ...obj, accountType: account ? account.type : '', catalog });

    if (!account) return out({ ready: false, reason: 'no-account' });
    if (!account.skin || !account.skin.name) return out({ ready: false, reason: 'no-skin' });
    const skinName = account.skin.name;
    const variant = account.skin.variant === 'slim' ? 'slim' : 'classic';
    const mp = account.skin.multiplayer;
    if (!mp) return out({ ready: false, reason: 'not-prepared', skin: skinName, variant });
    // Confere se a textura guardada ainda corresponde ao arquivo atual. Sem isso,
    // trocar o PNG mantendo o mesmo nome exibiria um comando desatualizado.
    const local = await S.skins.listLocal();
    const skin = local.find(s => s.name === skinName);
    if (!skin) return out({ ready: false, reason: 'missing-file', skin: skinName, variant });
    let hash = '';
    try {
      hash = crypto.createHash('sha256').update(await fsp.readFile(skin.path)).digest('hex');
    } catch {
      return out({ ready: false, reason: 'missing-file', skin: skinName, variant });
    }
    const publicVariant = mp.variant === 'slim' ? 'slim' : 'classic';
    if (mp.hash !== hash || publicVariant !== variant) {
      return out({ ready: false, reason: 'stale', skin: skinName, variant });
    }
    return out({
      ready: true,
      skin: skinName,
      variant: publicVariant,
      url: mp.url,
      uuid: mp.uuid || '',
      at: mp.at || 0,
      command: `/skin url "${mp.url}" ${publicVariant}`
    });
  });

  wire('skins:catalogStatus', async () => {
    const account = await S.accounts.getActive();
    try { await S.skinRegistry.refreshIfStale({ timeoutMs: 6000 }); } catch { /* usa o cache */ }
    return S.skinRegistry.status(account);
  });

  wire('skins:refreshCatalog', async () => {
    const account = await S.accounts.getActive();
    await S.skinRegistry.refresh({ timeoutMs: 10000 });
    return S.skinRegistry.status(account);
  });

  wire('skins:publishCatalog', async () => {
    const account = await S.accounts.getActive();
    if (!account) throw new Error('Adicione uma conta offline antes de publicar a skin.');
    if (account.type === 'msa') throw new Error('Contas originais já têm a skin na Mojang; o catálogo é para contas offline.');
    const skinName = account.skin && account.skin.name;
    if (!skinName) throw new Error('Aplique uma skin à conta ativa primeiro.');
    const local = await S.skins.listLocal();
    const skin = local.find(s => s.name === skinName);
    if (!skin) throw new Error('A skin ativa não foi encontrada no disco. Aplique outra skin.');
    const variant = account.skin.variant === 'slim' ? 'slim' : 'classic';
    const info = await S.skins.ensureMultiplayerSkin(skin.path, variant);
    await S.accounts.setSkinMultiplayer(info);
    const updated = await S.accounts.getActive();
    const entry = S.skinRegistry.addPending(updated);
    const issueUrl = S.skinRegistry.buildIssueUrl(updated);
    if (!entry || !issueUrl) throw new Error('Não foi possível preparar a publicação da skin.');
    let opened = false;
    try {
      await shell.openExternal(issueUrl);
      opened = true;
    } catch { /* a interface mostra o link para copiar */ }
    sendLog(`[skins] publicação da skin de ${updated.username} ${opened ? 'aberta no navegador' : 'pronta'}: ${issueUrl}`);
    return {
      ...info,
      username: updated.username,
      skin: skinName,
      variant,
      entry,
      issueUrl,
      opened,
      catalog: S.skinRegistry.status(updated)
    };
  });

  wire('skins:catalogData', async () => {
    const account = await S.accounts.getActive();
    return S.skinRegistry.buildIssueJson(account);
  });
  wire('skins:openSkinsRestorer', async () => {
    await shell.openExternal('https://skinsrestorer.net/docs/installation');
    return true;
  });
  wire('skins:fetchOf', ({ uuid }) => S.skins.fetchSkinOf(uuid));
  wire('skins:readDataUrl', async ({ filePath }) => {
    const raw = String(filePath || '');
    if (!raw) return '';
    const p = path.resolve(raw);
    const root = path.resolve(S.skins.skinsDir);
    const rel = path.relative(root, p);
    if (rel.startsWith('..') || path.isAbsolute(rel) || !/\.png$/i.test(p)) {
      throw new Error('Caminho de skin inválido');
    }
    const buf = await require('fs/promises').readFile(p);
    return 'data:image/png;base64,' + buf.toString('base64');
  });

  // ---- instâncias ----
  wire('instances:list', () => S.instances.list());
  wire('instances:create', (input) => exclusive(async () => {
    const data = (input && typeof input === 'object') ? input : {};
    const baseGame = String(data.baseGame || '').trim();
    if (!baseGame) throw new Error('Escolha a versão do Minecraft.');
    if (!/^[\w.+\-]+$/.test(baseGame)) throw new Error('Versão do Minecraft inválida.');
    const name = cleanName(data.name);
    if (!name) throw new Error('Dê um nome para a instância.');
    const existing = await S.instances.list();
    if (existing.some(i => String(i.name || '').toLowerCase() === name.toLowerCase())) {
      throw new Error('Já existe uma instância com esse nome.');
    }
    const loader = (!data.loader || data.loader === 'vanilla') ? null : String(data.loader);
    if (loader && !['fabric', 'forge', 'neoforge', 'quilt'].includes(loader)) {
      throw new Error('Mod loader inválido: ' + loader);
    }

    let versionId = baseGame;
    if (loader) {
      const installed = await S.loaders.install(loader, baseGame, data.loaderVersion || null);
      versionId = installed.id;
    } else {
      await S.installer.installVanilla(baseGame);
    }
    return S.instances.create({
      name,
      versionId,
      baseGame,
      loader,
      loaderVersion: data.loaderVersion || null,
      icon: data.icon
    });
  }));
  wire('instances:remove', async ({ id }) => {
    if (busy) throw new Error('Aguarde a instalação terminar antes de remover uma instância.');
    if (S.mods && S.mods.hasActive()) throw new Error('Aguarde os downloads da aba Mods terminarem antes de remover uma instância.');
    if (S.launcher.getState().running) throw new Error('Feche o jogo antes de remover uma instância.');
    return S.instances.remove(id);
  });
  wire('instances:launch', ({ id, ...opts } = {}) => exclusive(async () => {
    const inst = await S.instances.get(id);
    if (!inst) throw new Error('Instância não encontrada.');
    const result = await startGame(inst.versionId, { ...opts, gameDir: S.instances.gameDir(inst.id), instanceId: inst.id });
    await S.instances.touch(inst.id);
    return result;
  }));
  wire('instances:openDir', async ({ id }) => {
    const inst = await S.instances.get(id);
    if (!inst) throw new Error('Instância não encontrada.');
    const dir = S.instances.gameDir(inst.id);
    fs.mkdirSync(path.join(dir, 'mods'), { recursive: true });
    shell.openPath(dir);
    return dir;
  });

  // ---- mods / conteúdo (assíncrono no processo principal) ----
  wire('mods:search', (input) => S.mods.search(input || {}));
  wire('mods:versions', (input) => S.mods.versions(input || {}));
  wire('mods:install', (input) => {
    if (busy) throw new Error('Aguarde a instalação atual terminar antes de baixar conteúdo.');
    return S.mods.install(input || {});
  });
  wire('mods:jobs', () => S.mods.listJobs());
  wire('mods:cancel', ({ id } = {}) => S.mods.cancel(id));
  wire('mods:installed', ({ instanceId } = {}) => S.mods.installed(instanceId));
  wire('mods:remove', (input) => {
    const st = S.launcher.getState();
    if (st.running && st.instanceId && st.instanceId === (input && input.instanceId)) {
      throw new Error('Feche o jogo desta instância antes de remover conteúdo.');
    }
    return S.mods.remove(input || {});
  });
  wire('mods:openDir', async ({ instanceId } = {}) => {
    const inst = await S.instances.get(instanceId);
    if (!inst) throw new Error('Instância não encontrada.');
    const dir = path.join(S.instances.gameDir(inst.id), 'mods');
    fs.mkdirSync(dir, { recursive: true });
    shell.openPath(dir);
    return dir;
  });

  // ---- jogar ----
  wire('game:launch', (opts) => exclusive(() => startGame(opts && opts.versionId, opts || {})));
  wire('game:stop', () => S.launcher.stop());
  wire('game:state', () => S.launcher.getState());

  // ---- config ----
  wire('settings:get', () => normalizeSettings(readSettings()));
  wire('settings:set', (input) => {
    if (S.launcher.getState().running) throw new Error('Feche o jogo antes de alterar as configurações.');
    if (busy) throw new Error('Aguarde a instalação terminar antes de alterar as configurações.');
    const before = ROOT();
    const beforeSettings = normalizeSettings(readSettings());
    const beforePref = beforeSettings.discordRpc;
    const next = normalizeSettings(input);
    const nextCustom = (next.installDir && isDirectory(next.installDir)) ? next.installDir : null;
    if (S.mods && S.mods.hasActive() && (nextCustom || defaultRoot()) !== before) {
      throw new Error('Aguarde os downloads da aba Mods terminarem antes de trocar a pasta de instalação.');
    }
    fs.mkdirSync(defaultRoot(), { recursive: true });
    fs.writeFileSync(settingsFile(), JSON.stringify(next, null, 2));
    customRoot = nextCustom;
    if (next.javaPath !== beforeSettings.javaPath) javaListCache = { at: 0, value: null };
    if (ROOT() !== before) buildServices(); // nova pasta: recria os serviços na hora, sem reiniciar
    if (next.autoLaunch !== beforeSettings.autoLaunch) {
      try { applyAutoLaunch(next.autoLaunch); } catch (err) { bootLog('[autoLaunch] ' + ((err && err.message) || err)); }
    }
    if (next.updateChannel !== beforeSettings.updateChannel) {
      try { updater.setChannel(next.updateChannel); } catch { /* ignora */ }
    }
    if (next.discordRpc !== beforePref && RPC) {
      if (next.discordRpc === 'on') {
        RPC.connect().catch((err) => bootLog('[discord] ' + ((err && err.message) || err)));
      } else {
        clearDiscordRetry();
        RPC.disconnect().catch(() => {});
      }
    }
    return next;
  });

  // ---- Discord Rich Presence ----
  wire('rpc:status', () => RPC.status());
  wire('rpc:connect', async () => {
    const st = await RPC.connect();
    saveDiscordPreference('on');
    clearDiscordRetry();
    return st;
  });
  wire('rpc:disconnect', async () => {
    clearDiscordRetry();
    saveDiscordPreference('off');
    const st = await RPC.disconnect();
    return st;
  });
  wire('rpc:preference', async (pref) => {
    const value = saveDiscordPreference(pref);
    clearDiscordRetry();
    if (value === 'on') {
      try {
        await RPC.connect();
      } catch (err) {
        scheduleDiscordRetry();
        return { preference: value, status: RPC.status(), error: String((err && err.message) || err) };
      }
    } else {
      await RPC.disconnect();
    }
    return { preference: value, status: RPC.status() };
  });
  wire('rpc:set-tab', ({ tab } = {}) => { RPC.setTab(tab); return true; });
  wire('rpc:open-discord', async () => {
    try { await shell.openExternal('discord://'); } catch { await shell.openExternal('https://discord.com/app'); }
    return true;
  });
  wire('paths:pickInstallDir', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: 'Escolha onde instalar as versões do Minecraft',
      properties: ['openDirectory', 'createDirectory']
    });
    if (r.canceled || !r.filePaths.length) return null;
    return r.filePaths[0];
  });

  wire('paths:openRoot', () => { shell.openPath(ROOT()); return true; });
  wire('paths:openGameDir', async ({ versionId }) => {
    let dir = path.join(ROOT(), 'game');
    if (versionId) {
      const owners = (await S.instances.list())
        .filter(inst => String(inst.versionId || '') === String(versionId))
        .sort((a, b) => (Number(b.lastPlayedAt) || 0) - (Number(a.lastPlayedAt) || 0)
          || (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
      if (owners.length) {
        dir = S.instances.gameDir(owners[0].id);
      } else {
        const v = await S.versions.resolve(versionId);
        dir = S.launcher.gameDirFor(v);
      }
    }
    const mods = path.join(dir, 'mods');
    fs.mkdirSync(mods, { recursive: true });
    shell.openPath(mods);
    return mods;
  });
  wire('app:info', () => ({
    version: app.getVersion(),
    isPrerelease: /-(beta|rc|alpha)/i.test(String(app.getVersion())),
    root: ROOT(),
    defaultRoot: defaultRoot(),
    platform: process.platform,
    arch: process.arch,
    packaged: app.isPackaged,
    repo: 'ZickLabs/zick-launcher',
    site: 'https://zicklabs.github.io/zick-launcher-site/'
  }));
  wire('app:copyText', ({ text } = {}) => { clipboard.writeText(String(text || '')); return true; });
  wire('system:info', () => {
    const cpus = os.cpus() || [];
    return {
      totalMemMb: Math.round(os.totalmem() / 1048576),
      freeMemMb: Math.round(os.freemem() / 1048576),
      cpuCount: cpus.length,
      cpuModel: (cpus[0] && cpus[0].model) || 'CPU',
      platform: process.platform,
      arch: process.arch
    };
  });
  wire('display:info', () => {
    let target = screen.getPrimaryDisplay();
    try {
      if (win && !win.isDestroyed()) target = screen.getDisplayMatching(win.getBounds()) || target;
    } catch {}
    const size = target.size || {};
    const work = target.workAreaSize || size;
    const scale = Number(target.scaleFactor) || 1;
    const workWidth = Math.round(Number(work.width) || 0);
    const workHeight = Math.round(Number(work.height) || 0);
    const recommended = recommendResolution({ workWidth, workHeight });
    const nativeWidth = Math.round((Number(size.width) || 0) * scale);
    const nativeHeight = Math.round((Number(size.height) || 0) * scale);
    bootLog(`monitor: ${nativeWidth}x${nativeHeight} @${Math.round(scale * 100)}% · útil ${workWidth}x${workHeight}` +
      (recommended ? ` · rec ${recommended.width}x${recommended.height}` : ''));
    return {
      width: Math.round(Number(size.width) || 0),
      height: Math.round(Number(size.height) || 0),
      workWidth,
      workHeight,
      scaleFactor: scale,
      nativeWidth,
      nativeHeight,
      displayCount: screen.getAllDisplays().length,
      recommended
    };
  });

  // ---- janela sem moldura ----
  wire('window:minimize', () => { if (win && !win.isDestroyed()) win.minimize(); return true; });
  wire('window:maximize', () => {
    if (!win || win.isDestroyed()) return false;
    if (win.isMaximized()) win.unmaximize(); else win.maximize();
    return win.isMaximized();
  });
  wire('window:close', () => { if (win && !win.isDestroyed()) win.close(); return true; });
  wire('window:isMaximized', () => !!(win && !win.isDestroyed() && win.isMaximized()));

  // ---- inicialização automática ----
  wire('app:autoLaunch:get', () => autoLaunchStatus());
  wire('app:autoLaunch:set', ({ enabled } = {}) => applyAutoLaunch(!!enabled));

  // ---- instâncias: editar, duplicar, mundos e capturas ----
  wire('instances:update', ({ id, ...patch } = {}) => S.instances.update(id, patch));
  wire('instances:duplicate', async ({ id } = {}) => {
    if (busy) throw new Error('Aguarde a instalação terminar antes de duplicar uma instância.');
    if (S.launcher.getState().running) throw new Error('Feche o jogo antes de duplicar uma instância.');
    return S.instances.duplicate(id);
  });
  wire('instances:worlds', async ({ id } = {}) => {
    const inst = await S.instances.get(id);
    if (!inst) throw new Error('Instância não encontrada.');
    const base = S.instances.gameDir(inst.id);
    const saves = path.join(base, 'saves');
    let entries = [];
    try { entries = await fsp.readdir(saves, { withFileTypes: true }); } catch { return { worlds: [] }; }
    const worlds = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const dir = path.join(saves, entry.name);
      let st = null;
      try { st = await fsp.stat(path.join(dir, 'level.dat')); } catch { continue; }
      let icon = '';
      try {
        const iconPath = path.join(dir, 'icon.png');
        const iconStat = await fsp.stat(iconPath);
        if (iconStat.size <= 2 * 1024 * 1024) {
          icon = 'data:image/png;base64,' + (await fsp.readFile(iconPath)).toString('base64');
        }
      } catch { /* mundo sem ícone */ }
      let folderStat = null;
      try { folderStat = await fsp.stat(dir); } catch { /* ignora */ }
      worlds.push({
        name: entry.name,
        folder: entry.name,
        icon,
        lastPlayed: st ? st.mtimeMs : 0,
        modified: folderStat ? folderStat.mtimeMs : (st ? st.mtimeMs : 0)
      });
    }
    worlds.sort((a, b) => b.modified - a.modified);
    return { worlds };
  });
  wire('instances:screenshots', async ({ id } = {}) => {
    const inst = await S.instances.get(id);
    if (!inst) throw new Error('Instância não encontrada.');
    const base = S.instances.gameDir(inst.id);
    const folder = path.join(base, 'screenshots');
    let entries = [];
    try { entries = await fsp.readdir(folder, { withFileTypes: true }); } catch { return { screenshots: [] }; }
    const screenshots = [];
    for (const entry of entries) {
      if (!entry.isFile() || !/\.(png|jpe?g|webp)$/i.test(entry.name)) continue;
      let st = null;
      try { st = await fsp.stat(path.join(folder, entry.name)); } catch { continue; }
      screenshots.push({
        name: entry.name,
        path: 'screenshots/' + entry.name,
        size: st.size,
        modified: st.mtimeMs
      });
    }
    screenshots.sort((a, b) => b.modified - a.modified);
    return { screenshots };
  });
  wire('instances:readImage', async ({ id, path: rel } = {}) => {
    const inst = await S.instances.get(id);
    if (!inst) throw new Error('Instância não encontrada.');
    const full = safeRelative(S.instances.gameDir(inst.id), rel);
    if (!/\.(png|jpe?g|webp)$/i.test(full)) throw new Error('Formato de imagem inválido.');
    const st = await fsp.stat(full);
    if (st.size > 30 * 1024 * 1024) throw new Error('Imagem muito grande.');
    const ext = path.extname(full).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    return 'data:' + mime + ';base64,' + (await fsp.readFile(full)).toString('base64');
  });
  wire('instances:openSubdir', async ({ id, subdir } = {}) => {
    const inst = await S.instances.get(id);
    if (!inst) throw new Error('Instância não encontrada.');
    const sub = String(subdir || '').replace(/\\/g, '/');
    if (!INSTANCE_SUBDIRS.has(sub)) throw new Error('Pasta inválida.');
    const dir = sub ? safeRelative(S.instances.gameDir(inst.id), sub) : S.instances.gameDir(inst.id);
    await fsp.mkdir(dir, { recursive: true });
    await shell.openPath(dir);
    return dir;
  });
  wire('instances:openFile', async ({ id, path: rel } = {}) => {
    const inst = await S.instances.get(id);
    if (!inst) throw new Error('Instância não encontrada.');
    const full = safeRelative(S.instances.gameDir(inst.id), rel);
    const st = await fsp.stat(full);
    if (st.isDirectory()) { await shell.openPath(full); return true; }
    shell.showItemInFolder(full);
    return true;
  });

  // ---- conteúdo: ativar/desativar sem apagar ----
  wire('mods:toggle', (input) => S.mods.setEnabled(input || {}));

  // ---- Java personalizado ----
  wire('java:list', () => javaList());
  wire('java:pick', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: 'Escolha o java.exe que o Zick Launcher deve usar',
      properties: ['openFile'],
      filters: [{ name: 'Java', extensions: process.platform === 'win32' ? ['exe'] : ['*'] }]
    });
    if (r.canceled || !r.filePaths.length) return null;
    const javaExe = r.filePaths[0];
    let major = null;
    try { major = await S.java.detectMajor(javaExe); } catch { /* não é um Java válido */ }
    if (!major) throw new Error('Esse arquivo não parece ser um Java válido.');
    return { path: javaExe, major };
  });
  wire('java:inspect', async ({ path: javaExe } = {}) => {
    const value = String(javaExe || '').trim();
    if (!value || !fs.existsSync(value)) throw new Error('Arquivo de Java não encontrado.');
    const major = await S.java.detectMajor(value);
    if (!major) throw new Error('Esse arquivo não parece ser um Java válido.');
    return { path: value, major };
  });

  // ---- novidades ----
  wire('news:list', ({ force } = {}) => fetchNews(!!force));

  // ---- armazenamento ----
  wire('storage:info', () => storageInfo());

  // ---- links externos ----
  wire('app:openUrl', async ({ url } = {}) => {
    const value = String(url || '').trim();
    if (!/^https?:\/\//i.test(value)) throw new Error('Link inválido.');
    await shell.openExternal(value);
    return true;
  });

  // ---- logs ----
  wire('game:logs', () => logHistory.slice(-1500));

  // ---- atualizações ----
  wire('update:status', () => updater.getUpdateStatus());
  wire('update:check', () => updater.checkForUpdates());
  wire('update:channel', ({ channel } = {}) => updater.setChannel(channel));

  createWindow();
  updater.initUpdater({
    log: sendLog,
    onStatus: (st) => sendToRenderer('zick:update-status', st),
    isGameRunning: () => !!(S && S.launcher && S.launcher.getState().running),
    allowPrerelease: normalizeSettings(readSettings()).updateChannel === 'beta',
    channel: normalizeSettings(readSettings()).updateChannel
  });
  // Preferência "conectar automaticamente": tenta assim que a janela abre e,
  // se o Discord ainda não estiver aberto, tenta de novo a cada 30 s.
  try {
    if (normalizeSettings(readSettings()).discordRpc === 'on') {
      setTimeout(() => {
        if (!RPC || RPC.connected) return;
        RPC.connect().catch((err) => {
          bootLog('[discord] conexão automática falhou: ' + ((err && err.message) || err));
          scheduleDiscordRetry();
        });
      }, 2200);
    }
  } catch { /* ignora */ }
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

// Sem tray: quando todas as janelas fecham, encerra de verdade.
app.on('window-all-closed', () => { app.quit(); });

app.on('will-quit', () => {
  clearDiscordRetry();
  try { if (RPC) RPC.destroy(); } catch { /* ignora */ }
  try { if (S && S.skinServer) S.skinServer.stop(); } catch { /* ignora */ }
});
