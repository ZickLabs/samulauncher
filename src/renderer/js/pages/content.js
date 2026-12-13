// Zick Launcher - catálogo de conteúdo (Modrinth e CurseForge)
(function () {
  'use strict';
  const Z = window.Zick;
  if (!Z) return;
  const { esc, icon } = Z;

  const TYPES = [
    { id: 'mod', label: 'Mods', ico: 'puzzle' },
    { id: 'modpack', label: 'Modpacks', ico: 'package' },
    { id: 'resourcepack', label: 'Resource packs', ico: 'image' },
    { id: 'shader', label: 'Shaders', ico: 'sparkles' }
  ];

  const state = {
    instanceId: null,
    type: 'mod',
    source: 'modrinth',
    sort: 'relevance',
    query: '',
    results: [],
    total: 0,
    page: 0,
    hasMore: false,
    loading: false,
    error: '',
    requestId: 0,
    searchedKey: '',
    installed: null
  };
  const jobs = new Map();
  let searchTimer = null;
  let mounted = false;

  function typeLabel(type) { return (TYPES.find(t => t.id === type) || {}).label || 'Conteúdo'; }
  function typeIcon(type) { return (TYPES.find(t => t.id === type) || {}).ico || 'package'; }

  function currentInstance() {
    return Z.state.instances.find(i => i.id === state.instanceId) || null;
  }

  function canInstall(type) {
    if (type !== 'mod' && type !== 'modpack') return true;
    const inst = currentInstance();
    return !!(inst && inst.loader);
  }

  function toolbarHtml() {
    const instances = Z.state.instances;
    return `<div class="page-head">
      <div class="page-head-copy">
        <span class="eyebrow">${icon('puzzle', 12)} Catálogo</span>
        <h1>Conteúdo</h1>
        <p>Mods, modpacks, resource packs e shaders direto do Modrinth e do CurseForge — já filtrados para a sua instância.</p>
      </div>
      <div class="page-head-actions">
        <button class="btn btn-ghost" data-act="nav" data-page="instances">${icon('layers', 15)} Instâncias</button>
      </div>
    </div>
    <div class="content-toolbar">
      <div class="field" style="max-width:230px;flex:0 1 230px">
        <select class="select" data-content-param="instanceId" title="Instância de destino">
          ${instances.length ? instances.map(i => `<option value="${esc(i.id)}" ${i.id === state.instanceId ? 'selected' : ''}>${esc(i.name)} · ${esc(i.baseGame || '')}</option>`).join('') : '<option value="">Nenhuma instância</option>'}
        </select>
      </div>
      <div class="segmented" id="content-types">
        ${TYPES.map(t => `<button class="${t.id === state.type ? 'active' : ''}" data-act="content-type" data-type="${t.id}">${icon(t.ico, 13)} ${t.label}</button>`).join('')}
      </div>
      <div class="input-icon grow" style="min-width:200px">
        ${icon('search', 16)}
        <input class="input" id="content-query" placeholder="Pesquisar ${typeLabel(state.type).toLowerCase()}..." value="${esc(state.query)}" autocomplete="off">
      </div>
      <select class="select" data-content-param="source" style="max-width:145px" title="Fonte">
        <option value="modrinth" ${state.source === 'modrinth' ? 'selected' : ''}>Modrinth</option>
        <option value="curseforge" ${state.source === 'curseforge' ? 'selected' : ''}>CurseForge</option>
      </select>
      <select class="select" data-content-param="sort" style="max-width:150px" title="Ordenar">
        <option value="relevance" ${state.sort === 'relevance' ? 'selected' : ''}>Relevância</option>
        <option value="downloads" ${state.sort === 'downloads' ? 'selected' : ''}>Mais baixados</option>
        <option value="updated" ${state.sort === 'updated' ? 'selected' : ''}>Atualizados</option>
        <option value="newest" ${state.sort === 'newest' ? 'selected' : ''}>Novidades</option>
      </select>
      <button class="btn btn-soft" data-act="content-search">${icon('refresh', 14)} Buscar</button>
    </div>`;
  }

  function filterNoteHtml() {
    const inst = currentInstance();
    if (!inst) return '';
    const label = typeLabel(state.type).toLowerCase();
    const version = inst.baseGame || 'qualquer versão';
    const loader = inst.loader ? ` · ${Z.loaderLabel(inst.loader)}` : '';
    return `<div class="content-filter-note">${icon('filter', 13)}<span>Mostrando apenas <b>${esc(label)}</b> compatíveis com <b>${esc(version + loader)}</b>.</span></div>`;
  }

  function instanceSideHtml() {
    const inst = currentInstance();
    if (!inst) {
      return `<div class="side-panel">
        <h3>${icon('layers', 14)} Instância</h3>
        <p class="tiny">Crie uma instância para instalar conteúdo.</p>
        <button class="btn btn-primary btn-sm btn-block mt-10" data-act="create-instance">${icon('plus', 13)} Criar instância</button>
      </div>`;
    }
    const supported = typeLabel(state.type);
    return `<div class="side-panel">
      <h3>${icon('layers', 14)} Destino</h3>
      <div class="row">
        <span class="side-inst-ico" style="width:38px;height:38px"><img src="${Z.instanceIconSrc(inst.icon)}" alt=""></span>
        <span class="setup-copy"><b>${esc(inst.name)}</b><small>${esc(inst.baseGame || '')} · ${esc(Z.loaderLabel(inst.loader))}</small></span>
      </div>
      <div class="divider"></div>
      <div class="col">
        <div class="row-between"><span class="tiny">Tipo</span><span class="badge accent">${esc(supported)}</span></div>
        <div class="row-between"><span class="tiny">Loader</span><span class="badge ${inst.loader ? 'neutral' : 'warn'}">${esc(Z.loaderLabel(inst.loader))}</span></div>
        <div class="row-between"><span class="tiny">Arquivos</span><span class="badge neutral">${state.installed ? state.installed.total : '—'}</span></div>
      </div>
      ${!canInstall(state.type) ? `<div class="hint warn mt-10">${icon('alert', 14)}<span>Esta instância é vanilla. Para instalar mods ou modpacks, crie uma instância com Fabric, Forge, NeoForge ou Quilt.</span></div>` : ''}
      <button class="btn btn-ghost btn-sm btn-block mt-10" data-act="content-open-installed" data-id="${esc(inst.id)}">${icon('packageOpen', 13)} Ver conteúdo instalado</button>
    </div>`;
  }

  function jobsHtml() {
    const list = [...jobs.values()].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 4);
    if (!list.length) return `<div class="tiny" style="text-align:center;padding:8px 0">Nenhum download recente.</div>`;
    return `<div class="job-list">${list.map(job => `<div class="job-row ${job.status === 'error' ? 'error' : job.status === 'done' ? 'done' : ''}">
      <div class="job-line"><b title="${esc(job.title)}">${esc(job.title)}</b><span>${job.status === 'error' ? 'falhou' : job.status === 'done' ? 'concluído' : job.pct + '%'}</span></div>
      <div class="job-detail">${esc(job.status === 'done' ? (job.instanceName || 'instalado') : (job.error || job.detail || 'Na fila...'))}</div>
      ${job.status === 'running' || job.status === 'queued' ? `<div class="job-bar"><i style="width:${Math.max(3, job.pct || 0)}%"></i></div>` : ''}
    </div>`).join('')}</div>`;
  }

  function sideHtml() {
    return `<aside class="content-side">
      ${instanceSideHtml()}
      <div class="side-panel">
        <h3>${icon('download', 14)} Downloads</h3>
        <div id="content-jobs">${jobsHtml()}</div>
      </div>
      <div class="side-panel">
        <h3>${icon('shield', 14)} Dica</h3>
        <p class="tiny" style="line-height:1.6;margin:0">Mods e modpacks precisam de uma instância com loader. Resource packs e shaders funcionam em qualquer instância.</p>
      </div>
    </aside>`;
  }

  function resultCard(item) {
    const allowed = canInstall(item.type);
    return `<article class="result-card">
      <div class="result-top">
        <span class="result-ico">${item.iconUrl ? `<img src="${esc(item.iconUrl)}" alt="" loading="lazy">` : icon(typeIcon(item.type), 22)}</span>
        <div class="result-title">
          <b title="${esc(item.title)}">${esc(item.title)}</b>
          <small>${esc(item.author || (item.source === 'curseforge' ? 'CurseForge' : 'Modrinth'))}</small>
        </div>
      </div>
      <p class="result-desc">${esc(item.description || 'Sem descrição.')}</p>
      <div class="result-meta">
        <span>${icon('download', 11)} ${Z.fmtNumber(item.downloads)}</span>
        <span>${icon('star', 11)} ${Z.fmtNumber(item.follows)}</span>
        ${item.updatedAt ? `<span>${icon('clock', 11)} ${esc(Z.fmtRelative(item.updatedAt))}</span>` : ''}
      </div>
      <div class="result-foot">
        <div class="chip-row">${(item.categories || []).slice(0, 2).map(c => `<span class="chip">${esc(c)}</span>`).join('') || `<span class="chip">${esc(item.gameVersions && item.gameVersions[0] || '')}</span>`}</div>
        <button class="btn btn-primary btn-sm" data-act="content-install" data-id="${esc(item.id)}" data-project="${esc(item.id)}" data-source="${esc(item.source)}" data-type="${esc(item.type)}" data-title="${esc(item.title)}" ${allowed ? '' : 'disabled title="Escolha uma instância com loader"'}>${icon('download', 13)} Instalar</button>
      </div>
    </article>`;
  }

  function resultsHtml() {
    if (state.loading && !state.results.length) {
      return `<div class="content-loading"><span class="spinner"></span> Buscando ${typeLabel(state.type).toLowerCase()}...</div>`;
    }
    if (state.error) {
      return `<div class="empty-state compact">
        <div class="empty-ico">${icon('alert', 26)}</div>
        <h2>Não foi possível buscar</h2>
        <p>${esc(state.error)}</p>
        <button class="btn btn-primary btn-sm" data-act="content-search">${icon('refresh', 13)} Tentar novamente</button>
      </div>`;
    }
    if (!state.results.length) {
      return `<div class="empty-state compact">
        <div class="empty-ico">${icon('search', 26)}</div>
        <h2>Nada encontrado</h2>
        <p>Tente outro termo ou troque a fonte. Para resultados mais precisos, escolha uma instância com a versão e o loader corretos.</p>
      </div>`;
    }
    return `<div class="result-grid">${state.results.map(resultCard).join('')}</div>
      ${state.hasMore ? `<div class="load-more"><button class="btn btn-ghost" data-act="content-load-more">${state.loading ? '<span class="spinner sm"></span>' : icon('chevronDown', 15)} Carregar mais</button></div>` : `<div class="pagination-note">${state.total ? Z.fmtNumber(state.total) + ' resultados' : ''}</div>`}`;
  }

  function updateResultsDom() {
    const box = document.querySelector('#content-results');
    if (box) box.innerHTML = resultsHtml();
    const count = document.querySelector('#content-count');
    if (count) count.textContent = state.total ? `${Z.fmtNumber(state.total)} resultados` : '';
    const typeButtons = document.querySelectorAll('#content-types [data-type]');
    typeButtons.forEach(b => b.classList.toggle('active', b.getAttribute('data-type') === state.type));
    const query = document.querySelector('#content-query');
    if (query && document.activeElement !== query && query.value !== state.query) {
      // não sobrescreve o campo enquanto o usuário digita
    }
    const side = document.querySelector('.content-side');
    if (side) side.outerHTML = sideHtml();
    const note = document.querySelector('.content-filter-note');
    if (note) note.outerHTML = filterNoteHtml();
    const jobsBox = document.querySelector('#content-jobs');
    if (jobsBox) jobsBox.innerHTML = jobsHtml();
  }

  async function loadInstalled() {
    if (!state.instanceId) { state.installed = null; return; }
    try { state.installed = await Z.api.listInstanceContent(state.instanceId); }
    catch { state.installed = null; }
  }

  function searchKey() {
    return [state.instanceId, state.source, state.type, state.sort, state.query.trim().toLowerCase()].join('|');
  }

  async function runSearch(reset = true) {
    if (reset) { state.page = 0; state.results = []; state.error = ''; }
    const requestId = ++state.requestId;
    state.loading = true;
    updateResultsDom();
    try {
      const result = await Z.api.searchMods({
        instanceId: state.instanceId || undefined,
        source: state.source,
        type: state.type,
        sort: state.sort,
        query: state.query,
        page: state.page,
        limit: 16
      });
      if (requestId !== state.requestId) return;
      state.results = reset ? (result.results || []) : state.results.concat(result.results || []);
      state.total = Number(result.total) || 0;
      state.hasMore = !!result.hasMore;
      state.error = '';
      state.searchedKey = searchKey();
      if (!canInstall(state.type)) state.error = '';
      await loadInstalled();
    } catch (err) {
      if (requestId !== state.requestId) return;
      state.error = err && err.message || String(err);
      state.hasMore = false;
    } finally {
      if (requestId === state.requestId) {
        state.loading = false;
        updateResultsDom();
      }
    }
  }

  function openVersions(data) {
    const type = data.type || 'mod';
    const allow = canInstall(type);
    if (!allow) {
      Z.toast('Crie uma instância com Fabric, Forge, NeoForge ou Quilt para instalar mods.', 'warn');
      return;
    }
    const modal = Z.openModal({
      title: data.title || 'Escolher versão',
      eyebrow: typeLabel(type),
      subtitle: 'Somente versões compatíveis com a instância selecionada.',
      width: 720,
      body: `<div id="version-list"><div class="content-loading"><span class="spinner"></span> Buscando versões...</div></div>`
    });
    if (!modal) return;
    const box = modal.el.querySelector('#version-list');
    Z.api.listModVersions({
      source: data.source,
      type,
      projectId: data.project,
      instanceId: state.instanceId
    }).then(result => {
      const versions = result.versions || [];
      if (!versions.length) {
        box.innerHTML = `<div class="empty-state compact"><div class="empty-ico">${icon('packageOpen', 24)}</div><h2>Sem versões compatíveis</h2><p>Não encontramos arquivos para ${esc((currentInstance() && currentInstance().baseGame) || 'esta versão')} com o loader atual.</p></div>`;
        return;
      }
      box.innerHTML = `<div class="col" style="gap:7px">${versions.map(v => `<div class="installed-row">
        <span class="installed-ico">${icon('package', 15)}</span>
        <span class="installed-copy">
          <b>${esc(v.name || v.versionNumber || v.id)}</b>
          <small>${esc(v.releaseType || 'release')} · ${esc((v.gameVersions || []).slice(0, 3).join(', '))}${v.fileSize ? ' · ' + Z.fmtBytes(v.fileSize) : ''}${v.requiredDependencies ? ' · ' + v.requiredDependencies + ' dependência(s)' : ''}</small>
        </span>
        <button class="btn btn-soft btn-sm" data-act="content-install-version"
          data-source="${esc(data.source)}" data-type="${esc(type)}" data-project="${esc(data.project)}"
          data-version="${esc(v.id)}" data-title="${esc(data.title)}">${icon('download', 13)} Instalar</button>
      </div>`).join('')}</div>`;
    }).catch(err => {
      box.innerHTML = `<div class="empty-state compact"><div class="empty-ico">${icon('alert', 24)}</div><h2>Falha ao listar versões</h2><p>${esc(err.message || String(err))}</p></div>`;
    });
  }

  Z.registerPage('content', {
    async render(host, options) {
      if (!Z.state.instances.length) {
        host.innerHTML = `<div class="page-head">
          <div class="page-head-copy"><span class="eyebrow">${icon('puzzle', 12)} Catálogo</span><h1>Conteúdo</h1><p>Instale mods, modpacks, packs e shaders nas suas instâncias.</p></div>
        </div>
        <div class="empty-state">
          <div class="empty-ico">${icon('layers', 30)}</div>
          <h2>Crie uma instância primeiro</h2>
          <p>O catálogo usa a versão e o loader da instância para filtrar apenas conteúdo compatível.</p>
          <button class="btn btn-primary" data-act="create-instance">${icon('plus', 15)} Criar instância</button>
        </div>`;
        return;
      }
      const fromOptions = options && options.instanceId;
      state.instanceId = (fromOptions && Z.state.instances.some(i => i.id === fromOptions))
        ? fromOptions
        : (Z.state.activeInstanceId && Z.state.instances.some(i => i.id === Z.state.activeInstanceId)
          ? Z.state.activeInstanceId
          : Z.state.instances[0].id);
      if (!mounted) mounted = true;
      host.innerHTML = toolbarHtml() + filterNoteHtml() +
        `<div class="content-layout">
          <div>
            <div class="row-between mb-0" style="margin-bottom:10px">
              <span class="tiny" id="content-count">${state.total ? Z.fmtNumber(state.total) + ' resultados' : ''}</span>
              <span class="tiny">Fonte: ${state.source === 'curseforge' ? 'CurseForge' : 'Modrinth'}</span>
            </div>
            <div id="content-results">${resultsHtml()}</div>
          </div>
          ${sideHtml()}
        </div>`;
      // Reabrir a aba com a mesma instância/filtro não refaz a busca na rede:
      // mostra o resultado guardado e só atualiza o que está instalado.
      if (state.searchedKey === searchKey()) {
        await loadInstalled();
        updateResultsDom();
        return;
      }
      await runSearch(true);
    },
    onJob(job) {
      jobs.set(job.id, job);
      if (Z.state.page === 'content') {
        const box = document.querySelector('#content-jobs');
        if (box) box.innerHTML = jobsHtml();
        if (job.status === 'done') loadInstalled().then(updateResultsDom);
      }
      // A pasta da instância mudou: derruba o retrato guardado pela aba de detalhes.
      if (job.instanceId && (job.status === 'done' || job.status === 'error' || job.status === 'canceled')
        && typeof Z.invalidateInstanceContent === 'function') {
        Z.invalidateInstanceContent(job.instanceId);
      }
    }
  });

  // ---------- ações ----------

  Z.action('content-type', (data) => {
    if (!TYPES.some(t => t.id === data.type)) return;
    state.type = data.type;
    document.querySelectorAll('#content-types [data-type]').forEach(b => b.classList.toggle('active', b.getAttribute('data-type') === data.type));
    const query = document.querySelector('#content-query');
    if (query) query.placeholder = `Pesquisar ${typeLabel(state.type).toLowerCase()}...`;
    runSearch(true);
  });

  Z.action('content-search', () => {
    const query = document.querySelector('#content-query');
    if (query) state.query = query.value.trim();
    runSearch(true);
  });

  Z.action('content-load-more', () => {
    if (state.loading || !state.hasMore) return;
    state.page += 1;
    runSearch(false);
  });

  Z.action('content-install', (_data, el) => {
    openVersions({
      source: el.getAttribute('data-source'),
      type: el.getAttribute('data-type'),
      project: el.getAttribute('data-project'),
      title: el.getAttribute('data-title')
    });
  });

  Z.action('content-install-version', async (data, el) => {
    const btn = el;
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner sm"></span>';
    try {
      const job = await Z.api.installMod({
        source: data.source,
        type: data.type,
        projectId: data.project,
        versionId: data.version,
        instanceId: state.instanceId,
        title: data.title
      });
      const modal = el.closest('.modal-overlay');
      if (modal && modal.__zickClose) modal.__zickClose();
      if (job) { jobs.set(job.id, job); }
      Z.toast(`Instalando ${data.title || 'conteúdo'}...`, 'success', 3000);
      const box = document.querySelector('#content-jobs');
      if (box) box.innerHTML = jobsHtml();
    } catch (err) {
      Z.toast(err.message || String(err), 'error');
      btn.disabled = false;
      btn.innerHTML = icon('download', 13) + ' Instalar';
    }
  });

  Z.action('content-open-installed', (data, el) => {
    if (el) {
      const modal = el.closest('.modal-overlay');
      if (modal && modal.__zickClose) modal.__zickClose();
    }
    Z.setActiveInstance(data.id);
    Z.navigate('instance', { id: data.id });
    setTimeout(() => {
      const tab = document.querySelector('.detail-tabs [data-tab="content"]');
      if (tab) tab.click();
    }, 120);
  });

  // selects do catálogo
  document.addEventListener('change', (e) => {
    if (Z.state.page !== 'content') return;
    const el = e.target.closest('[data-content-param]');
    if (!el) return;
    const param = el.getAttribute('data-content-param');
    state[param] = el.value;
    if (param === 'instanceId') { state.installed = null; }
    runSearch(true);
  });

  // busca com Enter e debounce
  document.addEventListener('keydown', (e) => {
    if (Z.state.page !== 'content') return;
    if (e.target && e.target.id === 'content-query' && e.key === 'Enter') {
      e.preventDefault();
      state.query = e.target.value.trim();
      runSearch(true);
    }
  });
  document.addEventListener('input', (e) => {
    if (Z.state.page !== 'content') return;
    if (!e.target || e.target.id !== 'content-query') return;
    state.query = e.target.value.trim();
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => runSearch(true), 520);
  });
})();
