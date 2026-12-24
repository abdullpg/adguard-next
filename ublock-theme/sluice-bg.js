// Latar belakang iBlock untuk Sluice: jeda berbatas waktu, izinkan domain, dan
// ikon peringatan saat WARP putus atau DNS sistem tidak lewat Sluice.
import µb from './background.js';
import { api } from './sluice-api.js';

// Ditanya content script, jadi sender-nya halaman situs: hanya menjawab ya/tidak.
chrome.runtime.onMessage.addListener((request, sender, respond) => {
    if ( sender.id !== chrome.runtime.id || !sender.tab || request?.sluice !== 'fp' ) { return; }
    chrome.storage.local.get('sluiceFingerprint', r => {
        respond(r.sluiceFingerprint === false || µb.trustedSites.isTrusted(sender.tab.url));
    });
    return true;
});

// Global Privacy Control di header, mengikuti sakelar sidik jari.
let gpc = true;
const PRIVACY_KEYS = [ 'sluiceFingerprint', 'sluiceCookies3p' ];
const applyPrivacy = () => chrome.storage.local.get(PRIVACY_KEYS, r => {
    gpc = r.sluiceFingerprint !== false;
    // Sama seperti bawaan Brave Shields: cookie pihak ketiga ditolak.
    chrome.privacy.websites.thirdPartyCookiesAllowed.set({ value: r.sluiceCookies3p === false });
});
chrome.storage.onChanged.addListener(changes => {
    if ( PRIVACY_KEYS.some(k => k in changes) ) { applyPrivacy(); }
});
applyPrivacy();
chrome.webRequest.onBeforeSendHeaders.addListener(details => {
    if ( gpc === false || µb.trustedSites.isTrusted(details.url) ) { return; }
    return { requestHeaders: [ ...details.requestHeaders, { name: 'Sec-GPC', value: '1' } ] };
}, { urls: [ 'http://*/*', 'https://*/*' ] }, [ 'blocking', 'requestHeaders' ]);

const PAUSES = 'sluicePauses';
const readPauses = () => new Promise(done => chrome.storage.local.get(PAUSES, r => done(r[PAUSES] || {})));
const writePauses = pauses => chrome.storage.local.set({ [PAUSES]: pauses });

chrome.runtime.onMessage.addListener((request, sender, respond) => {
    // Hanya halaman ekstensi sendiri; content script membawa sender.tab dari situs.
    if ( sender.id !== chrome.runtime.id || !sender.url?.startsWith(chrome.runtime.getURL('')) ) { return; }
    if ( request?.sluice === 'pause' ) {
        readPauses().then(pauses => {
            µb.toggleTrustedStatus(request.url, '', true);
            pauses[request.url] = Date.now() + request.minutes * 60000;
            writePauses(pauses);
            respond(true);
        });
        return true;
    }
    if ( request?.sluice === 'block' ) {
        µb.createUserFilters({ filters: `||${request.host}^`, docURL: request.url });
        respond(true);
        return;
    }
    if ( request?.sluice === 'allow' ) {
        µb.createUserFilters({ filters: `@@||${request.host}^$domain=${request.domain}`, docURL: request.url });
        respond(true);
    }
});

// Disimpan di storage, jadi jeda tetap berakhir walau browser sempat ditutup.
setInterval(async () => {
    const pauses = await readPauses();
    const due = Object.keys(pauses).filter(u => pauses[u] <= Date.now());
    if ( due.length === 0 || !µb.readyToFilter ) { return; }
    for ( const u of due ) {
        µb.toggleTrustedStatus(u, '', false);
        delete pauses[u];
    }
    writePauses(pauses);
}, 10000);

let warn = false;
const WARN_ICON = { 16: 'img/icon_16-warn.png', 32: 'img/icon_32-warn.png', 64: 'img/icon_64-warn.png' };
const setIcon = vAPI.browserAction.setIcon.bind(vAPI.browserAction);
vAPI.browserAction.setIcon = details => {
    if ( warn === false ) { return setIcon(details); }
    const { imageData, ...rest } = details;
    return setIcon({ ...rest, path: WARN_ICON });
};

const check = async () => {
    let next = false;
    try {
        const [ warp, system ] = await Promise.all([ api('warp/status'), api('privacy/system') ]);
        next = (warp.installed && !warp.connected) || !system.local;
    } catch {
        // Belum login atau Sluice mati: tidak tahu, jadi tidak memberi peringatan.
    }
    if ( next === warn ) { return; }
    warn = next;
    chrome.browserAction.setTitle({ title: warn ? 'iBlock: WARP or DNS is not protected' : 'iBlock' });
    chrome.tabs.query({}, tabs => {
        chrome.browserAction.setIcon({ path: warn ? WARN_ICON : { 16: 'img/icon_16.png', 32: 'img/icon_32.png', 64: 'img/icon_64.png' } });
        for ( const tab of tabs ) { µb.updateToolbarIcon(tab.id, 0b111); }
    });
};
setInterval(check, 30000);
setTimeout(check, 3000);
