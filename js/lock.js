/* ============ Spese — blocco con PIN e cifratura dei dati ============ */
/* I dati dell'app vengono salvati SOLO cifrati (AES-GCM 256) con una chiave
   derivata dal PIN via PBKDF2. Il PIN non viene mai salvato: la chiave vive
   solo in memoria e sparisce a ogni chiusura/ricarica, quindi l'app si blocca
   a ogni apertura. Senza PIN i dati su localStorage sono illeggibili.
   Espone: window.Vault.store(obj), window.Vault.hasVault(), window.Lock.changePin() */

(function () {
  const ENC = 'spese.enc';     // blob cifrato { v, salt, iv, ct } in base64
  const LEGACY = 'spese.v1';   // eventuale vecchio salvataggio in chiaro (da migrare)
  const PIN_LEN = 6;
  const ITER = 200000;

  let cryptoKey = null;        // CryptoKey in memoria (null = bloccato)
  let currentSalt = null;      // Uint8Array del salt corrente

  /* ---------- base64 <-> bytes ---------- */
  function toB64(buf) {
    const bytes = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  }
  function fromB64(str) {
    return Uint8Array.from(atob(str), (c) => c.charCodeAt(0));
  }

  /* ---------- crypto ---------- */
  async function deriveKey(pin, salt) {
    const base = await crypto.subtle.importKey(
      'raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }

  async function store(obj) {
    if (!cryptoKey || !currentSalt) throw new Error('locked');
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv }, cryptoKey,
      new TextEncoder().encode(JSON.stringify(obj)));
    localStorage.setItem(ENC, JSON.stringify({
      v: 1, salt: toB64(currentSalt), iv: toB64(iv), ct: toB64(ct),
    }));
  }

  async function unlock(pin) {
    const blob = JSON.parse(localStorage.getItem(ENC));
    const salt = fromB64(blob.salt);
    const key = await deriveKey(pin, salt);
    let pt;
    try {
      pt = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: fromB64(blob.iv) }, key, fromB64(blob.ct));
    } catch (e) {
      // Tag di autenticazione non valido = PIN sbagliato
      throw new Error('wrong-pin');
    }
    cryptoKey = key;
    currentSalt = salt;
    return JSON.parse(new TextDecoder().decode(pt));
  }

  // Primo avvio: crea la cassaforte. Migra eventuali dati in chiaro preesistenti.
  async function setup(pin) {
    currentSalt = crypto.getRandomValues(new Uint8Array(16));
    cryptoKey = await deriveKey(pin, currentSalt);
    let initial = (typeof defaults === 'function') ? defaults() : { tx: [], accounts: [], settings: {} };
    const legacy = localStorage.getItem(LEGACY);
    if (legacy) {
      try {
        const s = JSON.parse(legacy);
        if (s && Array.isArray(s.tx) && Array.isArray(s.accounts)) initial = s;
      } catch (e) { /* ignora dato corrotto */ }
    }
    await store(initial);
    localStorage.removeItem(LEGACY); // via il vecchio dato in chiaro
    return initial;
  }

  // Cambio PIN: ri-cifra lo stato già in memoria con una nuova chiave.
  async function rekey(pin) {
    currentSalt = crypto.getRandomValues(new Uint8Array(16));
    cryptoKey = await deriveKey(pin, currentSalt);
    await store(state); // `state` è globale (app.js), già decifrato in memoria
  }

  window.Vault = { store, hasVault: () => !!localStorage.getItem(ENC) };

  /* ================= UI: tastierino PIN ================= */
  const overlay = document.getElementById('lockScreen');
  const subEl = document.getElementById('lockSub');
  const dotsEl = document.getElementById('lockDots');
  const errEl = document.getElementById('lockError');
  const padEl = document.getElementById('lockPad');
  const altBtn = document.getElementById('lockAlt');

  let flow = 'unlock';   // 'unlock' | 'create' | 'change'
  let step = 1;          // 1 = inserisce, 2 = conferma
  let buffer = '';
  let firstPin = '';
  let busy = false;

  const SUBS = {
    unlock: 'Inserisci il codice',
    create1: 'Crea un codice di 6 cifre',
    create2: 'Ripeti il codice',
    change1: 'Nuovo codice',
    change2: 'Ripeti il nuovo codice',
  };

  function updateSub() {
    subEl.textContent = flow === 'unlock' ? SUBS.unlock : SUBS[flow + step];
  }

  function renderDots() {
    dotsEl.innerHTML = '';
    for (let i = 0; i < PIN_LEN; i++) {
      const d = document.createElement('span');
      d.className = 'lock-dot' + (i < buffer.length ? ' on' : '');
      dotsEl.appendChild(d);
    }
  }

  function clearError() { errEl.textContent = ''; }

  function fail(msg) {
    errEl.textContent = msg;
    const box = overlay.querySelector('.lock-inner');
    box.classList.remove('shake');
    void box.offsetWidth; // forza il restart dell'animazione
    box.classList.add('shake');
    buffer = '';
    renderDots();
    busy = false;
  }

  function buildPad() {
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'ghost', '0', 'del'];
    padEl.innerHTML = '';
    keys.forEach((k) => {
      if (k === 'ghost') {
        const s = document.createElement('span');
        s.className = 'lock-key ghost';
        padEl.appendChild(s);
        return;
      }
      const b = document.createElement('button');
      b.className = 'lock-key';
      b.type = 'button';
      if (k === 'del') { b.innerHTML = '⌫'; b.dataset.action = 'del'; b.setAttribute('aria-label', 'Cancella'); }
      else { b.textContent = k; b.dataset.digit = k; }
      padEl.appendChild(b);
    });
  }

  function press(digit) {
    if (busy || buffer.length >= PIN_LEN) return;
    clearError();
    buffer += digit;
    renderDots();
    if (buffer.length === PIN_LEN) submit();
  }
  function backspace() {
    if (busy) return;
    buffer = buffer.slice(0, -1);
    clearError();
    renderDots();
  }

  padEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.lock-key');
    if (!btn) return;
    if (btn.dataset.action === 'del') backspace();
    else if (btn.dataset.digit != null) press(btn.dataset.digit);
  });

  // Tastiera fisica (comodo su desktop)
  document.addEventListener('keydown', (e) => {
    if (overlay.classList.contains('hidden')) return;
    if (/^[0-9]$/.test(e.key)) press(e.key);
    else if (e.key === 'Backspace') backspace();
  });

  async function submit() {
    busy = true;
    try {
      if (flow === 'unlock') {
        const s = await unlock(buffer);
        unlockApp(s);
        hide();
      } else if (flow === 'create' || flow === 'change') {
        if (step === 1) {
          firstPin = buffer;
          step = 2;
          buffer = '';
          updateSub();
          renderDots();
          busy = false;
          return;
        }
        if (buffer !== firstPin) {
          step = 1; firstPin = '';
          updateSub();
          fail('I codici non coincidono');
          return;
        }
        if (flow === 'create') {
          const s = await setup(firstPin);
          unlockApp(s);
          hide();
        } else {
          await rekey(firstPin);
          hide();
          if (typeof toast === 'function') toast('Codice aggiornato');
        }
      }
    } catch (e) {
      if (e.message === 'wrong-pin') fail('Codice errato');
      else { console.error(e); fail('Errore, riprova'); }
    } finally {
      if (!overlay.classList.contains('hidden')) busy = false;
    }
  }

  altBtn.addEventListener('click', () => {
    if (flow === 'change') { hide(); return; } // Annulla
    // Codice dimenticato (flusso unlock)
    const ok = confirm(
      'Hai dimenticato il codice?\n\n' +
      'L\'unico modo è azzerare i dati cifrati su questo dispositivo e ricominciare da capo. ' +
      'I dati NON sono recuperabili.\n\nProcedere?');
    if (ok) { localStorage.removeItem(ENC); location.reload(); }
  });

  function applyMode() {
    step = 1; buffer = ''; firstPin = '';
    busy = false;
    clearError();
    renderDots();
    updateSub();
    if (flow === 'create') {
      altBtn.style.display = 'none';             // primo avvio: niente "dimenticato"
    } else {
      altBtn.style.display = 'block';
      altBtn.textContent = flow === 'change' ? 'Annulla' : 'Codice dimenticato?';
    }
  }

  function show() { overlay.classList.remove('hidden'); }
  function hide() { overlay.classList.add('hidden'); busy = false; }

  function startChange() {
    flow = 'change';
    show();
    applyMode();
  }
  window.Lock = { changePin: startChange };

  /* ---------- avvio ---------- */
  buildPad();
  flow = Vault.hasVault() ? 'unlock' : 'create';
  applyMode();
})();
