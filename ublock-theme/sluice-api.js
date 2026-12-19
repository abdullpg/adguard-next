// Panggilan ke panel Sluice memakai sesi login yang sudah ada di browser.
export const { url } = await (await fetch(chrome.runtime.getURL('sluice.json'))).json();

export const api = async (path, method = 'GET', body) => {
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
