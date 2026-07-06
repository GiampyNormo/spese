/* ============ Spese — logica app ============ */

const CATS = {
  uscita: [
    { id: 'cibo',        name: 'Cibo fuori',   icon: '🍕', color: '#ff7a5c' },
    { id: 'spesa',       name: 'Spesa',        icon: '🛒', color: '#ffb020' },
    { id: 'trasporti',   name: 'Trasporti',    icon: '🚌', color: '#4dabf7' },
    { id: 'auto',        name: 'Auto',         icon: '⛽️', color: '#748ffc' },
    { id: 'casa',        name: 'Casa',         icon: '🏠', color: '#9775fa' },
    { id: 'bollette',    name: 'Bollette',     icon: '💡', color: '#fcc419' },
    { id: 'shopping',    name: 'Shopping',     icon: '🛍️', color: '#f783ac' },
    { id: 'salute',      name: 'Salute',       icon: '💊', color: '#63e6be' },
    { id: 'sport',       name: 'Sport',        icon: '🏋️', color: '#38d9a9' },
    { id: 'svago',       name: 'Svago',        icon: '🎬', color: '#ffa94d' },
    { id: 'abbonamenti', name: 'Abbonamenti',  icon: '📺', color: '#e599f7' },
    { id: 'viaggi',      name: 'Viaggi',       icon: '✈️', color: '#66d9e8' },
    { id: 'attrezzatura',name: 'Attrezzatura', icon: '🎥', color: '#d97757' },
    { id: 'regali',      name: 'Regali',       icon: '🎁', color: '#ff8787' },
    { id: 'istruzione',  name: 'Istruzione',   icon: '📚', color: '#a9e34b' },
    { id: 'altro',       name: 'Altro',        icon: '📦', color: '#adb5bd' },
  ],
  entrata: [
    { id: 'stipendio', name: 'Stipendio', icon: '💼', color: '#5aa7ff' },
    { id: 'compensi',  name: 'Compensi',  icon: '💶', color: '#3ddc97' },
    { id: 'rimborsi',  name: 'Rimborsi',  icon: '↩️', color: '#66d9e8' },
    { id: 'regali_in', name: 'Regali',    icon: '🎁', color: '#ff8787' },
    { id: 'altro_in',  name: 'Altro',     icon: '✨', color: '#adb5bd' },
  ],
};

function catById(id) {
  return CATS.uscita.find(c => c.id === id) || CATS.entrata.find(c => c.id === id)
    || { id: 'altro', name: 'Altro', icon: '📦', color: '#adb5bd' };
}

/* ---------- Stato ---------- */
function defaults() {
  return {
    tx: [],
    accounts: [
      { id: 'contanti', name: 'Contanti', icon: '💵', initial: 0 },
      { id: 'carta',    name: 'Carta',    icon: '💳', initial: 0 },
      { id: 'banca',    name: 'Banca',    icon: '🏦', initial: 0 },
    ],
    settings: {
      provider: 'gemini',                 // 'gemini' (gratis) | 'anthropic' (a pagamento)
      geminiKey: '', geminiModel: 'gemini-2.5-flash',
      apiKey: '', model: 'claude-opus-4-8', // Anthropic
      defaultAccount: 'carta',
    },
  };
}

// Lo stato reale viene caricato (decifrato) solo dopo lo sblocco con il PIN.
// Prima dello sblocco `state` contiene solo i valori di default (nessun dato utente).
let state = defaults();

// Salvataggio cifrato: la scrittura è delegata al Vault (lock.js), che cifra
// con la chiave in memoria derivata dal PIN. Le scritture sono concatenate
// per evitare che due cifrature contemporanee si sovrascrivano.
let _saveChain = Promise.resolve();
function save() {
  _saveChain = _saveChain
    .then(() => Vault.store(state))
    .catch((e) => console.error('Salvataggio non riuscito', e));
  return _saveChain;
}

// Chiamata da lock.js dopo lo sblocco (o dopo la creazione del PIN).
function unlockApp(loadedState) {
  state = (loadedState && Array.isArray(loadedState.tx) && Array.isArray(loadedState.accounts))
    ? loadedState : defaults();
  state.settings = Object.assign(defaults().settings, state.settings || {});
  render();
}

const ui = {
  tab: 'home',
  month: new Date().toISOString().slice(0, 7), // 'YYYY-MM'
  statsType: 'uscita',
  editingId: null,
  txForm: null, // { tipo, categoria, conto }
};

/* ---------- Utility ---------- */
const $ = (sel) => document.querySelector(sel);
const eur = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });
const fmtC = (cents) => eur.format(cents / 100);

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function parseAmount(str) {
  if (!str) return NaN;
  let s = String(str).trim().replace(/[€\s]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = parseFloat(s);
  return isNaN(n) ? NaN : Math.round(n * 100);
}

function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), 2200);
}

function accById(id) { return state.accounts.find(a => a.id === id); }

function txOfMonth(month) { return state.tx.filter(t => t.date.startsWith(month)); }

function addTx(tx) {
  state.tx.push({ id: uid(), createdAt: Date.now(), ...tx });
  save();
}

/* ---------- Sheet helpers ---------- */
function openSheet(id) {
  $('#backdrop').classList.add('show');
  $(id).classList.add('open');
}
function closeSheets() {
  $('#backdrop').classList.remove('show');
  document.querySelectorAll('.sheet.open').forEach(s => s.classList.remove('open'));
}
$('#backdrop').addEventListener('click', closeSheets);
document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', closeSheets));

/* ---------- Header ---------- */
function shiftMonth(delta) {
  const [y, m] = ui.month.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  ui.month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  render();
}
$('#monthPrev').addEventListener('click', () => shiftMonth(-1));
$('#monthNext').addEventListener('click', () => shiftMonth(1));
$('#monthLabel').addEventListener('click', () => { ui.month = todayISO().slice(0, 7); render(); });

function renderHeader() {
  const showMonth = ui.tab === 'home' || ui.tab === 'stats';
  $('#monthNav').style.display = showMonth ? 'flex' : 'none';
  $('#summaryBar').style.display = ui.tab === 'home' ? 'flex' : 'none';
  if (!showMonth) return;

  const [y, m] = ui.month.split('-').map(Number);
  $('#monthLabel').textContent = new Intl.DateTimeFormat('it-IT', { month: 'long', year: 'numeric' }).format(new Date(y, m - 1, 1));

  const txs = txOfMonth(ui.month);
  const inc = txs.filter(t => t.type === 'entrata').reduce((s, t) => s + t.amount, 0);
  const out = txs.filter(t => t.type === 'uscita').reduce((s, t) => s + t.amount, 0);
  $('#sumIn').textContent = fmtC(inc);
  $('#sumOut').textContent = fmtC(out);
  $('#sumBal').textContent = fmtC(inc - out);
}

/* ---------- Vista: Transazioni ---------- */
function renderHome() {
  const txs = txOfMonth(ui.month).slice().sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
  if (!txs.length) {
    $('#view').innerHTML = `
      <div class="empty-state">
        <div class="big">🌙</div>
        <p><strong>Nessuna transazione questo mese.</strong><br>
        Aggiungi con <b>+</b> oppure parla con l'assistente <b>✦</b></p>
      </div>`;
    return;
  }

  const byDay = {};
  for (const t of txs) (byDay[t.date] ||= []).push(t);

  let html = '';
  for (const day of Object.keys(byDay)) {
    const list = byDay[day];
    const dIn = list.filter(t => t.type === 'entrata').reduce((s, t) => s + t.amount, 0);
    const dOut = list.filter(t => t.type === 'uscita').reduce((s, t) => s + t.amount, 0);
    const d = new Date(day + 'T12:00:00');
    const dayNum = d.getDate();
    const wd = new Intl.DateTimeFormat('it-IT', { weekday: 'long' }).format(d);

    html += `<div class="day-group">
      <div class="day-head">
        <span class="day-title"><b>${dayNum}</b>${wd}</span>
        <span class="day-totals">${dIn ? `<span class="in">${fmtC(dIn)}</span>` : ''}${dOut ? `<span class="out">${fmtC(dOut)}</span>` : ''}</span>
      </div>
      <div class="tx-card">`;

    for (const t of list) {
      const cat = catById(t.category);
      const acc = accById(t.account);
      html += `
        <button class="tx-row" data-id="${t.id}">
          <span class="tx-icon" style="background:${cat.color}22">${cat.icon}</span>
          <span class="tx-main">
            <span class="tx-note">${escapeHtml(t.note || cat.name)}</span>
            <span class="tx-sub">${cat.name} · ${acc ? escapeHtml(acc.name) : '—'}</span>
          </span>
          <span class="tx-amount ${t.type === 'uscita' ? 'out' : 'in'}">${t.type === 'uscita' ? '−' : '+'}${fmtC(t.amount)}</span>
        </button>`;
    }
    html += `</div></div>`;
  }
  $('#view').innerHTML = html;

  document.querySelectorAll('.tx-row').forEach(row =>
    row.addEventListener('click', () => openTxSheet(row.dataset.id))
  );
}

/* ---------- Vista: Statistiche ---------- */
function renderStats() {
  const txs = txOfMonth(ui.month).filter(t => t.type === ui.statsType);
  const total = txs.reduce((s, t) => s + t.amount, 0);

  const byCat = {};
  for (const t of txs) byCat[t.category] = (byCat[t.category] || 0) + t.amount;
  const entries = Object.entries(byCat).sort((a, b) => b[1] - a[1]);

  let html = `
    <div class="stats-toggle segmented" id="statsSeg">
      <button data-st="uscita" class="${ui.statsType === 'uscita' ? 'active' : ''}">Uscite</button>
      <button data-st="entrata" class="${ui.statsType === 'entrata' ? 'active' : ''}">Entrate</button>
    </div>`;

  if (!entries.length) {
    html += `<div class="empty-state"><div class="big">📊</div><p>Nessun dato per questo mese.</p></div>`;
    $('#view').innerHTML = html;
    bindStatsSeg();
    return;
  }

  // Donut SVG
  const R = 80, CIRC = 2 * Math.PI * R;
  let offset = 0;
  let segs = '';
  for (const [catId, amt] of entries) {
    const frac = amt / total;
    const len = frac * CIRC;
    const cat = catById(catId);
    segs += `<circle r="${R}" cx="110" cy="110" fill="none" stroke="${cat.color}" stroke-width="26"
      stroke-dasharray="${Math.max(len - 3, 1)} ${CIRC - Math.max(len - 3, 1)}"
      stroke-dashoffset="${-offset}" stroke-linecap="butt" transform="rotate(-90 110 110)"/>`;
    offset += len;
  }

  html += `
    <div class="donut-wrap">
      <svg width="220" height="220" viewBox="0 0 220 220">${segs}</svg>
      <div class="donut-center">
        <div class="dc-label">${ui.statsType === 'uscita' ? 'Totale uscite' : 'Totale entrate'}</div>
        <div class="dc-value">${fmtC(total)}</div>
      </div>
    </div>
    <div class="tx-card">`;

  for (const [catId, amt] of entries) {
    const cat = catById(catId);
    const pct = Math.round((amt / total) * 100);
    html += `
      <div class="legend-row">
        <span class="legend-icon" style="background:${cat.color}22">${cat.icon}</span>
        <span class="legend-main">
          <span class="legend-name">${cat.name} <span class="pct">${pct}%</span></span>
          <span class="legend-bar"><i style="width:${pct}%;background:${cat.color}"></i></span>
        </span>
        <span class="legend-amount">${fmtC(amt)}</span>
      </div>`;
  }
  html += `</div>`;
  $('#view').innerHTML = html;
  bindStatsSeg();
}

function bindStatsSeg() {
  document.querySelectorAll('#statsSeg button').forEach(b =>
    b.addEventListener('click', () => { ui.statsType = b.dataset.st; render(); })
  );
}

/* ---------- Vista: Conti ---------- */
function renderAccounts() {
  let totalAll = 0;
  let cards = '';
  for (const acc of state.accounts) {
    const accTx = state.tx.filter(t => t.account === acc.id);
    const inc = accTx.filter(t => t.type === 'entrata').reduce((s, t) => s + t.amount, 0);
    const out = accTx.filter(t => t.type === 'uscita').reduce((s, t) => s + t.amount, 0);
    const bal = (acc.initial || 0) + inc - out;
    totalAll += bal;

    const mTx = accTx.filter(t => t.date.startsWith(ui.month));
    const mIn = mTx.filter(t => t.type === 'entrata').reduce((s, t) => s + t.amount, 0);
    const mOut = mTx.filter(t => t.type === 'uscita').reduce((s, t) => s + t.amount, 0);

    cards += `
      <div class="acc-card">
        <span class="acc-emoji">${acc.icon || '💰'}</span>
        <span class="acc-info">
          <div class="acc-name">${escapeHtml(acc.name)}</div>
          <div class="acc-month">Questo mese: <span class="in">+${fmtC(mIn)}</span> <span class="out">−${fmtC(mOut)}</span></div>
        </span>
        <span class="acc-balance ${bal < 0 ? 'neg' : ''}">${fmtC(bal)}</span>
      </div>`;
  }

  $('#view').innerHTML = `
    <div style="height:10px"></div>
    <div class="total-strip">
      <span class="t-label">Patrimonio totale</span>
      <span class="t-value">${fmtC(totalAll)}</span>
    </div>
    ${cards}
    <p class="settings-note">I saldi partono dal saldo iniziale di ogni conto (modificabile in <b>Altro</b>) più entrate e uscite registrate.</p>`;
}

/* ---------- Vista: Impostazioni ---------- */
function renderSettings() {
  const s = state.settings;
  const accRows = state.accounts.map(a => `
    <div class="acc-edit-row" data-acc="${a.id}">
      <input class="input name" value="${escapeHtml(a.name)}" placeholder="Nome conto">
      <input class="input initial" inputmode="decimal" value="${(a.initial / 100).toFixed(2).replace('.', ',')}" title="Saldo iniziale">
      <button class="icon-btn del" title="Elimina conto">🗑</button>
    </div>`).join('');

  const accOptions = state.accounts.map(a =>
    `<option value="${a.id}" ${s.defaultAccount === a.id ? 'selected' : ''}>${escapeHtml(a.name)}</option>`).join('');

  $('#view').innerHTML = `
    <div style="height:10px"></div>

    <div class="settings-group">
      <div class="settings-title">✦ Assistente AI</div>
      <div class="settings-card">
        <div class="row" style="justify-content:space-between">
          <span style="font-size:14px">Motore</span>
          <select class="input" id="setProvider" style="width:auto;min-width:180px">
            <option value="gemini" ${s.provider === 'gemini' ? 'selected' : ''}>Google Gemini · gratis</option>
            <option value="anthropic" ${s.provider === 'anthropic' ? 'selected' : ''}>Claude · a pagamento</option>
          </select>
        </div>
        <div id="geminiFields" class="${s.provider === 'gemini' ? '' : 'hidden'}">
          <div class="row"><input class="input" type="password" id="setGeminiKey" placeholder="Chiave API Gemini (AIza…)" value="${escapeHtml(s.geminiKey)}" autocomplete="off"></div>
          <div class="row">
            <select class="input" id="setGeminiModel">
              <option value="gemini-2.5-flash" ${s.geminiModel === 'gemini-2.5-flash' ? 'selected' : ''}>Gemini 2.5 Flash (consigliato)</option>
              <option value="gemini-2.5-flash-lite" ${s.geminiModel === 'gemini-2.5-flash-lite' ? 'selected' : ''}>Gemini 2.5 Flash-Lite (più veloce)</option>
            </select>
          </div>
        </div>
        <div id="anthropicFields" class="${s.provider === 'anthropic' ? '' : 'hidden'}">
          <div class="row"><input class="input" type="password" id="setApiKey" placeholder="Chiave API Anthropic (sk-ant-…)" value="${escapeHtml(s.apiKey)}" autocomplete="off"></div>
          <div class="row">
            <select class="input" id="setModel">
              <option value="claude-opus-4-8" ${s.model === 'claude-opus-4-8' ? 'selected' : ''}>Claude Opus 4.8</option>
              <option value="claude-sonnet-5" ${s.model === 'claude-sonnet-5' ? 'selected' : ''}>Claude Sonnet 5</option>
              <option value="claude-haiku-4-5" ${s.model === 'claude-haiku-4-5' ? 'selected' : ''}>Claude Haiku 4.5</option>
            </select>
          </div>
        </div>
      </div>
      <p class="settings-note" id="providerNote"></p>
    </div>

    <div class="settings-group">
      <div class="settings-title">Conti</div>
      <div class="settings-card" id="accEditor">
        ${accRows}
        <button class="btn secondary small" id="accAdd" style="margin-top:10px">+ Aggiungi conto</button>
      </div>
      <p class="settings-note">Il secondo campo è il <b>saldo iniziale</b> del conto in euro.</p>
    </div>

    <div class="settings-group">
      <div class="settings-title">Preferenze</div>
      <div class="settings-card">
        <div class="row" style="justify-content:space-between">
          <span style="font-size:14px">Conto predefinito</span>
          <select class="input" id="setDefAcc" style="width:auto;min-width:130px">${accOptions}</select>
        </div>
      </div>
    </div>

    <div class="settings-group">
      <div class="settings-title">🔒 Sicurezza</div>
      <div class="settings-card">
        <div class="row"><button class="btn secondary small grow" id="btnChangePin">Cambia codice</button>
        <button class="btn secondary small grow" id="btnLockNow">Blocca ora</button></div>
      </div>
      <p class="settings-note">L'app si blocca a ogni apertura e i dati sono cifrati sul dispositivo con il tuo codice. <b>Se dimentichi il codice i dati non sono recuperabili</b>: tieni sempre un backup (qui sotto).</p>
    </div>

    <div class="settings-group">
      <div class="settings-title">Dati</div>
      <div class="settings-card">
        <div class="row"><button class="btn secondary small grow" id="btnExport">Esporta backup</button>
        <button class="btn secondary small grow" id="btnImport">Importa</button></div>
        <div class="row"><button class="btn danger small grow" id="btnWipe">Cancella tutti i dati</button></div>
      </div>
      <input type="file" id="importFile" accept="application/json" class="hidden">
      <p class="settings-note">${state.tx.length} transazioni salvate su questo dispositivo.</p>
    </div>`;

  $('#btnChangePin').addEventListener('click', () => Lock.changePin());
  $('#btnLockNow').addEventListener('click', () => location.reload());

  const NOTE_GEMINI = 'Gratis e senza carta di credito. Crea la chiave su <b>aistudio.google.com/apikey</b>. Resta solo su questo dispositivo.';
  const NOTE_ANTHROPIC = 'A consumo (frazioni di centesimo a spesa). Crea la chiave su <b>console.anthropic.com</b>. Resta solo su questo dispositivo.';
  const applyProviderUI = () => {
    $('#geminiFields').classList.toggle('hidden', s.provider !== 'gemini');
    $('#anthropicFields').classList.toggle('hidden', s.provider !== 'anthropic');
    $('#providerNote').innerHTML = s.provider === 'gemini' ? NOTE_GEMINI : NOTE_ANTHROPIC;
  };
  applyProviderUI();

  $('#setProvider').addEventListener('change', (e) => { s.provider = e.target.value; save(); applyProviderUI(); });
  $('#setGeminiKey').addEventListener('change', (e) => { s.geminiKey = e.target.value.trim(); save(); toast('Chiave salvata'); });
  $('#setGeminiModel').addEventListener('change', (e) => { s.geminiModel = e.target.value; save(); });
  $('#setApiKey').addEventListener('change', (e) => { s.apiKey = e.target.value.trim(); save(); toast('Chiave salvata'); });
  $('#setModel').addEventListener('change', (e) => { s.model = e.target.value; save(); });
  $('#setDefAcc').addEventListener('change', (e) => { s.defaultAccount = e.target.value; save(); });

  $('#accEditor').addEventListener('change', (e) => {
    const row = e.target.closest('.acc-edit-row');
    if (!row) return;
    const acc = accById(row.dataset.acc);
    if (!acc) return;
    if (e.target.classList.contains('name')) acc.name = e.target.value.trim() || acc.name;
    if (e.target.classList.contains('initial')) {
      const cents = parseAmount(e.target.value);
      if (!isNaN(cents)) acc.initial = cents;
    }
    save();
  });

  $('#accEditor').addEventListener('click', (e) => {
    if (e.target.classList.contains('del')) {
      const row = e.target.closest('.acc-edit-row');
      const acc = accById(row.dataset.acc);
      if (state.tx.some(t => t.account === acc.id)) { toast('Conto in uso: ha transazioni'); return; }
      if (state.accounts.length <= 1) { toast('Serve almeno un conto'); return; }
      state.accounts = state.accounts.filter(a => a.id !== acc.id);
      if (state.settings.defaultAccount === acc.id) state.settings.defaultAccount = state.accounts[0].id;
      save(); render();
    }
  });

  $('#accAdd').addEventListener('click', () => {
    const name = prompt('Nome del nuovo conto:');
    if (!name) return;
    state.accounts.push({ id: 'acc_' + uid(), name: name.trim(), icon: '💰', initial: 0 });
    save(); render();
  });

  $('#btnExport').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `spese-backup-${todayISO()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  $('#btnImport').addEventListener('click', () => $('#importFile').click());
  $('#importFile').addEventListener('change', (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (!Array.isArray(data.tx) || !Array.isArray(data.accounts)) throw new Error('formato');
        Object.assign(state, data);
        state.settings = Object.assign(defaults().settings, data.settings || {});
        save(); render(); toast('Backup importato');
      } catch { toast('File non valido'); }
    };
    reader.readAsText(f);
  });

  $('#btnWipe').addEventListener('click', () => {
    if (confirm('Cancellare TUTTE le transazioni e i conti? Operazione irreversibile.')) {
      Object.assign(state, defaults());
      save(); render(); toast('Dati cancellati');
    }
  });
}

/* ---------- Sheet transazione (manuale) ---------- */
function renderTxForm() {
  const f = ui.txForm;
  document.querySelectorAll('#txTypeSeg button').forEach(b =>
    b.classList.toggle('active', b.dataset.type === f.tipo));

  $('#catGrid').innerHTML = CATS[f.tipo].map(c => `
    <button class="cat-cell ${f.categoria === c.id ? 'sel' : ''}" data-cat="${c.id}" style="--cat-color:${c.color}">
      <span class="ci">${c.icon}</span>${c.name}
    </button>`).join('');
  document.querySelectorAll('#catGrid .cat-cell').forEach(b =>
    b.addEventListener('click', () => { f.categoria = b.dataset.cat; renderTxForm(); }));

  $('#accRow').innerHTML = state.accounts.map(a => `
    <button class="chip ${f.conto === a.id ? 'sel' : ''}" data-acc="${a.id}">${a.icon || ''} ${escapeHtml(a.name)}</button>`).join('');
  document.querySelectorAll('#accRow .chip').forEach(b =>
    b.addEventListener('click', () => { f.conto = b.dataset.acc; renderTxForm(); }));
}

function openTxSheet(editId = null, prefill = null) {
  ui.editingId = editId;
  const tx = editId ? state.tx.find(t => t.id === editId) : null;

  ui.txForm = {
    tipo: tx?.type || prefill?.type || 'uscita',
    categoria: tx?.category || prefill?.category || 'cibo',
    conto: tx?.account || prefill?.account || state.settings.defaultAccount,
  };

  $('#txSheetTitle').textContent = editId ? 'Modifica transazione' : 'Nuova transazione';
  $('#txAmount').value = tx ? (tx.amount / 100).toFixed(2).replace('.', ',') : (prefill?.amount ? (prefill.amount / 100).toFixed(2).replace('.', ',') : '');
  $('#txDate').value = tx?.date || prefill?.date || todayISO();
  $('#txNote').value = tx?.note || prefill?.note || '';
  $('#txDelete').classList.toggle('hidden', !editId);

  renderTxForm();
  openSheet('#txSheet');
  if (!editId && !prefill) setTimeout(() => $('#txAmount').focus(), 350);
}

document.querySelectorAll('#txTypeSeg button').forEach(b =>
  b.addEventListener('click', () => {
    ui.txForm.tipo = b.dataset.type;
    const valid = CATS[ui.txForm.tipo].some(c => c.id === ui.txForm.categoria);
    if (!valid) ui.txForm.categoria = CATS[ui.txForm.tipo][0].id;
    renderTxForm();
  }));

$('#txSave').addEventListener('click', () => {
  const cents = parseAmount($('#txAmount').value);
  if (isNaN(cents) || cents <= 0) { toast('Inserisci un importo valido'); return; }
  const f = ui.txForm;
  const data = {
    type: f.tipo,
    amount: cents,
    category: f.categoria,
    account: f.conto,
    date: $('#txDate').value || todayISO(),
    note: $('#txNote').value.trim(),
  };
  if (ui.editingId) {
    const tx = state.tx.find(t => t.id === ui.editingId);
    Object.assign(tx, data);
    toast('Transazione aggiornata');
  } else {
    addTx(data);
    toast('Transazione aggiunta');
  }
  save();
  ui.month = data.date.slice(0, 7);
  closeSheets();
  render();
});

$('#txDelete').addEventListener('click', () => {
  if (!ui.editingId) return;
  state.tx = state.tx.filter(t => t.id !== ui.editingId);
  save();
  closeSheets();
  render();
  toast('Transazione eliminata');
});

/* ---------- Navigazione ---------- */
document.querySelectorAll('.tab').forEach(t =>
  t.addEventListener('click', () => { ui.tab = t.dataset.tab; render(); }));

$('#fab').addEventListener('click', () => openTxSheet());

function render() {
  renderHeader();
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === ui.tab));
  $('#fab').classList.toggle('hidden', ui.tab === 'settings');
  ({ home: renderHome, stats: renderStats, accounts: renderAccounts, settings: renderSettings }[ui.tab])();
}

/* Il primo render() avviene dopo lo sblocco: vedi unlockApp() e js/lock.js */

/* ---------- Service worker ---------- */
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
