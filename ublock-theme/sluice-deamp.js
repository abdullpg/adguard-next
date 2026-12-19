// Halaman AMP dilewati menuju alamat aslinya, seperti De-AMP di Brave.
(() => {
    const root = document.documentElement;
    if ( !root.hasAttribute('amp') && !root.hasAttribute('⚡') ) { return; }
    const canonical = document.querySelector('link[rel="canonical"]')?.href;
    // Tanda di sessionStorage mencegah putaran kalau situs mengembalikan ke AMP.
    if ( canonical && /^https?:/.test(canonical) && canonical !== location.href && !sessionStorage.getItem('sluice-deamp') ) {
        sessionStorage.setItem('sluice-deamp', '1');
        location.replace(canonical);
    }
})();
