// nudge.js — Gentle Break Nudge: consent, baseline, tension/timer rules, and UI.
// Loaded from renderer.js with require('./nudge.js') and bundled by esbuild.
'use strict';

const CFG = {
    baselineMs: 60 * 1000,        // learn calm baseline for 1 minute
    elevatedMs: 60 * 1000,        // above baseline for 1 minute -> nudge
    timerMs: 45 * 60 * 1000,      // backup break timer
    snoozeMs: 5 * 60 * 1000,
    minBaselineSamples: 5,
    minAbsRise: 2,                // breaths/min above baseline, besides the %
    staleMs: 10 * 1000,           // ignore readings older than this
};
const SENS = { low: 0.25, medium: 0.15, high: 0.10 };

const store = {
    get(k, d) { try { const v = localStorage.getItem('gbn.' + k); return v === null ? d : v; } catch { return d; } },
    set(k, v) { try { localStorage.setItem('gbn.' + k, v); } catch { /* storage unavailable */ } },
};

const st = {
    phase: 'idle',            // idle | baseline | monitoring | paused
    prevPhase: 'idle',
    sim: false, tense: false, simTimer: null, tickTimer: null, breathTimer: null,
    startedAt: 0, baseline: null, samples: [], recent: [], lastReadingAt: 0,
    elevatedSince: null, lastBreak: 0, snoozeUntil: 0, nudgeOpen: false,
    sens: SENS[store.get('sens', 'medium')] ? store.get('sens', 'medium') : 'medium',
};

const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const $ = (id) => document.getElementById(id);

// ---------- UI ----------
const CSS = `
#gbn-chip{position:fixed;top:12px;right:12px;z-index:9000;display:none;align-items:center;gap:10px;padding:6px 8px 6px 12px;border-radius:999px;background:#1b2440;color:#e8ecff;font:13px "Segoe UI",sans-serif;border:1px solid #3a4676}
#gbn-chip i{width:9px;height:9px;border-radius:50%;background:#ff7a6b}
#gbn-chip button{border:0;border-radius:999px;padding:4px 12px;background:#e8ecff;color:#1b2440;font:inherit;cursor:pointer}
#gbn-panel{position:fixed;right:12px;bottom:12px;z-index:9000;width:250px;padding:12px 14px;border-radius:12px;background:#1b2440;color:#e8ecff;font:13px "Segoe UI",sans-serif;border:1px solid #3a4676}
#gbn-panel b{display:block;margin-bottom:6px;font-size:14px;cursor:pointer}
#gbn-panel.min{width:auto;padding:8px 14px}
#gbn-panel.min b{margin:0}
#gbn-panel.min > :not(b){display:none}
#gbn-status{margin:0 0 10px;line-height:1.4;color:#b9c3ee}
#gbn-panel label{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px}
#gbn-panel select,.gbn-btn{font:inherit;border-radius:8px;border:1px solid #3a4676;background:#243058;color:#e8ecff;padding:5px 9px;cursor:pointer}
#gbn-link{background:none;border:0;color:#9fb0ff;padding:0;margin-top:8px;font:12px "Segoe UI",sans-serif;cursor:pointer;text-decoration:underline}
#gbn-overlay,#gbn-consent{position:fixed;inset:0;z-index:9500;display:none;align-items:center;justify-content:center;flex-direction:column;text-align:center;color:#f2f0ff;padding:24px}
#gbn-overlay{background:rgba(14,22,48,.93)}
#gbn-consent{background:rgba(14,22,48,.97);z-index:9600}
#gbn-circle{width:220px;height:220px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#ffd9c2,#c9a7ff 60%,#6f7fe8);animation:gbn-breathe 10s ease-in-out infinite}
@keyframes gbn-breathe{0%{transform:scale(.55)}40%{transform:scale(1)}100%{transform:scale(.55)}}
@media (prefers-reduced-motion:reduce){#gbn-circle{animation-duration:20s}}
#gbn-cue{margin:18px 0 4px;font:28px Georgia,serif}
#gbn-msg,#gbn-consent p{max-width:520px;margin:6px 0 20px;font:16px/1.5 "Segoe UI",sans-serif;color:#cdd3f5}
#gbn-consent h2{font:30px Georgia,serif;margin:0 0 8px}
.gbn-row{display:flex;gap:10px;flex-wrap:wrap;justify-content:center;align-items:center}
.gbn-primary{background:#e8ecff;color:#1b2440;border-color:#e8ecff}
`;

function build() {
    if ($('gbn-panel')) return;
    const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
    const root = document.createElement('div');
    root.innerHTML = `
<div id="gbn-chip"><i></i><span>Camera on</span><button id="gbn-chip-stop">Stop</button></div>
<div id="gbn-panel" class="min"><b id="gbn-title">Gentle Break Nudge ?</b><p id="gbn-status">Not running.</p>
  <label>Sensitivity <select id="gbn-sens"><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label>
  <button class="gbn-btn" id="gbn-pause" disabled>Pause monitoring</button><br>
  <button id="gbn-link">Withdraw camera consent</button></div>
<div id="gbn-overlay"><div id="gbn-circle"></div><div id="gbn-cue">Breathe in</div><p id="gbn-msg"></p>
  <div class="gbn-row"><button class="gbn-btn gbn-primary" id="gbn-dismiss">I’m taking a break</button>
  <button class="gbn-btn" id="gbn-snooze">Snooze 5 min</button><button class="gbn-btn" id="gbn-pause2">Pause monitoring</button>
  <select id="gbn-sens2" class="gbn-btn"><option value="low">Low sensitivity</option><option value="medium">Medium sensitivity</option><option value="high">High sensitivity</option></select></div></div>
<div id="gbn-consent"><h2>Before the camera turns on</h2>
  <p>Gentle Break Nudge uses your camera to estimate your breathing rate while you work, and suggests a short break when your breathing runs faster than your own usual for a while, or when it’s been a long time since your last break.</p>
  <p>Camera frames go to the SmartSpectra SDK to calculate readings. This app does not save video or readings. The SDK also sends usage summaries to Presage by default (device model, frame-rate statistics, error codes), but not your video or your breathing values. Presage can link these summaries to this app’s SDK account. This is a wellbeing helper, not a medical device.</p>
  <p>The camera is on only after you press Start. A “Camera on” badge stays visible, and you can press Stop at any time.</p>
  <div class="gbn-row"><button class="gbn-btn gbn-primary" id="gbn-agree">I agree, continue</button><button class="gbn-btn" id="gbn-decline">Not now</button></div></div>`;
    document.body.appendChild(root);
    for (const id of ['gbn-sens', 'gbn-sens2']) { $(id).value = st.sens; $(id).addEventListener('change', (e) => setSens(e.target.value)); }
    $('gbn-pause').addEventListener('click', togglePause);
    $('gbn-title').addEventListener('click', () => { const p = $('gbn-panel'); p.classList.toggle('min'); $('gbn-title').textContent = p.classList.contains('min') ? 'Gentle Break Nudge ?' : 'Gentle Break Nudge ?'; });
    $('gbn-pause2').addEventListener('click', togglePause);
    $('gbn-dismiss').addEventListener('click', dismiss);
    $('gbn-snooze').addEventListener('click', snooze);
    $('gbn-chip-stop').addEventListener('click', () => { if (st.sim) end(); else { const b = $('btn-stop'); if (b) b.click(); end(); } });
    $('gbn-link').addEventListener('click', () => { store.set('consent', 'no'); setStatus('Consent withdrawn. You’ll be asked again before the camera starts.'); });
    window.addEventListener('keydown', (e) => {
        if (!(e.ctrlKey && e.shiftKey)) return;
        if (e.code === 'KeyS') startSim();
        if (e.code === 'KeyT' && st.sim) st.tense = !st.tense;   // hidden demo shortcuts
    });
}

function setStatus(t) { const el = $('gbn-status'); if (el) el.textContent = t; }
function setSens(v) { st.sens = v; store.set('sens', v); $('gbn-sens').value = v; $('gbn-sens2').value = v; }
function show(id, on) { $(id).style.display = on ? (id === 'gbn-chip' ? 'flex' : (id === 'gbn-panel' ? 'block' : 'flex')) : 'none'; }

// ---------- Consent ----------
function ensureConsent() {
    build();
    if (store.get('consent', 'no') === 'yes') return Promise.resolve(true);
    return new Promise((resolve) => {
        show('gbn-consent', true);
        const done = (ok) => { show('gbn-consent', false); if (ok) store.set('consent', 'yes'); resolve(ok); };
        $('gbn-agree').onclick = () => done(true);
        $('gbn-decline').onclick = () => done(false);
    });
}

// ---------- Session ----------
function begin() {
    build();
    clearInterval(st.tickTimer);
    Object.assign(st, { phase: 'baseline', startedAt: Date.now(), baseline: null, samples: [], recent: [], lastReadingAt: 0, elevatedSince: null, lastBreak: Date.now(), snoozeUntil: 0 });
    show('gbn-chip', true); $('gbn-pause').disabled = false; $('gbn-pause').textContent = 'Pause monitoring';
    st.tickTimer = setInterval(tick, 1000); tick();
}

function end() {
    clearInterval(st.tickTimer); clearInterval(st.simTimer); st.simTimer = null; st.sim = false;
    if (!$('gbn-panel')) return;
    st.phase = 'idle'; hideNudge(); show('gbn-chip', false); $('gbn-pause').disabled = true;
    setStatus('Not running.');
}

function onBreathing(v) {
    if (st.phase === 'idle' || st.phase === 'paused' || !Number.isFinite(v) || v <= 0) return;
    st.lastReadingAt = Date.now();
    if (st.phase === 'baseline') { st.samples.push(v); return; }
    st.recent.push(v); if (st.recent.length > 5) st.recent.shift();
}

function tick() {
    const now = Date.now();
    if (st.phase === 'baseline') {
        const left = Math.max(0, Math.ceil((CFG.baselineMs - (now - st.startedAt)) / 1000));
        if (left === 0 && st.samples.length >= CFG.minBaselineSamples) {
            st.baseline = median(st.samples); st.phase = 'monitoring'; st.lastBreak = now;
        } else {
            setStatus(left > 0 ? `Learning your usual breathing… ${left}s. Sit comfortably.` : 'Still waiting for a steady reading. Check your lighting and face the camera.');
            return;
        }
    }
    if (st.phase !== 'monitoring') return;
    const fresh = now - st.lastReadingAt < CFG.staleMs && st.recent.length > 0;
    const avg = fresh ? mean(st.recent) : null;
    const elevated = fresh && avg > st.baseline * (1 + SENS[st.sens]) && avg - st.baseline >= CFG.minAbsRise;
    if (elevated) { if (st.elevatedSince === null) st.elevatedSince = now; } else st.elevatedSince = null;
    const minsToTimer = Math.max(0, Math.ceil((CFG.timerMs - (now - st.lastBreak)) / 60000));
    setStatus(fresh ? `Monitoring. Usual ${st.baseline.toFixed(0)}/min, now ${avg.toFixed(0)}/min. Next scheduled break in ${minsToTimer} min.` : 'Waiting for a steady reading…');
    if (now < st.snoozeUntil || st.nudgeOpen) return;
    if (st.elevatedSince !== null && now - st.elevatedSince >= CFG.elevatedMs) showNudge('tension');
    else if (now - st.lastBreak >= CFG.timerMs) showNudge('timer');
}

// ---------- Nudge ----------
function showNudge(reason) {
    st.nudgeOpen = true;
    $('gbn-msg').textContent = reason === 'tension'
        ? 'Your breathing has been faster than usual for a little while. A short breather might feel good.'
        : 'You’ve been at it for a while. Stand up, stretch, and rest your eyes.';
    show('gbn-overlay', true);
    const t0 = Date.now();
    clearInterval(st.breathTimer);
    st.breathTimer = setInterval(() => { $('gbn-cue').textContent = (Date.now() - t0) % 10000 < 4000 ? 'Breathe in' : 'Breathe out'; }, 250);
}
function hideNudge() { st.nudgeOpen = false; clearInterval(st.breathTimer); if ($('gbn-overlay')) show('gbn-overlay', false); }
function dismiss() { hideNudge(); st.elevatedSince = null; st.recent = []; st.lastBreak = Date.now(); }
function snooze() { hideNudge(); st.elevatedSince = null; st.snoozeUntil = Date.now() + CFG.snoozeMs; }
function togglePause() {
    if (st.phase === 'paused') {
        st.phase = st.prevPhase; st.elevatedSince = null; st.recent = []; st.lastBreak = Date.now();
        if (st.phase === 'baseline') { st.startedAt = Date.now(); st.samples = []; }
        $('gbn-pause').textContent = $('gbn-pause2').textContent = 'Pause monitoring';
    } else if (st.phase === 'baseline' || st.phase === 'monitoring') {
        st.prevPhase = st.phase; st.phase = 'paused'; hideNudge();
        $('gbn-pause').textContent = $('gbn-pause2').textContent = 'Resume monitoring';
        setStatus('Paused. The camera is still on until you press Stop.');
    }
}

// ---------- Hidden simulation (Ctrl+Shift+S start/stop, Ctrl+Shift+T toggle tension) ----------
async function startSim() {
    build();
    if (st.sim) { end(); return; }
    if (!(await ensureConsent())) return;
    st.sim = true; st.tense = false; begin();
    $('gbn-chip').querySelector('span').textContent = 'Simulation (no camera)';
    st.simTimer = setInterval(() => onBreathing((st.tense ? 23 : 15) + (Math.random() * 2 - 1)), 1000);
}

module.exports = { ensureConsent, onStart() { if (!st.sim) { build(); $('gbn-chip').querySelector('span').textContent = 'Camera on'; begin(); } }, onBreathing, onStop: end };
