// Nilai situs A sampai F, dan data untuk peta. Fungsi murni supaya bisa diuji.

/** hostnameDict dari popupData uBlock menjadi daftar domain pihak ketiga. */
export const thirdParties = (dict, pageDomain) => {
    const sum = new Map();
    for ( const [ host, info ] of Object.entries(dict || {}) ) {
        const domain = info.domain || host;
        if ( domain === pageDomain ) { continue; }
        const entry = sum.get(domain) || { domain, blocked: 0, allowed: 0 };
        // Entri domain induk hanya menghitung permintaannya sendiri.
        entry.blocked += info.counts?.blocked?.any || 0;
        entry.allowed += info.counts?.allowed?.any || 0;
        sum.set(domain, entry);
    }
    return [ ...sum.values() ].filter(e => e.blocked + e.allowed > 0)
        .sort((a, b) => (b.blocked + b.allowed) - (a.blocked + a.allowed));
};

// Domain yang perlu diblokir dan API sidik jari yang dicoba menandakan niat
// melacak; domain pihak ketiga yang lolos bisa saja sekadar CDN, jadi ringan.
export const grade = ({ parties, fingerprinting = 0, reads = 0 }) => {
    const trackers = parties.filter(p => p.blocked > 0).length;
    const others = parties.length - trackers;
    const score = trackers * 6 + others + fingerprinting * 8 + reads * 25;
    return score < 8 ? 'A' : score < 20 ? 'B' : score < 40 ? 'C' : score < 70 ? 'D' : score < 110 ? 'E' : 'F';
};
