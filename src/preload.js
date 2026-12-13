// Zick Launcher - preload: ponte segura renderer -> main
const { contextBridge, ipcRenderer } = require('electron');

const call = (channel, payload) => ipcRenderer.invoke(channel, payload).then(r => {
  if (!r || r.ok !== true) throw new Error(r && r.error || 'erro desconhecido');
  return r.data;
});

const listen = (channel, cb) => {
  const listener = (_e, payload) => { try { cb(payload); } catch { /* ignora */ } };
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

contextBridge.exposeInMainWorld('zick', {
  // versões
  listLocalVersions: () => call('versions:list'),
  listRemoteVersions: (includeSnapshots) => call('versions:remote', { includeSnapshots: !!includeSnapshots }),
  removeVersion: (id) => call('versions:remove', { id }),

  // instalação (vanilla)
  installVersion: (id) => call('install:version', { id }),

  // loaders (fabric | forge | neoforge | quilt)
  listLoaderVersions: (loader, gameVersion) => call('loaders:list', { loader, gameVersion }),
  installLoader: (loader, gameVersion, loaderVersion) => call('loaders:install', { loader, gameVersion, loaderVersion }),

  // instâncias
  listInstances: () => call('instances:list'),
  createInstance: (data) => call('instances:create', data),
  updateInstance: (id, patch) => call('instances:update', { ...(patch || {}), id }),
  duplicateInstance: (id) => call('instances:duplicate', { id }),
  removeInstance: (id) => call('instances:remove', { id }),
  launchInstance: (id, opts) => call('instances:launch', { ...(opts || {}), id }),
  openInstanceDir: (id) => call('instances:openDir', { id }),
  openInstanceSubdir: (id, subdir) => call('instances:openSubdir', { id, subdir }),
  openInstanceFile: (id, path) => call('instances:openFile', { id, path }),
  instanceWorlds: (id) => call('instances:worlds', { id }),
  instanceScreenshots: (id) => call('instances:screenshots', { id }),
  readInstanceImage: (id, path) => call('instances:readImage', { id, path }),

  // mods / conteúdo (Modrinth + CurseForge)
  searchMods: (input) => call('mods:search', input || {}),
  listModVersions: (input) => call('mods:versions', input || {}),
  installMod: (input) => call('mods:install', input || {}),
  listModJobs: () => call('mods:jobs'),
  cancelModJob: (id) => call('mods:cancel', { id }),
  listInstanceContent: (instanceId) => call('mods:installed', { instanceId }),
  removeInstanceContent: (input) => call('mods:remove', input || {}),
  toggleInstanceContent: (input) => call('mods:toggle', input || {}),
  openInstanceContentDir: (instanceId) => call('mods:openDir', { instanceId }),

  // java
  javaStatus: () => call('java:status'),
  javaEnsure: (major) => call('java:ensure', { major }),
  javaList: () => call('java:list'),
  javaPick: () => call('java:pick'),
  javaInspect: (path) => call('java:inspect', { path }),

  // contas
  listAccounts: () => call('accounts:list'),
  addOfflineAccount: (name) => call('accounts:addOffline', { name }),
  removeAccount: (id) => call('accounts:remove', { id }),
  setActiveAccount: (id) => call('accounts:setActive', { id }),

  // skins
  listSkins: () => call('skins:list'),
  saveSkin: (name, pngBase64) => call('skins:save', { name, pngBase64 }),
  removeSkin: (name) => call('skins:remove', { name }),
  applySkin: (name, variant) => call('skins:apply', { name, variant }),
  skinCloudStatus: () => call('skins:cloudStatus'),
  skinCloudLogin: () => call('skins:cloudLogin'),
  skinCloudLogout: () => call('skins:cloudLogout'),
  skinCloudPublish: () => call('skins:cloudPublish'),
  prepareSkinMultiplayer: (opts) => call('skins:prepareMultiplayer', opts || {}),
  skinMultiplayerStatus: () => call('skins:multiplayerStatus'),
  skinCatalogStatus: () => call('skins:catalogStatus'),
  refreshSkinCatalog: () => call('skins:refreshCatalog'),
  publishSkinCatalog: () => call('skins:publishCatalog'),
  skinCatalogData: () => call('skins:catalogData'),
  openSkinsRestorer: () => call('skins:openSkinsRestorer'),
  fetchSkinOf: (uuid) => call('skins:fetchOf', { uuid }),
  readSkinDataUrl: (filePath) => call('skins:readDataUrl', { filePath }),
  readFileAsDataUrl: (filePath) => call('skins:readDataUrl', { filePath }).then(dataUrl => ({ ok: !!dataUrl, dataUrl: dataUrl || '' })).catch(err => ({ ok: false, error: err.message })),

  // jogo
  launchGame: (opts) => call('game:launch', opts),
  stopGame: () => call('game:stop'),
  gameState: () => call('game:state'),
  gameLogs: () => call('game:logs'),

  // configurações
  getSettings: () => call('settings:get'),
  saveSettings: (s) => call('settings:set', s),
  pickInstallDir: () => call('paths:pickInstallDir'),

  // janela
  windowMinimize: () => call('window:minimize'),
  windowMaximize: () => call('window:maximize'),
  windowClose: () => call('window:close'),
  windowIsMaximized: () => call('window:isMaximized'),

  // inicialização automática
  autoLaunchStatus: () => call('app:autoLaunch:get'),
  setAutoLaunch: (enabled) => call('app:autoLaunch:set', { enabled: !!enabled }),

  // util
  openRoot: () => call('paths:openRoot'),
  openGameDir: (versionId) => call('paths:openGameDir', { versionId }),
  openUrl: (url) => call('app:openUrl', { url }),
  appInfo: () => call('app:info'),
  copyText: (text) => call('app:copyText', { text }),
  systemInfo: () => call('system:info'),
  displayInfo: () => call('display:info'),
  storageInfo: () => call('storage:info'),
  newsList: (force) => call('news:list', { force: !!force }),

  // atualizações
  updateStatus: () => call('update:status'),
  checkForUpdates: () => call('update:check'),
  setUpdateChannel: (channel) => call('update:channel', { channel }),

  // Discord Rich Presence
  discordStatus: () => call('rpc:status'),
  discordConnect: () => call('rpc:connect'),
  discordDisconnect: () => call('rpc:disconnect'),
  setDiscordPreference: (pref) => call('rpc:preference', pref),
  setDiscordTab: (tab) => call('rpc:set-tab', { tab }),
  openDiscord: () => call('rpc:open-discord'),

  // eventos
  onProgress: (cb) => listen('zick:progress', cb),
  onLog: (cb) => listen('zick:log', cb),
  onGameState: (cb) => listen('zick:game-state', cb),
  onModsProgress: (cb) => listen('zick:mods-progress', cb),
  onUpdateStatus: (cb) => listen('zick:update-status', cb),
  onDiscordStatus: (cb) => listen('zick:discord-status', cb),
  onSkinCloud: (cb) => listen('zick:skin-cloud', cb),
  onWindowMaximized: (cb) => listen('zick:window-maximized', cb)
});
