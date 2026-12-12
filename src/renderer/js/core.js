// Zick Launcher - núcleo da interface
(function () {
  'use strict';

  const api = window.zick;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const icons = window.ZickIcons;

  const DEFAULT_SKIN = (window.ZickDefaultSkins && window.ZickDefaultSkins.steve)
    || (window.SamuDefaultSkins && window.SamuDefaultSkins.steve)
    || '';

  const state = {
    app: null,
    settings: null,
    system: null,
    display: null,
    java: null,
    discord: null,
    update: null,
    accounts: [],
    activeAccountId: null,
    activeAccount: null,
    instances: [],
    activeInstanceId: localStorage.getItem('zick.instance') || null,
    skins: [],
    game: { running: false },
    progress: null,
    logs: [],
    news: null,
    page: 'home',
    pageOptions: {},
    loadedAt: Date.now()
  };

  const pages = Object.create(null);
  const actions = new Map();
  const imageCache = new Map();
  const headCache = new Map();
  const skinDataCache = new Map();
  let pageToken = 0;
  let currentPage = null;
  let progressHideTimer = null;

  /* ---------------- utilidades ---------------- */

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function icon(name, size, cls) {
    return icons.svg(name, size || 20, cls || '');
  }

  function fmtBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1).replace('.', ',') + ' KB';
    if (n < 1024 * 1024 * 1024) return (n / (1024 * 1024)).toFixed(1).replace('.', ',') + ' MB';
    return (n / (1024 * 1024 * 1024)).toFixed(2).replace('.', ',') + ' GB';
  }

  function fmtNumber(value) {
    return new Intl.NumberFormat('pt-BR').format(Number(value) || 0);
  }

  function fmtDate(value) {
    if (!value) return '—';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function fmtRelative(value) {
    if (!value) return 'nunca';
    const t = typeof value === 'number' ? value : new Date(value).getTime();
    if (!Number.isFinite(t)) return 'nunca';
    const diff = Date.now() - t;
    if (diff < 60 * 1000) return 'agora mesmo';
    if (diff < 60 * 60 * 1000) return `há ${Math.floor(diff / 60000)} min`;
    if (diff < 24 * 60 * 60 * 1000) return `há ${Math.floor(diff / 3600000)} h`;
    if (diff < 7 * 24 * 60 * 60 * 1000) return `há ${Math.floor(diff / 86400000)} dias`;
    return fmtDate(t);
  }

  function fmtPlaytime(ms) {
    const total = Math.max(0, Number(ms) || 0);
    if (!total) return 'Ainda não jogou';
    const minutes = Math.floor(total / 60000);
    const hours = Math.floor(minutes / 60);
    if (hours > 0) return `${hours} h ${minutes % 60} min`;
    if (minutes > 0) return `${minutes} min`;
    return 'menos de 1 min';
  }

  const LOADER_LABEL = { vanilla: 'Vanilla', fabric: 'Fabric', forge: 'Forge', neoforge: 'NeoForge', quilt: 'Quilt' };
  const ICON_MAP = {
    '🧱': 'grass', '⛏️': 'pickaxe', '🌿': 'cherry', '🔥': 'nether', '⚙️': 'enchant',
    '🧪': 'potion', '🐉': 'dragon', '🌌': 'night', '🍀': 'island', '💎': 'sword'
  };
  const ICON_OPTIONS = [
    { value: '🧱', label: 'Bloco', asset: 'grass' },
    { value: '⛏️', label: 'Picareta', asset: 'pickaxe' },
    { value: '🌿', label: 'Natureza', asset: 'cherry' },
    { value: '🔥', label: 'Nether', asset: 'nether' },
    { value: '⚙️', label: 'Técnico', asset: 'enchant' },
    { value: '🧪', label: 'Poção', asset: 'potion' },
    { value: '🐉', label: 'Dragão', asset: 'dragon' },
    { value: '🌌', label: 'Noite', asset: 'night' },
    { value: '🍀', label: 'Sorte', asset: 'island' },
    { value: '💎', label: 'Diamante', asset: 'sword' }
  ];

  function loaderLabel(loader) {
    const key = String(loader || 'vanilla').toLowerCase();
    return LOADER_LABEL[key] || key;
  }

  function instanceIconName(value) {
    const raw = String(value == null ? '' : value);
    return ICON_MAP[raw] || (ICON_OPTIONS.some(i => i.value === raw) ? (ICON_OPTIONS.find(i => i.value === raw) || {}).asset : 'grass') || 'grass';
  }

  function instanceIconSrc(value) {
    return 'assets/icons/instances/' + instanceIconName(value) + '.png';
  }

  function instanceLabel(inst) {
    if (!inst) return 'Nenhuma instância';
    return inst.name || 'Instância';
  }

  function getActiveInstance() {
    return state.instances.find(i => i.id === state.activeInstanceId) || state.instances[0] || null;
  }

  function getActiveAccount() {
    return state.activeAccount || state.accounts.find(a => a.id === state.activeAccountId) || null;
  }

  function setActiveInstance(id, opts = {}) {
    state.activeInstanceId = id || null;
    try {
      if (id) localStorage.setItem('zick.instance', id);
      else localStorage.removeItem('zick.instance');
    } catch { /* ignora */ }
    renderSidebar();
    if (opts.navigate) navigate('instance', { id });
  }

  function setAccounts(data) {
    const list = Array.isArray(data) ? data : (data && data.accounts) || [];
    state.accounts = list;
    state.activeAccountId = (data && data.activeId) || (list[0] && list[0].id) || null;
    state.activeAccount = list.find(a => a.id === state.activeAccountId) || list[0] || null;
    if (state.activeAccount && !state.activeAccountId) state.activeAccountId = state.activeAccount.id;
    renderAccountChip();
    renderSidebar();
  }

  async function refreshAccounts() {
    const data = await api.listAccounts();
    setAccounts(data);
    return data;
  }

  function setInstances(list) {
    state.instances = Array.isArray(list) ? list : [];
    if (state.activeInstanceId && !state.instances.some(i => i.id === state.activeInstanceId)) {
      state.activeInstanceId = null;
    }
    if (!state.activeInstanceId && state.instances.length) {
      const recent = [...state.instances].sort((a, b) => (Number(b.lastPlayedAt) || 0) - (Number(a.lastPlayedAt) || 0));
      state.activeInstanceId = (recent[0] && recent[0].id) || null;
    }
    renderSidebar();
  }

  async function refreshInstances() {
    const list = await api.listInstances();
    setInstances(list);
    return list;
  }

  async function refreshSkins() {
    state.skins = await api.listSkins();
    return state.skins;
  }

  /* ---------------- avatares e skins ---------------- */

  function loadImage(src) {
    if (!src) return Promise.reject(new Error('sem imagem'));
    if (imageCache.has(src)) return imageCache.get(src);
    const promise = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('falha ao carregar imagem'));
      img.src = src;
    });
    imageCache.set(src, promise);
    return promise;
  }

  async function skinDataUrlFor(account) {
    if (!account) return DEFAULT_SKIN;
    const name = account.skin && account.skin.name;
    if (!name) return DEFAULT_SKIN;
    if (skinDataCache.has(name)) return skinDataCache.get(name);
    const entry = state.skins.find(s => s.name === name);
    if (!entry || !entry.path) return DEFAULT_SKIN;
    try {
      const url = await api.readSkinDataUrl(entry.path);
      skinDataCache.set(name, url);
      return url;
    } catch {
      return DEFAULT_SKIN;
    }
  }

  async function headDataUrl(skinUrl) {
    if (!skinUrl) return '';
    if (headCache.has(skinUrl)) return headCache.get(skinUrl);
    const promise = (async () => {
      try {
        const img = await loadImage(skinUrl);
        const canvas = document.createElement('canvas');
        canvas.width = 64;
        canvas.height = 64;
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = false;
        ctx.clearRect(0, 0, 64, 64);
        ctx.drawImage(img, 8, 8, 8, 8, 0, 0, 64, 64);
        ctx.drawImage(img, 40, 8, 8, 8, 0, 0, 64, 64);
        return canvas.toDataURL('image/png');
      } catch {
        return '';
      }
    })();
    headCache.set(skinUrl, promise);
    return promise;
  }

  async function avatarFor(account) {
    const skin = await skinDataUrlFor(account);
    return headDataUrl(skin);
  }

  async function hydrateAvatars(root) {
    const scope = root || document;
    const nodes = $$('[data-avatar]', scope);
    for (const node of nodes) {
      const id = node.getAttribute('data-avatar');
      const account = state.accounts.find(a => a.id === id)
        || (id === 'active' ? getActiveAccount() : null);
      if (!account) {
        node.innerHTML = `<img src="assets/icons/instances/steve.png" alt="">`;
        continue;
      }
      try {
        const url = await avatarFor(account);
        if (url) node.innerHTML = `<img src="${url}" alt="">`;
        else node.innerHTML = `<img src="assets/icons/instances/steve.png" alt="">`;
      } catch { /* mantém placeholder */ }
    }
  }

  function accountChipHtml(account) {
    if (!account) {
      return `<span class="account-chip-empty">${icon('user', 16)}<span>Entrar</span></span>`;
    }
    return `<span class="account-avatar" data-avatar="${esc(account.id)}"><span class="avatar-fallback">${esc(account.username.slice(0, 1).toUpperCase())}</span></span>
      <span class="account-chip-name">${esc(account.username)}</span>
      ${icon('chevronDown', 14, 'account-chevron')}`;
  }

  function renderAccountChip() {
    const chip = $('#account-chip');
    if (!chip) return;
    const account = getActiveAccount();
    chip.innerHTML = accountChipHtml(account);
    hydrateAvatars(chip);
    chip.setAttribute('aria-label', account ? 'Conta: ' + account.username : 'Adicionar conta');
  }

  async function refreshAccountChipOnly() {
    try {
      const data = await api.listAccounts();
      setAccounts(data);
    } catch { /* ignora */ }
  }

  /* ---------------- markdown leve para novidades ---------------- */

  function markdownLite(text) {
    const safe = esc(text || '');
    const lines = safe.split(/\r?\n/);
    let html = '';
    let inList = false;
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) {
        if (inList) { html += '</ul>'; inList = false; }
        continue;
      }
      const heading = line.match(/^(#{1,4})\s+(.*)$/);
      if (heading) {
        if (inList) { html += '</ul>'; inList = false; }
        const level = Math.min(4, heading[1].length) + 2;
        html += `<h${level}>${heading[2]}</h${level}>`;
        continue;
      }
      const bullet = line.match(/^[-*]\s+(.*)$/);
      if (bullet) {
        if (!inList) { html += '<ul>'; inList = true; }
        html += `<li>${inlineMd(bullet[1])}</li>`;
        continue;
      }
      if (inList) { html += '</ul>'; inList = false; }
      html += `<p>${inlineMd(line)}</p>`;
    }
    if (inList) html += '</ul>';
    return html;
  }

  function inlineMd(text) {
    return text
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" data-act="open-url" data-url="$2" rel="noreferrer">$1</a>');
  }

  /* ---------------- toasts, modais e progresso ---------------- */

  function toast(message, type = 'info', timeout = 4200) {
    const root = $('#toast-root');
    if (!root) return;
    const el = document.createElement('div');
    el.className = `toast toast-${type}`;
    const iconName = type === 'error' ? 'alert' : type === 'success' ? 'check' : type === 'warn' ? 'alert' : 'info';
    el.innerHTML = `<span class="toast-ico">${icon(iconName, 18)}</span><span class="toast-msg">${esc(message)}</span><button class="toast-x" aria-label="Fechar">${icon('x', 14)}</button>`;
    root.appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    const remove = () => {
      el.classList.remove('show');
      setTimeout(() => el.remove(), 220);
    };
    const timer = setTimeout(remove, timeout);
    el.querySelector('.toast-x').addEventListener('click', () => { clearTimeout(timer); remove(); });
  }

  function openModal(options = {}) {
    const root = $('#modal-root');
    if (!root) return null;
    const width = Math.min(1080, Math.max(360, Number(options.width) || 560));
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `<div class="modal ${options.className || ''}" style="max-width:${width}px" role="dialog" aria-modal="true" aria-label="${esc(options.title || 'Janela')}">
      <header class="modal-head">
        <div class="modal-heading">
          ${options.eyebrow ? `<span class="modal-eyebrow">${esc(options.eyebrow)}</span>` : ''}
          <h2>${esc(options.title || '')}</h2>
          ${options.subtitle ? `<p>${esc(options.subtitle)}</p>` : ''}
        </div>
        ${options.dismissible === false ? '' : `<button class="icon-btn modal-close-btn" data-act="modal-close" aria-label="Fechar">${icon('x', 18)}</button>`}
      </header>
      <div class="modal-body">${options.body || ''}</div>
      ${options.footer ? `<footer class="modal-foot">${options.footer}</footer>` : ''}
    </div>`;
    root.appendChild(overlay);
    requestAnimationFrame(() => overlay.classList.add('show'));

    const onKey = (e) => {
      if (e.key === 'Escape' && options.dismissible !== false) close();
    };
    function close() {
      if (!overlay.isConnected) return;
      overlay.classList.remove('show');
      document.removeEventListener('keydown', onKey);
      setTimeout(() => overlay.remove(), 180);
      try { options.onClose && options.onClose(); } catch { /* ignora */ }
    }
    overlay.__zickClose = close;
    overlay.addEventListener('mousedown', (e) => {
      if (e.target === overlay && options.dismissible !== false) close();
    });
    document.addEventListener('keydown', onKey);
    try { options.onMount && options.onMount(overlay, close); } catch (err) { toast(err.message || String(err), 'error'); }
    const focusable = overlay.querySelector('input,select,textarea,button');
    if (focusable) setTimeout(() => { try { focusable.focus(); } catch { /* ignora */ } }, 60);
    return { el: overlay, close };
  }

  function closeModalFrom(el) {
    const overlay = el && el.closest ? el.closest('.modal-overlay') : null;
    if (overlay && overlay.__zickClose) overlay.__zickClose();
  }

  function confirmAction(options = {}) {
    return new Promise((resolve) => {
      let done = false;
      const finish = (value) => {
        if (done) return;
        done = true;
        resolve(value);
      };
      const modal = openModal({
        title: options.title || 'Tem certeza?',
        subtitle: options.message || '',
        width: options.width || 440,
        dismissible: true,
        body: options.body || '',
        footer: `<button class="btn btn-ghost" data-confirm="no">Cancelar</button>
          <button class="btn ${options.danger ? 'btn-danger' : 'btn-primary'}" data-confirm="yes">${esc(options.confirmLabel || 'Confirmar')}</button>`,
        onClose: () => finish(false)
      });
      if (!modal) return finish(false);
      modal.el.querySelectorAll('[data-confirm]').forEach(btn => {
        btn.addEventListener('click', () => {
          const yes = btn.getAttribute('data-confirm') === 'yes';
          finish(yes);
          modal.close();
        });
      });
    });
  }

  function setProgress(payload) {
    state.progress = payload || null;
    const box = $('#global-progress');
    if (!box) return;
    if (!payload) { box.classList.add('hidden'); return; }
    if (progressHideTimer) { clearTimeout(progressHideTimer); progressHideTimer = null; }
    const pct = Math.max(0, Math.min(100, Number(payload.pct) || 0));
    const stage = payload.stage || 'Trabalhando';
    const detail = payload.detail || '';
    box.classList.remove('hidden', 'is-done', 'is-error');
    if (payload.error) box.classList.add('is-error');
    if (payload.stage === 'done' || pct >= 100) box.classList.add('is-done');
    box.innerHTML = `<div class="gp-spinner ${payload.error ? 'error' : ''}">${payload.error ? icon('alert', 18) : ''}</div>
      <div class="gp-copy">
        <div class="gp-line"><strong>${esc(stage)}</strong><span>${pct}%</span></div>
        <div class="gp-detail">${esc(detail)}</div>
        <div class="gp-track"><i style="width:${pct}%"></i></div>
      </div>`;
    if (payload.stage === 'done' || pct >= 100) {
      progressHideTimer = setTimeout(() => { box.classList.add('hidden'); }, 1400);
    }
  }

  /* ---------------- navegação ---------------- */

  function registerPage(name, page) {
    pages[name] = page;
  }

  function isCurrent(token) {
    return token === pageToken;
  }

  function navLabel(name) {
    return {
      home: 'Início', instances: 'Instâncias', instance: 'Instância', content: 'Conteúdo',
      skins: 'Skins', accounts: 'Contas', console: 'Console', settings: 'Configurações'
    }[name] || '';
  }

  async function navigate(name, options = {}) {
    const target = pages[name] ? name : 'home';
    if (currentPage && typeof currentPage.destroy === 'function') {
      try { currentPage.destroy(); } catch { /* ignora */ }
    }
    state.page = target;
    state.pageOptions = options || {};
    pageToken += 1;
    const token = pageToken;
    try { document.dispatchEvent(new CustomEvent('zick:navigate', { detail: { page: target, options: options || {} } })); } catch { /* ignora */ }
    $$('.nav-item[data-page]').forEach(el => el.classList.toggle('active', el.getAttribute('data-page') === (target === 'instance' ? 'instances' : target)));
    const host = $('#page');
    if (!host) return;
    host.scrollTop = 0;
    host.innerHTML = `<div class="page-loading"><span class="spinner"></span><p>Carregando ${esc(navLabel(target).toLowerCase())}...</p></div>`;
    try {
      await pages[target].render(host, options || {}, token);
      if (!isCurrent(token)) return;
      currentPage = pages[target];
      api.setDiscordTab(target === 'instance' ? 'instances' : target).catch(() => {});
    } catch (err) {
      if (!isCurrent(token)) return;
      host.innerHTML = `<div class="empty-state">
        <div class="empty-ico">${icon('alert', 30)}</div>
        <h2>Não foi possível abrir esta página</h2>
        <p>${esc(err && err.message || err)}</p>
        <button class="btn btn-primary" data-act="nav" data-page="home">Voltar ao início</button>
      </div>`;
    }
  }

  function refresh() {
    return navigate(state.page, state.pageOptions);
  }

  /* ---------------- sidebar ---------------- */

  const NAV_ITEMS = [
    { id: 'home', label: 'Início', icon: 'home' },
    { id: 'instances', label: 'Instâncias', icon: 'layers' },
    { id: 'content', label: 'Conteúdo', icon: 'puzzle' },
    { id: 'skins', label: 'Skins', icon: 'shirt' },
    { id: 'accounts', label: 'Contas', icon: 'users' },
    { id: 'console', label: 'Console', icon: 'terminal' },
    { id: 'settings', label: 'Configurações', icon: 'settings' }
  ];

  function renderSidebar() {
    const nav = $('#sidebar-nav');
    if (nav) {
      const activePage = state.page === 'instance' ? 'instances' : state.page;
      nav.innerHTML = NAV_ITEMS.map(item => `<button class="nav-item ${activePage === item.id ? 'active' : ''}" data-act="nav" data-page="${item.id}">
        <span class="nav-ico">${icon(item.icon, 20)}</span>
        <span class="nav-label">${item.label}</span>
        <span class="nav-glow"></span>
      </button>`).join('');
    }
    const list = $('#sidebar-instances');
    if (list) {
      const recent = [...state.instances]
        .sort((a, b) => (Number(b.lastPlayedAt) || 0) - (Number(a.lastPlayedAt) || 0) || (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0))
        .slice(0, 5);
      list.innerHTML = recent.length ? recent.map(inst => `<button class="side-inst ${inst.id === state.activeInstanceId ? 'active' : ''}" data-act="instance-select" data-id="${esc(inst.id)}" title="${esc(inst.name)}">
          <span class="side-inst-ico"><img src="${instanceIconSrc(inst.icon)}" alt=""></span>
          <span class="side-inst-copy"><b>${esc(inst.name)}</b><small>${esc(inst.baseGame || '')} · ${esc(loaderLabel(inst.loader))}</small></span>
        </button>`).join('') : `<div class="side-empty">Nenhuma instância ainda.</div>`;
    }
    const version = $('#sidebar-version');
    if (version) version.textContent = state.app ? 'v' + state.app.version : 'Carregando...';
    const count = $('#sidebar-count');
    if (count) count.textContent = state.instances.length ? `${state.instances.length} instância${state.instances.length === 1 ? '' : 's'}` : '';
  }

  /* ---------------- ações genéricas ---------------- */

  function action(name, handler) {
    actions.set(name, handler);
  }

  document.addEventListener('click', (event) => {
    const el = event.target.closest('[data-act]');
    if (!el) return;
    const name = el.getAttribute('data-act');
    const handler = actions.get(name);
    if (!handler) return;
    event.preventDefault();
    event.stopPropagation();
    Promise.resolve()
      .then(() => handler(el.dataset || {}, el, event))
      .catch(err => toast(err && err.message || String(err), 'error'));
  });

  action('nav', (data) => navigate(data.page || 'home'));
  action('modal-close', (_data, el) => closeModalFrom(el));
  action('open-url', (data) => {
    if (!data.url) return;
    return api.openUrl(data.url);
  });
  action('copy', async (data, el) => {
    const text = data.copy || (el && el.getAttribute('data-copy-value')) || '';
    if (!text) return;
    await api.copyText(text);
    toast('Copiado para a área de transferência.', 'success', 2200);
  });
  action('window-minimize', () => api.windowMinimize());
  action('window-maximize', () => api.windowMaximize());
  action('window-close', () => api.windowClose());
  action('account-menu', () => toggleAccountMenu());
  action('account-manage', () => { closeAccountMenu(); navigate('accounts'); });
  action('account-add', () => { closeAccountMenu(); if (pages.accounts && pages.accounts.addAccount) pages.accounts.addAccount(); });
  action('account-switch', async (data) => {
    if (!data.id) return;
    await api.setActiveAccount(data.id);
    await refreshAccounts();
    closeAccountMenu();
    toast('Conta ativa alterada.', 'success');
    if (state.page === 'skins' || state.page === 'home' || state.page === 'instance') refresh();
  });
  action('instance-select', (data) => {
    if (!data.id) return;
    setActiveInstance(data.id);
    navigate('instance', { id: data.id });
  });
  action('refresh-page', () => refresh());

  function toggleAccountMenu() {
    const menu = $('#account-menu');
    if (!menu) return;
    const open = menu.classList.contains('open');
    if (open) { closeAccountMenu(); return; }
    const accounts = state.accounts;
    menu.innerHTML = `<div class="menu-head">CONTAS</div>
      ${accounts.map(a => `<button class="menu-account ${a.id === state.activeAccountId ? 'active' : ''}" data-act="account-switch" data-id="${esc(a.id)}">
        <span class="account-avatar small" data-avatar="${esc(a.id)}"><span class="avatar-fallback">${esc(a.username.slice(0, 1).toUpperCase())}</span></span>
        <span class="menu-account-copy"><b>${esc(a.username)}</b><small>${a.type === 'msa' ? 'Microsoft' : 'Offline'}</small></span>
        ${a.id === state.activeAccountId ? `<span class="menu-check">${icon('check', 15)}</span>` : ''}
      </button>`).join('') || `<div class="menu-empty">Nenhuma conta ainda.</div>`}
      <div class="menu-sep"></div>
      <button class="menu-item" data-act="account-add">${icon('plus', 16)} Adicionar conta offline</button>
      <button class="menu-item" data-act="account-manage">${icon('users', 16)} Gerenciar contas</button>`;
    menu.classList.add('open');
    hydrateAvatars(menu);
  }

  function closeAccountMenu() {
    const menu = $('#account-menu');
    if (menu) menu.classList.remove('open');
  }

  document.addEventListener('click', (event) => {
    const menu = $('#account-menu');
    const chip = $('#account-chip');
    if (!menu || !menu.classList.contains('open')) return;
    if (menu.contains(event.target) || (chip && chip.contains(event.target))) return;
    closeAccountMenu();
  });

  /* ---------------- tema ---------------- */

  function applyTheme(name) {
    const value = String(name || 'roxo').toLowerCase();
    document.documentElement.dataset.theme = value;
    try { localStorage.setItem('zick.theme', value); } catch { /* ignora */ }
  }

  function applyPerformance(mode) {
    let value = String(mode || 'auto').toLowerCase();
    let perf = 'high';
    if (value === 'off') perf = 'low';
    else if (value === 'on') perf = 'high';
    else {
      const total = (state.system && state.system.totalMemMb) || 8192;
      const cores = (state.system && state.system.cpuCount) || 4;
      perf = total < 8192 || cores < 4 ? 'low' : 'high';
    }
    document.documentElement.dataset.perf = perf;
  }

  /* ---------------- exporta ---------------- */

  window.Zick = {
    api, state, $, $$, esc, icon, iconNames: icons,
    fmtBytes, fmtNumber, fmtDate, fmtRelative, fmtPlaytime,
    loaderLabel, instanceIconName, instanceIconSrc, instanceLabel, ICON_OPTIONS,
    getActiveInstance, getActiveAccount, setActiveInstance,
    setAccounts, refreshAccounts, setInstances, refreshInstances, refreshSkins,
    skinDataUrlFor, headDataUrl, avatarFor, hydrateAvatars,
    renderAccountChip, refreshAccountChipOnly,
    markdownLite, toast, openModal, closeModalFrom, confirm: confirmAction, setProgress,
    pages, registerPage, navigate, refresh, isCurrent, navLabel,
    renderSidebar, renderAccountChip,
    action, toggleAccountMenu, closeAccountMenu,
    applyTheme, applyPerformance,
    DEFAULT_SKIN
  };
})();
