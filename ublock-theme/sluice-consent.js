// Menolak banner cookie otomatis. Skrip halaman berasal dari DuckDuckGo
// autoconsent (MPL-2.0); berkas ini sisi latar belakangnya.
const KEY = 'sluiceCookies';
const COUNT = 'sluiceCookiesRejected';
const read = keys => new Promise(done => chrome.storage.local.get(keys, done));
const rules = fetch(chrome.runtime.getURL('assets/autoconsent.json')).then(r => r.json());

chrome.runtime.onMessage.addListener((message, sender) => {
    if ( sender.id !== chrome.runtime.id || !sender.tab ) { return; }
    // Tab bisa sudah berpindah halaman sebelum dibalas; itu bukan galat.
    const reply = data => chrome.tabs.sendMessage(sender.tab.id, data, { frameId: sender.frameId }, () => void chrome.runtime.lastError);
    if ( message?.type === 'init' ) {
        Promise.all([ read(KEY), rules ]).then(([ saved, compact ]) => reply({
            type: 'initResp',
            config: { enabled: saved[KEY] !== false, autoAction: 'optOut' },
            rules: { autoconsent: [], compact },
        }));
    } else if ( message?.type === 'eval' ) {
        // Aturan yang perlu menjalankan kode di halaman sengaja tidak didukung.
        reply({ type: 'evalResp', id: message.id, result: false });
    } else if ( message?.type === 'autoconsentDone' ) {
        read(COUNT).then(r => chrome.storage.local.set({ [COUNT]: (r[COUNT] || 0) + 1 }));
    }
});
