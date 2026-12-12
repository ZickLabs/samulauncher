// Zick Launcher - console do jogo e do launcher
(function () {
  'use strict';
  const Z = window.Zick;
  if (!Z) return;
  const { esc, icon } = Z;

  let logs = [];
  let loaded = false;
  let autoScroll = true;
  let filter = '';

  function lineClass(text) {
    const value = String(text || '');
    if (/\b(error|exception|erro|falha|failed|crash)\b/i.test(value)) return 'error';
    if (/\b(warn|warning|aviso|atenção)\b/i.test(value)) return 'warn';
    if (/^\[(skins|discord|updater|instances|mods)\]/i.test(value)) return 'info';
    return '';
  }

  function timeLabel(at) {
    const d = at ? new Date(at) : new Date();
    return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  function matches(line) {
    if (!filter) return true;
    return String(line).toLowerCase().includes(filter.toLowerCase());
  }

  function lineHtml(entry) {
    const text = String(entry.line || entry);
    return `<div class="log-line ${lineClass(text)}"><time>${esc(timeLabel(entry.at))}</time><span>${esc(text)}</span></div>`;
  }

  function filteredHtml() {
    const list = logs.filter(e => matches(e.line));
    if (!list.length) {
      return `<div class="console-empty">${icon('terminal', 28)}<div style="margin-top:8px">${filter ? 'Nenhuma linha corresponde ao filtro.' : 'O console está vazio. Inicie o jogo para ver os logs ao vivo.'}</div></div>`;
    }
    return list.map(lineHtml).join('');
  }

  function statusHtml() {
    const game = Z.state.game || {};
    const running = !!game.running;
    const inst = Z.state.instances.find(i => i.id === (game.instanceId || Z.state.activeInstanceId));
    return `<span class="console-status"><span class="dot ${running ? 'on' : ''}"></span>${running ? 'Jogo em execução' : 'Jogo parado'}${inst ? ' · ' + esc(inst.name) : ''}</span>`;
  }

  function updateStatus() {
    const el = document.querySelector('#console-status-slot');
    if (el) el.innerHTML = statusHtml();
  }

  function scrollToBottom() {
    if (!autoScroll) return;
    const out = document.querySelector('#console-output');
    if (out) out.scrollTop = out.scrollHeight;
  }

  Z.registerPage('console', {
    async render(host) {
      if (!loaded) {
        try {
          const history = await Z.api.gameLogs();
          logs = (history || []).map(h => ({ at: h.at, line: h.line }));
        } catch { logs = []; }
        loaded = true;
      }
      host.innerHTML = `<div class="page-head">
        <div class="page-head-copy">
          <span class="eyebrow">${icon('terminal', 12)} Diagnóstico</span>
          <h1>Console</h1>
          <p>Acompanhe downloads, inicialização, skins e mensagens do Minecraft em tempo real.</p>
        </div>
        <div class="page-head-actions">
          <span id="console-status-slot">${statusHtml()}</span>
          ${Z.state.game && Z.state.game.running ? `<button class="btn btn-danger" data-act="console-stop">${icon('stop', 14)} Parar jogo</button>` : ''}
        </div>
      </div>
      <div class="console-shell">
        <div class="console-toolbar">
          <div class="input-icon" style="min-width:200px">
            ${icon('search', 14)}
            <input class="input" id="console-filter" placeholder="Filtrar linhas..." value="${esc(filter)}">
          </div>
          <span class="spacer"></span>
          <label class="row tiny" style="gap:5px;cursor:pointer"><input type="checkbox" id="console-autoscroll" ${autoScroll ? 'checked' : ''}> rolar automaticamente</label>
          <button class="btn btn-ghost btn-sm" data-act="console-clear">${icon('trash', 13)} Limpar</button>
          <button class="btn btn-ghost btn-sm" data-act="console-copy">${icon('copy', 13)} Copiar</button>
          <button class="btn btn-ghost btn-sm" data-act="console-open-logs">${icon('folderOpen', 13)} Logs</button>
        </div>
        <div class="console-output" id="console-output">${filteredHtml()}</div>
      </div>`;
      scrollToBottom();
    },
    destroy() { /* mantém o histórico no módulo */ }
  });

  function append(line, at) {
    const entry = { at: at || Date.now(), line: String(line == null ? '' : line) };
    logs.push(entry);
    if (logs.length > 4000) logs.splice(0, logs.length - 4000);
    if (Z.state.page !== 'console') return;
    const out = document.querySelector('#console-output');
    if (!out) return;
    const empty = out.querySelector('.console-empty');
    if (empty) out.innerHTML = '';
    if (!matches(entry.line)) return;
    const atBottom = out.scrollHeight - out.scrollTop - out.clientHeight < 80;
    out.insertAdjacentHTML('beforeend', lineHtml(entry));
    if (autoScroll || atBottom) out.scrollTop = out.scrollHeight;
  }

  Z.action('console-copy', async () => {
    const text = logs.filter(e => matches(e.line)).map(e => `${timeLabel(e.at)}  ${e.line}`).join('\n');
    if (!text) { Z.toast('Não há linhas para copiar.', 'warn'); return; }
    try {
      await Z.api.copyText(text);
      Z.toast('Console copiado.', 'success', 2000);
    } catch (err) { Z.toast(err.message || String(err), 'error'); }
  });

  Z.action('console-clear', () => {
    logs = [];
    const out = document.querySelector('#console-output');
    if (out) out.innerHTML = filteredHtml();
    Z.toast('Visão do console limpa.', 'info', 1800);
  });

  Z.action('console-open-logs', async () => {
    const game = Z.state.game || {};
    const id = game.instanceId || Z.state.activeInstanceId;
    try {
      if (id) await Z.api.openInstanceSubdir(id, 'logs');
      else await Z.api.openRoot();
    } catch (err) { Z.toast(err.message || String(err), 'error'); }
  });

  Z.action('console-stop', async () => {
    try {
      await Z.api.stopGame();
      Z.toast('Parando o jogo...', 'info', 2200);
    } catch (err) { Z.toast(err.message || String(err), 'error'); }
  });

  document.addEventListener('input', (e) => {
    if (!e.target) return;
    if (e.target.id === 'console-filter') {
      filter = e.target.value.trim();
      const out = document.querySelector('#console-output');
      if (out) { out.innerHTML = filteredHtml(); scrollToBottom(); }
    }
  });

  document.addEventListener('change', (e) => {
    if (e.target && e.target.id === 'console-autoscroll') {
      autoScroll = !!e.target.checked;
      if (autoScroll) scrollToBottom();
    }
  });

  Z.pages.console = Z.pages.console || {};
  Z.pages.console.append = append;
  Z.pages.console.setGameState = updateStatus;
})();
