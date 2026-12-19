// Jalankan: node ublock-theme/sluice-grade.test.mjs
import assert from 'node:assert';
import { grade, thirdParties } from './sluice-grade.js';

const counts = (blocked, allowed) => ({ blocked: { any: blocked }, allowed: { any: allowed } });
const parties = thirdParties({
    'situs.com': { domain: 'situs.com', counts: counts(0, 5) },
    'cdn.net': { domain: 'cdn.net', counts: counts(0, 2) },
    'ads.net': { domain: 'ads.net', counts: counts(0, 0) },
    'a.ads.net': { domain: 'ads.net', counts: counts(3, 0) },
}, 'situs.com');
assert.deepEqual(parties, [ { domain: 'ads.net', blocked: 3, allowed: 0 }, { domain: 'cdn.net', blocked: 0, allowed: 2 } ]);
assert.equal(grade({ parties: [] }), 'A');
assert.equal(grade({ parties }), 'A');
assert.equal(grade({ parties, fingerprinting: 2 }), 'C');
assert.equal(grade({ parties, reads: 1 }), 'C');
assert.equal(grade({ parties: Array.from({ length: 30 }, () => ({ blocked: 1, allowed: 0 })) }), 'F');
console.log('grade: ok');
