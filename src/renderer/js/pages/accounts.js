// Zick Launcher - contas offline
(function () {
  'use strict';
  const Z = window.Zick;
  if (!Z) return;
  const { esc, icon } = Z;

  function accountCard(account, activeId) {
    const active = account.id === activeId;
    return `<article class="account-card ${active ? 'active' : ''}">
      <span class="account-card-avatar" data-avatar="${esc(account.id)}"><span class="avatar-fallback">${esc(account.username.slice(0, 1).toUpperCase())}</span></span>
      <div class="account-card-copy">
        <b>${esc(account.username)} ${active ? '<span class="badge success">ativa</span>' : ''} ${account.skin ? '<span class="badge accent">skin</span>' : ''}</b>
        <small>${esc(account.uuid || '')}</small>
        <small style="font-family:inherit">${account.type === 'msa' ? 'Conta Microsoft' : 'Conta offline'}${account.skin ? ' · skin ' + esc(account.skin.name) : ''}</small>
      </div>
      <div class="account-card-actions">
        <button class="icon-btn" data-act="account-copy-uuid" data-id="${esc(account.id)}" title="Copiar UUID">${icon('copy', 14)}</button>
        ${active ? '' : `<button class="btn btn-soft btn-sm" data-act="account-set-active" data-id="${esc(account.id)}">${icon('check', 13)} Usar</button>`}
        <button class="icon-btn danger" data-act="account-remove" data-id="${esc(account.id)}" title="Remover conta">${icon('trash', 14)}</button>
      </div>
    </article>`;
  }

  function renderPage() {
    const accounts = Z.state.accounts;
    const activeId = Z.state.activeAccountId;
    return `<div class="page-head">
      <div class="page-head-copy">
        <span class="eyebrow">${icon('users', 12)} Jogadores</span>
        <h1>Contas</h1>
        <p>Contas offline funcionam sem internet e são perfeitas para jogar com mods e servidores locais. A skin fica salva no launcher.</p>
      </div>
      <div class="page-head-actions">
        <button class="btn btn-ghost" data-act="nav" data-page="skins">${icon('shirt', 15)} Skins</button>
      </div>
    </div>
    <div class="accounts-layout">
      <div>
        <div class="section-head">
          <h2 class="section-title">${icon('users', 16)} Suas contas</h2>
          <span class="tiny">${accounts.length} conta${accounts.length === 1 ? '' : 's'}</span>
        </div>
        ${accounts.length ? `<div class="account-list">${accounts.map(a => accountCard(a, activeId)).join('')}</div>` : `<div class="empty-state compact">
          <div class="empty-ico">${icon('user', 28)}</div>
          <h2>Nenhuma conta ainda</h2>
          <p>Crie uma conta offline com o nome que você usa no Minecraft. Não precisa de senha nem internet.</p>
        </div>`}
        <div class="hint mt-16">${icon('info', 15)}<span>Servidores premium (online-mode) não aceitam contas offline. Para jogar neles, será necessário entrar com uma conta Microsoft — recurso ainda em desenvolvimento.</span></div>
      </div>
      <aside>
        <section class="add-account-panel card">
          <h3>${icon('plus', 16)} Adicionar conta offline</h3>
          <p>Escolha um nome de 3 a 16 caracteres. Letras, números e underline são permitidos.</p>
          <div class="field">
            <label class="label" for="account-name">Nome do jogador</label>
            <input class="input" id="account-name" maxlength="16" placeholder="Ex.: ZickPlayer" autocomplete="off" spellcheck="false">
          </div>
          <button class="btn btn-primary btn-block mt-16" data-act="account-add-offline" id="account-add-btn">${icon('plus', 15)} Criar conta</button>
          <div class="ms-login-card">
            <span class="ms-logo"><i></i><i></i><i></i><i></i></span>
            <span class="action-copy"><b>Conta Microsoft</b><small>Login original da Mojang — em breve</small></span>
            <button class="btn btn-ghost btn-sm" disabled>Indisponível</button>
          </div>
        </section>
        <section class="panel mt-16">
          <h3 class="section-title">${icon('shield', 15)} Por que offline?</h3>
          <div class="account-note-list">
            <div class="account-note-row">${icon('check', 13)}<span>Funciona sem internet e sem senha.</span></div>
            <div class="account-note-row">${icon('check', 13)}<span>Sua skin fica salva localmente e pode ser aplicada.</span></div>
            <div class="account-note-row">${icon('check', 13)}<span>Perfeita para modpacks, mundos locais e servidores LAN.</span></div>
            <div class="account-note-row">${icon('check', 13)}<span>Você pode trocar de conta quando quiser.</span></div>
          </div>
        </section>
      </aside>
    </div>`;
  }

  Z.registerPage('accounts', {
    async render(host) {
      try { await Z.refreshAccounts(); } catch (err) { Z.toast(err.message || String(err), 'error'); }
      host.innerHTML = renderPage();
      Z.hydrateAvatars(host);
    }
  });

  Z.action('account-add-offline', async (data, el) => {
    const input = document.querySelector('#account-name');
    const name = input ? input.value.trim() : '';
    if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) {
      Z.toast('Use de 3 a 16 caracteres: letras, números e _.', 'warn');
      if (input) input.focus();
      return;
    }
    const btn = el || document.querySelector('#account-add-btn');
    const html = btn ? btn.innerHTML : '';
    if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span> Criando...'; }
    try {
      await Z.api.addOfflineAccount(name);
      await Z.refreshAccounts();
      Z.toast(`Conta "${name}" pronta para jogar.`, 'success');
      Z.refresh();
    } catch (err) {
      Z.toast(err.message || String(err), 'error');
      if (btn) { btn.disabled = false; btn.innerHTML = html; }
    }
  });

  Z.action('account-set-active', async (data) => {
    try {
      await Z.api.setActiveAccount(data.id);
      await Z.refreshAccounts();
      Z.toast('Conta ativa alterada.', 'success');
      Z.refresh();
    } catch (err) { Z.toast(err.message || String(err), 'error'); }
  });

  Z.action('account-remove', async (data) => {
    const acc = Z.state.accounts.find(a => a.id === data.id);
    if (!acc) return;
    const ok = await Z.confirm({
      title: 'Remover conta?',
      message: `A conta "${acc.username}" será removida do launcher. A skin salva no disco não será apagada.`,
      confirmLabel: 'Remover',
      danger: true
    });
    if (!ok) return;
    try {
      await Z.api.removeAccount(data.id);
      await Z.refreshAccounts();
      Z.toast('Conta removida.', 'success');
      Z.refresh();
    } catch (err) { Z.toast(err.message || String(err), 'error'); }
  });

  Z.action('account-copy-uuid', async (data) => {
    const acc = Z.state.accounts.find(a => a.id === data.id);
    if (!acc || !acc.uuid) return;
    try {
      await Z.api.copyText(acc.uuid);
      Z.toast('UUID copiado.', 'success', 2000);
    } catch (err) { Z.toast(err.message || String(err), 'error'); }
  });

  document.addEventListener('keydown', (e) => {
    if (Z.state.page !== 'accounts') return;
    if (e.target && e.target.id === 'account-name' && e.key === 'Enter') {
      e.preventDefault();
      const btn = document.querySelector('#account-add-btn');
      if (btn) btn.click();
    }
  });
})();
