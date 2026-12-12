(() => {
    try {
        document.documentElement.dataset.theme = localStorage.getItem('ancu-theme') || 'light';
    } catch {
        document.documentElement.dataset.theme = 'light';
    }
})();
