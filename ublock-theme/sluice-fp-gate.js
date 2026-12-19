// Mematikan pengacak sidik jari bila sakelarnya mati atau situsnya dipercaya.
chrome.runtime.sendMessage({ sluice: 'fp' }, off => {
    if ( off === true ) { dispatchEvent(new CustomEvent(globalThis.sluiceFpOff)); }
});
