// SamuLauncher - atualizador automÃ¡tico (GitHub Releases + electron-updater).
// Verifica uma nova versÃ£o ao abrir o launcher, baixa o instalador e reinicia.
const { app } = require('electron');

let autoUpdater = null;
let ready = false;
let status = { state: 'idle' };
let emit = () => {};
let log = () => {};
let isGameRunning = () => false;
let installTimer = null;

function setStatus(patch) {
  status = { ...status, ...patch, at: Date.now() };
  try { emit(status); } catch { /* ignora */ }
}

function friendlyError(err) {
  const raw = String((err && err.message) || err || '');
  if (/net::|ENOTFOUND|ECONN|ETIMEDOUT|socket hang up/i.test(raw)) {
    return 'Sem conexÃ£o com o GitHub. A verificaÃ§Ã£o serÃ¡ tentada novamente na prÃ³xima abertura.';
  }
  if (/404|latest\.yml/i.test(raw)) {
    return 'Release de atualizaÃ§Ã£o nÃ£o encontrada no repositÃ³rio.';
  }
  return raw.slice(0, 220) || 'Falha ao verificar atualizaÃ§Ãµes.';
}

function initUpdater(options = {}) {
  if (ready) return getUpdateStatus();
  emit = typeof options.onStatus === 'function' ? options.onStatus : () => {};
  log = typeof options.log === 'function' ? options.log : () => {};
  isGameRunning = typeof options.isGameRunning === 'function' ? options.isGameRunning : () => false;

  if (!app.isPackaged) {
    setStatus({ state: 'disabled', message: 'AtualizaÃ§Ãµes automÃ¡ticas disponÃ­veis apenas na versÃ£o instalada.' });
    return getUpdateStatus();
  }

  try {
    ({ autoUpdater } = require('electron-updater'));
  } catch (err) {
    setStatus({ state: 'error', message: 'Atualizador indisponÃ­vel: ' + friendlyError(err) });
    log('[updater] electron-updater ausente: ' + ((err && err.message) || err));
    return getUpdateStatus();
  }

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;
  autoUpdater.logger = {
    info: (m) => log('[updater] ' + m),
    warn: (m) => log('[updater] ' + m),
    error: (m) => log('[updater] erro: ' + m),
    debug: () => {}
  };

  autoUpdater.on('checking-for-update', () => {
    setStatus({ state: 'checking', message: 'Buscando novas versÃµes...' });
  });

  autoUpdater.on('update-available', (info) => {
    setStatus({ state: 'available', version: info && info.version, message: 'Nova versÃ£o encontrada. Baixando...' });
  });

  autoUpdater.on('update-not-available', () => {
    setStatus({ state: 'current', version: app.getVersion(), message: 'VocÃª estÃ¡ na versÃ£o mais recente.' });
  });

  autoUpdater.on('download-progress', (p) => {
    setStatus({
      state: 'downloading',
      percent: Math.max(0, Math.min(100, Number(p && p.percent) || 0)),
      bytesPerSecond: Number(p && p.bytesPerSecond) || 0,
      transferred: Number(p && p.transferred) || 0,
      total: Number(p && p.total) || 0
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    setStatus({ state: 'ready', version: info && info.version, percent: 100 });
    log('[updater] atualizaÃ§Ã£o baixada: v' + ((info && info.version) || '?'));
    const tryInstall = () => {
      if (isGameRunning()) {
        // NÃ£o fecha o launcher no meio de uma partida; tenta de novo em seguida.
        installTimer = setTimeout(tryInstall, 20000);
        setStatus({ state: 'ready', version: info && info.version, waiting: true });
        return;
      }
      try {
        log('[updater] reiniciando para instalar a atualizaÃ§Ã£o...');
        autoUpdater.quitAndInstall(true, true);
      } catch (err) {
        log('[updater] falha ao instalar: ' + ((err && err.message) || err));
        setStatus({ state: 'error', message: friendlyError(err) });
      }
    };
    if (installTimer) clearTimeout(installTimer);
    installTimer = setTimeout(tryInstall, 4500);
  });

  autoUpdater.on('error', (err) => {
    log('[updater] ' + ((err && err.stack) || err));
    setStatus({ state: 'error', message: friendlyError(err) });
  });

  ready = true;
  // Deixa a interface carregar antes de consultar o GitHub.
  setTimeout(() => { checkForUpdates().catch(() => {}); }, 3200);
  return getUpdateStatus();
}

async function checkForUpdates() {
  if (!ready) return getUpdateStatus();
  try {
    setStatus({ state: 'checking', message: 'Buscando novas versÃµes...' });
    await autoUpdater.checkForUpdates();
  } catch (err) {
    log('[updater] verificaÃ§Ã£o falhou: ' + ((err && err.message) || err));
    setStatus({ state: 'error', message: friendlyError(err) });
  }
  return getUpdateStatus();
}

function getUpdateStatus() {
  return status;
}

module.exports = { initUpdater, checkForUpdates, getUpdateStatus };

