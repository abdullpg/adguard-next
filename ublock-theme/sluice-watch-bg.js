// Latar belakang untuk rapor situs dan alarm ketikan.
import µb from './background.js';
import { domainFromHostname } from './uri-utils.js';
import { grade, thirdParties } from './sluice-grade.js';

const tabs = new Map(); // tabId -> { fp: Set, reads: Map }
let settings = { sluiceGrade: true, sluiceAlarm: true };
const load = () => chrome.storage.local.get(Object.keys(settings), r => {
    settings = { sluiceGrade: r.sluiceGrade !== false, sluiceAlarm: r.sluiceAlarm !== false };
    chrome.tabs.query({}, list => { for ( const t of list ) { µb.updateToolbarIcon(t.id, 0b111); } });
});
chrome.storage.onChanged.addListener(changes => {
    if ( Object.keys(settings).some(k => k in changes) ) { load(); }
});

const tabData = tabId => {
    if ( !tabs.has(tabId) ) { tabs.set(tabId, { fp: new Set(), reads: new Map() }); }
    return tabs.get(tabId);
};
chrome.webNavigation.onBeforeNavigate.addListener(d => { if ( d.frameId === 0 ) { tabs.delete(d.tabId); } });
chrome.tabs.onRemoved.addListener(tabId => tabs.delete(tabId));

const report = tabId => {
    const store = µb.pageStoreFromTabId(tabId);
    if ( !store ) { return null; }
    const dict = {};
    for ( const d of store.getAllHostnameDetails().values() ) {
        dict[d.hostname] = { domain: domainFromHostname(d.hostname) || d.hostname, counts: d.counts };
    }
    const data = tabs.get(tabId);
    const pageDomain = domainFromHostname(store.tabHostname) || store.tabHostname;
    const parties = thirdParties(dict, pageDomain);
    const fp = [ ...data?.fp || [] ];
    const reads = [ ...data?.reads.values() || [] ];
    return { grade: grade({ parties, fingerprinting: fp.length, reads: reads.length }), parties: parties.slice(0, 24), fp, reads };
};

// Huruf nilai menggantikan angka di ikon; "!" berarti ada skrip membaca ketikan.
const COLORS = { A: '#15803d', B: '#4d7c0f', C: '#a16207', D: '#c2410c', E: '#b91c1c', F: '#7f1d1d' };
const setBadgeText = vAPI.browserAction.setBadgeText.bind(vAPI.browserAction);
vAPI.browserAction.setBadgeText = details => {
    const r = details.tabId && details.text !== undefined ? report(details.tabId) : null;
    const alarmed = settings.sluiceAlarm && r?.reads.length;
    if ( !r || (!settings.sluiceGrade && !alarmed) ) { return setBadgeText(details); }
    const text = alarmed ? '!' : r.grade;
    chrome.browserAction.setBadgeBackgroundColor({ tabId: details.tabId, color: alarmed ? '#dc2626' : COLORS[r.grade] });
    return setBadgeText({ ...details, text });
};

chrome.runtime.onMessage.addListener((request, sender, respond) => {
    if ( sender.id !== chrome.runtime.id ) { return; }
    if ( request?.sluice === 'seen' && sender.tab ) {
        const data = tabData(sender.tab.id);
        if ( request.kind === 'fp' && [ 'canvas', 'webgl', 'audio' ].includes(request.api) ) {
            data.fp.add(request.api);
        } else if ( request.kind === 'read' && settings.sluiceAlarm ) {
            const script = String(request.script).slice(0, 253);
            const page = new URL(sender.tab.url).hostname;
            // Skrip milik situsnya sendiri wajar membaca kolomnya.
            if ( (domainFromHostname(script) || script) === (domainFromHostname(page) || page) ) { return; }
            data.reads.set(script, { script, field: request.field === 'password' ? 'password' : 'email' });
        }
        µb.updateToolbarIcon(sender.tab.id, 0b111);
        return;
    }
    if ( request?.sluice === 'site' && sender.url?.startsWith(chrome.runtime.getURL('')) ) {
        respond(report(request.tabId));
    }
});

// Nilai berubah selama halaman masih memuat.
chrome.webNavigation.onCompleted.addListener(d => {
    if ( d.frameId === 0 ) { setTimeout(() => µb.updateToolbarIcon(d.tabId, 0b111), 3000); }
});
load();
