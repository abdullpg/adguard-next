const $ = selector => document.querySelector(selector);

const trace = async host => {
    const response = await fetch(`https://${host}/cdn-cgi/trace`, { cache: 'no-store', signal: AbortSignal.timeout(6000) });
    return Object.fromEntries((await response.text()).trim().split('\n').map(line => line.split('=')));
};
const address = async (id, host) => {
    try {
        const { ip, warp } = await trace(host);
        $(id).textContent = `${ip} (${warp === 'off' ? 'your own' : 'through WARP'})`;
    } catch {
        $(id).textContent = 'Not reachable';
    }
};

// Halaman ekstensi melihat alamat LAN yang disamarkan dari situs web, jadi hanya
// alamat publik yang dilaporkan.
const local = /^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|f[cd]|fe80|::1)|\.local$/i;
const webrtc = () => new Promise(done => {
    const found = new Set();
    const peer = new RTCPeerConnection({ iceServers: [ { urls: 'stun:stun.cloudflare.com:3478' } ] });
    const end = () => { peer.close(); done([ ...found ]); };
    peer.onicecandidate = ({ candidate }) => {
        if ( candidate === null ) { return end(); }
        const value = candidate.address || candidate.candidate.split(' ')[4];
        if ( value && !local.test(value) ) { found.add(value.replace(/[[\]]/g, '')); }
    };
    peer.createDataChannel('t');
    peer.createOffer().then(offer => peer.setLocalDescription(offer));
    setTimeout(end, 5000);
});

// Halaman ekstensi tidak disaring iBlock, jadi kegagalan di sini berasal dari DNS.
const blocked = url => fetch(url, { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(6000) }).then(() => false, () => true);

const run = async () => {
    for ( const id of [ '#v4', '#v6', '#rtc', '#dns' ] ) { $(id).textContent = 'Checking…'; }
    address('#v4', '1.1.1.1');
    address('#v6', '[2606:4700:4700::1111]');
    webrtc().then(list => { $('#rtc').textContent = list.length ? list.join(', ') : 'No public address exposed'; })
        .catch(() => { $('#rtc').textContent = 'Turned off'; });
    const [ ad, ok ] = await Promise.all([ blocked('https://ad.doubleclick.net/favicon.ico'), blocked('https://example.com/') ]);
    $('#dns').textContent = ok ? 'No connection' : ad ? 'Ad domain blocked' : 'Ad domain reachable';
};
$('#again').addEventListener('click', run);
run();
