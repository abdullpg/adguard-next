// Pengaturan Sluice dari dalam iBlock. Memakai sesi login panel yang sudah ada,
// jadi ekstensi tidak menyimpan kata sandi dan tidak menambah hak apa pun di server.
import { api, url } from './sluice-api.js';

const $ = selector => document.querySelector(selector);
$('#panel').href = url;
// Di dalam dashboard, judul dan tabnya sudah ada.
if ( window !== top ) { $('header').hidden = true; }

const say = text => { $('#message').textContent = text; $('#message').hidden = text === ''; };
// Sakelar DNS tetap mati-suri sampai statusnya diketahui, bukan tampil "off".
const fail = error => say(error.message === '401'
    ? 'Not logged in, so DNS settings are unknown. Log in (Open Sluice), then reload this page.'
    : 'Could not reach Sluice.');

const toggle = name => on => api(`${name}/${on ? 'enable' : 'disable'}`, 'POST');
const setters = {
    protection: on => api('protection', 'POST', { enabled: on, duration: on ? 0 : 30 * 60 * 1000 }),
    safebrowsing: toggle('safebrowsing'),
    parental: toggle('parental'),
    safesearch: async on => api('safesearch/settings', 'PUT', { ...await api('safesearch/status'), enabled: on }),
};

const load = async () => {
    const [ status, browsing, parental, search, stats, iblock ] = await Promise.all(
        [ 'status', 'safebrowsing/status', 'parental/status', 'safesearch/status', 'stats', 'iblock/stats' ].map(p => api(p)));
    const state = { protection: status.protection_enabled, safebrowsing: browsing.enabled, parental: parental.enabled, safesearch: search.enabled };
    for ( const input of document.querySelectorAll('[data-key]') ) { input.checked = state[input.dataset.key]; input.disabled = false; }
    $('#cache').disabled = false;
    $('#queries').textContent = stats.num_dns_queries.toLocaleString();
    $('#dnsblocked').textContent = stats.num_blocked_filtering.toLocaleString();
    $('#ibblocked').textContent = iblock.reduce((a, c) => a + c.blocked, 0).toLocaleString();
    $('#ibday').textContent = iblock.reduce((a, c) => a + c.hourly.reduce((x, y) => x + y, 0), 0).toLocaleString();
};

for ( const input of document.querySelectorAll('[data-key]') ) {
    input.addEventListener('change', async () => {
        say('');
        // Sama seperti popup: mematikan perlindungan perlu klik kedua.
        if ( input.dataset.key === 'protection' && !input.checked && !input.dataset.armed ) {
            input.checked = true;
            input.dataset.armed = '1';
            say('This pauses blocking for every device for 30 minutes. Switch it off again to confirm.');
            setTimeout(() => delete input.dataset.armed, 4000);
            return;
        }
        delete input.dataset.armed;
        try { await setters[input.dataset.key](input.checked); await load(); }
        catch ( error ) { input.checked = !input.checked; fail(error); }
    });
}
$('#cache').addEventListener('click', async () => {
    try { await api('cache_clear', 'POST'); say('DNS cache cleared.'); }
    catch ( error ) { fail(error); }
});

chrome.storage.local.get('sluiceCookies', r => { $('#cookies').checked = r.sluiceCookies !== false; });
$('#cookies').addEventListener('change', () => chrome.storage.local.set({ sluiceCookies: $('#cookies').checked }));
chrome.storage.local.get('sluiceFingerprint', r => { $('#fingerprint').checked = r.sluiceFingerprint !== false; });
$('#fingerprint').addEventListener('change', () => chrome.storage.local.set({ sluiceFingerprint: $('#fingerprint').checked }));
chrome.storage.local.get('sluiceCookies3p', r => { $('#cookies3p').checked = r.sluiceCookies3p !== false; });
$('#cookies3p').addEventListener('change', () => chrome.storage.local.set({ sluiceCookies3p: $('#cookies3p').checked }));
for ( const input of document.querySelectorAll('[data-local]') ) {
    const key = input.dataset.local;
    chrome.storage.local.get(key, r => { input.checked = r[key] !== false; });
    input.addEventListener('change', () => chrome.storage.local.set({ [key]: input.checked }));
}
$('#retention').addEventListener('change', async () => {
    try { await api('iblock/config/set', 'PUT', { days: Number($('#retention').value) }); say('Saved.'); }
    catch ( error ) { fail(error); }
});
api('iblock/config').then(c => { $('#retention').value = String(c.days); $('#retention').disabled = false; }).catch(fail);

load().catch(fail);
