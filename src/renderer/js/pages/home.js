// Zick Launcher - página inicial
(function () {
  'use strict';
  const Z = window.Zick;
  if (!Z) return;
  const { esc, icon } = Z;

  const QUICK = [
    { page: 'instances', icon: 'layers', title: 'Instâncias', sub: 'Crie e gerencie seus mundos' },
    { page: 'content', icon: 'puzzle', title: 'Conteúdo', sub: 'Mods, modpacks e shaders' },
    { page: 'skins', icon: 'shirt', title: 'Skins', sub: 'Personalize seu personagem' },
    { page: 'accounts', icon: 'users', title: 'Contas', sub: 'Jogadores offline e conta ativa' }
  ];

  function greeting() {
    const hour = new Date().getHours();
    if (hour < 5) return 'Boa madrugada';
    if (hour < 12) return 'Bom dia';
    if (hour < 18) return 'Boa tarde';
    return 'Boa noite';
  }

  function heroHtml(instance) {
    const account = Z.getActiveAccount();
    const name = account ? account.username : 'jogador';
    const heroTitle = instance
      ? `Continue sua aventura em<br><span class="grad">${esc(instance.name)}</span>`
      : 'Seu próximo mundo<br><span class="grad">começa aqui</span>';
    const desc = instance
      ? `${esc(Z.loaderLabel(instance.loader))} ${esc(instance.baseGame || '')} · tudo pronto para abrir o jogo com um clique.`
      : 'Crie sua primeira instância, escolha a versão do Minecraft e mergulhe em novas aventuras com mods, skins e muito mais.';
    return `<section class="home-hero">
      <div class="hero-copy">
        <span class="eyebrow hero-kicker">${icon('sparkles', 13)} ${greeting()}, ${esc(name)}</span>
        <h1 class="hero-title">${heroTitle}</h1>
        <p class="hero-desc">${desc}</p>
        <div class="hero-actions">
          ${instance
            ? `<button class="btn btn-primary btn-lg" data-act="play" data-id="${esc(instance.id)}">${icon('play', 18)} Jogar agora</button>`
            : `<button class="btn btn-primary btn-lg" data-act="create-instance">${icon('plus', 18)} Criar primeira instância</button>`}
          <button class="btn btn-ghost btn-lg" data-act="nav" data-page="instances">${icon('layers', 18)} Minhas instâncias</button>
        </div>
        <div class="hero-note">${icon('shield', 13)} Pronto para jogar offline, sem complicação.</div>
      </div>
      ${heroCardHtml(instance)}
    </section>`;
  }

  function heroCardHtml(instance) {
    if (!instance) {
      return `<aside class="hero-card">
        <div class="hero-card-head">
          <span class="hero-card-label">Sua instância</span>
          <span class="badge neutral">nenhuma</span>
        </div>
        <div class="hero-card-empty">
          ${icon('packageOpen', 30)}
          <span>Quando você criar uma instância, ela aparece aqui com o botão de jogar.</span>
        </div>
        <div class="hero-card-foot">
          <span class="tiny">Versões vanilla, Fabric, Forge, NeoForge e Quilt.</span>
          <button class="btn btn-soft btn-sm" data-act="create-instance">${icon('plus', 14)} Criar</button>
        </div>
      </aside>`;
    }
    const loader = Z.loaderLabel(instance.loader);
    const playtime = Z.fmtPlaytime(instance.playtimeMs);
    const last = instance.lastPlayedAt ? Z.fmtRelative(instance.lastPlayedAt) : 'ainda não jogou';
    return `<aside class="hero-card">
      <div class="hero-card-head">
        <span class="hero-card-label">Sua instância</span>
        <span class="badge accent">selecionada</span>
      </div>
      <div class="hero-instance">
        <span class="hero-instance-ico"><img src="${Z.instanceIconSrc(instance.icon)}" alt=""></span>
        <span class="hero-instance-copy">
          <b>${esc(instance.name)}</b>
          <small>${esc(instance.baseGame || '')} · ${esc(loader)}</small>
        </span>
      </div>
      <div class="hero-card-meta">
        <span class="chip on">${icon('gamepad', 11)} ${esc(loader)}</span>
        <span class="chip">${icon('folder', 11)} ${esc(Z.fmtRelative(instance.createdAt))}</span>
      </div>
      <div class="hero-card-foot">
        <span class="hero-playtime"><b>${esc(playtime)}</b><small>último acesso ${esc(last)}</small></span>
        <button class="btn btn-primary" data-act="play" data-id="${esc(instance.id)}">${icon('play', 16)} Jogar</button>
      </div>
    </aside>`;
  }

  function quickHtml() {
    return `<div class="quick-grid">${QUICK.map(q => `<button class="quick-card" data-act="nav" data-page="${q.page}">
      <span class="quick-ico">${icon(q.icon, 19)}</span>
      <span class="quick-copy"><b>${q.title}</b><small>${q.sub}</small></span>
      <span class="quick-arrow">${icon('chevronRight', 16)}</span>
    </button>`).join('')}</div>`;
  }

  function setupHtml() {
    const account = Z.getActiveAccount();
    const java = Z.state.java;
    const settings = Z.state.settings || {};
    let javaLabel = 'Procurando...';
    if (java) {
      const majors = Object.keys(java.installed || {}).sort((a, b) => Number(b) - Number(a));
      javaLabel = majors.length ? `Java ${majors.join(', ')}` : (java.system ? 'Java do sistema' : 'Nenhum Java');
    }
    const ram = settings.memoryMb || 4096;
    const disk = Z.state.storage;
    return `<section class="panel">
      <div class="section-head">
        <div>
          <h2 class="section-title">${icon('sliders', 17)} Seu setup</h2>
          <p class="section-sub">Resumo do launcher e do computador.</p>
        </div>
        <button class="icon-btn" data-act="nav" data-page="settings" title="Abrir configurações">${icon('settings', 16)}</button>
      </div>
      <div class="setup-list">
        <div class="setup-row">
          <span class="setup-ico">${icon('user', 16)}</span>
          <span class="setup-copy"><small>Conta ativa</small><b>${account ? esc(account.username) : 'Nenhuma conta'}</b></span>
          <span class="setup-value">${account ? 'Offline' : '—'}</span>
        </div>
        <div class="setup-row">
          <span class="setup-ico">${icon('java', 16)}</span>
          <span class="setup-copy"><small>Java</small><b>${esc(javaLabel)}</b></span>
          <span class="setup-value">${java && java.custom ? 'personalizado' : 'automático'}</span>
        </div>
        <div class="setup-row">
          <span class="setup-ico">${icon('memory', 16)}</span>
          <span class="setup-copy"><small>Memória alocada</small><b>${Z.fmtNumber(ram)} MB</b></span>
          <span class="setup-value">${Math.round(ram / 1024 * 10) / 10} GB</span>
        </div>
        <div class="setup-row">
          <span class="setup-ico">${icon('folder', 16)}</span>
          <span class="setup-copy"><small>Pasta de dados</small><b class="truncate">${esc(settings.installDir || (Z.state.app && Z.state.app.root) || '—')}</b></span>
          <button class="icon-btn" data-act="open-root" title="Abrir pasta">${icon('external', 14)}</button>
        </div>
        <div class="setup-row">
          <span class="setup-ico">${icon('package', 16)}</span>
          <span class="setup-copy"><small>Armazenamento</small><b>${disk ? Z.fmtBytes(disk.total) : 'Calculando...'}</b></span>
          <span class="setup-value">${disk ? `${disk.items.reduce((n, i) => n + i.files, 0)} arquivos` : ''}</span>
        </div>
      </div>
    </section>`;
  }

  function newsHtml() {
    const news = Z.state.news;
    let body;
    if (!news) {
      body = `<div class="news-empty"><span class="spinner sm"></span> Buscando novidades...</div>`;
    } else if (news.error) {
      body = `<div class="news-empty">${esc(news.error)}<br><button class="btn btn-ghost btn-sm mt-10" data-act="refresh-news">${icon('refresh', 13)} Tentar novamente</button></div>`;
    } else if (!news.items.length) {
      body = `<div class="news-empty">Nenhuma novidade publicada ainda. A primeira pré-release está chegando!</div>`;
    } else {
      body = `<div class="news-list">${news.items.slice(0, 4).map(item => {
        const firstLine = String(item.body || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean)
          .filter(l => !/^#{1,4}\s/.test(l)).slice(0, 2).join(' ');
        return `<button class="news-item" data-act="open-url" data-url="${esc(item.url)}" style="background:none;border:1px solid transparent;width:100%;text-align:left;cursor:pointer;">
          <span class="news-item-head">
            <b>${esc(item.name)}</b>
            ${item.prerelease ? '<span class="badge accent">beta</span>' : ''}
            <time>${esc(Z.fmtDate(item.publishedAt))}</time>
          </span>
          <p>${esc(firstLine || 'Abra a release para ver as notas da versão.')}</p>
        </button>`;
      }).join('')}</div>`;
    }
    return `<section class="panel">
      <div class="section-head">
        <div>
          <h2 class="section-title">${icon('sparkles', 17)} Novidades</h2>
          <p class="section-sub">Atualizações direto do repositório.</p>
        </div>
        <div class="section-actions">
          <button class="icon-btn" data-act="refresh-news" title="Atualizar">${icon('refresh', 15)}</button>
        </div>
      </div>
      ${body}
      <div class="news-more"><button class="btn btn-ghost btn-sm" data-act="open-url" data-url="https://github.com/ZickLabs/zick-launcher/releases">${icon('github', 14)} Ver todas as releases</button></div>
    </section>`;
  }

  function recentHtml() {
    const list = [...Z.state.instances]
      .sort((a, b) => (Number(b.lastPlayedAt) || 0) - (Number(a.lastPlayedAt) || 0) || (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0))
      .slice(0, 3);
    if (!list.length) return '';
    return `<section class="recent-head">
      <div class="section-head">
        <h2 class="section-title">${icon('history', 17)} Continue de onde parou</h2>
        <button class="btn btn-ghost btn-sm" data-act="nav" data-page="instances">Ver todas ${icon('chevronRight', 13)}</button>
      </div>
      <div class="recent-grid">${list.map(inst => `<button class="recent-card" data-act="instance-open" data-id="${esc(inst.id)}">
        <span class="recent-ico"><img src="${Z.instanceIconSrc(inst.icon)}" alt=""></span>
        <span class="recent-copy"><b>${esc(inst.name)}</b><small>${esc(inst.baseGame || '')} · ${esc(Z.loaderLabel(inst.loader))}</small></span>
        <span class="recent-play">${icon('play', 18)}</span>
      </button>`).join('')}</div>
    </section>`;
  }

  Z.registerPage('home', {
    async render(host) {
      const instance = Z.getActiveInstance();
      host.innerHTML = heroHtml(instance) + quickHtml() +
        `<div class="home-columns">${newsHtml()}${setupHtml()}</div>` +
        recentHtml();

      if (!Z.state.news) {
        Z.api.newsList(false)
          .then(data => {
            Z.state.news = data;
            if (Z.state.page === 'home') Z.refresh();
          })
          .catch(err => {
            Z.state.news = { items: [], error: err && err.message || String(err) };
            if (Z.state.page === 'home') Z.refresh();
          });
      }
      if (!Z.state.storage) {
        Z.api.storageInfo()
          .then(data => {
            Z.state.storage = data;
            if (Z.state.page === 'home') Z.refresh();
          })
          .catch(() => { /* tamanho é opcional */ });
      }
    }
  });

  // ações específicas da Home
  Z.action('refresh-news', async () => {
    Z.state.news = null;
    Z.refresh();
    try {
      Z.state.news = await Z.api.newsList(true);
      Z.toast('Novidades atualizadas.', 'success', 2200);
    } catch (err) {
      Z.state.news = { items: [], error: err.message || String(err) };
      Z.toast(err.message || String(err), 'error');
    }
    if (Z.state.page === 'home') Z.refresh();
  });

  Z.action('open-root', async () => {
    try {
      await Z.api.openRoot();
    } catch (err) {
      Z.toast(err.message || String(err), 'error');
    }
  });
})();
