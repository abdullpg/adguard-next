import { api, url } from './sluice-api.js';

const $ = selector => document.querySelector(selector);
const ub = (what, more) => vAPI.messaging.send('popupPanel', { what, ...more });
const bg = message => new Promise(done => chrome.runtime.sendMessage(message, done));
const say = text => { $('#message').textContent = text; $('#message').hidden = text === ''; };
const fail = error => say(error.message === '401' ? 'Log in to Sluice to use these controls (Advanced options, Open Sluice).' : 'Could not reach Sluice.');

// Tindakan yang berdampak luas perlu klik kedua.
const armed = new WeakSet();
const confirmed = button => {
    if ( armed.has(button) ) { armed.delete(button); return true; }
    const text = button.textContent;
    armed.add(button);
    button.classList.add('confirm');
    button.textContent = 'Click again to confirm';
    setTimeout(() => { armed.delete(button); button.classList.remove('confirm'); button.textContent = text; }, 4000);
    return false;
};

const tabId = Number(new URLSearchParams(location.search).get('tabId')) || undefined;
let page = await ub('getPopupData', { tabId });
const web = /^https?:/.test(page.pageURL || '');
const reload = () => ub('reloadTab', { tabId: page.tabId });

// --- situs ini ---
const showSite = async () => {
    $('#host').textContent = web ? page.pageHostname : 'This page cannot be filtered';
    $('#site').checked = web && !page.isTrustedSite;
    $('#site').disabled = $('#pause').disabled = $('#broken').disabled = $('#bypass').disabled = !web;
    const blocked = page.pageCounts?.blocked.any || 0, allowed = page.pageCounts?.allowed?.any || 0;
    $('#count').textContent = blocked.toLocaleString();
    $('#passed').textContent = allowed.toLocaleString();
    $('#share').style.width = `${blocked + allowed ? 100 * blocked / (blocked + allowed) : 0}%`;
    $('#siteText').textContent = !web ? '' : page.isTrustedSite ? 'Blocking is off for this site' : 'Blocking is on for this site';
    const { sluicePauses = {} } = await new Promise(done => chrome.storage.local.get('sluicePauses', done));
    const until = sluicePauses[page.pageURL];
    if ( until && page.isTrustedSite ) {
        $('#siteText').textContent = `Allowed for ${Math.max(1, Math.ceil((until - Date.now()) / 60000))} more min`;
    }
};
$('#site').addEventListener('change', async () => {
    await ub('toggleTrustedStatus', { url: page.pageURL, scope: '', state: !$('#site').checked, tabId: page.tabId });
    await reload();
    page = { ...page, isTrustedSite: !$('#site').checked };
    showSite();
});
$('#pause').addEventListener('click', async () => {
    await bg({ sluice: 'pause', url: page.pageURL, minutes: 10 });
    await reload();
    page = { ...page, isTrustedSite: true };
    showSite();
});

// --- rapor, alarm ketikan, dan peta ---
const SVG = 'http://www.w3.org/2000/svg';
const svg = (name, attrs, text) => {
    const node = document.createElementNS(SVG, name);
    for ( const [ k, v ] of Object.entries(attrs) ) { node.setAttribute(k, v); }
    if ( text ) { node.textContent = text; }
    return node;
};
const drawMap = parties => {
    const nodes = [];
    parties.forEach((p, i) => {
        const angle = (i / parties.length) * 2 * Math.PI - Math.PI / 2;
        const x = 160 + Math.cos(angle) * 105, y = 104 + Math.sin(angle) * 76;
        const blocked = p.blocked > 0;
        const line = svg('line', { x1: 160, y1: 104, x2: x, y2: y, class: blocked ? 'no' : '' });
        const dot = svg('circle', { cx: x, cy: y, r: Math.min(9, 3 + Math.sqrt(p.blocked + p.allowed)), class: blocked ? 'no' : 'ok' });
        dot.append(svg('title', {}, `${p.domain}: ${p.blocked} blocked, ${p.allowed} allowed`));
        nodes.push(line, dot);
        // Label hanya untuk yang terbesar supaya tidak bertumpuk.
        if ( i < 10 || parties.length <= 14 ) {
            nodes.push(svg('text', { x, y: y < 104 ? y - 11 : y + 16, 'text-anchor': 'middle' }, p.domain.slice(0, 24)));
        }
    });
    nodes.push(svg('circle', { cx: 160, cy: 104, r: 10, class: 'hub' }));
    $('#map').replaceChildren(...nodes);
    const blocked = parties.filter(p => p.blocked > 0).length;
    $('#mapText').textContent = parties.length ? `${parties.length} other ${parties.length === 1 ? 'domain' : 'domains'}, ${blocked} blocked` : 'No other domain';
};
// Terbaca sebagai teks kecil di tema terang maupun gelap.
const GRADE_COLORS = { A: '#16a34a', B: '#65a30d', C: '#ca8a04', D: '#ea580c', E: '#ef4444', F: '#ef4444' };
let show = {};
const showSiteReport = async () => {
    const r = web && await bg({ sluice: 'site', tabId: page.tabId });
    $('#grade').hidden = !r || show.sluiceGrade === false;
    $('#gradeText').hidden = $('#grade').hidden;
    $('#mapBox').hidden = !r || show.sluiceMap === false || r.parties.length === 0;
    $('#alarm').hidden = !r || show.sluiceAlarm === false || r.reads.length === 0;
    if ( !r ) { return; }
    $('#grade').textContent = `Grade ${r.grade}`;
    $('#grade').style.color = GRADE_COLORS[r.grade];
    const trackers = r.parties.filter(p => p.blocked > 0).length;
    $('#gradeText').textContent = `${trackers} trackers blocked${r.fp.length ? `, fingerprinting tried (${r.fp.join(', ')})` : ''}`;
    $('#alarm').textContent = `Another site's script read what you typed before you sent it: ${r.reads.map(x => `${x.script} (${x.field})`).join(', ')}.`;
    if ( !$('#mapBox').hidden ) { drawMap(r.parties); }
};
chrome.storage.local.get([ 'sluiceGrade', 'sluiceMap', 'sluiceAlarm' ], r => {
    show = r;
    showSiteReport();
    setInterval(showSiteReport, 2000);
});

// --- banner cookie ---
chrome.storage.local.get([ 'sluiceCookies', 'sluiceCookiesRejected' ], r => {
    $('#cookies').checked = r.sluiceCookies !== false;
    $('#cookieText').textContent = `${r.sluiceCookiesRejected || 0} rejected so far`;
});
$('#cookies').addEventListener('change', () => chrome.storage.local.set({ sluiceCookies: $('#cookies').checked }, reload));

// --- sidik jari ---
chrome.storage.local.get('sluiceTraffic', r => { $('#traffic').checked = r.sluiceTraffic !== false; });
$('#traffic').addEventListener('change', () => chrome.storage.local.set({ sluiceTraffic: $('#traffic').checked }));
chrome.storage.local.get('sluiceFingerprint', r => { $('#fingerprint').checked = r.sluiceFingerprint !== false; });
$('#fingerprint').addEventListener('change', () => chrome.storage.local.set({ sluiceFingerprint: $('#fingerprint').checked }, reload));

// --- situs rusak? ---
const row = (host, where, allow, title) => {
    const li = document.createElement('li');
    const text = document.createElement('span');
    text.textContent = `${host} · ${where}`;
    text.title = title || '';
    const button = document.createElement('button');
    button.textContent = 'Allow';
    button.addEventListener('click', async () => {
        try {
            if ( await allow(button) === false ) { return; }
            button.textContent = 'Allowed';
            button.disabled = true;
            await reload();
        } catch ( error ) { fail(error); }
    });
    li.append(text, button);
    return li;
};
const allowDns = host => async button => {
    if ( !confirmed(button) ) { return false; }
    const { user_rules: rules = [] } = await api('filtering/status');
    await api('filtering/set_rules', 'POST', { rules: [ ...rules, `@@||${host}^$important` ] });
};
$('#broken').addEventListener('click', async () => {
    const box = $('#brokenList');
    const detail = $('#detail');
    detail.hidden = !detail.hidden;
    $('#broken').setAttribute('aria-expanded', String(!detail.hidden));
    if ( detail.hidden ) { return; }
    showSiteReport();
    const list = document.createElement('ul');
    const hosts = Object.entries(page.hostnameDict || {});
    const log = await bg({ sluice: 'log', tabId: page.tabId }) || [];
    for ( const [ host, info ] of hosts ) {
        if ( !info.counts.blocked.any ) { continue; }
        const why = log.find(e => e.host === host);
        const detail = why ? `${why.type}: ${why.rule || why.list}` : 'iBlock';
        list.append(row(host, detail, () => bg({ sluice: 'allow', host, domain: page.pageDomain, url: page.pageURL }), why?.list));
    }
    try {
        const { data = [] } = await api('querylog?response_status=blocked&limit=200');
        const onPage = new Set(hosts.map(([ host ]) => host));
        for ( const host of new Set(data.map(e => e.question.name)) ) {
            if ( onPage.has(host) ) { list.append(row(host, 'DNS, all devices', allowDns(host))); }
        }
    } catch ( error ) { fail(error); }
    box.replaceChildren(list.children.length ? list : document.createTextNode('Nothing on this page was blocked. Reload the page, then look again.'));
});

// --- Sluice ---
let warp, split = [], flake, flakeTimer;
const pill = (text, tone) => { $('#state').textContent = text; $('#state').className = `pill ${tone}`; };
// Satu permintaan yang gagal tidak boleh mengosongkan seluruh popup; hanya bagian
// yang bersangkutan yang dinonaktifkan. 401 berarti belum login.
const get = path => api(path).catch(error => {
    if ( error.message === '401' ) { throw error; }
    return null;
});
const load = async () => {
    const [ status, w, system, hosts, snow, stats, iblock ] = await Promise.all(
        [ 'status', 'warp/status', 'privacy/system', 'warp/split/hosts', 'snowflake/status', 'stats', 'iblock/stats' ].map(get));
    if ( status === null ) { throw new Error('offline'); }
    warp = w; split = hosts?.hosts || []; flake = snow;
    const installed = !!w?.installed;
    $('#warp').checked = !!w?.connected;
    $('#warp').disabled = $('#rotate').disabled = !installed;
    $('#warpText').textContent = !installed ? 'Not available' : w.connected ? `Sites see ${w.exit_ip || 'a Cloudflare address'}` : 'Off. Sites see your own address';
    const bypassed = split.includes(page.pageHostname);
    $('#bypass').textContent = bypassed ? 'Use WARP on this site again' : 'This site without WARP';
    $('#bypass').disabled = !web || !installed || hosts === null;
    $('#dns').checked = status.protection_enabled;
    $('#flake').checked = !!snow?.enabled;
    $('#flake').disabled = snow === null;
    $('#flakeText').textContent = snow === null ? 'Not available' : !snow.enabled ? 'Off' : !snow.ready ? 'Starting, about 1 minute' : `${snow.served} people helped`;
    clearTimeout(flakeTimer);
    if ( snow?.enabled && !snow.ready ) { flakeTimer = setTimeout(() => load().catch(() => {}), 5000); }
    if ( stats ) { $('#dnsStats').textContent = `${stats.num_blocked_filtering.toLocaleString()} / ${stats.num_dns_queries.toLocaleString()}`; }
    if ( iblock ) { $('#ibStats').textContent = iblock.reduce((a, c) => a + c.blocked, 0).toLocaleString(); }
    const bad = (installed && !w.connected) || system?.local === false || !status.protection_enabled;
    pill(bad ? 'Check' : 'Protected', bad ? 'warn' : 'ok');
};
let busy = false;
const run = async action => {
    if ( busy ) { return; }
    busy = true;
    $('#sluice').inert = true;
    say('');
    try { await action(); } catch ( error ) { fail(error); }
    try { await load(); } catch ( error ) { fail(error); }
    $('#sluice').inert = false;
    busy = false;
};
// Mematikan sesuatu perlu klik kedua pada sakelar yang sama.
const guarded = (input, warning, action) => input.addEventListener('change', () => {
    if ( !input.checked && !armed.has(input) ) {
        armed.add(input);
        input.checked = true;
        say(`${warning} Switch it off again to confirm.`);
        setTimeout(() => armed.delete(input), 4000);
        return;
    }
    armed.delete(input);
    run(() => action(input.checked));
});
guarded($('#warp'), 'Turning WARP off shows your own address to every site.', on => api(`warp/${on ? 'connect' : 'disconnect'}`, 'POST'));
guarded($('#dns'), 'This pauses blocking for every device for 30 minutes.', on => api('protection', 'POST', { enabled: on, duration: on ? 0 : 30 * 60 * 1000 }));
$('#flake').addEventListener('change', () => run(() => api('snowflake/config', 'PUT', { enabled: $('#flake').checked, capacity: flake.capacity })));
$('#rotate').addEventListener('click', () => run(async () => { say('Changing server…'); await api('warp/rotate', 'POST', { endpoint: '' }); say(''); }));
$('#bypass').addEventListener('click', () => {
    const host = page.pageHostname;
    const bypassed = split.includes(host);
    if ( !bypassed && !confirmed($('#bypass')) ) { say(`${host} will see your own address.`); return; }
    run(async () => {
        await api(`warp/split/hosts/${bypassed ? 'remove' : 'add'}`, 'POST', { host });
        await reload();
    });
});

// --- lainnya ---
chrome.storage.local.get('sluiceAdvanced', r => { $('#advanced').open = !!r.sluiceAdvanced; });
$('#advanced').addEventListener('toggle', () => chrome.storage.local.set({ sluiceAdvanced: $('#advanced').open }));
const open = target => ub('gotoURL', { details: { url: target, select: true, index: -1 } }).then(() => window.close());
$('#zap').addEventListener('click', () => ub('launchElementPicker', { tabId: page.tabId, zap: true }).then(() => window.close()));
$('#pick').addEventListener('click', () => ub('launchElementPicker', { tabId: page.tabId }).then(() => window.close()));
$('#logger').addEventListener('click', () => open(`logger-ui.html#_+${page.tabId}`));
$('#lists').addEventListener('click', () => open('dashboard.html#3p-filters.html'));
$('#rules').addEventListener('click', () => open('dashboard.html#1p-filters.html'));
$('#ubsettings').addEventListener('click', () => open('dashboard.html#settings.html'));
// Popup asli uBlock: panel dinamis dan lapor masalah filter ada di sana.
$('#classic').addEventListener('click', () => open(`popup-fenix.html?tabId=${page.tabId}&intab=1`));
for ( const input of document.querySelectorAll('[data-switch]') ) {
    const invert = 'invert' in input.dataset;
    input.checked = !!page[input.dataset.field] !== invert;
    input.disabled = !web;
    input.addEventListener('change', async () => {
        await ub('toggleHostnameSwitch', { name: input.dataset.switch, hostname: page.pageHostname, state: input.checked !== invert, persist: true, tabId: page.tabId });
        await reload();
    });
}
$('#settings').addEventListener('click', () => open('dashboard.html#sluice.html'));
$('#panel').addEventListener('click', () => open(url));
$('#speed').addEventListener('click', () => open(`sluice-speed.html?tabId=${page.tabId}`));

showSite();
$('#ibStats').textContent = (page.globalBlockedRequestCount || 0).toLocaleString();
load().catch(error => { pill('Sluice offline', 'warn'); $('#sluice').hidden = true; fail(error); });
