// Zick Launcher - inicialização da interface
(function () {
  'use strict';

  const api = window.zick;
  const Z = window.Zick;

  if (!api || !Z) {
    document.body.innerHTML = `<div style="display:grid;place-items:center;height:100vh;color:#f5f2ff;font-family:Segoe UI,sans-serif;text-align:center;padding:40px;background:#060509">
      <div>
        <img src="assets/brand/zick-icon.png" alt="" style="width:72px;height:72px;border-radius:18px;margin:0 auto 18px">
        <h1 style="margin:0 0 8px;font-size:22px">Não foi possível iniciar a interface</h1>
        <p style="color:#8f87a6;max-width:420px;line-height:1.6">A ponte com o processo principal não respondeu. Feche o launcher e abra novamente. Se o problema continuar, reinstale o Zick Launcher.</p>
      </div>
    </div>`;
    return;
  }

  const { $, $$, esc, icon } = Z;
  const state = Z.state;

  const PAGE_LABELS = {
    home: 'Início', instances: 'Instâncias', instance: 'Instância',
    content: 'Conteúdo', skins: 'Skins', accounts: 'Contas',
    console: 'Console', settings: 'Configurações'
  };

  let booted = false;
  let gameWasRunning = false;

  function setCrumb(page, options) {
    const crumb = $('#crumb');
    if (!crumb) return;
    let label = PAGE_LABELS[page] || 'Início';
    if (page === 'instance' && options && options.id) {
      const inst = state.instances.find(i => i.id === options.id);
      if (inst) label = 'Instâncias / ' + inst.name;
    } else if (page === 'content' && options && options.instanceId) {
      const inst = state.instances.find(i => i.id === options.instanceId);
      if (inst) label = 'Conteúdo / ' + inst.name;
    }
    crumb.textContent = label;
  }

  document.addEventListener('zick:navigate', (e) => {
    const detail = e.detail || {};
    setCrumb(detail.page, detail.options);
  });

  function bootScreen() {
    return `<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:20px;min-height:70vh">
      <div style="position:relative">
        <img src="assets/brand/zick-icon.png" alt="Zick Launcher" style="width:84px;height:84px;border-radius:22px;box-shadow:0 0 70px rgba(168,85,247,.45)">
      </div>
      <div style="text-align:center">
        <div style="font-family:'Zick Display',sans-serif;font-size:18px;font-weight:700;letter-spacing:.16em">ZICK<span style="color:#8f87a6;font-size:10px;margin-left:8px">LAUNCHER</span></div>
        <div style="margin-top:8px;color:#655e7a;font-size:11px">Preparando seu launcher...</div>
      </div>
      <span class="spinner"></span>
    </div>`;
  }

  function renderUpdateIndicator() {
    const btn = $('#update-indicator');
    if (!btn) return;
    const st = state.update || {};
    const show = ['available', 'downloading', 'ready'].includes(st.state);
    btn.classList.toggle('hidden', !show);
    if (show) {
      btn.title = st.state === 'downloading'
        ? `Baixando atualização${st.percent != null ? ' — ' + Math.round(st.percent) + '%' : '...'}`
        : st.state === 'ready' ? 'Atualização pronta — clique para instalar' : 'Nova atualização disponível';
    }
  }

  function renderDiscordIndicator() {
    const btn = $('#discord-indicator');
    if (!btn) return;
    const connected = !!(state.discord && state.discord.connected);
    btn.classList.toggle('hidden', !connected);
    const dot = btn.querySelector('.status-dot');
    if (dot) dot.classList.toggle('connected', connected);
  }

  function updateMaximizeIcon(maximized) {
    const btn = document.querySelector('[data-act="window-maximize"]');
    if (!btn) return;
    btn.title = maximized ? 'Restaurar' : 'Maximizar';
    btn.innerHTML = maximized
      ? `<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.2"><rect x="3" y="1.5" width="7.5" height="7.5" rx="1"/><path d="M3 4H1.5v6.5H8V9"/></svg>`
      : `<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.2"><rect x="1.5" y="1.5" width="9" height="9" rx="1"/></svg>`;
  }

  function wireEvents() {
    api.onProgress((payload) => Z.setProgress(payload));

    api.onLog((payload) => {
      const items = Array.isArray(payload)
        ? payload
        : [{ at: Date.now(), line: String(payload == null ? '' : payload) }];
      if (!items.length) return;
      for (const item of items) state.logs.push(item);
      if (state.logs.length > 3000) state.logs.splice(0, state.logs.length - 3000);
      if (state.page === 'console' && Z.pages.console) {
        if (Z.pages.console.appendMany) Z.pages.console.appendMany(items);
        else if (Z.pages.console.append) {
          for (const item of items) Z.pages.console.append(item.line, item.at);
        }
      }
    });

    api.onGameState((st) => {
      const wasRunning = gameWasRunning;
      state.game = st || { running: false };
      gameWasRunning = !!state.game.running;
      if (state.page === 'console' && Z.pages.console && Z.pages.console.setGameState) {
        Z.pages.console.setGameState();
      }
      if (wasRunning !== state.game.running) {
        if (state.game.running) {
          Z.toast('Minecraft iniciado. Bom jogo!', 'success', 3200);
        } else {
          Z.toast('O jogo foi encerrado.', 'info', 2800);
          if (['home', 'instances', 'instance'].includes(state.page)) Z.refresh();
        }
      }
    });

    api.onModsProgress((job) => {
      state.modJobs = state.modJobs || {};
      state.modJobs[job.id] = job;
      if (Z.pages.content && Z.pages.content.onJob) Z.pages.content.onJob(job);
      if (job.status === 'done') {
        Z.toast(`Conteúdo instalado: ${job.title}`, 'success', 3000);
      } else if (job.status === 'error') {
        Z.toast(`Falha ao instalar ${job.title}: ${job.error || 'erro desconhecido'}`, 'error', 5000);
      }
    });

    api.onUpdateStatus((st) => {
      considerUpdate(st);
      state.update = st;
      renderUpdateIndicator();
    });

    api.onDiscordStatus((st) => {
      state.discord = st;
      renderDiscordIndicator();
    });

    api.onWindowMaximized((value) => updateMaximizeIcon(!!value));
  }

  let lastUpdateNotice = '';
  function considerUpdate(st) {
    if (!st) return;
    if (st.state === 'ready' && lastUpdateNotice !== st.version) {
      lastUpdateNotice = st.version || 'ready';
      Z.toast(`Atualização ${st.version || ''} baixada. Ela será instalada ao fechar.`, 'success', 6000);
    }
    if (st.state === 'available' && lastUpdateNotice !== 'available-' + (st.version || '')) {
      lastUpdateNotice = 'available-' + (st.version || '');
      Z.toast(`Nova versão disponível: ${st.version || ''}`, 'info', 5000);
    }
  }

  function wireTitlebar() {
    $('#titlebar')?.addEventListener('dblclick', (e) => {
      if (e.target.closest('button, .account-chip, .window-controls')) return;
      api.windowMaximize().catch(() => {});
    });
    document.addEventListener('keydown', (e) => {
      if (e.ctrlKey && !e.altKey && !e.shiftKey && /^[1-7]$/.test(e.key)) {
        const page = ['home', 'instances', 'content', 'skins', 'accounts', 'console', 'settings'][Number(e.key) - 1];
        if (page) { e.preventDefault(); Z.navigate(page); }
      }
    });
  }

  Z.action('play', async (data) => {
    const id = data.id || state.activeInstanceId;
    if (!state.instances.length) { Z.toast('Crie uma instância primeiro.', 'warn'); Z.navigate('instances'); return; }
    if (!state.accounts.length) {
      Z.toast('Adicione uma conta antes de jogar.', 'warn');
      Z.navigate('accounts');
      return;
    }
    if (state.game && state.game.running) {
      if (state.game.instanceId === id) Z.toast('Esta instância já está em execução.', 'info');
      else Z.toast('Feche o jogo atual antes de abrir outra instância.', 'warn');
      return;
    }
    if (!id) { Z.toast('Escolha uma instância.', 'warn'); return; }
    Z.setActiveInstance(id);
    Z.toast('Preparando o jogo...', 'info', 4000);
    try {
      await api.launchInstance(id);
    } catch (err) {
      Z.toast(err.message || String(err), 'error', 6000);
    }
  });

  Z.action('update-indicator', () => Z.navigate('settings'));
  Z.action('discord-indicator', () => Z.navigate('settings'));

  function bootAccounts() {
    Z.setAccounts(state.accountsData || { accounts: [], activeId: null });
    const menu = document.querySelector('#account-menu');
    if (menu) menu.classList.remove('open');
  }

  async function boot() {
    const host = $('#page');
    if (host) host.innerHTML = bootScreen();
    wireEvents();
    wireTitlebar();

    const results = await Promise.allSettled([
      api.appInfo(),
      api.getSettings(),
      api.systemInfo(),
      api.displayInfo(),
      api.listAccounts(),
      api.listInstances(),
      api.listSkins(),
      api.gameState(),
      api.javaStatus(),
      api.discordStatus(),
      api.updateStatus()
    ]);

    const [appInfo, settings, system, display, accounts, instances, skins, game, java, discord, update] = results;
    if (appInfo.status === 'fulfilled') state.app = appInfo.value;
    if (settings.status === 'fulfilled') state.settings = settings.value;
    if (system.status === 'fulfilled') state.system = system.value;
    if (display.status === 'fulfilled') state.display = display.value;
    if (accounts.status === 'fulfilled') state.accountsData = accounts.value;
    if (instances.status === 'fulfilled') state.instances = instances.value;
    if (skins.status === 'fulfilled') state.skins = skins.value || [];
    if (game.status === 'fulfilled') { state.game = game.value || { running: false }; gameWasRunning = !!state.game.running; }
    if (java.status === 'fulfilled') state.java = java.value;
    if (discord.status === 'fulfilled') state.discord = discord.value;
    if (update.status === 'fulfilled') state.update = update.value;

    if (state.settings) {
      Z.applyTheme(state.settings.theme || 'roxo');
      Z.applyPerformance(state.settings.performanceMode || 'auto');
    }
    updateMaximizeIcon(await api.windowIsMaximized().catch(() => false));

    // Sincroniza o estado com os helpers do núcleo.
    bootAccounts();
    Z.setInstances(state.instances);
    Z.renderSidebar();
    Z.renderAccountChip();
    renderUpdateIndicator();
    renderDiscordIndicator();

    const versionEl = $('#sidebar-version');
    if (versionEl && state.app) versionEl.textContent = 'v' + state.app.version;
    const countEl = $('#sidebar-count');
    if (countEl) countEl.textContent = state.instances.length ? `${state.instances.length} instância${state.instances.length === 1 ? '' : 's'}` : '';

    // Páginas que dependem de dados prontos para os atalhos do menu de contas.
    Z.pages.accounts = Z.pages.accounts || {};
    Z.pages.accounts.addAccount = () => {
      Z.navigate('accounts').then(() => {
        setTimeout(() => {
          const input = document.querySelector('#account-name');
          if (input) input.focus();
        }, 180);
      });
    };

    booted = true;
    await Z.navigate('home');
    setCrumb('home', {});
  }

  const missing = [];
  if (!window.Skin3D) missing.push('visualizador 3D');
  if (missing.length) console.warn('[Zick] recursos ausentes: ' + missing.join(', '));

  boot().catch((err) => {
    console.error('[Zick] falha na inicialização', err);
    const host = $('#page');
    if (host) {
      host.innerHTML = `<div class="empty-state" style="margin-top:40px">
        <div class="empty-ico">${icon('alert', 28)}</div>
        <h2>Falha ao carregar o launcher</h2>
        <p>${esc(err && err.message || String(err))}</p>
        <button class="btn btn-primary" data-act="refresh-page">Tentar novamente</button>
      </div>`;
    }
  });

  // expõe o estado de boot para depuração controlada
  Z.isBooted = () => booted;
})();
