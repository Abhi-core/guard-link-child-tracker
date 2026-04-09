// NAVIGATION DRAWER LOGIC
const drawerToggle = document.getElementById('drawerToggle');
const sideDrawer = document.getElementById('sideDrawer');
const drawerOverlay = document.getElementById('drawerOverlay');

function toggleDrawer() {
    if (sideDrawer && drawerOverlay) {
        sideDrawer.classList.toggle('open');
        drawerOverlay.classList.toggle('show');
    }
}

if (drawerToggle) drawerToggle.addEventListener('click', toggleDrawer);
if (drawerOverlay) drawerOverlay.addEventListener('click', toggleDrawer);

// Close drawer on link click
if (sideDrawer) {
    sideDrawer.querySelectorAll('a').forEach(link => {
        link.addEventListener('click', () => {
            if (sideDrawer.classList.contains('open')) toggleDrawer();
        });
    });
}

// THEME PERSISTENCE
const themeToggle = document.getElementById('theme-toggle');
const sidebarThemeToggle = document.getElementById('sidebar-theme-toggle');
const savedTheme = localStorage.getItem('theme') || 'light';

const applyTheme = (theme) => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('theme', theme);
    if (themeToggle) themeToggle.checked = (theme === 'dark');
    if (sidebarThemeToggle) sidebarThemeToggle.checked = (theme === 'dark');
};

if (savedTheme === 'dark') applyTheme('dark');

[themeToggle, sidebarThemeToggle].forEach(toggle => {
    if (toggle) {
        toggle.addEventListener('change', (e) => {
            applyTheme(e.target.checked ? 'dark' : 'light');
        });
    }
});

// SMOOTH SCROLLING
document.querySelectorAll('a[href^="#"]').forEach(anchor => {
    anchor.addEventListener('click', function (e) {
        const targetId = this.getAttribute('href');
        if (targetId.startsWith('#')) {
            e.preventDefault();
            const target = document.querySelector(targetId);
            if (target) target.scrollIntoView({ behavior: 'smooth' });
        }
    });
});

// PRELOADER DISMISSAL
window.addEventListener('load', () => {
    const preloader = document.getElementById('preloader');
    if (preloader) {
        setTimeout(() => { preloader.classList.add('hidden'); }, 1000);
    }
});
