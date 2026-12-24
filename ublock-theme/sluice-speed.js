// Waktu muat halaman dari Resource Timing API, dibaca hanya saat halaman ini
// dibuka. Alamat lengkap tetap di memori halaman ini dan tidak dikirim.
const $ = s => document.querySelector(s);
const tabId = Number(new URLSearchParams(location.search).get('tabId'));

// Dijalankan di dalam tab yang diukur.
const collect = () => [ ...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource') ].map(e => ({
    blocking: e.renderBlockingStatus === 'blocking',
    paint: e.entryType === 'navigation' ? performance.getEntriesByName('first-contentful-paint')[0]?.startTime : undefined,
    url: e.name, type: e.entryType === 'navigation' ? 'document' : e.initiatorType,
    start: e.startTime, duration: e.duration, size: e.transferSize,
    dns: e.domainLookupEnd - e.domainLookupStart, connect: e.connectEnd - e.connectStart,
    wait: e.requestStart ? e.responseStart - e.requestStart : 0,
    download: e.requestStart ? e.responseEnd - e.responseStart : 0,
    detailed: e.requestStart > 0,
}));

const ms = n => n >= 1000 ? `${(n / 1000).toFixed(2)} s` : `${Math.round(n)} ms`;
const size = n => !n ? '–' : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`;
const el = (tag, text, attributes = {}) => {
    const node = document.createElement(tag);
    node.textContent = text;
    for ( const [ k, v ] of Object.entries(attributes) ) { node.setAttribute(k, v); }
    return node;
};
const row = cells => {
    const tr = document.createElement('tr');
    tr.append(...cells.map(c => c instanceof Node ? c : el('td', c)));
    return tr;
};
const host = url => { try { return new URL(url).hostname; } catch { return ''; } };
const file = url => { try { const u = new URL(url); return u.pathname.split('/').filter(Boolean).pop() || u.hostname; } catch { return url; } };

let entries = [], sort = 'duration', pageURL = '';
const blocked = new Set();

// Klik kedua dalam 4 detik yang benar-benar memblokir. Domain halaman sendiri
// tidak diberi tombol.
const blockCell = (name, own) => {
    const td = el('td', '');
    if ( !name || name.endsWith(own) ) { return td; }
    const button = el('button', blocked.has(name) ? 'Blocked' : 'Block');
    button.disabled = blocked.has(name);
    let armed = false;
    button.addEventListener('click', () => {
        if ( !armed ) {
            armed = true;
            button.textContent = 'Click again';
            setTimeout(() => { armed = false; if ( !button.disabled ) { button.textContent = 'Block'; } }, 4000);
            return;
        }
        chrome.runtime.sendMessage({ sluice: 'block', host: name, url: pageURL }, () => {
            blocked.add(name);
            button.textContent = 'Blocked';
            button.disabled = true;
            $('#message').textContent = `${name} is blocked in this browser. Reload the tab to see the effect. Undo it in iBlock, My filters.`;
        });
    });
    td.append(button);
    return td;
};

const bar = (e, end) => {
    const td = el('td', '', { class: 'timeline' });
    const track = el('span', '', { class: 'track' });
    const span = el('span', '', { class: 'span' });
    span.style.left = `${e.start / end * 100}%`;
    span.style.width = `${Math.max(0.3, e.duration / end * 100)}%`;
    const parts = e.detailed ? [ 'dns', 'connect', 'wait', 'download' ] : [];
    for ( const part of parts ) {
        const i = el('i', '', { class: part });
        i.style.flexGrow = Math.max(0, e[part]);
        span.append(i);
    }
    if ( parts.length === 0 ) { span.append(el('i', '', { class: 'total' })); }
    track.append(span);
    td.append(track);
    td.title = e.detailed
        ? `Starts at ${ms(e.start)}. DNS ${ms(e.dns)}, connect ${ms(e.connect)}, waiting ${ms(e.wait)}, download ${ms(e.download)}`
        : `Starts at ${ms(e.start)}. This domain hides the breakdown`;
    return td;
};

const draw = () => {
    const end = Math.max(1, ...entries.map(e => e.start + e.duration));
    const order = { duration: (a, b) => b.duration - a.duration, start: (a, b) => a.start - b.start, size: (a, b) => b.size - a.size };
    $('#requests').replaceChildren(...[ ...entries ].sort(order[sort]).map(e => row([
        el('td', file(e.url), { class: 'name', title: e.url }), e.blocking ? `${e.type}, blocks paint` : e.type, size(e.size), ms(e.duration), bar(e, end),
    ])));
};

const summarize = () => {
    const doc = entries.find(e => e.type === 'document');
    const figures = [
        [ 'Page response', doc ? ms(doc.wait) : '–' ],
        [ 'First content shown', doc?.paint ? ms(doc.paint) : '–' ],
        [ 'Last file finished', ms(Math.max(0, ...entries.map(e => e.start + e.duration))) ],
        [ 'Requests', entries.length.toLocaleString() ],
        [ 'Downloaded', size(entries.reduce((a, e) => a + e.size, 0)) ],
    ];
    $('#summary').replaceChildren(...figures.map(([ label, value ]) => {
        const div = document.createElement('div');
        div.append(el('dt', label), el('dd', value));
        return div;
    }));
    const own = host(doc?.url || '').split('.').slice(-2).join('.');
    const hosts = Map.groupBy(entries, e => host(e.url));
    $('#hosts').replaceChildren(...[ ...hosts ].map(([ name, list ]) => {
        const times = list.map(e => e.duration).sort((a, b) => a - b);
        return { name, count: list.length, bytes: list.reduce((a, e) => a + e.size, 0), worst: times.at(-1), mid: times[times.length >> 1] };
    }).sort((a, b) => b.worst - a.worst).slice(0, 12).map(h => row([ h.name.endsWith(own) ? h.name : `${h.name} (third party)`, String(h.count), size(h.bytes), ms(h.worst), ms(h.mid), blockCell(h.name, own) ])));
};

const measure = () => chrome.tabs.executeScript(tabId, { code: `(${collect})()` }, results => {
    const error = chrome.runtime.lastError?.message;
    entries = results?.[0] || [];
    $('#message').textContent = error ? `Cannot read this tab: ${error}` : entries.length ? '' : 'Nothing measured yet. Reload the tab, then measure again.';
    summarize();
    draw();
});

chrome.tabs.get(tabId, tab => {
    pageURL = tab?.url || '';
    $('#page').textContent = pageURL || 'The tab was closed';
});
$('#again').addEventListener('click', measure);
for ( const button of document.querySelectorAll('[data-sort]') ) {
    button.addEventListener('click', () => {
        sort = button.dataset.sort;
        for ( const b of document.querySelectorAll('[data-sort]') ) { b.setAttribute('aria-pressed', String(b === button)); }
        draw();
    });
}
measure();
