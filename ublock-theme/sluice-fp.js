// Pengacak sidik jari. Skrip ini berjalan di dunia terisolasi, lalu menyisipkan
// fungsi di bawah ke dunia halaman sebelum skrip situs mana pun. Di MV2,
// "world": "MAIN" pada manifest diabaikan, jadi cara ini yang dipakai.
// Nilai acak tetap selama satu halaman dan berubah di muat berikutnya.
// ponytail: tidak menjangkau Worker/OffscreenCanvas dan font; Brave melakukannya
// di dalam mesin browser, ekstensi tidak bisa.
const protect = offSignal => {
    let on = true;
    // Dimatikan oleh sluice-fp-gate.js untuk situs yang dipercaya.
    addEventListener(offSignal, () => { on = false; }, { once: true });

    const seed = crypto.getRandomValues(new Uint32Array(1))[0] | 1;
    // Proxy membuat toString() tetap berbunyi "native code".
    const patch = (object, name, apply) => {
        const original = object?.[name];
        if ( typeof original !== 'function' ) { return; }
        object[name] = new Proxy(original, { apply: (target, self, args) => on ? apply(target, self, args) : Reflect.apply(target, self, args) });
    };

    // Membalik bit terbawah di sebagian kecil piksel: tidak terlihat mata.
    const noise = data => {
        for ( let i = seed % 61; i < data.length; i += 4 * 61 ) { data[i] ^= 1; }
        return data;
    };

    const getImageData = CanvasRenderingContext2D.prototype.getImageData;
    patch(CanvasRenderingContext2D.prototype, 'getImageData', (target, self, args) => {
        const image = Reflect.apply(target, self, args);
        noise(image.data);
        return image;
    });
    // Salinan diacak, kanvas asli tidak disentuh.
    const copy = canvas => {
        if ( !canvas.width || !canvas.height ) { return canvas; }
        const clone = document.createElement('canvas');
        clone.width = canvas.width;
        clone.height = canvas.height;
        const context = clone.getContext('2d');
        context.drawImage(canvas, 0, 0);
        const image = getImageData.call(context, 0, 0, clone.width, clone.height);
        noise(image.data);
        context.putImageData(image, 0, 0);
        return clone;
    };
    patch(HTMLCanvasElement.prototype, 'toDataURL', (target, self, args) => Reflect.apply(target, copy(self), args));
    patch(HTMLCanvasElement.prototype, 'toBlob', (target, self, args) => Reflect.apply(target, copy(self), args));

    for ( const gl of [ globalThis.WebGLRenderingContext, globalThis.WebGL2RenderingContext ] ) {
        patch(gl?.prototype, 'getParameter', (target, self, args) => {
            if ( args[0] === 37445 ) { return 'Google Inc.'; } // UNMASKED_VENDOR_WEBGL
            if ( args[0] === 37446 ) { return 'ANGLE (Generic GPU)'; } // UNMASKED_RENDERER_WEBGL
            return Reflect.apply(target, self, args);
        });
        patch(gl?.prototype, 'readPixels', (target, self, args) => {
            Reflect.apply(target, self, args);
            if ( args[6] instanceof Uint8Array ) { noise(args[6]); }
        });
    }

    const touched = new WeakSet();
    patch(globalThis.AudioBuffer?.prototype, 'getChannelData', (target, self, args) => {
        const data = Reflect.apply(target, self, args);
        if ( !touched.has(data) ) {
            touched.add(data);
            for ( let i = seed % 97; i < data.length; i += 97 ) { data[i] += ((seed >>> (i % 16)) & 1 ? 1e-7 : -1e-7); }
        }
        return data;
    });

    // Bahasa cadangan sering unik; sisakan yang utama saja.
    const languages = Object.freeze(navigator.languages.slice(0, 1));
    for ( const [ name, value ] of [ [ 'hardwareConcurrency', 4 ], [ 'deviceMemory', 8 ], [ 'languages', languages ] ] ) {
        const descriptor = Object.getOwnPropertyDescriptor(Navigator.prototype, name);
        if ( !descriptor?.get ) { continue; }
        Object.defineProperty(Navigator.prototype, name, {
            ...descriptor,
            get: new Proxy(descriptor.get, { apply: (target, self, args) => on ? value : Reflect.apply(target, self, args) }),
        });
    }

    // Global Privacy Control: permintaan tidak menjual atau membagi data.
    Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', { configurable: true, enumerable: true, get: () => on });
};

// Hanya diketahui skrip-skrip iBlock. Skrip yang disisipkan langsung dibuang,
// sebelum situs sempat membacanya.
globalThis.sluiceFpOff = `x${crypto.randomUUID()}`;
const script = document.createElement('script');
script.textContent = `(${protect})(${JSON.stringify(globalThis.sluiceFpOff)});`;
(document.head || document.documentElement).appendChild(script);
script.remove();
