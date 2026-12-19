// Melaporkan domain yang diblokir ke Sluice di mesin ini. Hanya nama domain dan
// jumlahnya yang dikirim, bukan URL lengkap atau halaman yang dibuka.
(async () => {
    // Jendela incognito tidak pernah dicatat.
    if ( chrome.extension.inIncognitoContext ) { return; }
    let cfg;
    try {
        cfg = await (await fetch(chrome.runtime.getURL('sluice.json'))).json();
    } catch {
        return;
    }
    let pending = new Map();
    chrome.webRequest.onErrorOccurred.addListener(details => {
        if ( details.error !== 'net::ERR_BLOCKED_BY_CLIENT' ) { return; }
        const { hostname } = new URL(details.url);
        if ( hostname && (pending.has(hostname) || pending.size < 200) ) {
            pending.set(hostname, (pending.get(hostname) || 0) + 1);
        }
    }, { urls: [ 'http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*' ] });

    setInterval(async () => {
        if ( pending.size === 0 ) { return; }
        const batch = pending;
        pending = new Map();
        try {
            const response = await fetch(`${cfg.url}/control/iblock/report`, {
                method: 'POST',
                credentials: 'omit',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ token: cfg.token, blocked: Object.fromEntries(batch) }),
            });
            // Permintaan yang ditolak (4xx) percuma diulang; hanya galat server yang dicoba lagi.
            if ( response.status >= 500 ) { throw new Error(); }
        } catch {
            for ( const [ host, n ] of batch ) { pending.set(host, (pending.get(host) || 0) + n); }
        }
    }, 10000);
})();
