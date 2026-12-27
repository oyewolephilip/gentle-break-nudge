// nudge.js (v2) — Gentle Break Nudge: consent, baseline, nudge rules, adaptive breathing pacer,
// live feedback, accessibility options and a session summary. Bundled by esbuild via renderer.js.
'use strict';

const CFG = { baselineMs: 60000, elevatedMs: 60000, timerMs: 45 * 60000, snoozeMs: 5 * 60000, minBaselineSamples: 5, minAbsRise: 2, staleMs: 10000, settleMs: 15000 };
const SENS = { low: 0.25, medium: 0.15, high: 0.10 };

const store = {
    get(k, d) { try { const v = localStorage.getItem('gbn.' + k); return v === null ? d : v; } catch { return d; } },
    set(k, v) { try { localStorage.setItem('gbn.' + k, v); } catch { /* storage unavailable */ } },
};
const flag = (k, d) => store.get(k, d) === '1';
const $ = (id) => document.getElementById(id);
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const newStats = () => ({ started: Date.now(), nudges: 0, tension: 0, timer: 0, breaks: 0, snoozes: 0, settled: 0, settleSecs: [] });

const st = {
    phase: 'idle', prevPhase: 'idle', sim: false, tense: false, simTimer: null, tickTimer: null,
    startedAt: 0, baseline: null, samples: [], recent: [], lastReadingAt: 0, elevatedSince: null,
    lastBreak: 0, snoozeUntil: 0, nudgeOpen: false, settledSince: null, settled: false, liveAt: 0,
    returnFocus: null, stats: null,
    sens: SENS[store.get('sens', 'medium')] ? store.get('sens', 'medium') : 'medium',
};
const pc = { raf: 0, last: 0, t0: 0, c0: 4000, cycle: 4000, phase: 0, inhale: true, cues: 0 };

// ---------- Sound and voice (both optional, set in the panel) ----------
let actx = null;
function chime() {
    if (!flag('chime', '1')) return;
    try {
        actx = actx || new (window.AudioContext || window.webkitAudioContext)();
        const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime;
        o.type = 'sine'; o.frequency.value = 528;
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.15, t + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
        o.connect(g); g.connect(actx.destination); o.start(); o.stop(t + 1);
    } catch { /* audio unavailable */ }
}
function say(text) {
    if (!flag('voice', '0')) return;
    try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.rate = 0.9; speechSynthesis.speak(u); } catch { /* speech unavailable */ }
}

// ---------- UI ----------
const CSS = `
#gbn-chip{position:fixed;top:12px;right:12px;z-index:9000;display:none;align-items:center;gap:10px;padding:6px 8px 6px 12px;border-radius:999px;background:#1b2440;color:#e8ecff;font:13px "Segoe UI",sans-serif;border:1px solid #3a4676}
#gbn-chip i{width:9px;height:9px;border-radius:50%;background:#ff7a6b}
#gbn-chip button{border:0;border-radius:999px;padding:4px 12px;background:#e8ecff;color:#1b2440;font:inherit;cursor:pointer}
#gbn-panel{position:fixed;right:12px;bottom:12px;z-index:9000;width:260px;padding:12px 14px;border-radius:12px;background:#1b2440;color:#e8ecff;font:13px "Segoe UI",sans-serif;border:1px solid #3a4676}
#gbn-panel b{display:block;margin-bottom:6px;font-size:14px;cursor:pointer}
#gbn-panel.min{width:auto;padding:8px 14px}
#gbn-panel.min b{margin:0}
#gbn-panel.min > :not(b){display:none}
#gbn-status{margin:0 0 10px;line-height:1.4;color:#b9c3ee}
#gbn-panel label{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px}
#gbn-panel select,.gbn-btn{font:inherit;border-radius:8px;border:1px solid #3a4676;background:#243058;color:#e8ecff;padding:5px 9px;cursor:pointer}
#gbn-link{background:none;border:0;color:#9fb0ff;padding:0;margin-top:8px;font:12px "Segoe UI",sans-serif;cursor:pointer;text-decoration:underline}
#gbn-overlay,#gbn-consent,#gbn-summary{position:fixed;inset:0;z-index:9500;display:none;align-items:center;justify-content:center;flex-direction:column;text-align:center;color:#f2f0ff;padding:24px}
#gbn-overlay{background:rgba(14,22,48,.93)}
#gbn-consent,#gbn-summary{background:rgba(14,22,48,.97);z-index:9600}
#gbn-circle{width:220px;height:220px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#ffd9c2,#c9a7ff 60%,#6f7fe8);transform:scale(.55)}
#gbn-cue{margin:18px 0 4px;font:28px Georgia,serif}
#gbn-msg,#gbn-live,#gbn-consent p,#gbn-summary p{max-width:540px;margin:6px 0 14px;font:16px/1.5 "Segoe UI",sans-serif;color:#cdd3f5}
#gbn-live{min-height:1.5em;color:#ffd9c2}
#gbn-consent h2,#gbn-summary h2{font:30px Georgia,serif;margin:0 0 8px}
.gbn-row{display:flex;gap:10px;flex-wrap:wrap;justify-content:center;align-items:center}
.gbn-primary{background:#e8ecff !important;color:#1b2440 !important;border-color:#e8ecff !important}
.gbn-hc #gbn-overlay,.gbn-hc #gbn-consent,.gbn-hc #gbn-summary{background:#000}
.gbn-hc #gbn-msg,.gbn-hc #gbn-live,.gbn-hc #gbn-consent p,.gbn-hc #gbn-summary p{color:#fff;font-size:21px}
.gbn-hc .gbn-btn,.gbn-hc #gbn-panel,.gbn-hc #gbn-chip{border:2px solid #fff;font-size:15px}
.gbn-hc #gbn-circle{background:#fff}
:is(#gbn-overlay,#gbn-consent,#gbn-summary,#gbn-panel,#gbn-chip) :focus-visible,#gbn-title:focus-visible{outline:3px solid #ffd24a;outline-offset:2px}
`;

function build() {
    if ($('gbn-panel')) return;
    const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
    const root = document.createElement('div');
    root.innerHTML = `
<div id="gbn-chip"><i></i><span>Camera on</span><button id="gbn-chip-stop">Stop</button></div>
<div id="gbn-panel" class="min"><b id="gbn-title" role="button" tabindex="0" aria-expanded="false">Gentle Break Nudge ▸</b>
  <p id="gbn-status" aria-live="polite">Not running.</p>
  <label>Sensitivity <select id="gbn-sens" aria-label="Sensitivity"><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label>
  <label><span>Voice guide</span><input type="checkbox" id="gbn-voice"></label>
  <label><span>Soft chime</span><input type="checkbox" id="gbn-chime"></label>
  <label><span>Night sounds (garden)</span><input type="checkbox" id="gbn-night"></label>
  <label><span>High contrast, larger text</span><input type="checkbox" id="gbn-hc"></label>
  <button class="gbn-btn" id="gbn-preview" style="display:block;margin-bottom:8px">Preview night garden</button>
  <button class="gbn-btn" id="gbn-testnote" style="display:block;margin-bottom:8px">Test notification</button>
  <button class="gbn-btn" id="gbn-testnote" style="display:block;margin-bottom:8px">Test notification</button>
  <button class="gbn-btn" id="gbn-pause" disabled>Pause monitoring</button><br>
  <button id="gbn-link">Withdraw camera consent</button></div>
<div id="gbn-overlay" role="dialog" aria-modal="true" aria-label="Time for a short break"><div class="gbn-row" id="gbn-mode" style="margin-bottom:10px"><button class="gbn-btn" id="gbn-m-circle" aria-pressed="true">Circle</button><button class="gbn-btn" id="gbn-m-garden" aria-pressed="false">Garden</button></div><canvas id="gbn-garden" width="520" height="240" style="display:none;max-width:92%;border-radius:16px;margin-bottom:6px" role="img" aria-label="Night garden with 0 flowers"></canvas><div id="gbn-circle"></div><div id="gbn-cue" aria-hidden="true">Breathe in</div>
  <p id="gbn-msg" aria-live="polite"></p><p id="gbn-live" aria-live="polite"></p><canvas id="gbn-trace" width="420" height="90" style="max-width:90%;margin:0 0 12px" role="img" aria-label="Your breathing rate during this break, compared with your usual rate"></canvas><canvas id="gbn-wave" width="420" height="90" style="max-width:90%;margin:0 0 12px" role="img" aria-label="Your live breathing wave next to the guide circle"></canvas>
  <div class="gbn-row"><button class="gbn-btn gbn-primary" id="gbn-dismiss">I’m taking a break</button>
  <button class="gbn-btn" id="gbn-snooze">Snooze 5 min</button><button class="gbn-btn" id="gbn-pause2">Pause monitoring</button>
  <select id="gbn-sens2" class="gbn-btn" aria-label="Sensitivity"><option value="low">Low sensitivity</option><option value="medium">Medium sensitivity</option><option value="high">High sensitivity</option></select></div></div>
<div id="gbn-consent" role="dialog" aria-modal="true" aria-labelledby="gbn-consent-h"><h2 id="gbn-consent-h">Before the camera turns on</h2>
  <p>Gentle Break Nudge uses your camera to estimate your breathing rate while you work, and suggests a short break when your breathing runs faster than your own usual for a while, or when it has been a long time since your last break.</p>
  <p>Camera frames go to the SmartSpectra SDK to calculate readings. This app does not save video or readings. The SDK also sends usage summaries to Presage by default (device model, frame-rate statistics, error codes), but not your video or your breathing values. Presage can link these summaries to this app’s SDK account. This is a wellbeing helper, not a medical device.</p>
  <p>The camera is on only after you press Start. A “Camera on” badge stays visible while this window is open. If you close the window while the camera is on, the app keeps running in the system tray, and the tray icon tells you when the camera is on. You can press Stop, or choose Quit from the tray menu, at any time.</p>
  <div class="gbn-row"><button class="gbn-btn gbn-primary" id="gbn-agree">I agree, continue</button><button class="gbn-btn" id="gbn-decline">Not now</button></div></div>
<div id="gbn-summary" role="dialog" aria-modal="true" aria-labelledby="gbn-sum-h"><h2 id="gbn-sum-h">Session summary</h2><p id="gbn-sum-body"></p>
  <div class="gbn-row"><button class="gbn-btn gbn-primary" id="gbn-sum-close">Close</button></div></div>`;
    document.body.appendChild(root);
    for (const id of ['gbn-sens', 'gbn-sens2']) { $(id).value = st.sens; $(id).addEventListener('change', (e) => setSens(e.target.value)); }
    for (const [id, key, def] of [['gbn-voice', 'voice', '0'], ['gbn-chime', 'chime', '1'], ['gbn-hc', 'hc', '0'], ['gbn-night', 'night', '0']]) {
        $(id).checked = flag(key, def);
        $(id).addEventListener('change', (e) => { store.set(key, e.target.checked ? '1' : '0'); applyContrast(); });
    }
    applyContrast();
    const toggleTitle = () => { const p = $('gbn-panel'); p.classList.toggle('min'); const m = p.classList.contains('min'); $('gbn-title').textContent = m ? 'Gentle Break Nudge ▸' : 'Gentle Break Nudge ▾'; $('gbn-title').setAttribute('aria-expanded', String(!m)); };
    $('gbn-title').addEventListener('click', toggleTitle);
    $('gbn-title').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleTitle(); } });
    $('gbn-pause').addEventListener('click', togglePause);
    $('gbn-preview').addEventListener('click', previewGarden);
    $('gbn-testnote').addEventListener('click', () => post('NOTIFY:This is a test. Click me to open the app.'));
    $('gbn-testnote').addEventListener('click', () => post('NOTIFY:This is a test. Click me to open the app.'));
    $('gbn-pause2').addEventListener('click', togglePause);
    $('gbn-dismiss').addEventListener('click', dismiss);
    $('gbn-m-circle').addEventListener('click', () => setMode('circle'));
    $('gbn-m-garden').addEventListener('click', () => setMode('garden'));
    $('gbn-snooze').addEventListener('click', snooze);
    $('gbn-sum-close').addEventListener('click', () => show('gbn-summary', false));
    $('gbn-chip-stop').addEventListener('click', () => { if (st.sim) end(); else { const b = $('btn-stop'); if (b) b.click(); end(); } });
    $('gbn-link').addEventListener('click', () => { store.set('consent2', 'no'); setStatus('Consent withdrawn. You’ll be asked again before the camera starts.'); });
    window.addEventListener('keydown', (e) => {
        if (e.ctrlKey && e.shiftKey && e.code === 'KeyS') { startSim(); return; }          // hidden demo shortcuts
        if (e.ctrlKey && e.shiftKey && e.code === 'KeyT' && st.sim) { st.tense = !st.tense; return; }
        const open = ['gbn-consent', 'gbn-summary', 'gbn-overlay'].find((id) => $(id).style.display === 'flex');
        if (!open) return;
        if (e.key === 'Escape') { e.preventDefault(); if (open === 'gbn-overlay') dismiss(); else if (open === 'gbn-summary') show('gbn-summary', false); else $('gbn-decline').click(); }
        if (e.key === 'Tab') {   // keep keyboard focus inside the open dialog
            const f = [...$(open).querySelectorAll('button,select,input')].filter((x) => !x.disabled);
            if (!f.length) return;
            const i = f.indexOf(document.activeElement);
            if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
        }
    });
}

function applyContrast() { document.documentElement.classList.toggle('gbn-hc', flag('hc', '0')); }
function setStatus(t) { const el = $('gbn-status'); if (el) el.textContent = t; }
function setSens(v) { st.sens = v; store.set('sens', v); $('gbn-sens').value = v; $('gbn-sens2').value = v; }
function show(id, on) { $(id).style.display = on ? (id === 'gbn-panel' ? 'block' : 'flex') : 'none'; }

// ---------- Consent ----------
function ensureConsent() {
    build();
    if (store.get('consent2', 'no') === 'yes') return Promise.resolve(true);
    return new Promise((resolve) => {
        show('gbn-consent', true); $('gbn-agree').focus();
        const done = (ok) => { show('gbn-consent', false); if (ok) store.set('consent2', 'yes'); resolve(ok); };
        $('gbn-agree').onclick = () => done(true);
        $('gbn-decline').onclick = () => done(false);
    });
}

// ---------- Session ----------
function begin() {
    build();
    clearInterval(st.tickTimer);
    Object.assign(st, { phase: 'baseline', startedAt: Date.now(), baseline: null, samples: [], recent: [], lastReadingAt: 0, elevatedSince: null, lastBreak: Date.now(), snoozeUntil: 0, stats: newStats() });
    show('gbn-chip', true); $('gbn-pause').disabled = false; $('gbn-pause').textContent = 'Pause monitoring';
    st.tickTimer = setInterval(tick, 1000); tick();
}

function end() {
    clearInterval(st.tickTimer); clearInterval(st.simTimer); st.simTimer = null; clearInterval(st.simTimer2); st.sim = false;
    if (!$('gbn-panel')) return;
    const sb = $('gbn-sim-btn'); if (sb) sb.style.display = 'none';
    const nb = $('gbn-now-btn'); if (nb) nb.style.display = 'none';
    post('CAMERA:off');
    const was = st.phase !== 'idle', s = st.stats;
    st.phase = 'idle'; st.stats = null; hideNudge(); show('gbn-chip', false); $('gbn-pause').disabled = true;
    setStatus('Not running.');
    if (was && s && Date.now() - s.started >= 20000) showSummary(s);
}

function showSummary(s) {
    const mins = Math.max(1, Math.round((Date.now() - s.started) / 60000));
    $('gbn-sum-body').textContent = 'Session length: about ' + mins + ' min. ' + (st.baseline ? 'Your usual breathing: ' + st.baseline.toFixed(0) + '/min. ' : '') +
        'Nudges: ' + s.nudges + ' (' + s.tension + ' from your breathing, ' + s.timer + ' from the timer). Breaks taken: ' + s.breaks + '. Snoozed: ' + s.snoozes +
        '. Flowers grown: ' + (s.blooms || 0) + '. Times you settled during a break: ' + s.settled + (s.settleSecs.length ? ' (about ' + Math.round(mean(s.settleSecs)) + ' seconds on average to settle)' : '') + '. Nothing from this session was saved.';
    show('gbn-summary', true); $('gbn-sum-close').focus();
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
        if (left === 0 && st.samples.length >= CFG.minBaselineSamples) { st.baseline = median(st.samples); st.phase = 'monitoring'; st.lastBreak = now; }
        else { setStatus(left > 0 ? 'Learning your usual breathing… ' + left + 's. Sit comfortably.' : 'Still waiting for a steady reading. Check your lighting and face the camera.'); return; }
    }
    if (st.phase !== 'monitoring') return;
    const fresh = now - st.lastReadingAt < CFG.staleMs && st.recent.length > 0;
    const avg = fresh ? mean(st.recent) : null;
    const elevated = fresh && avg > st.baseline * (1 + SENS[st.sens]) && avg - st.baseline >= CFG.minAbsRise;
    if (elevated) { if (st.elevatedSince === null) st.elevatedSince = now; } else st.elevatedSince = null;
    const minsToTimer = Math.max(0, Math.ceil((CFG.timerMs - (now - st.lastBreak)) / 60000));
    setStatus(fresh ? 'Monitoring. Usual ' + st.baseline.toFixed(0) + '/min, now ' + avg.toFixed(0) + '/min. Next scheduled break in ' + minsToTimer + ' min.' : 'Waiting for a steady reading…');
    if (st.nudgeOpen && fresh) liveFeedback(now, avg);
    if (now < st.snoozeUntil || st.nudgeOpen) return;
    if (st.elevatedSince !== null && now - st.elevatedSince >= CFG.elevatedMs) showNudge('tension');
    else if (now - st.lastBreak >= CFG.timerMs) showNudge('timer');
}

// ---------- Nudge: adaptive pacer with live feedback ----------
function liveFeedback(now, avg) {
    st.trace.push(avg); if (st.trace.length > 120) st.trace.shift(); drawTrace();
    if (!st.settled) {
        if (avg - st.baseline <= 1) {
            st.settledSince = st.settledSince || now;
            if (now - st.settledSince >= CFG.settleMs) { st.settled = true; st.stats.settled++; st.stats.settleSecs.push(Math.round((now - st.nudgeAt) / 1000)); st.liveAt = 0; chime(); say('You have settled back toward your usual breathing. Nice work.'); gardenEnd(now); }
        } else st.settledSince = null;
    }
    if (now - st.liveAt >= 5000 || st.liveAt === 0) {   // update at most every 5 seconds so screen readers are not flooded
        st.liveAt = now;
        $('gbn-live').textContent = 'Your breathing now: ' + avg.toFixed(0) + '/min. Your usual: ' + st.baseline.toFixed(0) + '/min. Guide pace: ' + (60000 / pc.cycle).toFixed(0) + '/min.' + (st.settled ? ' You’ve settled. Nice work.' : '');
    }
}

function setCue(inhale) { $('gbn-cue').textContent = inhale ? 'Breathe in' : 'Breathe out'; if (pc.cues++ < 8) say(inhale ? 'In' : 'Out'); }

function frame(ts) {
    if (!st.nudgeOpen) return;
    const dt = pc.last ? ts - pc.last : 0; pc.last = ts;
    const reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    pc.cycle = reduced ? 10000 : Math.min(10000, pc.c0 + (Date.now() - pc.t0) * 0.07);   // eases toward a slow 10-second breath
    const prevPh = pc.phase; pc.phase = (pc.phase + dt / pc.cycle) % 1; if (pc.phase < prevPh) onCycle();
    const inhale = pc.phase < 0.4;
    const x = inhale ? pc.phase / 0.4 : 1 - (pc.phase - 0.4) / 0.6;
    $('gbn-circle').style.transform = 'scale(' + (0.55 + 0.45 * (0.5 - 0.5 * Math.cos(Math.PI * x))).toFixed(3) + ')';
    if (inhale !== pc.inhale) { pc.inhale = inhale; setCue(inhale); }
    if (st.mode === 'garden' && ts - (pc.gAt || 0) > 50) { pc.gAt = ts; drawGarden(); }
    if (ts - (pc.drawAt || 0) > 80) { pc.drawAt = ts; drawWave(); }
    pc.raf = requestAnimationFrame(frame);
}

function showNudge(reason) {
    if (!st.preview && inBackground()) { askInBackground(reason); return; }
    st.nudgeOpen = true; st.settledSince = null; st.settled = false; st.liveAt = 0; st.nudgeAt = Date.now(); st.trace = []; guideHist.length = 0;
    st.stats.nudges++; st.stats[reason]++;
    const msg = reason === 'tension'
        ? 'Your breathing has been faster than usual for a little while. A short breather might feel good.'
        : 'You’ve been at it for a while. Stand up, stretch, and rest your eyes.';
    $('gbn-msg').textContent = msg; $('gbn-live').textContent = ''; $('gbn-cue').textContent = 'Breathe in'; $('gbn-dismiss').textContent = 'I\u2019m taking a break'; G.flowers.length = 0; clearTimeout(st.endTimer);
    st.returnFocus = document.activeElement;
    show('gbn-overlay', true); setMode(st.mode); $('gbn-dismiss').focus();
    const rate = st.recent.length ? mean(st.recent) : (st.baseline || 15);
    Object.assign(pc, { c0: clamp(60000 / rate, 3000, 6000), t0: Date.now(), last: 0, phase: 0, inhale: true, cues: 0 });   // start near the user's own pace
    cancelAnimationFrame(pc.raf); pc.raf = requestAnimationFrame(frame);
    chime(); say(msg + ' Breathe along with the circle.');
}

function hideNudge() {
    st.nudgeOpen = false; cancelAnimationFrame(pc.raf); clearTimeout(st.endTimer); nightSound(false); clearInterval(st.prevTimer); st.preview = false;
    try { speechSynthesis.cancel(); } catch { /* speech unavailable */ }
    if ($('gbn-overlay')) show('gbn-overlay', false);
    if (st.returnFocus && st.returnFocus.focus) { try { st.returnFocus.focus(); } catch { /* element gone */ } st.returnFocus = null; }
}
function dismiss() { if (st.stats) st.stats.breaks++; hideNudge(); st.elevatedSince = null; st.recent = []; st.lastBreak = Date.now(); }
function snooze() { if (st.stats) st.stats.snoozes++; hideNudge(); st.elevatedSince = null; st.snoozeUntil = Date.now() + CFG.snoozeMs; }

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

st.mode = store.get('mode', 'garden') === 'circle' ? 'circle' : 'garden';
const G = { flowers: [], pulse: 0, pulseAt: 0, flies: [] };
const FLOWER_COLS = ['#ff9ec4', '#ffd27a', '#b9a6ff', '#8fe0c0', '#ff8f8f'];
for (let i = 0; i < 14; i++) G.flies.push({ x: 20 + Math.random() * 480, y: 40 + Math.random() * 130, s: 0.7 + Math.random() * 0.6, o: Math.random() * 6.28, b: 0.6 + Math.random() * 0.4 });
let night = null;
function nightSound(on) {
    try {
        if (!on) { if (night) { const k = night; night = null; k.g.gain.setTargetAtTime(0, actx.currentTime, 0.3); setTimeout(() => { try { k.o.stop(); k.l.stop(); } catch (e) { /* already stopped */ } }, 1500); } return; }
        if (!flag('night', '0') || night) return;
        actx = actx || new (window.AudioContext || window.webkitAudioContext)();
        const o = actx.createOscillator(), l = actx.createOscillator(), lg = actx.createGain(), g = actx.createGain();
        o.type = 'sine'; o.frequency.value = 4300; l.type = 'square'; l.frequency.value = 7; lg.gain.value = 0.02; g.gain.value = 0.0001;
        l.connect(lg); lg.connect(g.gain); o.connect(g); g.connect(actx.destination);
        o.start(); l.start(); g.gain.setTargetAtTime(0.02, actx.currentTime, 0.5); night = { o, l, g };
    } catch (e) { /* audio unavailable */ }
}
function onPulse(v) { if (Number.isFinite(v) && v > 30 && v < 200) { G.pulse = v; G.pulseAt = Date.now(); } }
function setMode(m) {
    st.mode = m; store.set('mode', m);
    $('gbn-circle').style.display = m === 'garden' ? 'none' : 'block';
    $('gbn-garden').style.display = m === 'garden' ? 'block' : 'none';
    $('gbn-m-circle').setAttribute('aria-pressed', String(m === 'circle')); $('gbn-m-garden').setAttribute('aria-pressed', String(m === 'garden'));
    nightSound(m === 'garden' && st.nudgeOpen);
}
function onCycle() {
    if (st.mode !== 'garden' || !st.recent.length || G.flowers.length >= 10) return;
    const guide = 60000 / pc.cycle, avg = mean(st.recent);
    if (avg <= guide + 3) {
        G.flowers.push({ t: Date.now(), slot: G.flowers.length, col: FLOWER_COLS[G.flowers.length % FLOWER_COLS.length] });
        if (st.stats) st.stats.blooms = (st.stats.blooms || 0) + 1;
        $('gbn-garden').setAttribute('aria-label', 'Night garden with ' + G.flowers.length + ' flowers');
    }
}
function gardenEnd(now) {
    if (st.mode !== 'garden') return;
    $('gbn-msg').textContent = 'You settled in about ' + Math.round((now - st.nudgeAt) / 1000) + ' seconds and grew ' + G.flowers.length + ' flowers. Take a moment, then carry on.';
    $('gbn-dismiss').textContent = 'Done';
    clearTimeout(st.endTimer); st.endTimer = setTimeout(() => { if (st.nudgeOpen && st.settled) dismiss(); }, 20000);
}
function drawGarden() {
    const c = $('gbn-garden'); if (!c) return;
    const g = c.getContext('2d'), w = c.width, h = c.height, now = Date.now(), hc = flag('hc', '0');
    const tm = (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) ? 0.25 : 1;
    g.fillStyle = hc ? '#000' : '#0b1230'; g.fillRect(0, 0, w, h);
    g.fillStyle = hc ? '#fff' : '#f4efe0'; g.beginPath(); g.arc(w - 60, 44, 20, 0, 7); g.fill();
    g.fillStyle = hc ? '#222' : '#16213f'; g.fillRect(0, h - 34, w, 34);
    for (const f of G.flowers) {
        const x = 36 + f.slot * ((w - 72) / 9), k = Math.min(1, (now - f.t) / 1800), e = 1 - Math.pow(1 - k, 3), top = h - 34 - 90 * e;
        g.strokeStyle = hc ? '#fff' : '#4f8f6a'; g.lineWidth = 3; g.beginPath(); g.moveTo(x, h - 34); g.lineTo(x, top); g.stroke();
        g.fillStyle = hc ? '#fff' : f.col;
        for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; g.beginPath(); g.arc(x + Math.cos(a) * 11 * e, top + Math.sin(a) * 11 * e, 7 * e, 0, 7); g.fill(); }
        g.fillStyle = hc ? '#000' : '#ffe9a8'; g.beginPath(); g.arc(x, top, 5 * e, 0, 7); g.fill();
    }
    const bpm = G.pulse && now - G.pulseAt < 8000 ? G.pulse : 0;
    const beat = bpm ? 0.5 + 0.5 * Math.sin(2 * Math.PI * (now / 60000) * bpm) : 0.5 + 0.5 * Math.sin(2 * Math.PI * pc.phase);
    for (const p of G.flies) {
        const x = p.x + Math.sin(now * tm / 1500 * p.s + p.o) * 30, y = p.y + Math.cos(now * tm / 1900 * p.s + p.o) * 18, a = 0.25 + 0.75 * beat * p.b;
        g.fillStyle = 'rgba(255,240,140,' + a.toFixed(2) + ')'; g.beginPath(); g.arc(x, y, 2.5 + 2 * beat, 0, 7); g.fill();
    }
    g.fillStyle = hc ? '#fff' : '#cdd3f5'; g.font = '13px "Segoe UI", sans-serif';
    g.fillText('Flowers: ' + G.flowers.length + (bpm ? '  |  fireflies pulse with your heartbeat' : ''), 10, 18);
}

// ---------- Background mode: ask by notification when the window is not in front ----------
const post = (msg) => { try { console.log('GBN_' + msg); } catch (e) { /* console unavailable */ } };
const inBackground = () => document.hidden || !document.hasFocus();
st.pending = null;
function askInBackground(reason) {
    st.pending = { reason, at: Date.now() };
    st.snoozeUntil = Date.now() + CFG.snoozeMs;
    post('NOTIFY:' + (reason === 'tension'
        ? 'Your breathing has run above your usual for a while. Click to take a short calming moment in the night garden.'
        : 'You have been working a while. Click to take a short break.'));
}
window.addEventListener('focus', () => {
    if (!st.pending) return;
    const p = st.pending; st.pending = null;
    if (Date.now() - p.at < 5 * 60 * 1000 && !st.nudgeOpen && st.phase !== 'idle') showNudge(p.reason);
});
function previewGarden() {
    if (st.nudgeOpen) return;
    st.preview = true; st.stats = st.stats || newStats(); st.baseline = st.baseline || 15; st.nudgeAt = Date.now();
    st.recent = [14]; st.lastReadingAt = Date.now();
    clearInterval(st.prevTimer);
    st.prevTimer = setInterval(() => { st.recent = [13 + Math.random() * 2]; st.lastReadingAt = Date.now(); }, 1000);
    showNudge('tension'); setMode('garden');
}

// ---------- Hidden simulation (Ctrl+Shift+S start/stop, Ctrl+Shift+T toggle tension) ----------
async function startSim() {
    build();
    if (st.sim) { end(); return; }
    if (!(await ensureConsent())) return;
    st.sim = true; st.tense = false; begin();
    $('gbn-chip').querySelector('span').textContent = 'Simulation (no camera)';
    { let b = $('gbn-sim-btn'); if (!b) { b = document.createElement('button'); b.id = 'gbn-sim-btn'; b.style.cssText = 'border:0;border-radius:999px;padding:4px 12px;background:#ffd9c2;color:#1b2440;font:inherit;cursor:pointer'; $('gbn-chip').insertBefore(b, $('gbn-chip-stop')); b.addEventListener('click', () => { st.tense = !st.tense; }); } b.textContent = 'Make breathing tense'; b.style.display = 'inline-block'; }
    { let n = $('gbn-now-btn'); if (!n) { n = document.createElement('button'); n.id = 'gbn-now-btn'; n.textContent = 'Show nudge now'; n.style.cssText = 'border:0;border-radius:999px;padding:4px 12px;background:#c9a7ff;color:#1b2440;font:inherit;cursor:pointer'; $('gbn-chip').insertBefore(n, $('gbn-chip-stop')); n.addEventListener('click', () => { if (st.phase === 'monitoring' && !st.nudgeOpen) showNudge('tension'); else setStatus('Wait until the status says Monitoring, then try again.'); }); } n.style.display = 'inline-block'; }
    st.simTimer2 = setInterval(() => { const t = Date.now(), rt = st.tense ? 23 : 15; onTrace([{ timestamp: t * 1000, value: Math.sin(2 * Math.PI * (t / 60000) * rt) }]); }, 100);
    // In simulation, tension fades once the breathing circle has been running a while, so the live feedback can be demonstrated.
    st.simTimer = setInterval(() => {
        if (st.tense && st.nudgeOpen && Date.now() - pc.t0 > 20000) st.tense = false;
        const sb = $('gbn-sim-btn'); if (sb) sb.textContent = st.tense ? 'Make breathing calm' : 'Make breathing tense';
        onBreathing((st.tense ? 23 : 15) + (Math.random() * 2 - 1)); onPulse(66 + Math.random() * 4);
    }, 1000);
}

const wave = [], guideHist = [];
const tsNum = (x) => (x == null ? 0 : typeof x === 'number' ? x : typeof x === 'bigint' ? Number(x) : typeof x.toNumber === 'function' ? x.toNumber() : Number(x));
function onTrace(arr) {
    if (st.phase === 'idle' || !arr || !arr.length) return;
    const now = Date.now(), last = tsNum(arr[arr.length - 1].timestamp);
    for (const m of arr) wave.push({ t: now - (last - tsNum(m.timestamp)) / 1000, v: m.value });
    const cut = now - 14000; while (wave.length && wave[0].t < cut) wave.shift();
}
function drawWave() {
    const c = $('gbn-wave'); if (!c) return;
    const g = c.getContext('2d'), w = c.width, h = c.height, pad = 10, now = Date.now(), span = 12000, hc = flag('hc', '0');
    g.clearRect(0, 0, w, h);
    const x = (t) => pad + ((t - (now - span)) / span) * (w - 2 * pad);
    const sc = parseFloat(($('gbn-circle').style.transform || '').replace(/[^0-9.]/g, '')) || 0.55;
    guideHist.push({ t: now, v: (sc - 0.55) / 0.45 });
    while (guideHist.length && guideHist[0].t < now - span) guideHist.shift();
    const line = (pts, col, wd, norm) => { if (pts.length < 2) return; g.strokeStyle = col; g.lineWidth = wd; g.beginPath(); pts.forEach((p, i) => { const X = x(p.t), Y = h - pad - norm(p.v) * (h - 2 * pad); if (i) g.lineTo(X, Y); else g.moveTo(X, Y); }); g.stroke(); };
    line(guideHist, hc ? '#fff' : '#9fb0ff', 2, (v) => v);
    const vis = wave.filter((p) => p.t > now - span);
    if (vis.length > 1) { let lo = Infinity, hi = -Infinity; for (const p of vis) { lo = Math.min(lo, p.v); hi = Math.max(hi, p.v); } if (hi > lo) line(vis, hc ? '#fff' : '#ffd9c2', 2.5, (v) => (v - lo) / (hi - lo)); }
    g.font = '12px "Segoe UI", sans-serif'; g.fillStyle = hc ? '#fff' : '#9fb0ff'; g.fillText('guide', 6, 14); g.fillStyle = hc ? '#fff' : '#ffd9c2'; g.fillText('your breathing', 52, 14);
}

function drawTrace() {
    const c = $('gbn-trace'); if (!c || !st.trace || !st.trace.length || st.baseline == null) return;
    const g = c.getContext('2d'), w = c.width, h = c.height, pad = 10, hc = flag('hc', '0');
    const line = hc ? '#fff' : '#ffd9c2', ref = hc ? '#fff' : '#9fb0ff';
    const all = st.trace.concat([st.baseline]), lo = Math.min(...all) - 1, hi = Math.max(...all) + 1;
    const y = (v) => h - pad - ((v - lo) / (hi - lo)) * (h - 2 * pad);
    g.clearRect(0, 0, w, h);
    g.strokeStyle = ref; g.lineWidth = 1.5; g.setLineDash([5, 5]); g.beginPath(); g.moveTo(0, y(st.baseline)); g.lineTo(w, y(st.baseline)); g.stroke(); g.setLineDash([]);
    g.fillStyle = ref; g.font = '12px "Segoe UI", sans-serif'; g.fillText('your usual', 6, y(st.baseline) - 5);
    g.strokeStyle = line; g.lineWidth = 2.5; g.beginPath();
    const n = Math.max(st.trace.length - 1, 20);
    st.trace.forEach((v, i) => { const x = pad + (i / n) * (w - 2 * pad); if (i) g.lineTo(x, y(v)); else g.moveTo(x, y(v)); });
    g.stroke();
}

module.exports = { onTrace, ensureConsent, onStart() { if (!st.sim) { build(); $('gbn-chip').querySelector('span').textContent = 'Camera on'; begin(); post('CAMERA:on'); } }, onBreathing, onPulse, onStop: end };

// build on load, so the shortcuts and the settings pill exist before Start is pressed
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
