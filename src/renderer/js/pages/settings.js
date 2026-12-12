// Zick Launcher - configurações
(function () {
  'use strict';
  const Z = window.Zick;
  if (!Z) return;
  const { esc, icon } = Z;

  const THEMES = [
    { id: 'roxo', label: 'Roxo' }, { id: 'neon', label: 'Neon' },
    { id: 'azul', label: 'Azul' }, { id: 'rosa', label: 'Rosa' },
    { id: 'verde', label: 'Verde' }, { id: 'ambar', label: 'Âmbar' },
    { id: 'gelo', label: 'Gelo' }
  ];
  const STORAGE_COLORS = {
    versions: '#a855f7', libraries: '#60a5fa', assets: '#34d399',
    runtime: '#fbbf24', instances: '#f472b6', game: '#22d3ee'
  };
  const STORAGE_LABELS = {
    versions: 'Versões do jogo', libraries: 'Bibliotecas', assets: 'Assets',
    runtime: 'Java (runtimes)', instances: 'Instâncias', game: 'Outros jogos'
  };

  let javaInfo = null;
  let pendingDir = null;
  let storage = null;
  let autoLaunch = { enabled: false, supported: false };
  let loading = true;
  let loadError = '';

  function formatPath(value) {
    if (!value) return 'Padrão do sistema';
    return value;
  }

  function themeGridHtml(current) {
    return `<div class="theme-grid">${THEMES.map(t => `<button type="button" class="theme-option ${t.id === current ? 'active' : ''}" data-act="settings-theme" data-theme="${t.id}">
      <span class="theme-swatch ${t.id}"></span>${t.label}
    </button>`).join('')}</div>`;
  }

  function javaRowsHtml() {
    const j = javaInfo;
    if (!j) return `<div class="tiny">Verificando Java...</div>`;
    const rows = [];
    const installed = j.installed || {};
    for (const major of Object.keys(installed).sort((a, b) => Number(b) - Number(a))) {
      rows.push(`<div class="java-row"><span class="badge accent">Java ${esc(major)}</span><code title="${esc(installed[major])}">${esc(installed[major])}</code><span class="badge success">instalado</span></div>`);
    }
    if (j.system) {
      rows.push(`<div class="java-row"><span class="badge neutral">Sistema</span><code title="${esc(j.system)}">${esc(j.system)}</code><span class="badge neutral">detectado</span></div>`);
    }
    if (j.custom) {
      rows.push(`<div class="java-row"><span class="badge soft">Custom</span><code title="${esc(j.custom.path)}">${esc(j.custom.path)}</code><span class="badge ${j.custom.major ? 'success' : 'danger'}">${j.custom.major ? 'Java ' + esc(j.custom.major) : 'inválido'}</span></div>`);
    }
    if (!rows.length) rows.push('<div class="tiny">Nenhum Java encontrado. O launcher baixa um automaticamente ao jogar.</div>');
    return `<div class="java-list">${rows.join('')}</div>`;
  }

  function storageHtml() {
    if (!storage) return `<div class="tiny">Calculando o uso de disco...</div>`;
    const total = Number(storage.total) || 0;
    const max = Math.max(1, total);
    const segments = storage.items.map(item => `<i style="width:${Math.max(1, item.bytes / max * 100)}%;background:${STORAGE_COLORS[item.name] || '#8f87a6'}" title="${esc(STORAGE_LABELS[item.name] || item.name)}: ${Z.fmtBytes(item.bytes)}"></i>`).join('');
    const legend = storage.items.map(item => `<span><i style="background:${STORAGE_COLORS[item.name] || '#8f87a6'}"></i>${esc(STORAGE_LABELS[item.name] || item.name)} · ${Z.fmtBytes(item.bytes)}</span>`).join('');
    return `<div class="storage-body">
      <div class="storage-total"><b>${Z.fmtBytes(total)}</b><small>${esc(storage.root)}</small></div>
      <div class="storage-bar">${segments || '<i style="width:100%;background:rgba(255,255,255,.06)"></i>'}</div>
      <div class="storage-legend">${legend || '<span>Nada instalado ainda.</span>'}</div>
      <div class="row mt-10" style="gap:6px">
        <button class="btn btn-ghost btn-sm" data-act="settings-storage-refresh">${icon('refresh', 13)} Recalcular</button>
        <button class="btn btn-ghost btn-sm" data-act="settings-open-root">${icon('folderOpen', 13)} Abrir pasta</button>
      </div>
    </div>`;
  }

  function updateStatusHtml() {
    const st = Z.state.update || { state: 'idle' };
    const map = {
      idle: ['Aguardando', 'neutral'], checking: ['Verificando...', 'warn'],
      available: ['Atualização disponível', 'accent'], downloading: ['Baixando...', 'accent'],
      ready: ['Pronta para instalar', 'success'], current: ['Versão mais recente', 'success'],
      disabled: ['Somente na versão instalada', 'neutral'], error: ['Falha ao verificar', 'danger']
    };
    const [label, tone] = map[st.state] || ['Aguardando', 'neutral'];
    const extra = st.state === 'downloading' && st.percent != null ? ` · ${Math.round(st.percent)}%` : '';
    return `<div class="update-box">
      <span class="update-box-copy"><b>${esc(label)}${extra}</b><small>${esc(st.message || 'O launcher verifica atualizações ao abrir.')}${st.version ? ' · v' + esc(st.version) : ''}</small></span>
      <button class="btn btn-ghost btn-sm" data-act="settings-check-update" ${st.state === 'checking' || st.state === 'downloading' ? 'disabled' : ''}>${icon('refresh', 13)} Verificar</button>
    </div>`;
  }

  function discordHtml() {
    const d = Z.state.discord;
    const connected = d && d.connected;
    const label = connected ? 'Conectado' : (d && d.connecting ? 'Conectando...' : 'Desconectado');
    const tone = connected ? 'on' : '';
    return `<div class="setting-row">
      <div class="setting-copy"><b>Status do Discord</b><small>Mostra a instância e o tempo de jogo no seu perfil.</small></div>
      <span class="badge ${connected ? 'success' : 'neutral'}"><span class="dot ${tone}"></span> ${esc(label)}</span>
    </div>
    <div class="row mt-10" style="gap:6px">
      ${connected
        ? `<button class="btn btn-ghost btn-sm" data-act="settings-discord-disconnect">${icon('x', 13)} Desconectar</button>`
        : `<button class="btn btn-soft btn-sm" data-act="settings-discord-connect">${icon('discord', 13)} Conectar agora</button>`}
      <button class="btn btn-ghost btn-sm" data-act="settings-open-discord">${icon('external', 13)} Abrir Discord</button>
    </div>
    ${d && d.lastError ? `<p class="tiny mt-6" style="color:var(--warn)">${esc(d.lastError)}</p>` : ''}`;
  }

  function pageHtml() {
    const app = Z.state.app || {};
    const settings = Z.state.settings || {};
    const system = Z.state.system || {};
    const display = Z.state.display || {};
    const rec = display.recommended;
    const ram = settings.memoryMb || 4096;
    const percent = Math.max(0, Math.min(100, (ram - 512) / (32768 - 512) * 100));
    const packaged = !!app.packaged;
    const javaPath = settings.javaPath || '';
    const installDir = pendingDir !== null ? pendingDir : (settings.installDir || app.defaultRoot || app.root || '');
    return `<div class="page-head">
      <div class="page-head-copy">
        <span class="eyebrow">${icon('settings', 12)} Preferências</span>
        <h1>Configurações</h1>
        <p>Ajuste desempenho, aparência, Java e atualizações. As mudanças valem para todas as instâncias, salvo ajustes individuais.</p>
      </div>
      <div class="page-head-actions">
        <button class="btn btn-primary" data-act="settings-save">${icon('save', 15)} Salvar alterações</button>
      </div>
    </div>
    <div class="settings-layout">
      <div class="settings-col">
        <section class="settings-card">
          <div class="settings-card-head">
            <span class="settings-card-ico">${icon('memory', 17)}</span>
            <div class="settings-card-head-copy"><h3>Geral e desempenho</h3><p>Memória, resolução e comportamento ao jogar.</p></div>
          </div>
          <div class="settings-rows">
            <div class="field">
              <label class="label" for="set-memory">Memória alocada <small id="memory-value">${Z.fmtNumber(ram)} MB</small></label>
              <div class="range-row">
                <input class="range" id="set-memory" type="range" min="512" max="32768" step="512" value="${ram}" style="--fill:${percent}%">
                <span class="range-value" id="memory-display">${Z.fmtNumber(ram)} MB</span>
              </div>
              <span class="form-note">${system.totalMemMb ? 'O computador tem ' + Z.fmtNumber(system.totalMemMb) + ' MB. Deixe pelo menos 2 GB livres para o sistema.' : 'Recomendado: 4096 MB para modpacks leves, 6144 MB ou mais para packs pesados.'}</span>
            </div>
            <div class="field">
              <span class="label">Resolução da janela <small>${rec ? 'recomendada: ' + rec.width + '×' + rec.height : ''}</small></span>
              <div class="row">
                <input class="input" id="set-width" type="number" min="320" max="7680" placeholder="854" value="${settings.width || 854}" style="max-width:110px">
                <span class="tiny">×</span>
                <input class="input" id="set-height" type="number" min="240" max="4320" placeholder="480" value="${settings.height || 480}" style="max-width:110px">
                ${rec ? `<button class="btn btn-ghost btn-sm" data-act="settings-recommended">${icon('monitor', 13)} Usar recomendada</button>` : ''}
              </div>
            </div>
            <label class="switch">
              <span class="switch-copy"><b>Tela cheia</b><small>Abrir o jogo em tela cheia por padrão.</small></span>
              <input type="checkbox" id="set-fullscreen" ${settings.fullscreen ? 'checked' : ''}>
              <span class="switch-track"></span>
            </label>
            <label class="switch">
              <span class="switch-copy"><b>Fechar o launcher ao jogar</b><small>Libera memória enquanto o Minecraft está aberto.</small></span>
              <input type="checkbox" id="set-close" ${settings.closeOnLaunch ? 'checked' : ''}>
              <span class="switch-track"></span>
            </label>
            <label class="switch">
              <span class="switch-copy"><b>Iniciar com o Windows</b><small>${packaged ? 'Abre o launcher junto com o sistema.' : 'Disponível somente na versão instalada.'}</small></span>
              <input type="checkbox" id="set-auto" ${autoLaunch.enabled ? 'checked' : ''} ${packaged ? '' : 'disabled'}>
              <span class="switch-track"></span>
            </label>
            <div class="field">
              <label class="label" for="set-args">Argumentos JVM extras <small>global</small></label>
              <input class="input" id="set-args" value="${esc(settings.extraJvmArgs || '')}" placeholder="-XX:+UseG1GC">
            </div>
          </div>
        </section>

        <section class="settings-card">
          <div class="settings-card-head">
            <span class="settings-card-ico">${icon('palette', 17)}</span>
            <div class="settings-card-head-copy"><h3>Aparência</h3><p>Escolha o tema do launcher.</p></div>
          </div>
          ${themeGridHtml(settings.theme || 'roxo')}
          <div class="setting-row mt-16">
            <div class="setting-copy"><b>Modo de desempenho</b><small>Reduz animações em computadores mais modestos.</small></div>
            <select class="select" id="set-perf">
              <option value="auto" ${settings.performanceMode === 'auto' ? 'selected' : ''}>Automático</option>
              <option value="on" ${settings.performanceMode === 'on' ? 'selected' : ''}>Priorizar visual</option>
              <option value="off" ${settings.performanceMode === 'off' ? 'selected' : ''}>Priorizar desempenho</option>
            </select>
          </div>
        </section>

        <section class="settings-card">
          <div class="settings-card-head">
            <span class="settings-card-ico">${icon('java', 17)}</span>
            <div class="settings-card-head-copy"><h3>Java</h3><p>O launcher baixa o Java correto automaticamente.</p></div>
          </div>
          ${javaRowsHtml()}
          <div class="field mt-16">
            <label class="label" for="set-java">Java personalizado <small>opcional</small></label>
            <div class="row">
              <input class="input grow" id="set-java" value="${esc(javaPath)}" placeholder="Automático (recomendado)">
              <button class="btn btn-ghost" data-act="settings-java-pick">${icon('folderOpen', 14)} Escolher</button>
              <button class="icon-btn" data-act="settings-java-clear" title="Limpar">${icon('x', 14)}</button>
            </div>
            <span class="form-note">Use apenas se precisar de uma versão específica. Um Java errado pode impedir o jogo de abrir.</span>
          </div>
        </section>

        <section class="settings-card">
          <div class="settings-card-head">
            <span class="settings-card-ico">${icon('package', 17)}</span>
            <div class="settings-card-head-copy"><h3>Armazenamento</h3><p>Quanto espaço o launcher está usando.</p></div>
          </div>
          ${storageHtml()}
        </section>
      </div>

      <div class="settings-col">
        <section class="settings-card">
          <div class="settings-card-head">
            <span class="settings-card-ico">${icon('discord', 17)}</span>
            <div class="settings-card-head-copy"><h3>Discord Rich Presence</h3><p>Mostre o que você está jogando.</p></div>
          </div>
          <div class="setting-row">
            <div class="setting-copy"><b>Exibir atividade</b><small>Escolha quando compartilhar sua atividade.</small></div>
            <select class="select" id="set-discord">
              <option value="on" ${settings.discordRpc === 'on' ? 'selected' : ''}>Sempre</option>
              <option value="ask" ${settings.discordRpc === 'ask' ? 'selected' : ''}>Perguntar</option>
              <option value="off" ${settings.discordRpc === 'off' ? 'selected' : ''}>Nunca</option>
            </select>
          </div>
          ${discordHtml()}
        </section>

        <section class="settings-card">
          <div class="settings-card-head">
            <span class="settings-card-ico">${icon('download', 17)}</span>
            <div class="settings-card-head-copy"><h3>Atualizações</h3><p>Versão ${esc(app.version || '—')}${app.isPrerelease ? ' · beta' : ''}.</p></div>
          </div>
          <div class="setting-row">
            <div class="setting-copy"><b>Canal de atualização</b><small>Beta recebe pré-releases mais cedo.</small></div>
            <select class="select" id="set-channel">
              <option value="stable" ${settings.updateChannel === 'stable' ? 'selected' : ''}>Estável</option>
              <option value="beta" ${settings.updateChannel === 'beta' ? 'selected' : ''}>Beta</option>
            </select>
          </div>
          <div class="mt-16">${updateStatusHtml()}</div>
        </section>

        <section class="settings-card">
          <div class="settings-card-head">
            <span class="settings-card-ico">${icon('folder', 17)}</span>
            <div class="settings-card-head-copy"><h3>Pasta de dados</h3><p>Versões, bibliotecas, contas, skins e instâncias.</p></div>
          </div>
          <div class="field">
            <label class="label" for="set-dir">Pasta atual</label>
            <input class="input" id="set-dir" value="${esc(formatPath(installDir))}" readonly>
            <span class="form-note">Trocar de pasta exige baixar novamente as versões e bibliotecas. Contas e skins continuam nesta pasta nova.</span>
          </div>
          <div class="row mt-10" style="gap:6px;flex-wrap:wrap">
            <button class="btn btn-ghost btn-sm" data-act="settings-pick-dir">${icon('folderOpen', 13)} Escolher pasta</button>
            <button class="btn btn-ghost btn-sm" data-act="settings-default-dir">${icon('refresh', 13)} Usar padrão</button>
          </div>
        </section>

        <section class="settings-card">
          <div class="settings-card-head">
            <span class="settings-card-ico">${icon('sparkles', 17)}</span>
            <div class="settings-card-head-copy"><h3>Sobre o Zick Launcher</h3><p>Um launcher leve, roxo e feito para jogar.</p></div>
          </div>
          <div class="about-block">
            <img src="assets/brand/zick-icon.png" alt="Zick Launcher">
            <div>
              <b>ZICK LAUNCHER</b>
              <small>Versão ${esc(app.version || '—')} · ${app.packaged ? 'instalado' : 'modo desenvolvimento'}</small>
            </div>
            ${app.isPrerelease ? '<span class="badge accent">beta</span>' : ''}
          </div>
          <div class="about-links">
            <button class="btn btn-ghost btn-sm" data-act="open-url" data-url="https://github.com/ZickLabs/zick-launcher">${icon('github', 13)} GitHub</button>
            <button class="btn btn-ghost btn-sm" data-act="open-url" data-url="${esc(app.site || 'https://zicklabs.github.io/zick-launcher-site/')}">${icon('globe', 13)} Site</button>
            <button class="btn btn-ghost btn-sm" data-act="settings-copy-version">${icon('copy', 13)} Copiar versão</button>
          </div>
          <p class="tiny mt-16" style="line-height:1.6;margin-bottom:0">Minecraft é uma marca da Mojang Studios. O Zick Launcher não é afiliado à Mojang nem à Microsoft.</p>
        </section>
      </div>
    </div>`;
  }

  Z.registerPage('settings', {
    async render(host) {
      loading = true;
      loadError = '';
      host.innerHTML = `<div class="content-loading" style="min-height:40vh"><span class="spinner"></span> Carregando configurações...</div>`;
      try {
        const [java, auto, disk] = await Promise.all([
          Z.api.javaList().catch(() => null),
          Z.api.autoLaunchStatus().catch(() => ({ enabled: false, supported: false })),
          Z.api.storageInfo().catch(() => null)
        ]);
        javaInfo = java;
        autoLaunch = auto || { enabled: false, supported: false };
        storage = disk || Z.state.storage;
        Z.state.storage = storage;
        if (Z.state.settings) pendingDir = Z.state.settings.installDir || null;
      } catch (err) {
        loadError = err.message || String(err);
      }
      loading = false;
      if (Z.state.page !== 'settings') return;
      host.innerHTML = pageHtml();
      if (loadError) Z.toast(loadError, 'error');
    }
  });

  function updateMemoryUi(value) {
    const n = Number(value) || 4096;
    const percent = Math.max(0, Math.min(100, (n - 512) / (32768 - 512) * 100));
    const range = document.querySelector('#set-memory');
    if (range) range.style.setProperty('--fill', percent + '%');
    const label = document.querySelector('#memory-value');
    if (label) label.textContent = Z.fmtNumber(n) + ' MB';
    const display = document.querySelector('#memory-display');
    if (display) display.textContent = Z.fmtNumber(n) + ' MB';
  }

  document.addEventListener('input', (e) => {
    if (!e.target || e.target.id !== 'set-memory') return;
    updateMemoryUi(e.target.value);
  });

  Z.action('settings-theme', (data) => {
    const theme = data.theme;
    document.querySelectorAll('.theme-option').forEach(el => el.classList.toggle('active', el.getAttribute('data-theme') === theme));
    Z.applyTheme(theme);
    if (Z.state.settings) Z.state.settings.theme = theme;
    Z.toast('Tema aplicado. Salve para manter.', 'info', 2000);
  });

  Z.action('settings-recommended', () => {
    const rec = Z.state.display && Z.state.display.recommended;
    if (!rec) return;
    const w = document.querySelector('#set-width');
    const h = document.querySelector('#set-height');
    if (w) w.value = rec.width;
    if (h) h.value = rec.height;
    Z.toast(`Resolução ${rec.width}×${rec.height} aplicada ao formulário.`, 'info', 2400);
  });

  Z.action('settings-java-pick', async () => {
    try {
      const picked = await Z.api.javaPick();
      if (!picked) return;
      const input = document.querySelector('#set-java');
      if (input) input.value = picked.path;
      Z.toast(`Java ${picked.major} selecionado.`, 'success', 2400);
    } catch (err) { Z.toast(err.message || String(err), 'error'); }
  });

  Z.action('settings-java-clear', () => {
    const input = document.querySelector('#set-java');
    if (input) input.value = '';
  });

  Z.action('settings-pick-dir', async () => {
    try {
      const dir = await Z.api.pickInstallDir();
      if (!dir) return;
      pendingDir = dir;
      const input = document.querySelector('#set-dir');
      if (input) input.value = dir;
      Z.toast('Pasta selecionada. Clique em Salvar alterações para aplicar.', 'info', 3200);
    } catch (err) { Z.toast(err.message || String(err), 'error'); }
  });

  Z.action('settings-default-dir', () => {
    const app = Z.state.app || {};
    pendingDir = app.defaultRoot || '';
    const input = document.querySelector('#set-dir');
    if (input) input.value = app.defaultRoot || 'Padrão do sistema';
    Z.toast('Pasta padrão selecionada. Salve para aplicar.', 'info', 2600);
  });

  Z.action('settings-open-root', () => Z.api.openRoot().catch(err => Z.toast(err.message, 'error')));

  Z.action('settings-storage-refresh', async (data, el) => {
    const btn = el;
    const html = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner sm"></span>';
    try {
      storage = await Z.api.storageInfo();
      Z.state.storage = storage;
      const card = btn.closest('.settings-card');
      if (card) {
        const body = card.querySelector('.storage-body');
        if (body) {
          const wrap = document.createElement('div');
          wrap.innerHTML = storageHtml();
          body.replaceWith(wrap.firstElementChild);
        }
      }
      Z.toast('Uso de disco atualizado.', 'success', 2200);
    } catch (err) {
      Z.toast(err.message || String(err), 'error');
      btn.disabled = false;
      btn.innerHTML = html;
    }
  });

  Z.action('settings-copy-version', async () => {
    const app = Z.state.app || {};
    try {
      await Z.api.copyText('Zick Launcher ' + (app.version || ''));
      Z.toast('Versão copiada.', 'success', 2000);
    } catch (err) { Z.toast(err.message || String(err), 'error'); }
  });

  Z.action('settings-check-update', async (data, el) => {
    const btn = el;
    const html = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner sm"></span> Verificando...';
    try {
      Z.state.update = await Z.api.checkForUpdates();
      const card = btn.closest('.settings-card');
      if (card) {
        const box = card.querySelector('.update-box');
        if (box) {
          const holder = document.createElement('div');
          holder.innerHTML = updateStatusHtml();
          box.replaceWith(holder.firstElementChild);
        }
      }
      Z.toast('Verificação iniciada.', 'info', 2200);
    } catch (err) {
      Z.toast(err.message || String(err), 'error');
      btn.disabled = false;
      btn.innerHTML = html;
    }
  });

  Z.action('settings-discord-connect', async () => {
    try {
      Z.state.discord = await Z.api.discordConnect();
      Z.refresh();
      Z.toast('Discord conectado.', 'success');
    } catch (err) { Z.toast(err.message || String(err), 'error'); }
  });

  Z.action('settings-discord-disconnect', async () => {
    try {
      Z.state.discord = await Z.api.discordDisconnect();
      Z.refresh();
      Z.toast('Discord desconectado.', 'success', 2200);
    } catch (err) { Z.toast(err.message || String(err), 'error'); }
  });

  Z.action('settings-open-discord', () => Z.api.openDiscord().catch(err => Z.toast(err.message, 'error')));

  Z.action('settings-save', async (data, el) => {
    const settings = Z.state.settings || {};
    const pick = (id) => { const n = document.querySelector(id); return n ? n.value : ''; };
    const checked = (id) => { const n = document.querySelector(id); return !!(n && n.checked); };
    const width = Number(pick('#set-width')) || 854;
    const height = Number(pick('#set-height')) || 480;
    if (width < 320 || height < 240) { Z.toast('Resolução inválida.', 'warn'); return; }
    const next = {
      ...settings,
      memoryMb: Number(pick('#set-memory')) || 4096,
      width,
      height,
      fullscreen: checked('#set-fullscreen'),
      closeOnLaunch: checked('#set-close'),
      autoLaunch: !!autoLaunch.supported && checked('#set-auto'),
      extraJvmArgs: String(pick('#set-args') || ''),
      theme: settings.theme || document.documentElement.dataset.theme || 'roxo',
      performanceMode: pick('#set-perf') || 'auto',
      discordRpc: pick('#set-discord') || 'ask',
      updateChannel: pick('#set-channel') || 'stable',
      javaPath: String(pick('#set-java') || '').trim(),
      installDir: pendingDir === (Z.state.app && Z.state.app.defaultRoot) ? null : pendingDir
    };
    const btn = el;
    const html = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner sm"></span> Salvando...';
    try {
      const saved = await Z.api.saveSettings(next);
      Z.state.settings = saved;
      pendingDir = saved.installDir || null;
      Z.applyTheme(saved.theme);
      Z.applyPerformance(saved.performanceMode);
      autoLaunch = await Z.api.autoLaunchStatus().catch(() => autoLaunch);
      if (saved.updateChannel) Z.state.update = { ...(Z.state.update || {}), channel: saved.updateChannel };
      Z.toast('Configurações salvas.', 'success');
      Z.refresh();
    } catch (err) {
      Z.toast(err.message || String(err), 'error');
      btn.disabled = false;
      btn.innerHTML = html;
    }
  });
})();
