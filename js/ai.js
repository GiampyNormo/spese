/* ============ Spese — assistente AI (Claude) ============ */
/* Usa app.js: state, CATS, catById, accById, fmtC, addTx, save, render,
   toast, openSheet, closeSheets, todayISO, escapeHtml, $ */

let aiParsed = []; // transazioni proposte da Claude in attesa di conferma

/* ---------- Prompt e schema ---------- */
function buildSystemPrompt() {
  const today = todayISO();
  const weekday = new Intl.DateTimeFormat('it-IT', { weekday: 'long' }).format(new Date());
  const catsOut = CATS.uscita.map(c => `${c.id} (${c.name})`).join(', ');
  const catsIn = CATS.entrata.map(c => `${c.id} (${c.name})`).join(', ');
  const accs = state.accounts.map(a => `${a.id} (${a.name})`).join(', ');
  const def = state.settings.defaultAccount;

  return `Sei il motore di inserimento di un'app italiana di tracciamento spese personali. L'utente detta una o più transazioni in linguaggio naturale; estrai OGNI transazione menzionata.

Oggi è ${weekday} ${today} (fuso orario Europe/Rome).

CATEGORIE USCITA (usa l'id esatto): ${catsOut}
CATEGORIE ENTRATA (usa l'id esatto): ${catsIn}
CONTI DISPONIBILI (usa l'id esatto): ${accs}

Regole:
- "importo" è un numero in euro (es. "dodici e cinquanta" → 12.5).
- Se il conto non è specificato usa "${def}". "carta", "bancomat", "POS" → il conto carta se esiste; "contanti", "cash" → contanti; "bonifico", "conto" → banca.
- "data" in formato YYYY-MM-DD. Interpreta espressioni relative ("ieri", "martedì scorso", "il 2") rispetto a oggi. Se non specificata usa oggi.
- "tipo" è "uscita" salvo sia chiaramente un incasso (stipendio, compenso, rimborso, "ho ricevuto", "mi hanno pagato").
- "nota" è una descrizione breve e naturale con iniziale maiuscola (es. "Pizza con amici", "Benzina"). Mai vuota.
- Scegli la categoria più specifica; usa "altro"/"altro_in" solo come ultima risorsa. Attrezzatura video/foto (obiettivi, luci, SD, treppiedi, ecc.) → "attrezzatura".
- Se il testo non contiene alcuna transazione, restituisci l'array vuoto.

Rispondi ESCLUSIVAMENTE con un oggetto JSON valido di questa forma, senza testo prima o dopo:
{"transazioni": [{"tipo": "uscita|entrata", "importo": numero, "categoria": "id", "conto": "id", "data": "YYYY-MM-DD", "nota": "..."}]}`;
}

function buildSchema() {
  const catIds = [...CATS.uscita, ...CATS.entrata].map(c => c.id);
  const accIds = state.accounts.map(a => a.id);
  return {
    type: 'object',
    properties: {
      transazioni: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            tipo: { type: 'string', enum: ['uscita', 'entrata'] },
            importo: { type: 'number', description: 'Importo in euro' },
            categoria: { type: 'string', enum: catIds },
            conto: { type: 'string', enum: accIds },
            data: { type: 'string', format: 'date' },
            nota: { type: 'string' },
          },
          required: ['tipo', 'importo', 'categoria', 'conto', 'data', 'nota'],
          additionalProperties: false,
        },
      },
    },
    required: ['transazioni'],
    additionalProperties: false,
  };
}

/* ---------- Chiamata API ---------- */
async function parseWithClaude(text) {
  const key = state.settings.apiKey;
  if (!key) { const e = new Error('Aggiungi la tua chiave API in Altro → Assistente AI'); e.nokey = true; throw e; }

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model: state.settings.model || 'claude-opus-4-8',
      max_tokens: 2048,
      system: buildSystemPrompt(),
      output_config: { effort: 'low', format: { type: 'json_schema', schema: buildSchema() } },
      messages: [{ role: 'user', content: text }],
    }),
  });

  if (!res.ok) {
    let msg = `Errore API (${res.status})`;
    try {
      const err = await res.json();
      if (res.status === 401) msg = 'Chiave API non valida';
      else if (res.status === 429) msg = 'Troppe richieste, riprova tra poco';
      else if (err?.error?.message) msg = err.error.message;
    } catch { /* body non JSON */ }
    throw new Error(msg);
  }

  const data = await res.json();
  if (data.stop_reason === 'refusal') throw new Error('Richiesta rifiutata dal modello');

  const block = data.content.find(b => b.type === 'text');
  if (!block) throw new Error('Risposta vuota dal modello');

  const parsed = JSON.parse(block.text);
  return (parsed.transazioni || []).map(sanitizeTx).filter(Boolean);
}

/* ---------- Google Gemini (gratis) ---------- */
async function parseWithGemini(text) {
  const key = state.settings.geminiKey;
  if (!key) { const e = new Error('Aggiungi la tua chiave Gemini in Altro → Assistente AI'); e.nokey = true; throw e; }

  const model = state.settings.geminiModel || 'gemini-2.5-flash';
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: buildSystemPrompt() }] },
      contents: [{ role: 'user', parts: [{ text }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0 },
    }),
  });

  if (!res.ok) {
    let msg = `Errore Gemini (${res.status})`;
    try {
      const err = await res.json();
      const m = err?.error?.message || '';
      if (res.status === 400 && /API key not valid/i.test(m)) msg = 'Chiave Gemini non valida';
      else if (res.status === 429) msg = 'Limite giornaliero gratuito raggiunto, riprova domani';
      else if (m) msg = m;
    } catch { /* body non JSON */ }
    throw new Error(msg);
  }

  const data = await res.json();
  if (data.promptFeedback?.blockReason) throw new Error('Richiesta bloccata dai filtri di sicurezza');
  const cand = data.candidates?.[0];
  const out = (cand?.content?.parts || []).map(p => p.text || '').join('').trim();
  if (!out) throw new Error('Risposta vuota da Gemini');

  const parsed = JSON.parse(out);
  return (parsed.transazioni || []).map(sanitizeTx).filter(Boolean);
}

/* ---------- Dispatcher ---------- */
async function parseWithAI(text) {
  return state.settings.provider === 'anthropic'
    ? parseWithClaude(text)
    : parseWithGemini(text);
}

function sanitizeTx(t) {
  const cents = Math.round(Number(t.importo) * 100);
  if (!cents || cents <= 0) return null;
  const tipo = t.tipo === 'entrata' ? 'entrata' : 'uscita';
  const validCat = CATS[tipo].some(c => c.id === t.categoria);
  const validAcc = state.accounts.some(a => a.id === t.conto);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(t.data) ? t.data : todayISO();
  return {
    type: tipo,
    amount: cents,
    category: validCat ? t.categoria : (tipo === 'uscita' ? 'altro' : 'altro_in'),
    account: validAcc ? t.conto : state.settings.defaultAccount,
    date,
    note: (t.nota || '').trim() || catById(t.categoria).name,
  };
}

/* ---------- UI assistente ---------- */
function setAiStatus(msg, cls = '') {
  const el = $('#aiStatus');
  el.textContent = msg;
  el.className = 'ai-status ' + cls;
}

function renderAiResults() {
  const box = $('#aiResults');
  if (!aiParsed.length) {
    box.innerHTML = '';
    $('#aiConfirm').classList.add('hidden');
    return;
  }
  box.innerHTML = aiParsed.map((t, i) => {
    const cat = catById(t.category);
    const acc = accById(t.account);
    const dateLabel = t.date === todayISO() ? 'oggi'
      : new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short' }).format(new Date(t.date + 'T12:00:00'));
    return `
      <label class="ai-result">
        <span class="tx-icon" style="background:${cat.color}22">${cat.icon}</span>
        <span class="tx-main">
          <span class="tx-note">${escapeHtml(t.note)}</span>
          <span class="tx-sub">${cat.name} · ${acc ? escapeHtml(acc.name) : '—'} · ${dateLabel}</span>
        </span>
        <span class="tx-amount ${t.type === 'uscita' ? 'out' : 'in'}">${t.type === 'uscita' ? '−' : '+'}${fmtC(t.amount)}</span>
        <input type="checkbox" data-i="${i}" checked>
      </label>`;
  }).join('');

  const btn = $('#aiConfirm');
  btn.classList.remove('hidden');
  const updateBtn = () => {
    const n = box.querySelectorAll('input:checked').length;
    btn.textContent = n ? `Aggiungi ${n} ${n === 1 ? 'transazione' : 'transazioni'}` : 'Nessuna selezionata';
    btn.disabled = !n;
  };
  box.querySelectorAll('input').forEach(c => c.addEventListener('change', updateBtn));
  updateBtn();
}

function resetAiSheet() {
  aiParsed = [];
  $('#aiText').value = '';
  setAiStatus('');
  renderAiResults();
}

$('#aiBtn').addEventListener('click', () => {
  resetAiSheet();
  openSheet('#aiSheet');
  setTimeout(() => $('#aiText').focus(), 350);
});

$('#aiParse').addEventListener('click', async () => {
  const text = $('#aiText').value.trim();
  if (!text) { setAiStatus('Scrivi o detta qualcosa prima', 'err'); return; }

  $('#aiParse').disabled = true;
  aiParsed = [];
  renderAiResults();
  setAiStatus('L\'AI sta interpretando', 'loading');

  try {
    const txs = await parseWithAI(text);
    if (!txs.length) {
      setAiStatus('Non ho trovato transazioni nel testo', 'err');
    } else {
      aiParsed = txs;
      setAiStatus(`Trovat${txs.length === 1 ? 'a 1 transazione' : 'e ' + txs.length + ' transazioni'} — controlla e conferma:`);
      renderAiResults();
    }
  } catch (e) {
    setAiStatus(e.message, 'err');
    if (e.nokey) {
      closeSheets();
      ui.tab = 'settings';
      render();
      toast('Inserisci la chiave API qui');
    }
  } finally {
    $('#aiParse').disabled = false;
  }
});

$('#aiConfirm').addEventListener('click', () => {
  const checked = [...document.querySelectorAll('#aiResults input:checked')].map(c => Number(c.dataset.i));
  if (!checked.length) return;
  let lastDate = null;
  for (const i of checked) { addTx(aiParsed[i]); lastDate = aiParsed[i].date; }
  toast(`${checked.length} ${checked.length === 1 ? 'transazione aggiunta' : 'transazioni aggiunte'} ✦`);
  if (lastDate) ui.month = lastDate.slice(0, 7);
  ui.tab = 'home';
  closeSheets();
  render();
});

/* ---------- Dettatura vocale ---------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const micBtn = $('#micBtn');

if (SR) {
  let rec = null;
  let recActive = false;

  micBtn.addEventListener('click', () => {
    if (recActive) { rec.stop(); return; }
    rec = new SR();
    rec.lang = 'it-IT';
    rec.interimResults = true;
    rec.continuous = false;

    const base = $('#aiText').value ? $('#aiText').value.trim() + ' ' : '';
    rec.onresult = (e) => {
      const transcript = [...e.results].map(r => r[0].transcript).join('');
      $('#aiText').value = base + transcript;
    };
    rec.onstart = () => { recActive = true; micBtn.classList.add('rec'); setAiStatus('Ti ascolto…'); };
    rec.onend = () => { recActive = false; micBtn.classList.remove('rec'); setAiStatus(''); };
    rec.onerror = (e) => {
      recActive = false; micBtn.classList.remove('rec');
      setAiStatus(e.error === 'not-allowed' ? 'Microfono non autorizzato' : 'Dettatura non riuscita: usa il microfono della tastiera', 'err');
    };
    try { rec.start(); } catch { /* già attivo */ }
  });
} else {
  // iOS senza SpeechRecognition: si usa il microfono della tastiera
  micBtn.addEventListener('click', () => {
    $('#aiText').focus();
    setAiStatus('Usa il tasto 🎤 della tastiera per dettare');
  });
}
