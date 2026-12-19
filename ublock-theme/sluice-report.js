// Mencatat apa yang diblokir iBlock dan mengapa, lalu melaporkannya ke Sluice di
// mesin ini. Yang dikirim: domain, jenis, situs asal, aturan dan nama daftarnya.
// Alamat lengkap tidak pernah dikirim; lihat Logger iBlock untuk itu.
import µb from './background.js';
import snfe from './static-net-filtering.js';
import { staticFilteringReverseLookup as lookup } from './reverselookup.js';

const recent = []; // juga dipakai popup, hanya di memori
const lists = new Map();
let pending = [];
// Pencarian nama daftar diantrekan: panggilan yang bersamaan saat daftar masih
// dimuat mengembalikan hasil kosong.
let queue = Promise.resolve();
const listsOf = rule => queue = queue.then(() => lookup.fromNetFilter(rule)).catch(() => undefined);

// Mencocokkan ulang permintaan untuk mendapat aturan yang memblokirnya.
const reason = async details => {
    const fctxt = µb.filteringContext.duplicate().fromWebrequestDetails(details);
    if ( snfe.matchRequest(fctxt) !== 1 ) {
        return { rule: '', list: 'Dynamic rule or another blocker' };
    }
    const rule = snfe.toLogData()?.raw || '';
    if ( rule && !lists.has(rule) ) {
        const names = ((await listsOf(rule))?.[rule] || []).map(l => l.title).join(', ');
        if ( names ) { lists.set(rule, names); }
    }
    return { rule, list: lists.get(rule) || '' };
};

const site = details => {
    try { return new URL(details.documentUrl || details.initiator).hostname; } catch { return ''; }
};

// Jendela incognito tidak pernah dicatat.
if ( chrome.extension.inIncognitoContext === false ) {
    const { url, token } = await (await fetch(chrome.runtime.getURL('sluice.json'))).json();

    chrome.webRequest.onErrorOccurred.addListener(async details => {
        if ( details.error !== 'net::ERR_BLOCKED_BY_CLIENT' ) { return; }
        const { hostname } = new URL(details.url);
        if ( !hostname ) { return; }
        const event = { time: Date.now(), host: hostname, type: details.type, site: site(details), ...await reason(details) };
        event.rule = event.rule.slice(0, 200);
        event.list = event.list.slice(0, 120);
        recent.push({ ...event, tabId: details.tabId });
        if ( recent.length > 500 ) { recent.shift(); }
        pending.push(event);
        if ( pending.length > 1000 ) { pending.shift(); }
    }, { urls: [ 'http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*' ] });

    setInterval(async () => {
        if ( pending.length === 0 ) { return; }
        // 100 kejadian per kiriman tetap di bawah batas ukuran di server.
        const batch = pending.splice(0, 100);
        try {
            const response = await fetch(`${url}/control/iblock/report`, {
                method: 'POST',
                credentials: 'omit',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ token, events: batch }),
            });
            // Permintaan yang ditolak (4xx) percuma diulang; hanya galat server yang dicoba lagi.
            if ( response.status >= 500 ) { throw new Error(); }
        } catch {
            pending = batch.concat(pending);
        }
    }, 10000);
}

chrome.runtime.onMessage.addListener((request, sender, respond) => {
    if ( sender.id !== chrome.runtime.id || !sender.url?.startsWith(chrome.runtime.getURL('')) ) { return; }
    if ( request?.sluice !== 'log' ) { return; }
    respond(recent.filter(e => e.tabId === request.tabId).slice(-100).reverse());
});
