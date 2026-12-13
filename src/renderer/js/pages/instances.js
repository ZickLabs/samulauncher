// Zick Launcher - instâncias (lista, criação e detalhe)
(function () {
  'use strict';
  const Z = window.Zick;
  if (!Z) return;
  const { esc, icon } = Z;

  const LOADERS = [
    { id: 'vanilla', label: 'Vanilla' },
    { id: 'fabric', label: 'Fabric' },
    { id: 'forge', label: 'Forge' },
    { id: 'neoforge', label: 'NeoForge' },
    { id: 'quilt', label: 'Quilt' }
  ];

  let detailTab = 'overview';
  const contentCache = new Map();
  const worldsCache = new Map();
  const shotCache = new Map();
  const contentPending = new Map();

  /** Uma requisição por instância; a aba e o prefetch não duplicam a leitura. */
  function fetchInstanceContent(id) {
    const key = String(id || '');
    if (contentPending.has(key)) return contentPending.get(key);
    const request = Z.api.listInstanceContent(key).finally(() => contentPending.delete(key));
    contentPending.set(key, request);
    return request;
  }

  function fmtResolution(inst, settings) {
    const s = inst && inst.settings || {};
    const w = s.width || settings.width || 854;
    const h = s.height || settings.height || 480;
    return `${w} × ${h}`;
  }

  function instanceCard(inst) {
    const loader = Z.loaderLabel(inst.loader);
    const active = inst.id === Z.state.activeInstanceId;
    return `<article class="instance-card ${active ? 'active' : ''}" data-act="instance-open" data-id="${esc(inst.id)}">
      <div class="instance-card-top">
        <span class="instance-ico"><img src="${Z.instanceIconSrc(inst.icon)}" alt=""></span>
        <div class="instance-title">
          <h3>${esc(inst.name)}</h3>
          <p>${esc(inst.baseGame || '')} · ${esc(loader)}</p>
        </div>
        <button class="icon-btn" data-act="instance-menu" data-id="${esc(inst.id)}" title="Opções">${icon('more', 16)}</button>
      </div>
      <div class="instance-card-badges">
        <span class="badge ${inst.loader ? 'accent' : 'neutral'}">${esc(loader)}</span>
        ${inst.id === Z.state.activeInstanceId ? '<span class="badge success">ativa</span>' : ''}
        <span class="badge neutral">${icon('clock', 11)} ${esc(Z.fmtPlaytime(inst.playtimeMs))}</span>
      </div>
      <div class="instance-card-stats">
        <span>${icon('history', 12)} ${inst.lastPlayedAt ? esc(Z.fmtRelative(inst.lastPlayedAt)) : 'nunca jogou'}</span>
        <span>${icon('calendar', 12)} ${esc(Z.fmtRelative(inst.createdAt))}</span>
      </div>
      <div class="instance-card-actions">
        <button class="btn btn-primary btn-sm" data-act="play" data-id="${esc(inst.id)}">${icon('play', 14)} Jogar</button>
        <button class="btn btn-ghost btn-sm" data-act="instance-open" data-id="${esc(inst.id)}">Detalhes</button>
      </div>
    </article>`;
  }

  function menu(id) {
    const inst = Z.state.instances.find(i => i.id === id);
    if (!inst) return;
    const modal = Z.openModal({
      title: inst.name,
      eyebrow: 'Instância',
      subtitle: `${Z.loaderLabel(inst.loader)} ${inst.baseGame || ''} · ${Z.fmtPlaytime(inst.playtimeMs)} jogadas`,
      width: 460,
      body: `<div class="action-list">
        <button class="action-row" data-menu-act="play">${icon('play', 16)}<span class="action-copy"><b>Jogar</b><small>Abrir o jogo com esta instância</small></span></button>
        <button class="action-row" data-menu-act="open">${icon('folder', 16)}<span class="action-copy"><b>Abrir pasta</b><small>Mods, saves, configs e capturas</small></span></button>
        <button class="action-row" data-menu-act="duplicate">${icon('copy', 16)}<span class="action-copy"><b>Duplicar instância</b><small>Copia a pasta e as configurações</small></span></button>
        <button class="action-row" data-menu-act="content">${icon('puzzle', 16)}<span class="action-copy"><b>Explorar conteúdo</b><small>Instalar mods, packs e shaders</small></span></button>
        <button class="action-row danger" data-menu-act="remove">${icon('trash', 16)}<span class="action-copy"><b>Excluir instância</b><small>Remove da lista (os arquivos ficam no disco)</small></span></button>
      </div>`
    });
    if (!modal) return;
    modal.el.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-menu-act]');
      if (!btn) return;
      const act = btn.getAttribute('data-menu-act');
      modal.close();
      if (act === 'play') return Z.launch(inst.id);
      if (act === 'open') return Z.api.openInstanceDir(inst.id).catch(err => Z.toast(err.message, 'error'));
      if (act === 'duplicate') {
        try {
          Z.toast('Duplicando instância...', 'info', 2400);
          const copy = await Z.api.duplicateInstance(inst.id);
          await Z.refreshInstances();
          Z.toast(`Instância "${copy.name}" criada.`, 'success');
        } catch (err) { Z.toast(err.message || String(err), 'error'); }
        return;
      }
      if (act === 'content') return Z.navigate('content', { instanceId: inst.id });
      if (act === 'remove') {
        const ok = await Z.confirm({
          title: 'Excluir instância?',
          message: `"${inst.name}" sairá da lista. A pasta com mods, mundos e capturas continuará no disco.`,
          confirmLabel: 'Excluir',
          danger: true
        });
        if (!ok) return;
        try {
          await Z.api.removeInstance(inst.id);
          if (Z.state.activeInstanceId === inst.id) Z.setActiveInstance(null);
          await Z.refreshInstances();
          Z.toast('Instância removida.', 'success');
          if (Z.state.page === 'instance') Z.navigate('instances');
          else Z.refresh();
        } catch (err) { Z.toast(err.message || String(err), 'error'); }
      }
    });
  }

  function openCreate() {
    const state = { icon: '🧱', loader: 'vanilla', versions: null, loaderVersions: null };
    const iconOptions = Z.ICON_OPTIONS.map(opt => `<button type="button" class="icon-option ${opt.value === state.icon ? 'selected' : ''}" data-icon="${opt.value}" title="${esc(opt.label)}"><img src="${Z.instanceIconSrc(opt.value)}" alt=""></button>`).join('');

    const modal = Z.openModal({
      title: 'Nova instância',
      eyebrow: 'Criar',
      subtitle: 'Escolha um nome, a versão do Minecraft e, se quiser, um mod loader.',
      width: 620,
      body: `<div class="form-stack">
        <div class="field">
          <label class="label" for="new-instance-name">Nome da instância</label>
          <input id="new-instance-name" class="input" maxlength="40" placeholder="Ex.: Aventura com amigos" autocomplete="off">
        </div>
        <div class="field">
          <span class="label">Ícone <small>aparece na lista e no menu</small></span>
          <div class="icon-picker">${iconOptions}</div>
        </div>
        <div class="form-grid">
          <div class="field">
            <label class="label" for="new-instance-version">Versão do Minecraft</label>
            <select id="new-instance-version" class="select"><option value="">Carregando versões...</option></select>
          </div>
          <div class="field">
            <label class="label">Mod loader</label>
            <div class="segmented" id="create-loaders">${LOADERS.map(l => `<button type="button" data-loader="${l.id}" class="${l.id === 'vanilla' ? 'active' : ''}">${l.label}</button>`).join('')}</div>
          </div>
        </div>
        <div class="field hidden" id="create-loader-field">
          <label class="label" for="new-instance-loader">Versão do loader <small>recomendada por padrão</small></label>
          <select id="new-instance-loader" class="select"><option value="">Carregando...</option></select>
        </div>
        <div class="hint">${icon('info', 15)}<span>Os arquivos da versão e do loader são baixados automaticamente na criação. Você pode acompanhar o progresso na barra inferior.</span></div>
        <div class="form-note">Dica: use uma instância separada para cada modpack ou conjunto de mods. Assim, atualizações não quebram seus mundos.</div>
      </div>`,
      footer: `<button class="btn btn-ghost" data-close>Cancelar</button>
        <button class="btn btn-primary" id="create-submit">${icon('plus', 15)} Criar instância</button>`
    });
    if (!modal) return;

    const el = modal.el;
    const nameInput = el.querySelector('#new-instance-name');
    const versionSelect = el.querySelector('#new-instance-version');
    const loaderSelect = el.querySelector('#new-instance-loader');
    const loaderField = el.querySelector('#create-loader-field');
    const submit = el.querySelector('#create-submit');

    el.querySelector('[data-close]').addEventListener('click', () => modal.close());
    el.querySelectorAll('.icon-option').forEach(btn => {
      btn.addEventListener('click', () => {
        el.querySelectorAll('.icon-option').forEach(b => b.classList.remove('selected'));
        btn.classList.add('selected');
        state.icon = btn.getAttribute('data-icon');
      });
    });

    function fillVersions(list) {
      const rows = (list || [])
        .filter(v => v && v.id)
        .sort((a, b) => new Date(b.releaseTime || 0) - new Date(a.releaseTime || 0));
      if (!rows.length) {
        versionSelect.innerHTML = '<option value="">Nenhuma versão encontrada</option>';
        return;
      }
      const preferred = ['1.21.4', '1.21.1', '1.20.1', '1.19.2', '1.18.2', '1.16.5', '1.12.2', '1.8.9'];
      versionSelect.innerHTML = rows.map(v => `<option value="${esc(v.id)}">${esc(v.id)}${v.type && v.type !== 'release' ? ' — ' + esc(v.type) : ''}</option>`).join('');
      // Abre na versão mais recente (a lista remota já vem só com releases).
      const newest = rows[0] && rows[0].id;
      const found = preferred.find(p => rows.some(v => v.id === p));
      versionSelect.value = newest || found || rows[0].id;
    }

    Z.api.listRemoteVersions(false)
      .then(fillVersions)
      .catch(err => {
        versionSelect.innerHTML = '<option value="">Falha ao carregar</option>';
        Z.toast('Não foi possível carregar as versões: ' + (err.message || err), 'error');
      });

    async function loadLoaderVersions() {
      if (state.loader === 'vanilla') return;
      const game = versionSelect.value;
      loaderSelect.innerHTML = '<option value="">Carregando...</option>';
      state.loaderVersions = null;
      try {
        const list = await Z.api.listLoaderVersions(state.loader, game);
        state.loaderVersions = list;
        loaderSelect.innerHTML = `<option value="">Recomendada automaticamente</option>` +
          (list || []).map(v => `<option value="${esc(v.version)}">${esc(v.label || v.version)}${v.tag ? ' — ' + esc(v.tag) : ''}</option>`).join('');
      } catch (err) {
        loaderSelect.innerHTML = `<option value="">Não foi possível listar (usar recomendada)</option>`;
        Z.toast('Loader: ' + (err.message || err), 'warn');
      }
    }

    el.querySelectorAll('#create-loaders [data-loader]').forEach(btn => {
      btn.addEventListener('click', () => {
        el.querySelectorAll('#create-loaders [data-loader]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        state.loader = btn.getAttribute('data-loader');
        loaderField.classList.toggle('hidden', state.loader === 'vanilla');
        if (state.loader !== 'vanilla') loadLoaderVersions();
      });
    });
    versionSelect.addEventListener('change', () => {
      if (state.loader !== 'vanilla') loadLoaderVersions();
    });

    submit.addEventListener('click', async () => {
      const name = nameInput.value.trim();
      if (!name) { Z.toast('Dê um nome para a instância.', 'warn'); nameInput.focus(); return; }
      const baseGame = versionSelect.value;
      if (!baseGame) { Z.toast('Escolha a versão do Minecraft.', 'warn'); return; }
      const loaderVersion = state.loader !== 'vanilla' ? (loaderSelect.value || null) : null;
      submit.disabled = true;
      submit.innerHTML = '<span class="spinner sm"></span> Criando...';
      try {
        const inst = await Z.api.createInstance({
          name,
          baseGame,
          loader: state.loader === 'vanilla' ? null : state.loader,
          loaderVersion,
          icon: state.icon
        });
        modal.close();
        await Z.refreshInstances();
        Z.setActiveInstance(inst.id);
        Z.toast(`Instância "${inst.name}" criada.`, 'success');
        Z.navigate('instance', { id: inst.id });
      } catch (err) {
        Z.toast(err.message || String(err), 'error');
        submit.disabled = false;
        submit.innerHTML = icon('plus', 15) + ' Criar instância';
      }
    });
    setTimeout(() => { try { nameInput.focus(); } catch { /* ignora */ } }, 80);
  }

  function tabButton(tab, label, ico, count) {
    return `<button class="tab ${detailTab === tab ? 'active' : ''}" data-act="instance-tab" data-tab="${tab}">
      ${icon(ico, 15)} ${label}${count !== undefined ? `<span class="count">${count}</span>` : ''}
    </button>`;
  }

  function detailHero(inst) {
    return `<section class="detail-hero">
      <span class="detail-ico"><img src="${Z.instanceIconSrc(inst.icon)}" alt=""></span>
      <div class="detail-copy">
        <span class="eyebrow">${icon('layers', 12)} Instância</span>
        <h1>${esc(inst.name)}</h1>
        <p>${esc(inst.baseGame || '')} · ${esc(Z.loaderLabel(inst.loader))}${inst.loaderVersion ? ' ' + esc(inst.loaderVersion) : ''} · ${inst.playtimeMs ? esc(Z.fmtPlaytime(inst.playtimeMs)) + ' de jogo' : 'Ainda não jogou'}</p>
        <div class="detail-badges">
          ${inst.id === Z.state.activeInstanceId ? '<span class="badge success">instância ativa</span>' : ''}
          <span class="badge neutral">${icon('folder', 11)} ${esc(inst.folder || '')}</span>
          <span class="badge neutral">${icon('calendar', 11)} criada ${esc(Z.fmtRelative(inst.createdAt))}</span>
        </div>
      </div>
      <div class="detail-actions">
        <button class="btn btn-ghost" data-act="instance-open-dir" data-id="${esc(inst.id)}">${icon('folderOpen', 16)} Pasta</button>
        <button class="btn btn-primary" data-act="play" data-id="${esc(inst.id)}">${icon('play', 16)} Jogar</button>
      </div>
    </section>`;
  }

  function statCards(inst) {
    return `<div class="detail-stats">
      <div class="stat-card"><small>${icon('package', 11)} Versão</small><b>${esc(inst.baseGame || '—')}</b></div>
      <div class="stat-card"><small>${icon('layers', 11)} Loader</small><b>${esc(Z.loaderLabel(inst.loader))}${inst.loaderVersion ? ' ' + esc(inst.loaderVersion) : ''}</b></div>
      <div class="stat-card"><small>${icon('clock', 11)} Tempo de jogo</small><b>${esc(Z.fmtPlaytime(inst.playtimeMs))}</b></div>
      <div class="stat-card"><small>${icon('history', 11)} Último acesso</small><b>${inst.lastPlayedAt ? esc(Z.fmtRelative(inst.lastPlayedAt)) : 'Nunca'}</b></div>
    </div>`;
  }

  function settingsSummary(inst) {
    const s = inst.settings || {};
    const g = Z.state.settings || {};
    const mem = s.memoryMb || g.memoryMb || 4096;
    const full = s.fullscreen === undefined ? 'Padrão global' : (s.fullscreen ? 'Tela cheia' : 'Janela');
    return `<div class="setup-list">
      <div class="setup-row"><span class="setup-ico">${icon('memory', 15)}</span><span class="setup-copy"><small>Memória</small><b>${Z.fmtNumber(mem)} MB</b></span><span class="setup-value">${s.memoryMb ? 'nesta instância' : 'global'}</span></div>
      <div class="setup-row"><span class="setup-ico">${icon('monitor', 15)}</span><span class="setup-copy"><small>Resolução</small><b>${fmtResolution(inst, g)}</b></span><span class="setup-value">${s.width || s.height ? 'nesta instância' : 'global'}</span></div>
      <div class="setup-row"><span class="setup-ico">${icon('fullscreen', 15)}</span><span class="setup-copy"><small>Modo de tela</small><b>${full}</b></span></div>
      <div class="setup-row"><span class="setup-ico">${icon('java', 15)}</span><span class="setup-copy"><small>Java</small><b class="truncate">${esc(s.javaPath || g.javaPath || 'Automático')}</b></span></div>
      ${s.server ? `<div class="setup-row"><span class="setup-ico">${icon('server', 15)}</span><span class="setup-copy"><small>Servidor (quick play)</small><b>${esc(s.server)}</b></span></div>` : ''}
    </div>`;
  }

  function overviewHtml(inst) {
    const mods = contentCache.get(inst.id);
    const counts = mods ? `<span class="badge neutral">${mods.total} arquivo${mods.total === 1 ? '' : 's'}</span>` : '';
    return `${statCards(inst)}
    <div class="detail-grid">
      <div>
        <section class="detail-card">
          <h3>${icon('sliders', 15)} Configurações da instância</h3>
          <p>Valores que sobrescrevem as preferências globais ao jogar esta instância.</p>
          ${settingsSummary(inst)}
        </section>
        <section class="detail-card">
          <h3>${icon('folder', 15)} Atalhos rápidos</h3>
          <p>Acesse as pastas que mais importam sem sair do launcher.</p>
          <div class="action-list">
            <button class="action-row" data-act="instance-subdir" data-id="${esc(inst.id)}" data-subdir="mods"><span class="action-ico">${icon('puzzle', 15)}</span><span class="action-copy"><b>Mods</b><small>Abrir a pasta de mods ${counts}</small></span>${icon('chevronRight', 15)}</button>
            <button class="action-row" data-act="instance-subdir" data-id="${esc(inst.id)}" data-subdir="saves"><span class="action-ico">${icon('globe', 15)}</span><span class="action-copy"><b>Mundos</b><small>Ver os saves desta instância</small></span>${icon('chevronRight', 15)}</button>
            <button class="action-row" data-act="instance-subdir" data-id="${esc(inst.id)}" data-subdir="resourcepacks"><span class="action-ico">${icon('image', 15)}</span><span class="action-copy"><b>Resource packs</b><small>Texturas e packs de recursos</small></span>${icon('chevronRight', 15)}</button>
            <button class="action-row" data-act="instance-subdir" data-id="${esc(inst.id)}" data-subdir="screenshots"><span class="action-ico">${icon('image', 15)}</span><span class="action-copy"><b>Capturas</b><small>Fotos tiradas no jogo</small></span>${icon('chevronRight', 15)}</button>
          </div>
        </section>
      </div>
      <div>
        <section class="detail-card">
          <h3>${icon('wrench', 15)} Gerenciar</h3>
          <p>Edite a identidade da instância ou o conteúdo instalado.</p>
          <div class="action-list">
            <button class="action-row" data-act="instance-tab" data-tab="settings" data-id="${esc(inst.id)}"><span class="action-ico">${icon('edit', 15)}</span><span class="action-copy"><b>Editar instância</b><small>Nome, ícone, memória e Java</small></span>${icon('chevronRight', 15)}</button>
            <button class="action-row" data-act="instance-tab" data-tab="content" data-id="${esc(inst.id)}"><span class="action-ico">${icon('puzzle', 15)}</span><span class="action-copy"><b>Conteúdo instalado</b><small>Ativar, desativar ou remover</small></span>${icon('chevronRight', 15)}</button>
            <button class="action-row" data-act="instance-duplicate" data-id="${esc(inst.id)}"><span class="action-ico">${icon('copy', 15)}</span><span class="action-copy"><b>Duplicar</b><small>Criar uma cópia com os mesmos arquivos</small></span>${icon('chevronRight', 15)}</button>
            <button class="action-row danger" data-act="instance-delete" data-id="${esc(inst.id)}"><span class="action-ico">${icon('trash', 15)}</span><span class="action-copy"><b>Excluir da lista</b><small>A pasta permanece no disco</small></span>${icon('chevronRight', 15)}</button>
          </div>
        </section>
        <section class="detail-card">
          <h3>${icon('info', 15)} Sobre</h3>
          <p>Identificador interno e pasta usada por esta instância.</p>
          <div class="setup-list">
            <div class="setup-row"><span class="setup-copy"><small>ID</small><b class="mono truncate">${esc(inst.id)}</b></span><button class="icon-btn" data-act="copy" data-copy="${esc(inst.id)}" title="Copiar">${icon('copy', 13)}</button></div>
            <div class="setup-row"><span class="setup-copy"><small>Pasta</small><b class="mono truncate">${esc(inst.folder || inst.id)}</b></span></div>
          </div>
        </section>
      </div>
    </div>`;
  }

  function contentGroup(key, label, items) {
    if (!items || !items.length) return '';
    return `<div class="installed-group">
      <h4>${esc(label)} · ${items.length}</h4>
      ${items.map(item => `<div class="installed-row ${item.enabled ? '' : 'disabled'}">
        <span class="installed-ico">${icon(key === 'mod' ? 'puzzle' : key === 'resourcepack' ? 'image' : 'sparkles', 15)}</span>
        <span class="installed-copy"><b>${esc(item.name)}</b><small>${Z.fmtBytes(item.size)}${item.enabled ? '' : ' · desativado'}</small></span>
        <span class="installed-actions">
          <button class="icon-btn" data-act="instance-content-toggle" data-id="${esc(currentInstanceId())}" data-kind="${key}" data-name="${esc(item.name)}" data-enabled="${item.enabled}" title="${item.enabled ? 'Desativar' : 'Ativar'}">${icon(item.enabled ? 'pause' : 'play', 13)}</button>
          <button class="icon-btn danger" data-act="instance-content-remove" data-id="${esc(currentInstanceId())}" data-kind="${key}" data-name="${esc(item.name)}" title="Remover">${icon('trash', 13)}</button>
        </span>
      </div>`).join('')}
    </div>`;
  }

  function currentInstanceId() {
    return detailInstanceId || null;
  }
  let detailInstanceId = null;

  function contentHtml(inst) {
    const data = contentCache.get(inst.id);
    if (!data) return `<div class="content-loading"><span class="spinner sm"></span> Lendo o conteúdo da instância...</div>`;
    if (data.error) {
      return `<div class="empty-state compact">
        <div class="empty-ico">${icon('alert', 26)}</div>
        <h2>Não foi possível ler o conteúdo</h2>
        <p>${esc(data.error)}</p>
        <button class="btn btn-primary btn-sm" data-act="instance-content-refresh" data-id="${esc(inst.id)}">${icon('refresh', 14)} Tentar novamente</button>
      </div>`;
    }
    if (!data.total) {
      return `<div class="empty-state compact">
        <div class="empty-ico">${icon('packageOpen', 26)}</div>
        <h2>Nenhum conteúdo instalado</h2>
        <p>${inst.loader ? 'Baixe mods, resource packs e shaders compatíveis com esta instância.' : 'Esta instância é vanilla. Crie uma instância com Fabric, Forge, NeoForge ou Quilt para instalar mods.'}</p>
        <button class="btn btn-primary btn-sm" data-act="content-browse" data-id="${esc(inst.id)}">${icon('search', 14)} Explorar conteúdo</button>
      </div>`;
    }
    return `<div class="row-between mb-0 mt-6">
      <div class="row">
        <span class="badge neutral">${data.total} arquivo${data.total === 1 ? '' : 's'}</span>
        ${data.disabledTotal ? `<span class="badge warn">${data.disabledTotal} desativado${data.disabledTotal === 1 ? '' : 's'}</span>` : ''}
      </div>
      <div class="row">
        <button class="btn btn-ghost btn-sm" data-act="instance-content-refresh" data-id="${esc(inst.id)}" title="Reler a pasta de mods">${icon('refresh', 13)} Atualizar</button>
        <button class="btn btn-ghost btn-sm" data-act="instance-subdir" data-id="${esc(inst.id)}" data-subdir="mods">${icon('folder', 13)} Abrir pasta</button>
        <button class="btn btn-soft btn-sm" data-act="content-browse" data-id="${esc(inst.id)}">${icon('plus', 13)} Adicionar conteúdo</button>
      </div>
    </div>
    <div class="mt-16">
      ${contentGroup('mod', 'Mods', data.mods)}
      ${contentGroup('resourcepack', 'Resource packs', data.resourcepacks)}
      ${contentGroup('shader', 'Shaders', data.shaderpacks)}
    </div>`;
  }

  function worldsHtml(inst) {
    const data = worldsCache.get(inst.id);
    if (!data) return `<div class="content-loading"><span class="spinner sm"></span> Procurando mundos...</div>`;
    if (!data.worlds.length) {
      return `<div class="empty-state compact">
        <div class="empty-ico">${icon('globe', 26)}</div>
        <h2>Nenhum mundo encontrado</h2>
        <p>Entre no jogo e crie um mundo. Ele aparece aqui automaticamente, com o ícone e a data do último acesso.</p>
        <button class="btn btn-ghost btn-sm" data-act="instance-subdir" data-id="${esc(inst.id)}" data-subdir="saves">${icon('folder', 14)} Abrir pasta de saves</button>
      </div>`;
    }
    return `<div class="row mb-0" style="justify-content:space-between">
      <span class="tiny">${data.worlds.length} mundo${data.worlds.length === 1 ? '' : 's'} em <b>saves</b></span>
      <button class="btn btn-ghost btn-sm" data-act="instance-subdir" data-id="${esc(inst.id)}" data-subdir="saves">${icon('folder', 13)} Abrir pasta</button>
    </div>
    <div class="world-list mt-10">${data.worlds.map(w => `<div class="world-row">
      <span class="world-icon ${w.icon ? '' : 'empty'}">${w.icon ? `<img src="${w.icon}" alt="">` : icon('globe', 18)}</span>
      <span class="world-copy"><b>${esc(w.name)}</b><small>${esc(w.lastPlayed ? 'último acesso ' + Z.fmtRelative(w.lastPlayed) : 'sem level.dat')}</small></span>
      <button class="icon-btn" data-act="instance-open-file" data-id="${esc(inst.id)}" data-path="saves/${esc(w.folder)}" title="Abrir no Explorer">${icon('external', 14)}</button>
    </div>`).join('')}</div>`;
  }

  function screenshotsHtml(inst) {
    const data = shotCache.get(inst.id);
    if (!data) return `<div class="content-loading"><span class="spinner sm"></span> Procurando capturas...</div>`;
    if (!data.screenshots.length) {
      return `<div class="empty-state compact">
        <div class="empty-ico">${icon('image', 26)}</div>
        <h2>Nenhuma captura ainda</h2>
        <p>Use F2 dentro do jogo para salvar capturas. Elas aparecem aqui para você ver e abrir.</p>
        <button class="btn btn-ghost btn-sm" data-act="instance-subdir" data-id="${esc(inst.id)}" data-subdir="screenshots">${icon('folder', 14)} Abrir pasta</button>
      </div>`;
    }
    return `<div class="row mb-0" style="justify-content:space-between">
      <span class="tiny">${data.screenshots.length} captura${data.screenshots.length === 1 ? '' : 's'}</span>
      <button class="btn btn-ghost btn-sm" data-act="instance-subdir" data-id="${esc(inst.id)}" data-subdir="screenshots">${icon('folder', 13)} Abrir pasta</button>
    </div>
    <div class="screenshot-grid mt-10">${data.screenshots.map((s, i) => `<button class="screenshot-tile" data-act="instance-screenshot-view" data-id="${esc(inst.id)}" data-index="${i}" title="${esc(s.name)}">
      <img src="${s.src || ''}" alt="${esc(s.name)}" loading="lazy">
      <span>${esc(s.name)}</span>
    </button>`).join('')}</div>`;
  }

  function settingsFormHtml(inst) {
    const s = inst.settings || {};
    const g = Z.state.settings || {};
    return `<form id="instance-settings-form" data-id="${esc(inst.id)}">
      <div class="detail-grid">
        <div>
          <section class="detail-card">
            <h3>${icon('edit', 15)} Identidade</h3>
            <p>Como esta instância aparece dentro do launcher.</p>
            <div class="form-stack">
              <div class="field">
                <label class="label" for="inst-name">Nome</label>
                <input class="input" id="inst-name" name="name" maxlength="40" value="${esc(inst.name)}">
              </div>
              <div class="field">
                <span class="label">Ícone</span>
                <div class="icon-picker" id="inst-icon-picker">${Z.ICON_OPTIONS.map(opt => `<button type="button" class="icon-option ${opt.value === inst.icon ? 'selected' : ''}" data-icon="${opt.value}" title="${esc(opt.label)}"><img src="${Z.instanceIconSrc(opt.value)}" alt=""></button>`).join('')}</div>
                <input type="hidden" name="icon" id="inst-icon" value="${esc(inst.icon)}">
              </div>
            </div>
          </section>
          <section class="detail-card">
            <h3>${icon('memory', 15)} Desempenho</h3>
            <p>Deixe em branco para usar a configuração global (${Z.fmtNumber(g.memoryMb || 4096)} MB · ${g.width || 854}×${g.height || 480}).</p>
            <div class="form-stack">
              <div class="form-grid">
                <div class="field">
                  <label class="label" for="inst-memory">Memória (MB)</label>
                  <input class="input" id="inst-memory" name="memoryMb" type="number" min="512" max="32768" step="512" placeholder="Automático" value="${s.memoryMb || ''}">
                </div>
                <div class="field">
                  <label class="label" for="inst-fullscreen">Modo de tela</label>
                  <select class="select" id="inst-fullscreen" name="fullscreen">
                    <option value="inherit" ${s.fullscreen === undefined ? 'selected' : ''}>Padrão global</option>
                    <option value="on" ${s.fullscreen === true ? 'selected' : ''}>Tela cheia</option>
                    <option value="off" ${s.fullscreen === false ? 'selected' : ''}>Janela</option>
                  </select>
                </div>
              </div>
              <div class="form-grid">
                <div class="field">
                  <label class="label" for="inst-width">Largura</label>
                  <input class="input" id="inst-width" name="width" type="number" min="320" max="7680" placeholder="${g.width || 854}" value="${s.width || ''}">
                </div>
                <div class="field">
                  <label class="label" for="inst-height">Altura</label>
                  <input class="input" id="inst-height" name="height" type="number" min="240" max="4320" placeholder="${g.height || 480}" value="${s.height || ''}">
                </div>
              </div>
              <div class="field">
                <label class="label" for="inst-args">Argumentos JVM extras</label>
                <textarea class="textarea" id="inst-args" name="extraJvmArgs" placeholder="-XX:+UseG1GC -XX:MaxGCPauseMillis=50">${esc(s.extraJvmArgs || '')}</textarea>
              </div>
            </div>
          </section>
        </div>
        <div>
          <section class="detail-card">
            <h3>${icon('java', 15)} Java e servidor</h3>
            <p>Um Java específico pode ser necessário para versões antigas.</p>
            <div class="form-stack">
              <div class="field">
                <label class="label" for="inst-java">Java personalizado <small>vazio = automático</small></label>
                <div class="row">
                  <input class="input grow" id="inst-java" name="javaPath" value="${esc(s.javaPath || '')}" placeholder="Automático (recomendado)">
                  <button type="button" class="btn btn-ghost" data-act="instance-java-pick">${icon('folderOpen', 14)}</button>
                  <button type="button" class="icon-btn" data-act="instance-java-clear" title="Limpar">${icon('x', 14)}</button>
                </div>
              </div>
              <div class="field">
                <label class="label" for="inst-server">Entrar direto em um servidor <small>opcional</small></label>
                <input class="input" id="inst-server" name="server" value="${esc(s.server || '')}" placeholder="ex.: meuservidor.com">
                <span class="form-note">O jogo abre já conectando a este endereço (quick play).</span>
              </div>
            </div>
          </section>
          <section class="detail-card">
            <h3>${icon('info', 15)} Como funciona</h3>
            <p>As configurações desta instância só valem para ela. Ao limpar um campo, o valor global volta a ser usado.</p>
            <div class="hint">${icon('info', 14)}<span>Feche o jogo antes de alterar as configurações. As mudanças valem no próximo lançamento.</span></div>
            <div class="form-actions mt-16">
              <button type="button" class="btn btn-ghost" data-act="instance-tab" data-tab="overview" data-id="${esc(inst.id)}">Voltar</button>
              <button type="button" class="btn btn-primary" data-act="instance-settings-save" data-id="${esc(inst.id)}">${icon('save', 14)} Salvar alterações</button>
            </div>
          </section>
        </div>
      </div>
    </form>`;
  }

  async function loadTabData(inst, tab, host) {
    const id = inst.id;
    const body = host.querySelector('#instance-tab-body');
    if (!body) return;
    if (tab === 'content' && !contentCache.has(id)) {
      try {
        contentCache.set(id, await fetchInstanceContent(id));
      } catch (err) {
        contentCache.set(id, { mods: [], resourcepacks: [], shaderpacks: [], total: 0, disabledTotal: 0, error: err.message });
      }
      if (Z.state.page === 'instance' && detailInstanceId === id && detailTab === 'content') body.innerHTML = contentHtml(inst);
    }
    if (tab === 'worlds' && !worldsCache.has(id)) {
      try {
        worldsCache.set(id, await Z.api.instanceWorlds(id));
      } catch (err) {
        worldsCache.set(id, { worlds: [], error: err.message });
      }
      if (Z.state.page === 'instance' && detailInstanceId === id && detailTab === 'worlds') body.innerHTML = worldsHtml(inst);
    }
    if (tab === 'screenshots' && !shotCache.has(id)) {
      try {
        const data = await Z.api.instanceScreenshots(id);
        const list = data.screenshots || [];
        shotCache.set(id, { screenshots: list });
        if (Z.state.page === 'instance' && detailInstanceId === id && detailTab === 'screenshots') body.innerHTML = screenshotsHtml(inst);
        for (const item of list) {
          Z.api.readInstanceImage(id, item.path)
            .then(src => {
              item.src = src;
              if (Z.state.page === 'instance' && detailInstanceId === id && detailTab === 'screenshots') {
                const img = body.querySelector(`[data-index="${list.indexOf(item)}"] img`);
                if (img) img.src = src;
              }
            })
            .catch(() => { /* captura ilegível */ });
        }
      } catch (err) {
        shotCache.set(id, { screenshots: [], error: err.message });
      }
    }
  }

  function renderTab(inst, host, tab) {
    detailTab = tab;
    host.querySelectorAll('.detail-tabs .tab').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-tab') === tab);
    });
    const body = host.querySelector('#instance-tab-body');
    if (!body) return;
    body.innerHTML = tab === 'overview' ? overviewHtml(inst)
      : tab === 'content' ? contentHtml(inst)
        : tab === 'worlds' ? worldsHtml(inst)
          : tab === 'screenshots' ? screenshotsHtml(inst)
            : settingsFormHtml(inst);
    body.className = 'detail-panel';
    loadTabData(inst, tab, host);
  }

  /**
   * Chamado quando um download termina: a lista de arquivos em disco mudou.
   * Sem isso, a aba Conteúdo ficava com o retrato vazio da primeira abertura.
   */
  function invalidateInstanceContent(instanceId) {
    const id = String(instanceId || '');
    if (!id) return;
    contentCache.delete(id);
    if (Z.state.page !== 'instance' || detailInstanceId !== id) return;
    const inst = findInstance(id);
    const host = document.querySelector('.page');
    if (!inst || !host) return;
    if (detailTab === 'content') {
      renderTab(inst, host, 'content');
    } else if (detailTab === 'overview') {
      const body = host.querySelector('#instance-tab-body');
      if (body) body.innerHTML = overviewHtml(inst);
    }
  }
  Z.invalidateInstanceContent = invalidateInstanceContent;

  Z.registerPage('instances', {
    async render(host) {
      detailInstanceId = null;
      const instances = Z.state.instances;
      host.innerHTML = `<div class="page-head">
        <div class="page-head-copy">
          <span class="eyebrow">${icon('layers', 12)} Biblioteca</span>
          <h1>Instâncias</h1>
          <p>Cada instância tem sua própria pasta de mods, mundos e configurações. Crie quantas quiser.</p>
        </div>
        <div class="page-head-actions">
          <button class="btn btn-ghost" data-act="refresh-instances">${icon('refresh', 15)} Atualizar</button>
          <button class="btn btn-primary" data-act="create-instance">${icon('plus', 16)} Nova instância</button>
        </div>
      </div>
      ${instances.length ? `<div class="instance-grid">${instances.map(instanceCard).join('')}
        <button class="new-instance-card" data-act="create-instance">
          <span class="new-instance-plus">${icon('plus', 22)}</span>
          <b>Nova instância</b>
          <span class="tiny">Escolha versão, loader e ícone</span>
        </button>
      </div>` : `<div class="empty-state">
        <div class="empty-ico">${icon('layers', 30)}</div>
        <h2>Nenhuma instância ainda</h2>
        <p>Crie sua primeira instância para baixar o Minecraft e começar a jogar. Você pode ter várias, cada uma com mods e mundos separados.</p>
        <button class="btn btn-primary" data-act="create-instance">${icon('plus', 16)} Criar primeira instância</button>
      </div>`}`;
    }
  });

  Z.registerPage('instance', {
    async render(host, options) {
      const id = options && options.id;
      let inst = Z.state.instances.find(i => i.id === id) || null;
      if (!inst) {
        try {
          const list = await Z.api.listInstances();
          Z.setInstances(list);
          inst = list.find(i => i.id === id) || null;
        } catch { /* ignora */ }
      }
      if (!inst) {
        host.innerHTML = `<div class="empty-state">
          <div class="empty-ico">${icon('alert', 28)}</div>
          <h2>Instância não encontrada</h2>
          <p>Ela pode ter sido excluída. Volte para a lista e escolha outra.</p>
          <button class="btn btn-primary" data-act="nav" data-page="instances">Ver instâncias</button>
        </div>`;
        return;
      }
      detailInstanceId = inst.id;
      detailTab = 'overview';
      const content = contentCache.get(inst.id);
      const worlds = worldsCache.get(inst.id);
      const shots = shotCache.get(inst.id);
      host.innerHTML = detailHero(inst) +
        `<div class="tabs detail-tabs">
          ${tabButton('overview', 'Visão geral', 'home')}
          ${tabButton('content', 'Conteúdo', 'puzzle', content ? content.total : undefined)}
          ${tabButton('worlds', 'Mundos', 'globe', worlds ? worlds.worlds.length : undefined)}
          ${tabButton('screenshots', 'Capturas', 'image', shots ? shots.screenshots.length : undefined)}
          ${tabButton('settings', 'Ajustes', 'sliders')}
        </div>
        <div class="detail-panel" id="instance-tab-body">${overviewHtml(inst)}</div>`;
      loadTabData(inst, 'overview', host);

      // Prefetch do conteúdo para a aba já abrir com a contagem certa.
      if (!contentCache.has(inst.id)) {
        fetchInstanceContent(inst.id).then(data => {
          contentCache.set(inst.id, data);
          if (Z.state.page !== 'instance' || detailInstanceId !== inst.id) return;
          const tab = document.querySelector('.detail-tabs [data-tab="content"]');
          if (!tab) return;
          const count = tab.querySelector('.count');
          if (count) count.textContent = data.total;
          else if (data.total) tab.insertAdjacentHTML('beforeend', `<span class="count">${data.total}</span>`);
        }).catch(() => { /* a aba tenta de novo ao ser aberta */ });
      }
    }
  });

  function findInstance(id) {
    return Z.state.instances.find(i => i.id === id) || null;
  }

  // ---------- ações ----------

  Z.action('create-instance', () => openCreate());
  Z.action('refresh-instances', async () => {
    try { await Z.refreshInstances(); Z.toast('Lista atualizada.', 'success', 1800); Z.refresh(); }
    catch (err) { Z.toast(err.message || String(err), 'error'); }
  });
  Z.action('instance-menu', (_data, el) => menu(el.getAttribute('data-id')));
  Z.action('instance-open', (data) => {
    if (!data.id) return;
    Z.setActiveInstance(data.id);
    Z.navigate('instance', { id: data.id });
  });
  Z.action('instance-tab', (data, el) => {
    const id = data.id || detailInstanceId;
    const inst = findInstance(id);
    if (!inst) return;
    const host = el.closest('.page') || document;
    renderTab(inst, host, data.tab || 'overview');
  });
  Z.action('instance-open-dir', (data) => Z.api.openInstanceDir(data.id).catch(err => Z.toast(err.message, 'error')));
  Z.action('instance-subdir', (data) => Z.api.openInstanceSubdir(data.id, data.subdir).catch(err => Z.toast(err.message, 'error')));
  Z.action('instance-open-file', (data) => Z.api.openInstanceFile(data.id, data.path).catch(err => Z.toast(err.message, 'error')));
  Z.action('instance-duplicate', async (data) => {
    const inst = findInstance(data.id);
    if (!inst) return;
    try {
      Z.toast('Duplicando instância...', 'info', 2400);
      const copy = await Z.api.duplicateInstance(inst.id);
      await Z.refreshInstances();
      Z.toast(`Instância "${copy.name}" criada.`, 'success');
    } catch (err) { Z.toast(err.message || String(err), 'error'); }
  });
  Z.action('instance-delete', async (data) => {
    const inst = findInstance(data.id);
    if (!inst) return;
    const ok = await Z.confirm({
      title: 'Excluir instância?',
      message: `"${inst.name}" sairá da lista. A pasta com mods, mundos e capturas continuará no disco.`,
      confirmLabel: 'Excluir',
      danger: true
    });
    if (!ok) return;
    try {
      await Z.api.removeInstance(inst.id);
      if (Z.state.activeInstanceId === inst.id) Z.setActiveInstance(null);
      contentCache.delete(inst.id); worldsCache.delete(inst.id); shotCache.delete(inst.id);
      await Z.refreshInstances();
      Z.toast('Instância removida.', 'success');
      Z.navigate('instances');
    } catch (err) { Z.toast(err.message || String(err), 'error'); }
  });
  Z.action('content-browse', (data) => Z.navigate('content', { instanceId: data.id }));
  Z.action('instance-content-refresh', (data, el) => {
    contentCache.delete(data.id);
    const inst = findInstance(data.id);
    const host = (el && el.closest('.page')) || document.querySelector('.page');
    if (inst && host) renderTab(inst, host, 'content');
  });
  Z.action('instance-content-toggle', async (data, el) => {
    const enabled = el.getAttribute('data-enabled') === 'true';
    try {
      await Z.api.toggleInstanceContent({ instanceId: data.id, kind: data.kind, name: data.name, enabled: !enabled });
      contentCache.delete(data.id);
      const inst = findInstance(data.id);
      const host = el.closest('.page') || document;
      if (inst) renderTab(inst, host, 'content');
      Z.toast(enabled ? 'Conteúdo desativado.' : 'Conteúdo ativado.', 'success', 2000);
    } catch (err) { Z.toast(err.message || String(err), 'error'); }
  });
  Z.action('instance-content-remove', async (data) => {
    const ok = await Z.confirm({
      title: 'Remover arquivo?',
      message: `"${data.name}" será apagado da pasta da instância. Essa ação não pode ser desfeita.`,
      confirmLabel: 'Remover',
      danger: true
    });
    if (!ok) return;
    try {
      await Z.api.removeInstanceContent({ instanceId: data.id, kind: data.kind, name: data.name });
      contentCache.delete(data.id);
      const inst = findInstance(data.id);
      const host = document.querySelector('.page');
      if (inst && host) renderTab(inst, host, 'content');
      Z.toast('Arquivo removido.', 'success');
    } catch (err) { Z.toast(err.message || String(err), 'error'); }
  });
  Z.action('instance-screenshot-view', (data) => {
    const shots = shotCache.get(data.id);
    const item = shots && shots.screenshots[Number(data.index)];
    if (!item || !item.src) return;
    Z.openModal({
      title: item.name,
      eyebrow: 'Captura',
      subtitle: Z.fmtBytes(item.size) + ' · ' + Z.fmtDate(item.modified),
      width: 1080,
      body: `<img src="${item.src}" alt="${esc(item.name)}" style="width:100%;border-radius:12px;border:1px solid var(--line);">`
    });
  });
  Z.action('instance-java-pick', async () => {
    try {
      const picked = await Z.api.javaPick();
      if (!picked) return;
      const input = document.querySelector('#inst-java');
      if (input) input.value = picked.path;
      Z.toast(`Java ${picked.major} selecionado.`, 'success', 2400);
    } catch (err) { Z.toast(err.message || String(err), 'error'); }
  });
  Z.action('instance-java-clear', () => {
    const input = document.querySelector('#inst-java');
    if (input) input.value = '';
  });
  Z.action('instance-settings-save', async (data, el) => {
    const form = document.querySelector('#instance-settings-form');
    if (!form) return;
    const fd = new FormData(form);
    const icon = document.querySelector('#inst-icon');
    const full = String(fd.get('fullscreen') || 'inherit');
    const settings = {
      memoryMb: String(fd.get('memoryMb') || '').trim() || null,
      width: String(fd.get('width') || '').trim() || null,
      height: String(fd.get('height') || '').trim() || null,
      extraJvmArgs: String(fd.get('extraJvmArgs') || ''),
      javaPath: String(fd.get('javaPath') || '').trim(),
      fullscreen: full === 'inherit' ? null : full === 'on',
      server: String(fd.get('server') || '').trim()
    };
    const btn = el;
    const previous = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner sm"></span> Salvando...';
    try {
      await Z.api.updateInstance(data.id, {
        name: String(fd.get('name') || '').trim(),
        icon: icon ? icon.value : undefined,
        settings
      });
      await Z.refreshInstances();
      Z.toast('Instância atualizada.', 'success');
      const inst = findInstance(data.id);
      const host = document.querySelector('.page');
      if (inst && host) {
        const hero = host.querySelector('.detail-hero');
        if (hero) hero.outerHTML = detailHero(inst);
        renderTab(inst, host, 'settings');
      }
    } catch (err) {
      Z.toast(err.message || String(err), 'error');
      btn.disabled = false;
      btn.innerHTML = previous;
    }
  });

  // picker de ícone no detalhe (delegação)
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('#inst-icon-picker .icon-option');
    if (!btn) return;
    e.preventDefault();
    document.querySelectorAll('#inst-icon-picker .icon-option').forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');
    const hidden = document.querySelector('#inst-icon');
    if (hidden) hidden.value = btn.getAttribute('data-icon');
  });

  Z.pages.instances = Z.pages.instances || {};
  Z.pages.instances.openCreate = openCreate;
})();
