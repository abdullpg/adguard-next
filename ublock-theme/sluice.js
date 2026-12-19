// Pengaturan Sluice dari dalam iBlock. Memakai sesi login panel yang sudah ada,
// jadi ekstensi tidak menyimpan kata sandi dan tidak menambah hak apa pun di server.
const { url } = await (await fetch(chrome.runtime.getURL('sluice.json'))).json();
const $ = selector => document.querySelector(selector);
$('#panel').href = url;

const api = async (path, method = 'GET', body) => {
    const response = await fetch(`${url}/control/${path}`, {
        method,
        credentials: 'include',
        // Server menolak Content-Type pada permintaan tanpa isi.
        headers: body ? { 'Content-Type': 'application/json' } : {},
        body: body && JSON.stringify(body),
    });
    if ( response.ok === false ) { throw new Error(String(response.status)); }
    const text = await response.text();
    try { return JSON.parse(text); } catch { return text; }
};

const say = text => { $('#message').textContent = text; $('#message').hidden = text === ''; };
const fail = error => say(error.message === '401'
    ? 'Log in to Sluice first (Open Sluice), then reload this page.'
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
    for ( const input of document.querySelectorAll('[data-key]') ) { input.checked = state[input.dataset.key]; }
    $('#queries').textContent = stats.num_dns_queries.toLocaleString();
    $('#dnsblocked').textContent = stats.num_blocked_filtering.toLocaleString();
    $('#ibblocked').textContent = iblock.reduce((a, c) => a + c.blocked, 0).toLocaleString();
    $('#ibday').textContent = iblock.reduce((a, c) => a + c.hourly.reduce((x, y) => x + y, 0), 0).toLocaleString();
};

for ( const input of document.querySelectorAll('[data-key]') ) {
    input.addEventListener('change', async () => {
        say('');
        try { await setters[input.dataset.key](input.checked); await load(); }
        catch ( error ) { input.checked = !input.checked; fail(error); }
    });
}
$('#cache').addEventListener('click', async () => {
    try { await api('cache_clear', 'POST'); say('DNS cache cleared.'); }
    catch ( error ) { fail(error); }
});

load().catch(fail);
