/* ShimmerOS · Home
   Talks to an ESP32 running in Wokwi over MQTT (broker.hivemq.com).
     app   -> ESP32 : shimmeros/xayna7i/cmd/<device>
     ESP32 -> app   : shimmeros/xayna7i/state/<device>, .../sensor/<name>
   If the broker can't be reached, the app runs in demo mode and acts
   out what the board would do, so the UI is always explainable. */
{
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const BASE = 'shimmeros/xayna7i';
const BROKER = 'wss://broker.hivemq.com:8884/mqtt';

/* menu bar clock */
const tick = () => {
    const el = $('#menuTime');
    if (el) el.textContent = new Date().toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
};
tick(); setInterval(tick, 15000);

/* icons */
const I = {
    bulb: '<svg viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M8 15h6M9 18h4M11 3a5 5 0 0 0-3 9v3h6v-3a5 5 0 0 0-3-9z"/></svg>',
    spark: '<svg viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M11 3v4M11 15v4M3 11h4M15 11h4M5.5 5.5l2.5 2.5M14 14l2.5 2.5M16.5 5.5 14 8M8 14l-2.5 2.5"/></svg>',
    fan: '<svg viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><circle cx="11" cy="11" r="1.6"/><path d="M11 9.4C10 5 13 3 15 4.5S13 9 11 9.4zM12.6 11c4.4-1 6.4 2 4.9 4S13 13 12.6 11zM11 12.6c1 4.4-2 6.4-4 4.9S9 13 11 12.6zM9.4 11C5 12 3 9 4.5 7S9 9 9.4 11z"/></svg>',
    curt: '<svg viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 4h16M5 4c0 6 1 10 3 14M17 4c0 6-1 10-3 14M11 4v14"/></svg>',
    lock: '<svg viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="5" y="10" width="12" height="9" rx="2"/><path d="M8 10V7a3 3 0 0 1 6 0v3"/></svg>',
    bowl: '<svg viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 11h16a8 6 0 0 1-16 0zM8 8l1-3M12 7l.5-3M15 8l-.5-3"/></svg>',
    paw: '<svg viewBox="0 0 22 22" fill="currentColor"><ellipse cx="6" cy="9" rx="2" ry="2.6"/><ellipse cx="10" cy="6" rx="2" ry="2.6"/><ellipse cx="14.5" cy="6.5" rx="2" ry="2.6"/><ellipse cx="17.5" cy="10.5" rx="1.8" ry="2.4"/><path d="M7 16c0-3 3-5 5-5s4.5 2 4.5 4.5S14 19 12 18s-5 1-5-2z"/></svg>'
};

/* state mirrors what the ESP32 reports */
const S = { living: 'off', bedroom: 'off', fairy: 'off', fan: 'off', curtains: 'closed', door: 'locked', feeder: 'idle', temp: '27.5', hum: '68', motion: '0' };
const DEV = [
    { id: 'living', name: 'Living room lamp', room: 'Living room', ico: I.bulb },
    { id: 'fairy', name: 'Fairy lights', room: 'Living room', ico: I.spark },
    { id: 'fan', name: 'Ceiling fan', room: 'Living room', ico: I.fan },
    { id: 'curtains', name: 'Curtains', room: 'Living room', ico: I.curt },
    { id: 'bedroom', name: 'Bedroom lamp', room: 'Bedroom', ico: I.bulb },
    { id: 'door', name: 'Front door', room: 'Entrance', ico: I.lock },
    { id: 'feeder', name: 'Cat feeder', room: 'Cat corner', ico: I.bowl }
];
const SCENES = [
    { n: 'Rainy evening', d: 'fairy lights + lamp, curtains closed', c: { fairy: 'on', living: 'on', curtains: 'close', fan: 'off' } },
    { n: 'Cat nap', d: 'everything dim and quiet', c: { living: 'off', bedroom: 'off', fairy: 'on', fan: 'off', curtains: 'close' } },
    { n: 'Morning', d: 'curtains open, lamps off', c: { curtains: 'open', living: 'off', bedroom: 'off', fairy: 'off' } },
    { n: 'Leaving home', d: 'all off, door locked', c: { living: 'off', bedroom: 'off', fairy: 'off', fan: 'off', door: 'lock' } }
];

let client = null, live = false, demoTimer = null, lines = [];
const log = m => {
    lines.unshift(new Date().toLocaleTimeString([], { hour12: false }) + '  ' + m);
    lines = lines.slice(0, 40);
    $('#log').textContent = lines.join('\n');
};
const isOn = id => ['on', 'open', 'unlocked', 'dispensing'].includes(S[id]);
const label = id => ({ on: 'On', off: 'Off', open: 'Open', closed: 'Closed', locked: 'Locked', unlocked: 'Unlocked', idle: 'Tap to feed', dispensing: 'Dispensing…', fed: 'Fed just now' })[S[id]] || S[id];

function set(k, v) { S[k] = v; render(); }

function send(dev, val) {
    log('→ cmd/' + dev + '  "' + val + '"');
    if (live) { client.publish(BASE + '/cmd/' + dev, val); return; }
    setTimeout(() => {                       // demo: behave like the board
        if (['living', 'bedroom', 'fairy', 'fan'].includes(dev)) set(dev, val === 'on' ? 'on' : 'off');
        else if (dev === 'curtains') set(dev, val === 'open' ? 'open' : 'closed');
        else if (dev === 'door') set(dev, val === 'lock' ? 'locked' : 'unlocked');
        else if (dev === 'feeder') { set('feeder', 'dispensing'); setTimeout(() => set('feeder', 'fed'), 900); }
        log('← state/' + dev + '  (demo)');
    }, 250);
}

function toggle(id) {
    const v = S[id];
    if (id === 'curtains') send(id, v === 'open' ? 'close' : 'open');
    else if (id === 'door') send(id, v === 'locked' ? 'unlock' : 'lock');
    else if (id === 'feeder') send(id, '1');
    else send(id, v === 'on' ? 'off' : 'on');
}

function connect() {
    if (!window.mqtt) { demo('MQTT library did not load'); return; }
    try {
        client = mqtt.connect(BROKER, { clientId: 'shimmeros-web-' + Math.random().toString(16).slice(2, 8), connectTimeout: 6000, reconnectPeriod: 5000 });
        client.on('connect', () => {
            live = true;
            log('connected to broker.hivemq.com');
            client.subscribe(BASE + '/state/#');
            client.subscribe(BASE + '/sensor/#');
            client.publish(BASE + '/cmd/sync', '1');
            render();
        });
        client.on('message', (t, m) => {
            log('← ' + t.replace(BASE + '/', '') + '  "' + m + '"');
            set(t.split('/').pop(), m.toString());
        });
        client.on('close', () => { if (live) { live = false; render(); } });
        client.on('error', () => {});
    } catch (e) { demo('connection blocked'); }
    setTimeout(() => { if (!live) demo('broker not reachable from this page'); }, 7000);
}

function demo(why) {
    if (demoTimer) return;
    log('demo mode: ' + why);
    demoTimer = setInterval(() => {
        if (live) return;
        S.temp = (parseFloat(S.temp) + (Math.random() - 0.5) * 0.3).toFixed(1);
        S.hum = String(Math.round(parseFloat(S.hum) + (Math.random() - 0.5) * 2));
        if (Math.random() < 0.08) { S.motion = '1'; setTimeout(() => set('motion', '0'), 3000); }
        render();
    }, 3000);
    render();
}

function render() {
    const c = $('#conn');
    c.classList.toggle('live', live);
    c.querySelector('b').textContent = live ? 'Live · ESP32' : (demoTimer ? 'Demo mode' : 'Connecting…');
    $('#temp').textContent = S.temp + '°';
    $('#hum').textContent = 'humidity ' + S.hum + '%';
    $('#note').textContent = live
        ? 'Connected to the ESP32 in Wokwi through broker.hivemq.com.'
        : 'Demo mode acts out what the ESP32 would do. Start the Wokwi sketch and this page drives the simulated board.';

    const rooms = [...new Set(DEV.map(d => d.room))];
    $('#rooms').innerHTML =
        `<h2 class="sec">Sensors</h2><div class="tiles">
            <div class="tile static"><span class="ti">${I.spark}</span><span><b>${esc(S.temp)} °C · ${esc(S.hum)}%</b><small>DHT22 · living room</small></span></div>
            <div class="tile static ${S.motion === '1' ? 'on' : ''}"><span class="ti">${I.paw}</span><span><b>${S.motion === '1' ? 'Cat at the door' : 'All quiet'}</b><small>PIR motion sensor</small></span></div>
        </div>` +
        rooms.map(r => `<h2 class="sec">${r}</h2><div class="tiles">${DEV.filter(d => d.room === r).map(d => `
            <button class="tile ${isOn(d.id) ? 'on' : ''}" data-dev="${d.id}" aria-pressed="${isOn(d.id)}">
                <span class="ti">${d.ico}</span><span><b>${d.name}</b><small>${esc(label(d.id))}</small></span>
            </button>`).join('')}</div>`).join('');
}

$('#scenes').innerHTML = SCENES.map((s, i) => `<button class="scene" data-scene="${i}"><b>${s.n}</b><small>${s.d}</small></button>`).join('');

/* ESP32 tab: show the Wokwi files with copy buttons */
const FILES = ['sketch.ino', 'diagram.json', 'libraries.txt'];
let filesLoaded = false;
async function loadFiles() {
    if (filesLoaded) return;
    filesLoaded = true;
    const box = $('#files');
    for (const f of FILES) {
        let text;
        try { const r = await fetch('../../iot/wokwi/' + f); text = r.ok ? await r.text() : null; } catch (e) { text = null; }
        const card = document.createElement('div');
        card.className = 'card glass';
        card.innerHTML = `<div class="file-head"><h3>${f}</h3>${text ? `<button class="copy">Copy</button>` : ''}</div><pre></pre>`;
        card.querySelector('pre').textContent = text || 'Open this file from the repo: iot/wokwi/' + f;
        const b = card.querySelector('.copy');
        if (b) b.addEventListener('click', () => navigator.clipboard.writeText(text).then(() => b.textContent = 'Copied', () => b.textContent = 'Select & copy'));
        box.appendChild(card);
    }
}

document.addEventListener('click', e => {
    const d = e.target.closest('[data-dev]'); if (d) return toggle(d.dataset.dev);
    const s = e.target.closest('[data-scene]');
    if (s) { const sc = SCENES[s.dataset.scene]; log('scene: ' + sc.n); Object.entries(sc.c).forEach(([k, v]) => send(k, v)); return; }
    const t = e.target.closest('[data-tab]');
    if (t) {
        document.querySelectorAll('.tab').forEach(x => { x.classList.toggle('on', x === t); x.setAttribute('aria-selected', x === t); });
        $('#house').hidden = t.dataset.tab !== 'house';
        $('#esp').hidden = t.dataset.tab !== 'esp';
        if (t.dataset.tab === 'esp') loadFiles();
    }
});

render();
connect();
}
