// mobile-nav.js
// Renders mobile topbar and bottom tab bar for all client pages.
// Call renderMobileNav('dashboard') — pass the current page name.
// Valid values: 'dashboard', 'portfolio', 'transactions', 'market',
//               'statements', 'compare', 'history', 'support', 'settings'

export function renderMobileNav(activePage) {
    renderMobileTopbar();
    renderBottomTabBar(activePage);
    initMobileNavEvents();
}

function renderMobileTopbar() {
    const main = document.getElementById('mainContent');
    if (!main) return;

    const isDashboard = document.querySelector('meta[name="page"]')?.content === 'dashboard'
        || window.location.pathname.includes('DashboardPage');

    const topbar = document.createElement('div');
    topbar.className = 'mobile-topbar';
    topbar.innerHTML = `
        <div class="mobile-logo">
            <img src="STI_Logo-removebg-preview.png" alt="STIAM" style="height:36px;">
        </div>
        <div class="mobile-topbar-actions">
            ${isDashboard ? `
            <button class="notification-btn" id="notifBtn2" aria-label="Notifications">
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5"
                    stroke="currentColor" width="20" height="20">
                    <path stroke-linecap="round" stroke-linejoin="round"
                        d="M14.857 17.082a23.848 23.848 0 0 0 5.454-1.31A8.967 8.967 0 0 1 18 9.75V9A6 6 0 0 0 6 9v.75a8.967 8.967 0 0 1-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 0 1-5.714 0m5.714 0a3 3 0 1 1-5.714 0" />
                </svg>
            </button>` : ''}
            <a href="SettingsPage.html" class="profile-btn" aria-label="Profile">
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5"
                    stroke="currentColor" width="20" height="20">
                    <path stroke-linecap="round" stroke-linejoin="round"
                        d="M15.75 6a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0ZM4.501 20.118a7.5 7.5 0 0 1 14.998 0A17.933 17.933 0 0 1 12 21.75c-2.676 0-5.216-.584-7.499-1.632Z" />
                </svg>
            </a>
        </div>
    `;
    main.insertBefore(topbar, main.firstChild);
}

function renderBottomTabBar(activePage) {
    const tabs = [
        {
            page: 'dashboard',
            href: 'DashboardPage.html',
            label: 'Dashboard',
            icon: `<path stroke-linecap="round" stroke-linejoin="round" d="M2.25 18 9 11.25l4.306 4.306a11.95 11.95 0 0 1 5.814-5.518l2.74-1.22m0 0-5.94-2.281m5.94 2.28-2.28 5.941" />`
        },
        {
            page: 'portfolio',
            href: 'PortfolioPage.html',
            label: 'My Portfolio',
            icon: `<path stroke-linecap="round" stroke-linejoin="round" d="M20.25 14.15v4.25c0 1.094-.787 2.036-1.872 2.18-2.087.277-4.216.42-6.378.42s-4.291-.143-6.378-.42c-1.085-.144-1.872-1.086-1.872-2.18v-4.25m16.5 0a2.18 2.18 0 0 0 .75-1.661V8.706c0-1.081-.768-2.015-1.837-2.175a48.114 48.114 0 0 0-3.413-.387m4.5 8.006c-.194.165-.42.295-.673.38A23.978 23.978 0 0 1 12 15.75c-2.648 0-5.195-.429-7.577-1.22a2.016 2.016 0 0 1-.673-.38m0 0A2.18 2.18 0 0 1 3 12.489V8.706c0-1.081.768-2.015 1.837-2.175a48.111 48.111 0 0 1 3.413-.387m7.5 0V5.25A2.25 2.25 0 0 0 13.5 3h-3a2.25 2.25 0 0 0-2.25 2.25v.894m7.5 0a48.667 48.667 0 0 0-7.5 0M12 12.75h.008v.008H12v-.008Z" />`
        },
        {
            page: 'transactions',
            href: 'TransactionsPage.html',
            label: 'Transactions',
            icon: `<path stroke-linecap="round" stroke-linejoin="round" d="M7.5 21 3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5" />`
        },
        {
            page: 'market',
            href: 'MarketInsightsPage.html',
            label: 'Markets',
            icon: `<path stroke-linecap="round" stroke-linejoin="round" d="M12 21a9.004 9.004 0 0 0 8.716-6.747M12 21a9.004 9.004 0 0 1-8.716-6.747M12 21c2.485 0 4.5-4.03 4.5-9S14.485 3 12 3m0 18c-2.485 0-4.5-4.03-4.5-9S9.515 3 12 3m0 0a8.997 8.997 0 0 1 7.843 4.582M12 3a8.997 8.997 0 0 0-7.843 4.582m15.686 0A11.953 11.953 0 0 1 12 10.5c-2.998 0-5.74-1.1-7.843-2.918m15.686 0A8.959 8.959 0 0 1 21 12c0 .778-.099 1.533-.284 2.253m0 0A17.919 17.919 0 0 1 12 16.5c-3.162 0-6.133-.815-8.716-2.247m0 0A9.015 9.015 0 0 1 3 12c0-1.605.42-3.113 1.157-4.418" />`
        },
        {
            page: 'more',
            href: '#',
            label: 'More',
            icon: `<path stroke-linecap="round" stroke-linejoin="round" d="M6.75 12a.75.75 0 1 1-1.5 0 .75.75 0 0 1 1.5 0ZM12.75 12a.75.75 0 1 1-1.5 0 .75.75 0 0 1 1.5 0ZM18.75 12a.75.75 0 1 1-1.5 0 .75.75 0 0 1 1.5 0Z" />`
        },
    ];

    const nav = document.createElement('nav');
    nav.className = 'bottom-tab-bar';
    nav.innerHTML = tabs.map(tab => `
        <a href="${tab.href}" class="tab-item ${activePage === tab.page ? 'active' : ''}"
           ${tab.page === 'more' ? 'id="moreBtn"' : ''}>
            <span class="tab-icon">
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"
                    stroke-width="1.5" stroke="currentColor" width="22" height="22">
                    ${tab.icon}
                </svg>
            </span>
            <span class="tab-label">${tab.label}</span>
        </a>
    `).join('');

    document.body.appendChild(nav);
}

function initMobileNavEvents() {
    document.addEventListener('click', (e) => {
        const moreBtn = document.getElementById('moreBtn');
        if (moreBtn && moreBtn.contains(e.target)) {
            e.preventDefault();
            if (typeof mobileOpen !== 'undefined') {
                mobileOpen = true;
                if (typeof applyMobileState === 'function') applyMobileState();
            }
        }
    });

    // Only attach notif listener on dashboard
    if (window.location.pathname.includes('DashboardPage')) {
        document.addEventListener('click', (e) => {
            const btn2 = document.getElementById('notifBtn2');
            if (btn2 && btn2.contains(e.target)) {
                e.stopPropagation();
                const dropdown = document.getElementById('notifDropdown');
                if (dropdown) dropdown.classList.toggle('open');
            }
        });
    }
}