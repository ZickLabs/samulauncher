// Zick Launcher - skins (prévia 3D, arquivos locais e textura multiplayer)
(function () {
  'use strict';
  const Z = window.Zick;
  if (!Z) return;
  const { esc, icon } = Z;

  const state = {
    skins: [],
    selected: null,
    variant: 'classic',
    loading: true,
    error: '',
    cloud: null,
    catalog: null,
    previewUrl: ''
  };
  let viewer = null;
  let fileBound = false;

  const DEFAULT_SKINS = [
    { name: 'steve', label: 'Steve', src: (window.SamuDefaultSkins && window.SamuDefaultSkins.steve) || Z.DEFAULT_SKIN },
    { name: 'alex', label: 'Alex', src: (window.SamuDefaultSkins && window.SamuDefaultSkins.alex) || (window.SamuDefaultSkins && window.SamuDefaultSkins.steve) || Z.DEFAULT_SKIN }
  ];

  function selectedSkin() {
    return state.skins.find(s => s.name === state.selected) || null;
  }

  function nameList() {
    return state.skins.map(s => s.name);
  }

  function cloudStatusText(cloud) {
    if (!cloud || !cloud.loggedIn) {
      return 'Conecte o Discord uma única vez. Depois disso, aplicar uma skin é suficiente para publicá-la para todos os jogadores do Zick.';
    }
    const a = cloud.account;
    if (!a) return 'Crie uma conta offline e aplique uma skin para publicar automaticamente.';
    if (a.type === 'msa') return 'Esta é uma conta original: a skin já é exibida pela Mojang, sem precisar do catálogo.';
    if (!a.hasSkin) return 'Escolha uma skin e clique em "Aplicar nesta conta". A publicação acontece sozinha.';
    if (a.published) return 'Sua skin está publicada. Outros jogadores do Zick já podem vê-la ao entrar no servidor.';
    if (a.stale) return 'A skin mudou desde a última publicação. Aplique novamente para atualizar o catálogo.';
    return 'Sua skin ainda não está no catálogo. Use "Publicar agora" para enviar.';
  }

  function cloudHtml() {
    const cloud = state.cloud;
    const logged = !!(cloud && cloud.loggedIn);
    const a = cloud && cloud.account;
    let badge = '<span class="badge neutral">desconectado</span>';
    if (logged) {
      if (!a) badge = '<span class="badge neutral">sem conta</span>';
      else if (a.type === 'msa') badge = '<span class="badge neutral">Mojang</span>';
      else if (!a.hasSkin) badge = '<span class="badge warn">sem skin</span>';
      else if (a.published) badge = '<span class="badge success">publicada</span>';
      else badge = '<span class="badge warn">pendente</span>';
    }
    const user = cloud && cloud.user;
    const avatar = user && user.avatar
      ? `<span class="account-avatar small"><img src="${esc(user.avatar)}" alt=""></span>`
      : `<span class="account-avatar small placeholder"><span class="avatar-fallback">${esc((user && user.name || '?').slice(0, 1).toUpperCase())}</span></span>`;
    const canRetry = logged && a && a.type !== 'msa' && a.hasSkin && !a.published;
    return `<div class="side-panel" id="skin-cloud-panel">
      <div class="row-between">
        <h3>${icon('cloud', 14)} Publicação automática</h3>
        ${badge}
      </div>
      <p class="tiny" style="line-height:1.6;margin:0 0 10px">${esc(cloudStatusText(cloud))}</p>
      ${cloud && cloud.error ? `<p class="tiny" style="color:var(--warn);margin:0 0 10px">${esc(cloud.error)}</p>` : ''}
      ${logged ? `<div class="row" style="gap:8px;align-items:center;margin-bottom:10px">
        ${avatar}
        <span class="tiny" style="line-height:1.4">Conectado como<br><b style="color:var(--text)">${esc((user && user.name) || 'Discord')}</b></span>
      </div>` : ''}
      <div class="row" style="gap:6px;flex-wrap:wrap">
        ${!logged
          ? `<button class="btn btn-primary btn-sm" data-act="skin-cloud-login">${icon('discord', 13)} Conectar Discord</button>`
          : `${canRetry ? `<button class="btn btn-soft btn-sm" data-act="skin-cloud-publish">${icon('upload', 13)} Publicar agora</button>` : ''}
             <button class="btn btn-ghost btn-sm" data-act="skin-cloud-logout">Desconectar</button>`}
      </div>
      <p class="tiny mt-10" style="line-height:1.55;margin-bottom:0">A textura fica no catálogo público do Zick. O nome de jogador pertence à primeira conta que publicar; ninguém mais pode sobrescrevê-lo.</p>
    </div>`;
  }

  function catalogHtml() {
    const catalog = state.catalog;
    const count = catalog ? catalog.count : 0;
    const when = catalog && catalog.updatedAt ? Z.fmtRelative(catalog.updatedAt) : 'nunca';
    const flags = catalog
      ? [
        catalog.published ? '<span class="badge success">publicada</span>' : '',
        catalog.stale ? '<span class="badge neutral">desatualizada</span>' : '',
        catalog.error ? '<span class="badge danger">offline</span>' : ''
      ].join('')
      : '';
    return `<div class="side-panel" id="skin-catalog-panel">
      <div class="row-between">
        <h3>${icon('globe', 14)} Catálogo público</h3>
        <div class="row" style="gap:4px">${flags}</div>
      </div>
      <div class="col" style="gap:5px">
        <div class="row-between"><span class="tiny">Skins no catálogo</span><span class="badge neutral">${Z.fmtNumber(count)}</span></div>
        <div class="row-between"><span class="tiny">Atualizado</span><span class="tiny">${esc(when)}</span></div>
      </div>
      ${catalog && catalog.error ? `<p class="tiny mt-6" style="color:var(--warn)">${esc(catalog.error)}</p>` : ''}
      <button class="btn btn-ghost btn-sm btn-block mt-10" data-act="skin-refresh-catalog">${icon('refresh', 13)} Atualizar catálogo</button>
    </div>`;
  }

  function skinGridHtml() {
    if (state.loading) {
      return `<div class="content-loading" style="padding:24px"><span class="spinner sm"></span> Lendo skins...</div>`;
    }
    if (!state.skins.length) {
      return `<div class="empty-state compact" style="padding:22px 14px">
        <div class="empty-ico" style="width:44px;height:44px">${icon('shirt', 22)}</div>
        <h2 style="font-size:14px">Nenhuma skin salva</h2>
        <p>Envie um PNG 64×64 ou comece com uma skin padrão.</p>
      </div>`;
    }
    return `<div class="skin-grid">${state.skins.map(skin => `<button class="skin-tile ${skin.name === state.selected ? 'active' : ''}" data-act="skin-select" data-name="${esc(skin.name)}" title="${esc(skin.name)}">
      ${skin.url ? `<img src="${skin.head || skin.url}" alt="${esc(skin.name)}">` : icon('image', 22)}
      <span>${esc(skin.name)}</span>
      <span class="skin-del" data-act="skin-delete" data-name="${esc(skin.name)}" role="button" title="Remover skin">${icon('x', 11)}</span>
    </button>`).join('')}</div>`;
  }

  function layoutHtml() {
    const account = Z.getActiveAccount();
    const selected = selectedSkin();
    const previewName = selected ? selected.name : 'Nenhuma skin';
    const hasSkins = state.skins.length > 0;
    return `<div class="page-head">
      <div class="page-head-copy">
        <span class="eyebrow">${icon('shirt', 12)} Personalização</span>
        <h1>Skins</h1>
        <p>Envie sua skin, veja em 3D e aplique na conta ativa. Com o Discord conectado, ela é publicada automaticamente para os outros jogadores do Zick.</p>
      </div>
      <div class="page-head-actions">
        <button class="btn btn-ghost" data-act="nav" data-page="accounts">${icon('users', 15)} Contas</button>
        <button class="btn btn-primary" data-act="skin-upload">${icon('upload', 15)} Enviar skin</button>
      </div>
    </div>
    <div class="skins-layout">
      <section class="skin-stage">
        <div class="skin-stage-canvas"><canvas id="skin-canvas" aria-label="Prévia 3D da skin"></canvas></div>
        <div class="skin-stage-foot">
          <div class="skin-stage-name">
            <b>${esc(previewName)}</b>
            <small>${selected ? (state.variant === 'slim' ? 'Modelo slim' : 'Modelo clássico') : 'Envie um PNG para começar'}</small>
          </div>
          <div class="skin-stage-actions">
            <button class="icon-btn" data-act="skin-rotate" title="Girar automaticamente">${icon('rotate', 15)}</button>
            <button class="icon-btn" data-act="skin-reset" title="Centralizar">${icon('refresh', 15)}</button>
          </div>
        </div>
      </section>
      <div class="skin-controls">
        <section class="panel">
          <div class="section-head">
            <div>
              <h2 class="section-title">${icon('shirt', 16)} Suas skins</h2>
              <p class="section-sub">${hasSkins ? state.skins.length + ' skin' + (state.skins.length === 1 ? '' : 's') + ' salva' + (state.skins.length === 1 ? '' : 's') : 'Nenhuma skin salva ainda'}.</p>
            </div>
            <button class="btn btn-ghost btn-sm" data-act="skin-upload">${icon('plus', 13)} Adicionar</button>
          </div>
          <div class="skin-account-line">
            <span class="account-avatar" data-avatar="${account ? esc(account.id) : ''}"><span class="avatar-fallback">${account ? esc(account.username.slice(0, 1).toUpperCase()) : '?'}</span></span>
            <span class="setup-copy"><small>Conta ativa</small><b>${account ? esc(account.username) : 'Nenhuma conta'}</b></span>
            ${account ? `<span class="badge ${account.skin ? 'accent' : 'neutral'}">${account.skin ? 'skin aplicada' : 'sem skin'}</span>` : `<button class="btn btn-soft btn-sm" data-act="nav" data-page="accounts">Criar conta</button>`}
          </div>
          <div class="mt-16">${skinGridHtml()}</div>
          ${!hasSkins ? `<div class="row mt-10" style="gap:6px;flex-wrap:wrap">
            <button class="btn btn-ghost btn-sm" data-act="skin-default" data-which="steve">${icon('user', 13)} Steve</button>
            <button class="btn btn-ghost btn-sm" data-act="skin-default" data-which="alex">${icon('user', 13)} Alex</button>
          </div>` : ''}
          <div class="divider"></div>
          <div class="skin-meta-grid">
            <div class="field">
              <span class="label">Modelo</span>
              <div class="segmented">
                <button class="${state.variant === 'classic' ? 'active' : ''}" data-act="skin-variant" data-variant="classic">Clássico</button>
                <button class="${state.variant === 'slim' ? 'active' : ''}" data-act="skin-variant" data-variant="slim">Slim</button>
              </div>
            </div>
            <div class="field">
              <span class="label">Aplicar</span>
              <button class="btn btn-primary" data-act="skin-apply" ${hasSkins ? '' : 'disabled'}>${icon('check', 14)} Aplicar nesta conta</button>
            </div>
          </div>
          <div class="upload-zone mt-16" data-act="skin-upload">
            ${icon('upload', 22)}
            <b>Arraste ou escolha um PNG 64×64</b>
            <small>Também aceitamos o formato antigo 64×32.</small>
          </div>
        </section>
        ${cloudHtml()}
        ${catalogHtml()}
      </div>
    </div>`;
  }

  function refreshPreview() {
    const skin = selectedSkin();
    const src = skin && skin.url ? skin.url : '';
    if (viewer) {
      viewer.setSkin(src, state.variant);
    }
    state.previewUrl = src;
  }

  async function loadAll() {
    state.loading = true;
    state.error = '';
    try {
      const list = await Z.api.listSkins();
      const out = [];
      for (const skin of list) {
        let url = '';
        let head = '';
        try { url = await Z.api.readSkinDataUrl(skin.path); } catch { /* arquivo ilegível */ }
        if (url) { try { head = await Z.headDataUrl(url); } catch { /* usa textura completa */ } }
        out.push({ name: skin.name, path: skin.path, url, head });
      }
      state.skins = out;
      const account = Z.getActiveAccount();
      const applied = account && account.skin && account.skin.name;
      state.variant = account && account.skin && account.skin.variant === 'slim' ? 'slim' : 'classic';
      state.selected = (applied && out.some(s => s.name === applied)) ? applied : (out[0] ? out[0].name : null);
      state.cloud = await Z.api.skinCloudStatus().catch(err => ({
        loggedIn: false,
        user: null,
        account: null,
        error: err.message
      }));
      state.catalog = state.cloud && state.cloud.catalog
        ? state.cloud.catalog
        : await Z.api.skinCatalogStatus().catch(() => null);
    } catch (err) {
      state.error = err.message || String(err);
    }
    state.loading = false;
  }

  function rerender() {
    const host = document.querySelector('.page');
    if (!host || Z.state.page !== 'skins') return;
    host.innerHTML = layoutHtml();
    mountViewer();
    Z.hydrateAvatars(host);
    updateStageName();
  }

  function updateStageName() {
    const skin = selectedSkin();
    const nameEl = document.querySelector('.skin-stage-name b');
    const subEl = document.querySelector('.skin-stage-name small');
    if (nameEl) nameEl.textContent = skin ? skin.name : 'Nenhuma skin';
    if (subEl) subEl.textContent = skin ? (state.variant === 'slim' ? 'Modelo slim' : 'Modelo clássico') : 'Envie um PNG para começar';
    document.querySelectorAll('.skin-tile').forEach(tile => {
      tile.classList.toggle('active', tile.getAttribute('data-name') === state.selected);
    });
  }

  function mountViewer() {
    const canvas = document.querySelector('#skin-canvas');
    if (!canvas) return;
    if (viewer) { try { viewer.destroy(); } catch { /* ignora */ } viewer = null; }
    if (!window.Skin3D) return;
    const skin = selectedSkin();
    try {
      viewer = window.Skin3D.mount(canvas, {
        autoRotate: true,
        rotateSpeed: 0.4,
        skin: skin && skin.url ? skin.url : ''
      });
      if (skin) viewer.setSkin(skin.url, state.variant);
      setTimeout(() => { try { viewer.resize(); } catch { /* ignora */ } }, 60);
    } catch (err) {
      Z.toast('Não foi possível iniciar a prévia 3D: ' + (err.message || err), 'warn');
    }
  }

  function bindFileOnce() {
    if (fileBound) return;
    fileBound = true;
    const input = document.getElementById('file-skin');
    if (!input) return;
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      input.value = '';
      if (!file) return;
      if (!/^image\/png$/i.test(file.type) && !/\.png$/i.test(file.name)) {
        Z.toast('Escolha um arquivo PNG.', 'warn');
        return;
      }
      try {
        const dataUrl = await new Promise((resolve, reject) => {
          const fr = new FileReader();
          fr.onload = () => resolve(String(fr.result || ''));
          fr.onerror = () => reject(new Error('Falha ao ler o arquivo.'));
          fr.readAsDataURL(file);
        });
        const base64 = dataUrl.replace(/^data:image\/png;base64,/, '');
        const baseName = file.name.replace(/\.png$/i, '').replace(/[^\w\-]/g, '_').slice(0, 40) || 'skin';
        const saved = await Z.api.saveSkin(baseName, base64);
        await loadAll();
        state.selected = saved && saved.name ? saved.name : baseName;
        rerender();
        Z.toast('Skin salva. Aplique na conta quando quiser.', 'success');
      } catch (err) {
        Z.toast(err.message || String(err), 'error');
      }
    });
  }

  async function applySelected() {
    const skin = selectedSkin();
    if (!skin) { Z.toast('Escolha uma skin primeiro.', 'warn'); return; }
    if (!Z.getActiveAccount()) {
      Z.toast('Adicione uma conta offline para aplicar a skin.', 'warn');
      Z.navigate('accounts');
      return;
    }
    try {
      const result = await Z.api.applySkin(skin.name, state.variant);
      await Z.refreshAccounts();
      await loadAll();
      rerender();
      if (result && result.noAccount) {
        Z.toast('Skin salva. Crie uma conta para aplicá-la.', 'success');
      } else if (state.cloud && state.cloud.loggedIn) {
        Z.toast(`Skin "${skin.name}" aplicada. Publicando no catálogo...`, 'info', 3000);
      } else {
        Z.toast(`Skin "${skin.name}" aplicada. Conecte o Discord para publicá-la automaticamente.`, 'info', 4500);
      }
    } catch (err) {
      Z.toast(err.message || String(err), 'error');
    }
  }

  Z.registerPage('skins', {
    async render(host) {
      bindFileOnce();
      host.innerHTML = `<div class="content-loading" style="min-height:50vh"><span class="spinner"></span> Carregando suas skins...</div>`;
      await loadAll();
      if (Z.state.page !== 'skins') return;
      rerender();
    },
    destroy() {
      if (viewer) { try { viewer.destroy(); } catch { /* ignora */ } viewer = null; }
    }
  });

  // ---------- ações ----------

  Z.action('skin-upload', () => {
    const input = document.getElementById('file-skin');
    if (input) input.click();
  });

  Z.action('skin-select', (data) => {
    if (!state.skins.some(s => s.name === data.name)) return;
    state.selected = data.name;
    updateStageName();
    refreshPreview();
  });

  Z.action('skin-variant', (data) => {
    state.variant = data.variant === 'slim' ? 'slim' : 'classic';
    document.querySelectorAll('[data-act="skin-variant"]').forEach(b => b.classList.toggle('active', b.getAttribute('data-variant') === state.variant));
    if (viewer) viewer.setSkin(state.previewUrl, state.variant);
    updateStageName();
  });

  Z.action('skin-apply', () => applySelected());

  Z.action('skin-delete', async (data) => {
    const ok = await Z.confirm({
      title: 'Remover skin?',
      message: `"${data.name}" será apagada do disco. Se estiver em uso, a conta ficará sem skin.`,
      confirmLabel: 'Remover',
      danger: true
    });
    if (!ok) return;
    try {
      await Z.api.removeSkin(data.name);
      const wasSelected = state.selected === data.name;
      await loadAll();
      if (wasSelected) state.selected = state.skins[0] ? state.skins[0].name : null;
      rerender();
      Z.toast('Skin removida.', 'success');
    } catch (err) { Z.toast(err.message || String(err), 'error'); }
  });

  Z.action('skin-default', async (data) => {
    const preset = DEFAULT_SKINS.find(s => s.name === data.which) || DEFAULT_SKINS[0];
    if (!preset.src) { Z.toast('Skin padrão indisponível.', 'error'); return; }
    try {
      const base64 = preset.src.replace(/^data:image\/png;base64,/, '');
      await Z.api.saveSkin(preset.name, base64);
      await loadAll();
      state.selected = preset.name;
      rerender();
      Z.toast('Skin ' + preset.label + ' adicionada.', 'success');
    } catch (err) { Z.toast(err.message || String(err), 'error'); }
  });

  Z.action('skin-cloud-login', async (data, el) => {
    const btn = el;
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner sm"></span> Abrindo Discord...';
    try {
      const result = await Z.api.skinCloudLogin();
      await Z.refreshAccounts();
      await loadAll();
      rerender();
      const publish = result && result.publish;
      if (publish && publish.ok) {
        Z.toast('Discord conectado e skin publicada!', 'success', 4000);
      } else if (publish && publish.error && !['no-skin', 'no-account', 'msa'].includes(publish.code)) {
        Z.toast('Discord conectado. ' + publish.error, 'warn', 6000);
      } else {
        Z.toast('Discord conectado. A publicação agora é automática.', 'success', 4000);
      }
    } catch (err) {
      Z.toast(err.message || String(err), 'error', 6000);
      btn.disabled = false;
      btn.innerHTML = `${icon('discord', 13)} Conectar Discord`;
    }
  });

  Z.action('skin-cloud-publish', async (data, el) => {
    const btn = el;
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner sm"></span> Publicando...';
    try {
      const result = await Z.api.skinCloudPublish();
      await Z.refreshAccounts();
      await loadAll();
      rerender();
      if (result && result.ok) {
        Z.toast('Skin publicada! Outros jogadores do Zick já podem vê-la.', 'success', 4500);
      } else {
        Z.toast((result && result.error) || 'Não foi possível publicar a skin.', 'error', 6000);
      }
    } catch (err) {
      Z.toast(err.message || String(err), 'error');
      btn.disabled = false;
      btn.innerHTML = `${icon('upload', 13)} Publicar agora`;
    }
  });

  Z.action('skin-cloud-logout', async () => {
    try {
      await Z.api.skinCloudLogout();
      await loadAll();
      rerender();
      Z.toast('Discord desconectado. Sua skin continua no catálogo.', 'success', 4000);
    } catch (err) {
      Z.toast(err.message || String(err), 'error');
    }
  });

  Z.action('skin-refresh-catalog', async (data, el) => {
    const btn = el;
    const html = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner sm"></span> Atualizando...';
    try {
      state.catalog = await Z.api.refreshSkinCatalog();
      rerender();
      Z.toast('Catálogo atualizado.', 'success', 2200);
    } catch (err) {
      Z.toast(err.message || String(err), 'error');
      btn.disabled = false;
      btn.innerHTML = html;
    }
  });

  // Publicação automática em segundo plano: atualiza a tela quando termina.
  if (Z.api.onSkinCloud) {
    Z.api.onSkinCloud(async (result) => {
      if (!result || Z.state.page !== 'skins') return;
      if (result.ok) {
        await loadAll();
        if (Z.state.page === 'skins') rerender();
        Z.toast('Skin publicada! Outros jogadores do Zick já podem vê-la.', 'success', 4500);
      } else if (result.code !== 'login' && result.error) {
        Z.toast(result.error, 'error', 6000);
      }
    });
  }

  Z.action('skin-reset', () => { if (viewer) viewer.resetView(); });
  Z.action('skin-rotate', () => {
    if (!viewer) return;
    const next = !viewer.getAutoRotate();
    viewer.setAutoRotate(next);
    Z.toast(next ? 'Giro automático ativado.' : 'Giro automático pausado.', 'info', 1600);
  });
})();
