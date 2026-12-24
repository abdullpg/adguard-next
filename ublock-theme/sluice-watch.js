// Mengamati halaman: API sidik jari yang dipakai, dan skrip yang membaca kolom
// email atau password sebelum formulir dikirim. Hanya melapor, tidak memblokir.
// Nama sinyalnya acak, jadi situs tidak bisa memalsukan atau membungkamnya.
// ponytail: skrip yang memakai FormData atau skrip inline tidak terlihat; ini
// alarm, bukan pengaman.
// Halaman ramai melebihi 250 entri bawaan; dipakai halaman "Page speed".
performance.setResourceTimingBufferSize(1000);
const watch = signal => {
    const send = dispatchEvent.bind(window);
    const Signal = CustomEvent;
    const Trace = Error;
    const stringify = JSON.stringify;
    const report = data => send(new Signal(signal, { detail: stringify(data) }));
    const patch = (object, name, seen) => {
        const original = object?.[name];
        if ( typeof original !== 'function' ) { return; }
        object[name] = new Proxy(original, { apply: (target, self, args) => {
            seen(args);
            return Reflect.apply(target, self, args);
        } });
    };

    const used = new Set();
    const fingerprint = api => {
        if ( used.has(api) ) { return; }
        used.add(api);
        report({ kind: 'fp', api });
    };
    patch(HTMLCanvasElement.prototype, 'toDataURL', () => fingerprint('canvas'));
    patch(CanvasRenderingContext2D.prototype, 'getImageData', () => fingerprint('canvas'));
    for ( const gl of [ globalThis.WebGLRenderingContext, globalThis.WebGL2RenderingContext ] ) {
        patch(gl?.prototype, 'getParameter', args => { if ( args[0] === 37446 ) { fingerprint('webgl'); } });
    }
    patch(globalThis.AudioBuffer?.prototype, 'getChannelData', () => fingerprint('audio'));

    // Hanya berarti kalau pengguna sendiri sudah mengetik.
    let typed = false;
    let submitting = false;
    addEventListener('keydown', e => { if ( e.isTrusted ) { typed = true; } }, true);
    addEventListener('submit', () => { submitting = true; setTimeout(() => { submitting = false; }, 1000); }, true);
    const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    const told = new Set();
    Object.defineProperty(HTMLInputElement.prototype, 'value', {
        ...descriptor,
        get: new Proxy(descriptor.get, { apply: (target, self, args) => {
            const value = Reflect.apply(target, self, args);
            if ( typed && !submitting && value && (self.type === 'password' || self.type === 'email') ) {
                // Bingkai paling atas yang punya alamat adalah skrip pembacanya.
                const url = new Trace().stack?.match(/https?:\/\/[^\s)]+/)?.[0];
                if ( url ) {
                    const script = new URL(url).hostname;
                    if ( !told.has(script + self.type) ) {
                        told.add(script + self.type);
                        report({ kind: 'read', field: self.type, script });
                    }
                }
            }
            return value;
        } }),
    });
};

const signal = `x${crypto.randomUUID()}`;
addEventListener(signal, e => {
    // Isi dari dunia halaman tidak dipercaya: pesan disusun ulang dari kolom yang dikenal.
    let data;
    try { data = JSON.parse(e.detail); } catch { return; }
    chrome.runtime.sendMessage({
        sluice: 'seen',
        kind: data?.kind === 'read' ? 'read' : 'fp',
        api: String(data?.api || '').slice(0, 16),
        field: data?.field === 'password' ? 'password' : 'email',
        script: String(data?.script || '').slice(0, 253),
    });
});
const watcher = document.createElement('script');
watcher.textContent = `(${watch})(${JSON.stringify(signal)});`;
(document.head || document.documentElement).appendChild(watcher);
watcher.remove();
