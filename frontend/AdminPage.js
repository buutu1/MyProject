import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getAuth, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { apiFetch } from "./api.js";

const firebaseConfig = { apiKey: "AIzaSyBttEUphodvvALVUr0DLfEVIiZBFiNI4Q0", authDomain: "stiam-portfolio-dashboard.firebaseapp.com", projectId: "stiam-portfolio-dashboard", storageBucket: "stiam-portfolio-dashboard.firebasestorage.app", messagingSenderId: "490057700442", appId: "1:490057700442:web:57f605f9c6df45bc113463", measurementId: "G-MHHRPH5D0E" };
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const SUPER_ADMIN_UID = '2OnH6c266Cdlo0fxU6XY08UwRU83';

const PERM_DEFS = [
    { key: 'viewClients', label: 'View Clients & Investments' },
    { key: 'manageRequests', label: 'Approve/Reject Requests' },
    { key: 'addInvestments', label: 'Add New Investments' },
    { key: 'sendNotifications', label: 'Send Notifications' },
    { key: 'viewReports', label: 'View Reports & Analytics' },
    { key: 'updateMarket', label: 'Update Market Indicators' }
];

// ── HELPERS ──
function parseDate(v) { if (!v) return null; if (typeof v.toDate === 'function') return v.toDate(); if (v.seconds !== undefined) return new Date(v.seconds * 1000); return new Date(v); }
function fmtDate(v) { const d = parseDate(v); if (!d || isNaN(d)) return '—'; return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); }
function fmtCur(a, c = 'NGN') { if (a == null || isNaN(Number(a))) return '—'; const s = c === 'USD' ? '$' : '₦'; return s + Number(a).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function pLabel(t) { return { money_market_note: 'Money Market Note', fixed_income_note: 'Fixed Income Note', dollar_note: 'Dollar Note' }[t] || t || '—'; }
let rateGuideCache = {
    money_market_note: 10,
    dollar_note: 12,
    fixed_income_tiers: [
        { label: '₦250k – ₦999k', minAmt: 250000, maxAmt: 999999, d30: 6.00, d60: 6.25, d90: 6.50, d180: 6.60, d365: 6.75 },
        { label: '₦1M – ₦4.99M', minAmt: 1000000, maxAmt: 4999999, d30: 7.00, d60: 7.25, d90: 7.50, d180: 7.60, d365: 7.75 },
        { label: '₦5M – ₦9.99M', minAmt: 5000000, maxAmt: 9999999, d30: 8.00, d60: 8.25, d90: 8.50, d180: 8.60, d365: 8.75 },
        { label: '₦10M – ₦19.99M', minAmt: 10000000, maxAmt: 19999999, d30: 9.00, d60: 9.25, d90: 9.50, d180: 9.60, d365: 9.75 },
        { label: '₦20M – ₦49.99M', minAmt: 20000000, maxAmt: 49999999, d30: 10.00, d60: 10.25, d90: 10.50, d180: 10.75, d365: 11.00 },
        { label: '₦50M – ₦99.99M', minAmt: 50000000, maxAmt: 99999999, d30: 11.00, d60: 11.50, d90: 12.00, d180: 12.50, d365: 13.00 },
        { label: '₦100M & above', minAmt: 100000000, maxAmt: Infinity, d30: 13.00, d60: 13.25, d90: 13.50, d180: 14.00, d365: 14.50 },
    ]
};
let pastInvs = [];
async function loadRateGuideCache() {
    try {
        const { data } = await apiFetch('/rates');
        if (data.money_market_note) rateGuideCache.money_market_note = Number(data.money_market_note);
        if (data.dollar_note) rateGuideCache.dollar_note = Number(data.dollar_note);
        if (data.fixed_income_tiers) rateGuideCache.fixed_income_tiers = data.fixed_income_tiers;
    } catch (e) { console.warn('Rate guide fallback', e); }
}
function tenorKey(days) {
    if (days <= 35) return 'd30';
    if (days <= 70) return 'd60';
    if (days <= 120) return 'd90';
    if (days <= 270) return 'd180';
    return 'd365';
}
function pRate(productType, principal, tenure) {
    if (productType === 'money_market_note') return rateGuideCache.money_market_note;
    if (productType === 'dollar_note') return rateGuideCache.dollar_note;
    if (productType === 'fixed_income_note') {
        const amt = Number(principal) || 0;
        const days = Number(tenure) || 0;
        const key = tenorKey(days);
        const tier = rateGuideCache.fixed_income_tiers.find(t => amt >= (t.minAmt || 0) && amt <= (t.maxAmt || Infinity));
        if (tier) return Number(tier[key]) || 0;
        const last = rateGuideCache.fixed_income_tiers[rateGuideCache.fixed_income_tiers.length - 1];
        return last ? Number(last[key]) || 0 : 0;
    }
    return 0;
}
function pCur(t) { return t === 'dollar_note' ? 'USD' : 'NGN'; }
function pHint(t) { return { money_market_note: '30–90 days', fixed_income_note: '180–365 days', dollar_note: '180–365 days' }[t] || ''; }
function genRef() { return `TXN-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`; }
function bdg(s, cls) { const map = { pending: 'bo', approved: 'bg', rejected: 'br', active: 'bg', matured: 'bn', completed: 'bg', inactive: 'br' }; return `<span class="badge ${cls || (map[s] || 'bgr')}">${s || '—'}</span>`; }
function toast(m, t = 'info') {
    const c = document.getElementById('toastContainer');
    const el = document.createElement('div');
    el.className = `toast ${t}`;
    el.innerHTML = `<span>${m}</span>`;
    c.appendChild(el);

    // Longer timeout for success messages (10 seconds vs 3.5 seconds)
    const timeout = (t === 'success') ? 10000 : 3500;

    setTimeout(() => el.remove(), timeout);
}
async function notify(userId, title, message, type = 'info') {
    try {
        await apiFetch('/admin/notifications', {
            method: 'POST',
            body: JSON.stringify({ recipient: userId, title, message, type })
        });
    } catch (e) { console.warn('Notification failed:', e); }
}
// ── STATE ──
let currentUser = null, isSuperAdmin = false, adminPerms = {};
let allClients = [], allInvestments = [], allRequests = [], indicatorsData = [], newsData = [];
let lastFilteredAgingData = [];
let selectedReqId = null, editingAdminUid = null, editingNewsIdx = null;
// ── SIDEBAR ──
const sidebar = document.getElementById('sidebar'), toggle = document.getElementById('sidebarToggle'), mainContent = document.getElementById('mainContent'), overlay = document.getElementById('sidebarOverlay'), pill = document.getElementById('mobilePill');
const isMobile = () => window.innerWidth <= 768;
let collapsed = false, mobileOpen = false;
toggle.addEventListener('click', () => { collapsed = !collapsed; sidebar.classList.toggle('collapsed', collapsed); mainContent.classList.toggle('expanded', collapsed); });
pill.addEventListener('click', () => { mobileOpen = true; sidebar.classList.add('mobile-open'); overlay.classList.add('visible'); pill.style.display = 'none'; });
overlay.addEventListener('click', () => { mobileOpen = false; sidebar.classList.remove('mobile-open'); overlay.classList.remove('visible'); if (isMobile()) pill.style.display = 'flex'; });
window.addEventListener('resize', () => { if (!isMobile()) { sidebar.classList.remove('mobile-open'); overlay.classList.remove('visible'); } else { sidebar.classList.remove('collapsed'); mainContent.classList.remove('expanded'); if (!mobileOpen) pill.style.display = 'flex'; } });
if (isMobile()) pill.style.display = 'flex';

// ── NAV ──
const titles = { overview: 'Overview 🛡️', clients: 'Clients', requests: 'Requests', investments: 'Add Investment', notifications: 'Send Notification', reports: 'Client Aging Sheet 📋', market: 'Market Indicators', 'rate-guide': 'Rate Guide', 'payment-accounts': 'Payment Accounts', 'manage-admins': 'Manage Admins' };
const subs = { overview: 'Summary of all client activity', clients: 'View and manage all client accounts', requests: 'Process top-up and liquidation requests', investments: 'Create a new investment for a client', notifications: 'Send messages to clients', reports: 'Full investment register — maturity dates, payouts & cash flow planning', market: 'Update macro indicators shown on client Market Insights page', 'rate-guide': 'Manage interest rates shown on the client Rate Guide page', 'payment-accounts': 'Manage bank accounts shown to clients during investment', 'manage-admins': 'Create and configure admin accounts' };
function showSection(id) {
    // Hide ALL sections first
    document.querySelectorAll('.section').forEach(s => {
        s.classList.remove('active');
        s.style.display = 'none'; // Force hide everything
    });

    // Remove active class from all nav links
    document.querySelectorAll('.nav-link[data-section]').forEach(n => n.classList.remove('active'));

    // Show the requested section
    const sec = document.getElementById(`section-${id}`);
    if (sec) {
        // Only show if user has permission (non-super-only OR user is super admin)
        if (!sec.classList.contains('super-only') || isSuperAdmin) {
            sec.style.display = 'block';
            sec.classList.add('active');
        } else {
            // If trying to access super-only section without permission, go to overview
            showSection('overview');
            return;
        }
        if (id === 'audit-log' && isSuperAdmin) loadAuditLog();
    }

    // Update active nav link
    const navLink = document.querySelector(`.nav-link[data-section="${id}"]`);
    if (navLink) {
        navLink.classList.add('active');
    }

    // Update page title and subtitle
    document.getElementById('pageTitle').textContent = titles[id] || id;
    document.getElementById('pageSubtitle').textContent = subs[id] || '';
}
document.querySelectorAll('.nav-link[data-section]').forEach(l => l.addEventListener('click', () => showSection(l.dataset.section)));
document.querySelectorAll('[data-goto]').forEach(b => b.addEventListener('click', () => showSection(b.dataset.goto)));

// ── AUTH ──
onAuthStateChanged(auth, async user => {
    if (!user) { window.location.href = 'index.html'; return; }
    currentUser = user;
    isSuperAdmin = (user.uid === SUPER_ADMIN_UID);
    try {
        let data;
        if (isSuperAdmin) {
            const res = await apiFetch('/settings/profile');
            data = res.data;
        } else {
            try {
                const res = await apiFetch('/admin/me');
                data = res.data;
            } catch {
                window.location.href = 'DashboardPage.html'; return;
            }
        }

        if (!isSuperAdmin && data.role !== 'admin') { window.location.href = 'DashboardPage.html'; return; }

        adminPerms = isSuperAdmin
            ? { viewClients: true, manageRequests: true, addInvestments: true, sendNotifications: true, viewReports: true, updateMarket: true }
            : (data.permissions || {});

        const firstName = data.firstName || user.email.split('@')[0];
        document.getElementById('sidebarName').textContent = firstName;
        document.getElementById('adminPill').textContent = isSuperAdmin ? 'Super Admin' : 'Admin';
        document.getElementById('pageTitle').textContent = `Welcome, ${firstName}!`;
        if (isSuperAdmin) document.body.classList.add('is-super-admin');
        document.querySelectorAll('.perm-nav').forEach(li => {
            if (!adminPerms[li.dataset.perm] && !isSuperAdmin) li.style.display = 'none';
        });
        await loadAll();
    } catch (err) {
        console.error('Auth error:', err);
        window.location.href = 'index.html';
    }
});

async function loadAll() {
    if (adminPerms.viewClients || isSuperAdmin) {
        await loadClients();
    }
    await Promise.all([loadInvestments(), loadRequests(), loadRateGuideCache()]);
    renderOverview(); renderClients(); renderRequests(); renderReports();
    populateDropdowns();

    setTimeout(() => {
        loadSentNotifs();
        loadIndicators();
        loadNews();
        loadRateGuideUI();
        loadPaymentAccountsUI();
        loadTickets();
        if (isSuperAdmin) loadAdmins();
    }, 100);
}

async function loadClients() {
    const { data } = await apiFetch('/admin/clients');
    allClients = data.clients;
}

async function loadInvestments() {
    const { data } = await apiFetch('/admin/investments');
    if (allClients.length > 0) {
        const clientIds = new Set(allClients.map(c => c.id));
        allInvestments = data.investments.filter(i => clientIds.has(i.userId));
    } else {
        allInvestments = data.investments;
    }
}

async function loadRequests() {
    const { data } = await apiFetch('/admin/requests');
    allRequests = data.requests;
    const p = allRequests.filter(r => r.status === 'pending').length;
    const pb = document.getElementById('pendingBadge');
    pb.textContent = p; pb.style.display = p > 0 ? '' : 'none';
    document.getElementById('statPending').textContent = p;
}

// OVERVIEW
function renderOverview() {
    document.getElementById('statClients').textContent = allClients.length;
    document.getElementById('statInvestments').textContent = allInvestments.filter(i => i.status === 'active').length;
    const aum = allInvestments.filter(i => i.status === 'active' && pCur(i.productType) === 'NGN').reduce((s, i) => s + Number(i.principal || 0), 0);
    document.getElementById('statAUM').textContent = fmtCur(aum);
    const tbody = document.getElementById('ovReqBody');
    const recent = allRequests.slice(0, 5);
    if (!recent.length) { tbody.innerHTML = '<tr><td colspan="5" class="empty-state">No requests yet</td></tr>'; return; }
    tbody.innerHTML = recent.map(r => { const c = allClients.find(x => x.id === r.userId); const n = c ? `${c.firstName || ''} ${c.lastName || ''}`.trim() : r.userId; return `<tr><td>${n}</td><td>${bdg(r.type)}</td><td>${fmtCur(r.details?.amount ?? r.details?.netPayout ?? r.details?.principal ?? r.details?.rolloverAmount, r.details?.currency)}</td><td>${bdg(r.status)}</td><td>${fmtDate(r.createdAt)}</td></tr>`; }).join('');
}

// CLIENTS

// REPLACE WITH
function renderPastInvestments(data) {
    const container = document.getElementById('pastTableContainer');
    const section = document.getElementById('pastInvestmentsSection');
    if (!container) return;

    const allPastData = Array.isArray(data) ? data : (window._pastData || []);

    if (!allPastData.length) {
        if (section) section.style.display = 'none';
        return;
    }
    if (section) section.style.display = 'block';

    // Apply filter from dropdown
    const filterVal = document.getElementById('pastStatusFilter')?.value || '';
    const filtered = filterVal ? allPastData.filter(d => {
        if (filterVal === 'liquidated') return d.status === 'liquidation';
        if (filterVal === 'matured') return d.status === 'withdrawal';
        if (filterVal === 'rollover') return d.status === 'rollover_payout';
        return true;
    }) : allPastData;

    if (!filtered.length) {
        container.innerHTML = '<div class="empty-state" style="padding:2rem;text-align:center;color:var(--text-secondary);">No investments match the selected filter.</div>';
        return;
    }

    const STATUS_LABELS = { liquidation: 'Liquidated', withdrawal: 'Matured', rollover_payout: 'Rollover Payout' };
    const STATUS_COLORS = { liquidation: '#f5576c', withdrawal: '#16a34a', rollover_payout: '#0554a0' };
    const STATUS_BG = { liquidation: 'rgba(245,87,108,0.1)', withdrawal: 'rgba(22,163,74,0.1)', rollover_payout: 'rgba(5,84,160,0.1)' };
    const FEE_LABELS = { liquidation: 'Penalty + WHT', withdrawal: 'WHT (10%)', rollover_payout: 'WHT (10%)' };

    const rows = filtered.map(inv => {
        const sym = (inv.currency || 'NGN') === 'USD' ? '$' : '₦';
        const fmt2 = n => sym + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const statusLabel = STATUS_LABELS[inv.status] || inv.status;
        const statusColor = STATUS_COLORS[inv.status] || '#6b7a90';
        const statusBg = STATUS_BG[inv.status] || 'rgba(107,122,144,0.1)';
        const feeLabel = FEE_LABELS[inv.status] || '—';
        return `<tr>
            <td style="font-weight:600;color:var(--brand-navy)">${inv.clientName}</td>
            <td>${inv.product}</td>
            <td style="font-weight:600">${fmt2(inv.principal)}</td>
            <td style="color:var(--text-secondary)">${inv.rate ? Number(inv.rate).toFixed(2) + '%' : '—'}</td>
            <td style="color:var(--text-secondary);font-size:0.83rem">${inv.startDate || '—'}</td>
            <td style="font-weight:600">${inv.dateLiquidated || '—'}</td>
            <td style="color:#16a34a">${fmt2(inv.grossInterest)}</td>
            <td style="color:#f5576c">${inv.liquidationFee > 0 ? fmt2(inv.liquidationFee) : '—'}<br>
                <span style="font-size:0.7rem;color:var(--text-secondary)">${inv.liquidationFee > 0 ? feeLabel : ''}</span></td>
            <td style="font-weight:800;color:var(--brand-navy)">${fmt2(inv.netPayout)}</td>
            <td><span style="background:${statusBg};color:${statusColor};padding:2px 10px;border-radius:20px;font-size:0.75rem;font-weight:600;">${statusLabel}</span></td>
        </tr>`;
    }).join('');

    container.innerHTML = `
        <div class="card" style="padding:0;">
            <div class="table-wrap">
                <table>
                    <thead>
                        <tr>
                            <th>Client</th>
                            <th>Product</th>
                            <th>Principal</th>
                            <th>Rate</th>
                            <th>Start Date</th>
                            <th>Date Processed</th>
                            <th>Gross Interest</th>
                            <th>Fee / Deduction</th>
                            <th>Net Payout</th>
                            <th>Status</th>
                        </tr>
                    </thead>
                    <tbody>${rows}</tbody>
                </table>
            </div>
        </div>`;
}


function renderClients(filter = '') {
    let list = allClients;
    if (filter) { const q = filter.toLowerCase(); list = list.filter(c => `${c.firstName} ${c.lastName} ${c.email}`.toLowerCase().includes(q)); }
    const tbody = document.getElementById('clientsBody');
    if (!list.length) { tbody.innerHTML = '<tr><td colspan="7" class="empty-state">No clients found</td></tr>'; return; }
    tbody.innerHTML = list.map(c => {
        const inv = allInvestments.filter(i => i.userId === c.id).length;
        const ini = ((c.firstName || '?')[0] + (c.lastName || '?')[0]).toUpperCase();
        return `<tr><td><div style="display:flex;align-items:center;gap:0.6rem"><div class="c-avatar">${ini}</div><span style="font-weight:600">${c.firstName || ''} ${c.lastName || ''}</span></div></td><td style="color:var(--text-secondary)">${c.email || '—'}</td><td>${c.phone || '—'}</td><td><span class="badge bn">${inv}</span></td><td>${bdg(c.isActive ? 'active' : 'inactive')}</td><td>${fmtDate(c.createdAt)}</td><td><button class="btn btn-secondary btn-sm opanel" data-uid="${c.id}">View</button></td></tr>`;
    }).join('');
    tbody.querySelectorAll('.opanel').forEach(b => b.addEventListener('click', () => openPanel(b.dataset.uid)));
}
document.getElementById('clientSearch').addEventListener('input', e => renderClients(e.target.value));

function openPanel(uid) {
    const c = allClients.find(x => x.id === uid); if (!c) return;
    const invs = allInvestments.filter(i => i.userId === uid);
    const activeInvs = invs.filter(i => i.status === 'active');
    const pastInvs = invs.filter(i => i.status !== 'active');
    const nT = activeInvs.filter(i => pCur(i.productType) === 'NGN').reduce((s, i) => s + Number(i.principal || 0), 0);
    const uT = activeInvs.filter(i => pCur(i.productType) === 'USD').reduce((s, i) => s + Number(i.principal || 0), 0);

    const field = (label, value) => `
        <div style="background:#f8fafc;border-radius:10px;padding:0.65rem 0.75rem;border:1px solid var(--border-color)">
            <div style="font-size:0.68rem;color:var(--text-secondary);margin-bottom:0.2rem">${label}</div>
            <div style="font-weight:600;font-size:0.85rem;color:var(--brand-navy)">${value || '—'}</div>
        </div>`;

    const section = (title) => `
        <div style="font-family:'Sora',sans-serif;font-weight:700;color:var(--brand-navy);
             font-size:0.82rem;margin:1.25rem 0 0.6rem;padding-bottom:0.35rem;
             border-bottom:2px solid var(--brand-navy-light)">${title}</div>`;

    document.getElementById('panelBody').innerHTML = `
        <!-- Header -->
        <div style="display:flex;align-items:center;gap:0.85rem;margin-bottom:1.25rem">
            <div class="c-avatar" style="width:52px;height:52px;font-size:1.1rem">
                ${((c.firstName || '?')[0] + (c.lastName || '?')[0]).toUpperCase()}
            </div>
            <div>
                <div style="font-weight:700;font-size:1rem;color:var(--brand-navy)">${c.firstName || ''} ${c.lastName || ''}</div>
                <div style="font-size:0.82rem;color:var(--text-secondary)">${c.email || ''}</div>
                <div style="margin-top:0.3rem">${bdg(c.isActive ? 'active' : 'inactive')}</div>
            </div>
        </div>

        <!-- Portfolio Summary -->
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.6rem;margin-bottom:0.5rem">
            ${field('NGN Portfolio', fmtCur(nT))}
            ${field('USD Portfolio', fmtCur(uT, 'USD'))}
            ${field('Total Investments', invs.length)}
            ${field('Joined', fmtDate(c.createdAt))}
        </div>

        ${section('👤 Personal Information')}
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.6rem">
            ${field('First Name', c.firstName)}
            ${field('Middle Name', c.middleName)}
            ${field('Last Name', c.lastName)}
            ${field('Date of Birth', c.dateOfBirth)}
            ${field('Gender', c.gender)}
            ${field('Marital Status', c.maritalStatus)}
            ${field('Nationality', c.nationality)}
            ${field('Phone', c.phone)}
            <div style="grid-column:1/-1">${field('Address', c.address)}</div>
        </div>

        ${section('💼 Employment & Finance')}
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.6rem">
            ${field('Occupation', c.occupation)}
            ${field('Employment Status', c.employmentStatus)}
            ${field('Nature of Business', c.natureBusiness)}
            ${field('Annual Income', c.annualIncome ? fmtCur(c.annualIncome) : '—')}
        </div>

        ${section('🪪 Identity')}
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.6rem">
            ${field('ID Type', c.idType)}
            ${field('ID Number', c.idNumber)}
        </div>

        ${section('🏦 Settlement Bank')}
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.6rem">
            ${field('Bank Name', c.settlementBank?.bankName)}
            ${field('Account Number', c.settlementBank?.accountNumber)}
            ${field('Account Name', c.settlementBank?.accountName)}
            ${field('BVN', c.settlementBank?.bvn)}
        </div>

        ${section('👨‍👩‍👧 Next of Kin')}
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.6rem">
            ${field('Full Name', c.nokName)}
            ${field('Relationship', c.nokRelationship)}
            ${field('Phone', c.nokPhone)}
            <div style="grid-column:1/-1">${field('Address', c.nokAddress)}</div>
        </div>

        ${section(`📈 Active Investments (${activeInvs.length})`)}
        ${activeInvs.length ? activeInvs.map(inv => `
            <div class="inv-card">
                <div class="inv-card-top">
                    <span class="inv-card-name">${pLabel(inv.productType)}</span>${bdg(inv.status)}
                </div>
                <div class="inv-card-grid">
                    <div class="inv-card-item"><label>Principal</label><span>${fmtCur(inv.principal, pCur(inv.productType))}</span></div>
                    <div class="inv-card-item"><label>Rate</label><span>${inv.interestRate}%</span></div>
                    <div class="inv-card-item"><label>Start</label><span>${fmtDate(inv.startDate)}</span></div>
                    <div class="inv-card-item"><label>Maturity</label><span>${fmtDate(inv.maturityDate)}</span></div>
                </div>
            </div>`).join('') : '<div class="empty-state">No active investments</div>'}

        ${pastInvs.length ? `
            ${section(`Past Investments (${pastInvs.length})`)}
            ${pastInvs.map(inv => `
                <div class="inv-card" style="opacity:0.65;border-style:dashed">
                    <div class="inv-card-top">
                        <span class="inv-card-name">${pLabel(inv.productType)}</span>${bdg(inv.status)}
                    </div>
                    <div class="inv-card-grid">
                        <div class="inv-card-item"><label>Principal</label><span>${fmtCur(inv.principal, pCur(inv.productType))}</span></div>
                        <div class="inv-card-item"><label>Rate</label><span>${inv.interestRate}%</span></div>
                        <div class="inv-card-item"><label>Start</label><span>${fmtDate(inv.startDate)}</span></div>
                        <div class="inv-card-item"><label>Maturity</label><span>${fmtDate(inv.maturityDate)}</span></div>
                    </div>
                </div>`).join('')}` : ''}
    `;

    document.getElementById('panelTitle').textContent = `${c.firstName || ''} ${c.lastName || ''}`;
    // Remove existing buttons before adding new ones
    document.getElementById('exportClientBtn')?.remove();
    document.getElementById('deleteClientBtn')?.remove();

    document.getElementById('panelClose').insertAdjacentHTML('beforebegin', `
    <button id="exportClientBtn" style="background:rgba(22,163,74,0.1);color:#15803d;border:1px solid rgba(22,163,74,0.3);border-radius:8px;padding:0.4rem 0.85rem;font-size:0.8rem;font-weight:600;cursor:pointer;margin-right:0.5rem;">⬇ Export</button>
    <button id="deleteClientBtn" style="background:rgba(245,87,108,0.1);color:#f5576c;border:1px solid rgba(245,87,108,0.3);border-radius:8px;padding:0.4rem 0.85rem;font-size:0.8rem;font-weight:600;cursor:pointer;" data-uid="${uid}">🗑 Delete Client</button>
`);
    document.getElementById('deleteClientBtn').addEventListener('click', () => deleteClient(uid, c));
    document.getElementById('exportClientBtn').addEventListener('click', () => exportClientProfile(uid));
    document.getElementById('deleteClientBtn').addEventListener('click', () => deleteClient(uid, c));
    document.getElementById('clientPanel').classList.add('open');
    document.getElementById('panelOverlay').classList.add('show');
}
document.getElementById('panelClose').addEventListener('click', closePanel);
document.getElementById('panelOverlay').addEventListener('click', closePanel);
function closePanel() {
    document.getElementById('clientPanel').classList.remove('open');
    document.getElementById('panelOverlay').classList.remove('show');
    document.getElementById('deleteClientBtn')?.remove();
    document.getElementById('exportClientBtn')?.remove();
}

function exportClientProfile(uid) {
    const c = allClients.find(x => x.id === uid);
    if (!c) return;
    const invs = allInvestments.filter(i => i.userId === uid);

    // ── Profile sheet ──
    const profile = [
        ['CLIENT PROFILE'],
        [],
        ['PERSONAL INFORMATION'],
        ['First Name', c.firstName || ''],
        ['Middle Name', c.middleName || ''],
        ['Last Name', c.lastName || ''],
        ['Email', c.email || ''],
        ['Phone', c.phone || ''],
        ['Date of Birth', c.dateOfBirth || ''],
        ['Gender', c.gender || ''],
        ['Marital Status', c.maritalStatus || ''],
        ['Nationality', c.nationality || ''],
        ['Address', c.address || ''],
        [],
        ['EMPLOYMENT & FINANCE'],
        ['Occupation', c.occupation || ''],
        ['Employment Status', c.employmentStatus || ''],
        ['Nature of Business', c.natureBusiness || ''],
        ['Annual Income', c.annualIncome || ''],
        [],
        ['IDENTITY'],
        ['ID Type', c.idType || ''],
        ['ID Number', c.idNumber || ''],
        [],
        ['SETTLEMENT BANK'],
        ['Bank Name', c.settlementBank?.bankName || ''],
        ['Account Number', c.settlementBank?.accountNumber || ''],
        ['Account Name', c.settlementBank?.accountName || ''],
        ['BVN', c.settlementBank?.bvn || ''],
        [],
        ['NEXT OF KIN'],
        ['Full Name', c.nokName || ''],
        ['Relationship', c.nokRelationship || ''],
        ['Phone', c.nokPhone || ''],
        ['Address', c.nokAddress || ''],
        [],
        ['ACCOUNT'],
        ['Status', c.isActive ? 'Active' : 'Inactive'],
        ['Joined', fmtDate(c.createdAt)],
    ];

    // ── Investments sheet ──
    const invHeaders = ['Product', 'Currency', 'Principal', 'Rate (%)', 'Start Date', 'Maturity Date', 'Status'];
    const invRows = invs.map(i => [
        pLabel(i.productType),
        pCur(i.productType),
        Number(i.principal || 0).toFixed(2),
        Number(i.interestRate || 0).toFixed(2),
        fmtDate(i.startDate),
        fmtDate(i.maturityDate),
        i.status || '—'
    ]);

    // ── Build CSV with two sections ──
    const profileCsv = profile.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const invCsv = [invHeaders, ...invRows].map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const fullCsv = profileCsv + '\n\nINVESTMENTS\n' + invCsv;

    const blob = new Blob([fullCsv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const name = `${c.firstName || ''}_${c.lastName || ''}`.trim().replace(/\s+/g, '_');
    a.href = url;
    a.download = `STIAM_Client_${name}_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast(`Profile exported for ${c.firstName || ''} ${c.lastName || ''}`, 'success');
}
async function deleteClient(uid, c) {
    const name = `${c.firstName || ''} ${c.lastName || ''}`.trim();
    if (!confirm(`Are you sure you want to delete ${name}?\n\nThis will permanently delete their account and cannot be undone.`)) return;

    try {
        // Delete user Firestore document
        await apiFetch(`/admin/clients/${uid}`, { method: 'DELETE' });

        // Remove from local state immediately
        allClients = allClients.filter(x => x.id !== uid);
        closePanel();
        renderClients();
        renderOverview();
        toast(`${name} has been deactivated. Note: their login account still exists — contact your Firebase admin to fully delete it.`, 'info');
    } catch (e) {
        toast('Error deleting client: ' + e.message, 'error');
    }
}
// REQUESTS
function renderRequests() {
    const sf = document.getElementById('reqStatus').value, tf = document.getElementById('reqType').value;
    let list = allRequests;
    if (sf) list = list.filter(r => r.status === sf); if (tf) list = list.filter(r => r.type === tf);
    const tbody = document.getElementById('requestsBody');
    if (!list.length) { tbody.innerHTML = '<tr><td colspan="7" class="empty-state">No requests found</td></tr>'; return; }
    tbody.innerHTML = list.map(r => {
        const c = allClients.find(x => x.id === r.userId); const n = c ? `${c.firstName || ''} ${c.lastName || ''}`.trim() : r.userId;
        return `<tr><td style="font-weight:600">${n}</td><td>${bdg(r.type)}</td><td>${pLabel(r.details?.productType)}</td><td>${fmtCur(r.details?.amount ?? r.details?.netPayout ?? r.details?.principal ?? r.details?.rolloverAmount, r.details?.currency)}</td><td>${bdg(r.status)}</td><td>${fmtDate(r.createdAt)}</td><td><button class="btn btn-secondary btn-sm view-req" data-id="${r.id}">View</button></td></tr>`;
    }).join('');
    tbody.querySelectorAll('.view-req').forEach(b => b.addEventListener('click', () => openReqModal(b.dataset.id)));
}
['reqStatus', 'reqType'].forEach(id => document.getElementById(id).addEventListener('change', renderRequests));

function openReqModal(id) {
    selectedReqId = id;
    const r = allRequests.find(x => x.id === id);
    if (!r) return;

    const c = allClients.find(x => x.id === r.userId);
    const n = c ? `${c.firstName || ''} ${c.lastName || ''}`.trim() : r.userId;

    // Set title based on status
    if (r.status === 'pending') {
        document.getElementById('reqModalTitle').textContent = 'Review Request';
    } else if (r.status === 'approved') {
        document.getElementById('reqModalTitle').textContent = 'Approved Request';
    } else {
        document.getElementById('reqModalTitle').textContent = 'Rejected Request';
    }

    // Build receipt section for new_investment requests
    let receiptHtml = '';
    if (r.type === 'new_investment' && r.details?.receiptURL) {
        const isImage = r.details.receiptFileType && r.details.receiptFileType.startsWith('image/');
        const isPDF = r.details.receiptFileType === 'application/pdf';
        receiptHtml = `
        <div style="margin-bottom:1rem;">
            <div style="font-size:0.82rem;font-weight:600;color:var(--text-primary);margin-bottom:0.5rem;">📎 Payment Receipt</div>
            ${isImage ? `<img src="${r.details.receiptURL}" alt="Receipt" style="width:100%;border-radius:10px;border:1px solid var(--border-color);max-height:350px;object-fit:contain;background:#f8fafc;">` : ''}
            ${isPDF ? `<div style="background:#f8fafc;border:1px solid var(--border-color);border-radius:10px;padding:1rem;text-align:center;"><span style="font-size:1.5rem;">📄</span><div style="font-size:0.85rem;font-weight:600;margin-top:0.4rem;">${r.details.receiptFileName || 'Receipt PDF'}</div></div>` : ''}
            <a href="${r.details.receiptURL}" target="_blank" style="display:inline-flex;align-items:center;gap:0.4rem;margin-top:0.5rem;font-size:0.82rem;color:var(--brand-orange);font-weight:600;text-decoration:none;">↗ View / Download Receipt</a>
        </div>`;
    } else if (r.type === 'new_investment') {
        receiptHtml = `<div style="background:#fff8f0;border:1px solid #fed7aa;border-radius:10px;padding:0.75rem;margin-bottom:1rem;font-size:0.82rem;color:#c2410c;">⚠️ No payment receipt attached to this request.</div>`;
    }

    // Extra details for new_investment
    // Extra details block
    let extraHtml = '';

    if (r.type === 'new_investment' && r.details) {
        const d = r.details;
        const startDate = d.preferredStartDate || null;
        const maturityDate = (() => {
            if (!startDate || !d.tenure) return null;
            const end = new Date(startDate);
            end.setDate(end.getDate() + Number(d.tenure));
            return end.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
        })();
        const rate = pRate(d.productType, d.amount, d.tenure);
        const interest = d.amount && rate && d.tenure
            ? Number(d.amount) * rate / 100 / 365 * Number(d.tenure)
            : 0;
        const maturityValue = Number(d.amount || 0) + interest;
        const currency = pCur(d.productType);

        extraHtml = `
                <div style="margin-bottom:1rem;">
                    <div style="font-size:0.82rem;font-weight:700;color:var(--brand-navy);margin-bottom:0.75rem;">💼 New Investment Details</div>
                    <div style="background:#f8fafc;border-radius:10px;padding:1rem;border:1px solid var(--border-color);display:grid;grid-template-columns:1fr 1fr;gap:0.75rem;font-size:0.85rem;">
                        <div><div style="color:var(--text-secondary);font-size:0.72rem">Principal Amount</div><div style="font-weight:700;color:var(--brand-navy)">${fmtCur(d.amount, currency)}</div></div>
                        <div><div style="color:var(--text-secondary);font-size:0.72rem">Tenor</div><div style="font-weight:600">${d.tenure ? d.tenure + ' days' : '—'}</div></div>
                        <div><div style="color:var(--text-secondary);font-size:0.72rem">Interest Rate</div><div style="font-weight:600">${rate ? rate + '% p.a.' : '—'}</div></div>
                        <div><div style="color:var(--text-secondary);font-size:0.72rem">Start Date</div><div style="font-weight:600">${startDate || '—'}</div></div>
                        <div><div style="color:var(--text-secondary);font-size:0.72rem">Maturity Date</div><div style="font-weight:600">${maturityDate || '—'}</div></div>
                        <div><div style="color:var(--text-secondary);font-size:0.72rem">Interest at Maturity</div><div style="font-weight:600;color:#16a34a">+${fmtCur(interest, currency)}</div></div>
                        <div style="grid-column:1/-1;background:rgba(246,134,52,0.08);border-radius:8px;padding:0.75rem;border:1px solid rgba(246,134,52,0.2);">
                            <div style="color:var(--text-secondary);font-size:0.72rem;margin-bottom:0.2rem;">💰 Full Amount at Maturity</div>
                            <div style="font-weight:800;font-size:1rem;color:var(--brand-orange)">${fmtCur(maturityValue, currency)}</div>
                        </div>
                        ${d.notes ? `<div style="grid-column:1/-1"><div style="color:var(--text-secondary);font-size:0.72rem">Client Notes</div><div style="font-weight:600">${d.notes}</div></div>` : ''}
                    </div>
                </div>`;
    }

    if ((r.type === 'liquidation' || r.type === 'withdrawal') && r.details) {
        const d = r.details;
        const isEarly = r.type === 'liquidation';
        const grossInterest = Number(d.interestEarned || 0);
        const penaltyAmt = Number(d.penalty || 0);
        const interestAfterPenalty = parseFloat((grossInterest - penaltyAmt).toFixed(2));
        const wht = Number(d.withholdingTax) || parseFloat((interestAfterPenalty * 0.10).toFixed(2));
        const netInterest = parseFloat((interestAfterPenalty - wht).toFixed(2));
        const principalAmt = Number(d.principal || 0);
        const totalPayout = parseFloat((principalAmt + netInterest).toFixed(2));

        extraHtml = `
        <div style="margin-bottom:1rem;">
            <div style="font-size:0.82rem;font-weight:700;color:var(--brand-navy);margin-bottom:0.75rem;">
                ${isEarly ? '⚠️ Early Liquidation Details' : '💸 Withdrawal Details'}
            </div>
            <div style="background:#f8fafc;border-radius:10px;padding:1rem;border:1px solid var(--border-color);font-size:0.85rem;">
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.75rem;margin-bottom:0.75rem;">
                    <div>
                        <div style="color:var(--text-secondary);font-size:0.72rem">Principal Amount</div>
                        <div style="font-weight:700;color:var(--brand-navy)">${fmtCur(principalAmt, d.currency)}</div>
                    </div>
                    <div>
                        <div style="color:var(--text-secondary);font-size:0.72rem">Gross Interest Earned</div>
                        <div style="font-weight:600;color:#16a34a">+${fmtCur(grossInterest, d.currency)}</div>
                    </div>
                    ${isEarly ? `
                    <div>
                        <div style="color:var(--text-secondary);font-size:0.72rem">Early Liquidation Penalty (25% of interest)</div>
                        <div style="font-weight:600;color:#f5576c">\u2212${fmtCur(penaltyAmt, d.currency)}</div>
                    </div>
                    <div>
                        <div style="color:var(--text-secondary);font-size:0.72rem">Interest After Penalty</div>
                        <div style="font-weight:600;color:#374151">${fmtCur(interestAfterPenalty, d.currency)}</div>
                    </div>
                    ` : ''}
                    <div>
                        <div style="color:var(--text-secondary);font-size:0.72rem">Withholding Tax — 10% of ${isEarly ? 'post-penalty' : 'gross'} interest</div>
                        <div style="font-weight:600;color:#f5576c">\u2212${fmtCur(wht, d.currency)}</div>
                    </div>
                    <div>
                        <div style="color:var(--text-secondary);font-size:0.72rem">Net Interest (after all deductions)</div>
                        <div style="font-weight:600;color:#374151">${fmtCur(netInterest, d.currency)}</div>
                    </div>
                </div>
                <div style="border-top:1px dashed #d1d9e6;margin:0.5rem 0 0.75rem;"></div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.75rem;margin-bottom:0.75rem;">
                    <div>
                        <div style="color:var(--text-secondary);font-size:0.72rem">Payout Account</div>
                        <div style="font-weight:600">${d.bankAccount || '—'}</div>
                    </div>
                    <div>
                        <div style="color:var(--text-secondary);font-size:0.72rem">Bank Name</div>
                        <div style="font-weight:600">${d.bankName || '—'}</div>
                    </div>
                    <div>
                        <div style="color:var(--text-secondary);font-size:0.72rem">Account Name</div>
                        <div style="font-weight:600">${d.accountName || '—'}</div>
                    </div>
                </div>
                <div style="background:rgba(34,197,94,0.08);border-radius:8px;padding:0.75rem;border:1px solid rgba(34,197,94,0.2);">
                    <div style="color:var(--text-secondary);font-size:0.72rem;margin-bottom:0.2rem;">✅ Total Payout to Client (Principal + Net Interest)</div>
                    <div style="font-weight:800;font-size:1rem;color:#16a34a">${fmtCur(totalPayout, d.currency)}</div>
                </div>
            </div>
        </div>`;
    }


    // Build rollover details block
    let rolloverHtml = '';
    if (r.type === 'rollover' && r.details) {
        const d = r.details;
        const rolloverTypeLabels = { both: '🔄 Principal + Interest', principal: '🔄 Principal Only', interest: '🔄 Interest Only' };
        const rolloverLabel = rolloverTypeLabels[d.rolloverType] || d.rolloverType;

        // Dynamically calculate expected interest for the NEW rolled-over investment
        const newRate = pRate(d.productType, d.rolloverAmount, d.tenor);
        const newInterest = d.rolloverAmount && newRate && d.tenor
            ? Number(d.rolloverAmount) * newRate / 100 / 365 * Number(d.tenor)
            : 0;
        const newMaturityValue = Number(d.rolloverAmount || 0) + newInterest;

        // 🚀 CALCULATE NEW START AND END DATES
        const startDate = d.preferredStartDate ? new Date(d.preferredStartDate) : new Date();
        const maturityDate = new Date(startDate);
        maturityDate.setDate(maturityDate.getDate() + Number(d.tenor || 365));

        // Helper to format dates cleanly
        const formatDate = (date) => {
            return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
        };

        rolloverHtml = `
        <div style="margin-bottom:1rem;">
            <div style="font-size:0.82rem;font-weight:700;color:var(--brand-navy);margin-bottom:0.75rem;">🔄 Rollover & New Investment Details</div>
            <div style="background:#f8fafc;border-radius:10px;padding:1rem;border:1px solid var(--border-color);display:grid;grid-template-columns:1fr 1fr;gap:0.75rem;font-size:0.85rem;">
                
                <div><div style="color:var(--text-secondary);font-size:0.72rem">Rollover Type</div><div style="font-weight:700;color:var(--brand-navy)">${rolloverLabel}</div></div>
                <div><div style="color:var(--text-secondary);font-size:0.72rem">Preferred Start</div><div style="font-weight:600">${d.preferredStartDate || '—'}</div></div>
                <div><div style="color:var(--text-secondary);font-size:0.72rem">Original Principal</div><div style="font-weight:600">${fmtCur(d.originalPrincipal, d.currency)}</div></div>
                <div><div style="color:var(--text-secondary);font-size:0.72rem">Interest Earned</div><div style="font-weight:600">${fmtCur(d.interestEarned, d.currency)}</div></div>
                
                <div style="grid-column:1/-1;border-top:1px dashed var(--border-color);margin:0.25rem 0;padding-top:0.5rem;"></div>
                
                <div><div style="color:var(--text-secondary);font-size:0.72rem">New Principal (Rollover Amt)</div><div style="font-weight:700;color:var(--brand-navy)">${fmtCur(d.rolloverAmount, d.currency)}</div></div>
                <div><div style="color:var(--text-secondary);font-size:0.72rem">New Tenor</div><div style="font-weight:600">${d.tenor ? d.tenor + ' days' : '—'}</div></div>

                <div><div style="color:var(--text-secondary);font-size:0.72rem">New Start Date</div><div style="font-weight:600;color:var(--brand-navy)">${formatDate(startDate)}</div></div>
                <div><div style="color:var(--text-secondary);font-size:0.72rem">New End Date</div><div style="font-weight:600;color:var(--brand-navy)">${formatDate(maturityDate)}</div></div>
                
                <div><div style="color:var(--text-secondary);font-size:0.72rem">New Interest Rate</div><div style="font-weight:600">${newRate ? newRate + '% p.a.' : '—'}</div></div>
                <div><div style="color:var(--text-secondary);font-size:0.72rem">New Interest at Maturity</div><div style="font-weight:600;color:#16a34a">+${fmtCur(newInterest, d.currency)}</div></div>
                
                <div style="grid-column:1/-1;background:rgba(246,134,52,0.08);border-radius:8px;padding:0.75rem;border:1px solid rgba(246,134,52,0.2);">
                    <div style="color:var(--text-secondary);font-size:0.72rem;margin-bottom:0.2rem;">💰 Total Value at New Maturity</div>
                    <div style="font-weight:800;font-size:1rem;color:var(--brand-orange)">${fmtCur(newMaturityValue, d.currency)}</div>
                </div>
                
               ${d.payoutAmount > 0 ? `
<div style="grid-column:1/-1;border-top:1px dashed var(--border-color);margin:0.25rem 0;padding-top:0.5rem;"></div>

${d.withholdingTax > 0 ? `
<div><div style="color:var(--text-secondary);font-size:0.72rem">Gross Interest ${d.rolloverType === 'principal' ? 'Paid Out' : 'Rolled Over'}</div><div style="font-weight:600;color:#16a34a">+${fmtCur(d.grossInterestPayout || d.interestEarned, d.currency)}</div></div>
<div><div style="color:var(--text-secondary);font-size:0.72rem">WHT Deducted (10% on interest)</div><div style="font-weight:600;color:#f5576c">−${fmtCur(d.withholdingTax, d.currency)}</div></div>
` : ''}

<div style="grid-column:1/-1;background:rgba(34,197,94,0.08);border-radius:8px;padding:0.75rem;border:1px solid rgba(34,197,94,0.2);">
    <div style="color:var(--text-secondary);font-size:0.72rem;margin-bottom:0.2rem;">💸 Net Payout to Client${d.rolloverType === 'principal' ? ' (after WHT)' : ''}</div>
    <div style="font-weight:800;font-size:1rem;color:#16a34a">${fmtCur(d.payoutAmount, d.currency)}</div>
</div>
<div><div style="color:var(--text-secondary);font-size:0.72rem">Payout Account</div><div style="font-weight:600">${d.bankAccount || '—'}</div></div>
<div><div style="color:var(--text-secondary);font-size:0.72rem">Bank Name</div><div style="font-weight:600">${d.bankName || '—'}</div></div>
<div><div style="color:var(--text-secondary);font-size:0.72rem">Account Name</div><div style="font-weight:600">${d.accountName || '—'}</div></div>` : ''}
            </div>
        </div>`;
    }

    document.getElementById('reqModalBody').innerHTML = `
                <div style="background:#f8fafc;border-radius:12px;padding:1.25rem;margin-bottom:1rem">
                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.75rem;font-size:0.875rem">
                        <div><div style="color:var(--text-secondary);font-size:0.72rem">Client</div><div style="font-weight:600">${n}</div></div>
                        <div><div style="color:var(--text-secondary);font-size:0.72rem">Type</div><div style="font-weight:600">${r.type}</div></div>
                        <div><div style="color:var(--text-secondary);font-size:0.72rem">Product</div><div style="font-weight:600">${pLabel(r.details?.productType)}</div></div>
                        <div><div style="color:var(--text-secondary);font-size:0.72rem">Amount</div><div style="font-weight:600">${fmtCur(r.details?.amount ?? r.details?.rolloverAmount ?? r.details?.netPayout ?? r.details?.principal, r.details?.currency)}</div></div>
                    </div>
                </div>
                ${rolloverHtml}
                ${extraHtml}
                ${receiptHtml}
                <div class="fg"><label>Admin Note (optional)</label><textarea id="adminNote" placeholder="Add a note..."></textarea></div>`;

    // Show/hide action buttons based on status
    const approveBtn = document.getElementById('approveBtn');
    const rejectBtn = document.getElementById('rejectBtn');
    const cancelBtn = document.getElementById('reqModalCancel');

    if (r.status === 'pending') {
        approveBtn.style.display = 'inline-flex';
        rejectBtn.style.display = 'inline-flex';
        approveBtn.disabled = false;
        rejectBtn.disabled = false;
        approveBtn.textContent = 'Approve';
        cancelBtn.textContent = 'Cancel';
        approveBtn.onclick = () => processReq('approved');
        rejectBtn.onclick = () => processReq('rejected');
    } else {
        approveBtn.style.display = 'none';
        rejectBtn.style.display = 'none';
        cancelBtn.textContent = 'Close';
    }

    document.getElementById('reqModal').classList.add('show');
}
['reqModalClose', 'reqModalCancel'].forEach(id => document.getElementById(id).addEventListener('click', () => document.getElementById('reqModal').classList.remove('show')));
// Helper to send notifications to Firestore
async function sendNotification(userId, title, message) {
    try {
        await apiFetch('/admin/notifications', {
            method: 'POST',
            body: JSON.stringify({ recipient: userId, title, message, type: 'info' })
        });
    } catch (e) { console.warn('Notification failed:', e); }
}
// UPDATED processReq function
async function processReq(status) {
    if (!selectedReqId) return;
    const approveBtn = document.getElementById('approveBtn');
    const rejectBtn = document.getElementById('rejectBtn');

    // Disable buttons immediately to prevent double-clicking
    if (approveBtn) approveBtn.disabled = true;
    if (rejectBtn) rejectBtn.disabled = true;

    // Optional: Visual feedback
    const originalText = status === 'approved' ? approveBtn.textContent : rejectBtn.textContent;
    if (status === 'approved') approveBtn.textContent = 'Processing...';
    try {
        const req = allRequests.find(r => r.id === selectedReqId); // ✅ ONLY ONE DECLARATION
        if (!req) {
            toast('Request not found', 'error');
            if (approveBtn) approveBtn.disabled = false;
            if (rejectBtn) rejectBtn.disabled = false;
            return;
        }





        const note = document.getElementById('adminNote')?.value || '';
        const endpoint = status === 'approved'
            ? `/admin/requests/${selectedReqId}/approve`
            : `/admin/requests/${selectedReqId}/reject`;

        await apiFetch(endpoint, {
            method: 'PATCH',
            body: JSON.stringify({ adminNote: note })
        });

        allRequests = allRequests.map(r => r.id === selectedReqId ? { ...r, status } : r);
        document.getElementById('reqModal').classList.remove('show');
        await loadRequests();
        await loadInvestments();
        renderRequests();
        renderOverview();
        toast(`Request ${status}`, status === 'approved' ? 'success' : 'error');

    } catch (e) {
        console.error('Process request error:', e);
        toast('Error: ' + e.message, 'error');
        // ---  Re-enable buttons so the user can try again on failure
        if (approveBtn) {
            approveBtn.disabled = false;
            approveBtn.textContent = 'Approve';
        }
        if (rejectBtn) rejectBtn.disabled = false;
    }
}


// ADD INVESTMENT
function populateDropdowns() {
    const s = document.getElementById('invClient'); const ns = document.getElementById('notifRecipient');
    s.innerHTML = '<option value="">Select client</option>' + allClients.map(c => `<option value="${c.id}">${c.firstName || ''} ${c.lastName || ''} (${c.email})</option>`).join('');
    ns.innerHTML = '<option value="broadcast">📢 Broadcast to ALL clients</option>' + allClients.map(c => `<option value="${c.id}">${c.firstName || ''} ${c.lastName || ''}</option>`).join('');
}
document.getElementById('invProduct').addEventListener('change', function () { const t = this.value; const principal = parseFloat(document.getElementById('invPrincipal').value) || 0; const tenure = parseInt(document.getElementById('invTenure').value) || 0; document.getElementById('invRate').value = t ? pRate(t, principal, tenure) : ''; document.getElementById('invTenureHint').textContent = t ? `Range: ${pHint(t)}` : ''; document.getElementById('invRef').value = genRef(); updateMaturity(); });
['invStart', 'invTenure', 'invPrincipal'].forEach(id => document.getElementById(id).addEventListener('input', function () { const product = document.getElementById('invProduct').value; if (product === 'fixed_income_note') { const principal = parseFloat(document.getElementById('invPrincipal').value) || 0; const tenure = parseInt(document.getElementById('invTenure').value) || 0; if (principal > 0 && tenure > 0) { document.getElementById('invRate').value = pRate(product, principal, tenure); } } updateMaturity(); }));
function updateMaturity() {
    const start = document.getElementById('invStart').value, tenure = parseInt(document.getElementById('invTenure').value);
    if (start && tenure > 0) { const d = new Date(start); d.setDate(d.getDate() + tenure); document.getElementById('invMaturity').value = d.toISOString().split('T')[0]; const rate = parseFloat(document.getElementById('invRate').value) || 0, principal = parseFloat(document.getElementById('invPrincipal').value) || 0, preview = document.getElementById('invPreview'); if (principal > 0 && rate > 0) { const interest = principal * rate / 100 / 365 * tenure, cur = pCur(document.getElementById('invProduct').value); preview.style.display = 'block'; preview.innerHTML = `<strong>Preview:</strong> ${fmtCur(principal, cur)} at ${rate}% for ${tenure} days → <strong>Interest: ${fmtCur(interest, cur)}</strong> → <strong>Maturity Value: ${fmtCur(principal + interest, cur)}</strong>`; } else { document.getElementById('invPreview').style.display = 'none'; } } else { document.getElementById('invMaturity').value = ''; document.getElementById('invPreview').style.display = 'none'; }
}
document.getElementById('createInvBtn').addEventListener('click', async () => {
    const uid = document.getElementById('invClient').value, product = document.getElementById('invProduct').value, principal = parseFloat(document.getElementById('invPrincipal').value), tenure = parseInt(document.getElementById('invTenure').value), rate = parseFloat(document.getElementById('invRate').value), startVal = document.getElementById('invStart').value, matVal = document.getElementById('invMaturity').value, ref = document.getElementById('invRef').value;
    if (!uid || !product || !principal || !tenure || !rate || !startVal) { toast('Please fill all required fields', 'error'); return; }
    const btn = document.getElementById('createInvBtn');
    btn.disabled = true; btn.textContent = 'Creating…';
    try {
        await apiFetch('/admin/investments', {
            method: 'POST',
            body: JSON.stringify({
                userId: uid, productType: product, principal, interestRate: rate,
                startDate: startVal, maturityDate: matVal, reference: ref
            })
        });
        toast('Investment created!', 'success');
        await loadInvestments();
        document.getElementById('resetInvBtn').click();
    } catch (e) { toast('Error: ' + e.message, 'error'); }
    finally { btn.disabled = false; btn.textContent = 'Create Investment'; }
});
document.getElementById('resetInvBtn').addEventListener('click', () => { ['invClient', 'invProduct'].forEach(id => document.getElementById(id).selectedIndex = 0);['invPrincipal', 'invTenure', 'invStart', 'invMaturity', 'invRate', 'invRef'].forEach(id => document.getElementById(id).value = ''); document.getElementById('invTenureHint').textContent = ''; document.getElementById('invPreview').style.display = 'none'; });

// NOTIFICATIONS
document.getElementById('sendNotifBtn').addEventListener('click', async () => {
    const recipient = document.getElementById('notifRecipient').value;
    const type = document.getElementById('notifType').value;
    const title = document.getElementById('notifTitle').value.trim();
    const message = document.getElementById('notifMessage').value.trim();
    if (!title || !message) { toast('Title and message required', 'error'); return; }
    const btn = document.getElementById('sendNotifBtn');
    btn.disabled = true; btn.textContent = 'Sending…';
    try {
        await apiFetch('/admin/notifications', {
            method: 'POST',
            body: JSON.stringify({ recipient, type, title, message })
        });
        toast(`Sent to ${recipient === 'broadcast' ? 'all clients' : '1 client'}`, 'success');
        document.getElementById('notifTitle').value = '';
        document.getElementById('notifMessage').value = '';
        loadSentNotifs();
    } catch (e) { toast('Error: ' + e.message, 'error'); }
    finally { btn.disabled = false; btn.textContent = 'Send Notification'; }
});
async function loadSentNotifs() {
    try {
        const { data } = await apiFetch('/admin/notifications');
        const docs = data.notifications;
        const tbody = document.getElementById('sentNotifBody');
        if (!docs.length) { tbody.innerHTML = '<tr><td colspan="4" class="empty-state">No notifications sent yet</td></tr>'; return; }
        tbody.innerHTML = docs.map(n => {
            const c = allClients.find(x => x.id === n.userId);
            const r = c ? `${c.firstName || ''} ${c.lastName || ''}`.trim() : (n.userId === null ? 'All clients' : '—');
            return `<tr><td>${r}</td><td style="font-weight:500">${n.title}</td><td>${bdg(n.type || 'info', 'bn')}</td><td>${fmtDate(n.createdAt)}</td></tr>`;
        }).join('');
    } catch (e) { console.error('loadSentNotifs error:', e); }
}

// ══ AGING SHEET ══════════════════════════════════════════════════════
const WHT_RATE = 0.10;

function calcMaturityPayout(inv) {
    const principal = Number(inv.principal || 0);
    const rate = Number(inv.interestRate || 0) / 100;
    const start = parseDate(inv.startDate);
    const maturity = parseDate(inv.maturityDate);
    if (!start || !maturity) return { grossInterest: 0, wht: 0, netInterest: 0, totalPayout: principal };
    const days = Math.max(0, Math.round((maturity - start) / 86400000));
    const grossInterest = principal * rate * days / 365;
    const wht = grossInterest * WHT_RATE;
    const netInterest = grossInterest - wht;
    return { grossInterest, wht, netInterest, totalPayout: principal + netInterest, days };
}

function daysUntilMaturity(inv) {
    const mat = parseDate(inv.maturityDate);
    if (!mat) return null;
    return Math.round((mat - new Date()) / 86400000);
}

function agingBucket(daysLeft) {
    if (daysLeft === null) return 'beyond';
    if (daysLeft < 0) return 'overdue';
    if (daysLeft <= 7) return '7';
    if (daysLeft <= 30) return '30';
    if (daysLeft <= 90) return '90';
    if (daysLeft <= 180) return '180';
    return 'beyond';
}

function bucketColor(bucket) {
    if (bucket === 'overdue' || bucket === '7') return '#f5576c';
    if (bucket === '30') return '#f68634';
    if (bucket === '90') return '#eab308';
    return '#16a34a';
}
function getClientName(userId) {
    const c = allClients.find(x => x.id === userId);
    return c ? `${c.firstName || ''} ${c.lastName || ''}`.trim() : '—';
}

function renderReports() {
    const today = new Date();
    // Build set of investment IDs that have already been paid out (approved withdrawal/liquidation)
    const paidOutInvestmentIds = new Set(
        allRequests
            .filter(r => r.status === 'approved' && ['withdrawal', 'liquidation', 'rollover'].includes(r.type))
            .map(r => r.investmentId)
            .filter(Boolean)
    );

    const relevantInvs = allInvestments.filter(i => {
        // Never include investments that have been paid out
        if (paidOutInvestmentIds.has(i.id)) return false;
        if (i.status === 'active') return true;
        if (i.status === 'matured') {
            const mat = parseDate(i.maturityDate);
            return mat && (today - mat) / 86400000 <= 90;
        }
        return false;
    });

    const activeOnly = allInvestments.filter(i => i.status === 'active');
    const ngnAUM = activeOnly.filter(i => pCur(i.productType) === 'NGN').reduce((s, i) => s + Number(i.principal || 0), 0);
    const usdAUM = activeOnly.filter(i => pCur(i.productType) === 'USD').reduce((s, i) => s + Number(i.principal || 0), 0);
    const uniqueClientIds = new Set(activeOnly.map(i => i.userId));
    const avgRate = activeOnly.length ? (activeOnly.reduce((s, i) => s + Number(i.interestRate || 0), 0) / activeOnly.length).toFixed(1) : 0;
    const totalNetPayout = relevantInvs.reduce((s, i) => { const { totalPayout } = calcMaturityPayout(i); return s + (pCur(i.productType) === 'NGN' ? totalPayout : 0); }, 0);
    const due30 = relevantInvs.filter(i => { const d = daysUntilMaturity(i); return d !== null && d >= 0 && d <= 30; });
    const due30Total = due30.reduce((s, i) => { const { totalPayout } = calcMaturityPayout(i); return s + (pCur(i.productType) === 'NGN' ? totalPayout : 0); }, 0);

    document.getElementById('agNGN').textContent = fmtCur(ngnAUM);
    document.getElementById('agUSD').textContent = fmtCur(usdAUM, 'USD');
    document.getElementById('agClients').textContent = uniqueClientIds.size;
    document.getElementById('agAvgRate').textContent = avgRate + '%';
    document.getElementById('agTotalPayout').textContent = fmtCur(totalNetPayout);
    document.getElementById('ag30Days').textContent = fmtCur(due30Total) + (due30.length ? ` (${due30.length})` : '');

    window._agingData = relevantInvs;
    populateAgBucket();
    renderAgingTable();
    const PNAMES = { money_market_note: 'Money Market Note', fixed_income_note: 'Fixed Income Note', dollar_note: 'Dollar Note' };
    const pastData = allRequests
        .filter(r =>
            r.status === 'approved' && (
                r.type === 'liquidation' ||
                r.type === 'withdrawal' ||
                (r.type === 'rollover' && Number(r.details?.payoutAmount || 0) > 0)
            )
        )
        .map(r => {
            const inv = allInvestments.find(i => i.id === r.investmentId) || {};
            const d = r.details || {};
            const processedDate = fmtDate(r.processedAt || r.updatedAt || r.createdAt);

            if (r.type === 'rollover') {
                const grossInterest = Number(d.interestEarned || 0);
                const wht = Number(d.withholdingTax || 0) || parseFloat((grossInterest * 0.10).toFixed(2));
                const netPayout = Number(d.payoutAmount || 0);
                return {
                    clientName: getClientName(r.userId),
                    product: PNAMES[d.productType] || d.productType || '—',
                    principal: Number(d.originalPrincipal || inv.principal || 0),
                    rate: Number(inv.interestRate || 0),
                    startDate: fmtDate(inv.startDate),
                    dateLiquidated: processedDate,
                    grossInterest,
                    liquidationFee: wht,
                    netPayout,
                    status: 'rollover_payout'
                };
            }

            // liquidation / withdrawal
            const grossInterest = Number(d.interestEarned || 0);
            const penaltyAmt = Number(d.penalty || 0);
            const interestAfterPenalty = parseFloat((grossInterest - penaltyAmt).toFixed(2));
            const wht = Number(d.withholdingTax) || parseFloat((interestAfterPenalty * 0.10).toFixed(2));
            const fee = parseFloat((penaltyAmt + wht).toFixed(2));
            return {
                clientName: getClientName(r.userId),
                product: PNAMES[d.productType] || d.productType || inv.productType || '—',
                principal: Number(d.principal || inv.principal || 0),
                rate: Number(inv.interestRate || 0),
                startDate: fmtDate(inv.startDate),
                dateLiquidated: processedDate,
                grossInterest,
                liquidationFee: fee,
                netPayout: Number(d.netPayout || 0),
                status: r.type
            };
        });

    window._pastData = pastData;
    renderPastInvestments(pastData);

}

function renderAgingTable() {
    const relevantInvs = window._agingData || [];
    const currencyFilter = document.getElementById('agCurrency').value;
    const productFilter = document.getElementById('agProduct').value;
    const bucketFilter = document.getElementById('agBucket').value;
    const searchVal = (document.getElementById('agSearch').value || '').toLowerCase();

    let filtered = relevantInvs.filter(inv => {
        const cur = pCur(inv.productType);
        if (currencyFilter && cur !== currencyFilter) return false;
        if (productFilter && inv.productType !== productFilter) return false;
        const bucket = agingBucket(daysUntilMaturity(inv));
        if (bucketFilter) {
            if (bucketFilter === 'overdue') {
                if (bucket !== 'overdue') return false;
            } else if (bucketFilter.startsWith('month:')) {
                const monthKey = bucketFilter.replace('month:', '');
                const mat = parseDate(inv.maturityDate);
                if (!mat) return false;
                const invMonthKey = mat.getFullYear() + '-' + String(mat.getMonth() + 1).padStart(2, '0');
                if (invMonthKey !== monthKey) return false;
            } else if (bucketFilter.startsWith('year:')) {
                const yearKey = bucketFilter.replace('year:', '');
                const mat = parseDate(inv.maturityDate);
                if (!mat) return false;
                if (String(mat.getFullYear()) !== yearKey) return false;
            }
        }
        if (searchVal) {
            const client = allClients.find(c => c.id === inv.userId);
            const name = client ? `${client.firstName || ''} ${client.lastName || ''} ${client.email || ''}`.toLowerCase() : '';
            if (!name.includes(searchVal)) return false;
        }
        return true;
    });
    lastFilteredAgingData = filtered;
    filtered.sort((a, b) => {
        const da = parseDate(a.maturityDate), db = parseDate(b.maturityDate);
        if (!da) return 1; if (!db) return -1;
        return da - db;
    });

    const groups = {};
    filtered.forEach(inv => {
        const mat = parseDate(inv.maturityDate);
        const daysLeft = daysUntilMaturity(inv);
        let groupKey, groupLabel;
        if (!mat || isNaN(mat)) { groupKey = 'unknown'; groupLabel = 'Unknown Maturity'; }
        else if (daysLeft < 0) { groupKey = 'overdue'; groupLabel = '🔴 Overdue'; }
        else {
            groupKey = mat.getFullYear() + '-' + String(mat.getMonth() + 1).padStart(2, '0');
            groupLabel = mat.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
        }
        if (!groups[groupKey]) groups[groupKey] = { label: groupLabel, items: [], groupKey };
        groups[groupKey].items.push(inv);
    });

    const container = document.getElementById('agingTableContainer');
    const groupKeys = Object.keys(groups).sort((a, b) => {
        if (a === 'overdue') return -1; if (b === 'overdue') return 1;
        if (a === 'unknown') return 1; if (b === 'unknown') return -1;
        return a.localeCompare(b);
    });

    if (!groupKeys.length) {
        container.innerHTML = `<div class="empty-state" style="padding:3rem;background:#fff;border-radius:16px;border:1px solid var(--border-color);">No investments match the selected filters</div>`;
        return;
    }

    container.innerHTML = groupKeys.map(gk => {
        const grp = groups[gk];
        const grpNGN = grp.items.filter(i => pCur(i.productType) === 'NGN').reduce((s, i) => s + calcMaturityPayout(i).totalPayout, 0);
        const grpUSD = grp.items.filter(i => pCur(i.productType) === 'USD').reduce((s, i) => s + calcMaturityPayout(i).totalPayout, 0);
        const firstBucket = agingBucket(daysUntilMaturity(grp.items[0]));
        const headerColor = bucketColor(firstBucket);

        const rows = grp.items.map(inv => {
            const client = allClients.find(c => c.id === inv.userId);
            const clientName = client ? `${client.firstName || ''} ${client.lastName || ''}`.trim() : '—';
            const clientEmail = client ? (client.email || '') : '';
            const ini = client ? ((client.firstName || '?')[0] + (client.lastName || '?')[0]).toUpperCase() : '??';
            const daysLeft = daysUntilMaturity(inv);
            const bucket = agingBucket(daysLeft);
            const color = bucketColor(bucket);
            const { grossInterest, wht, netInterest, totalPayout } = calcMaturityPayout(inv);
            // ── Mark-to-Market: what client would receive if they liquidated today ──
            const mtmToday = new Date();
            const invStart = parseDate(inv.startDate);
            const invMaturity = parseDate(inv.maturityDate);
            const mtmPrincipal = Number(inv.principal || 0);
            const mtmRate = Number(inv.interestRate || 0) / 100;
            const isMaturedToday = invMaturity && mtmToday >= invMaturity;
            let mtmPayout;
            if (isMaturedToday) {
                mtmPayout = totalPayout;
            } else if (invStart && invMaturity) {
                const daysAccrued = Math.max(0, Math.round((mtmToday - invStart) / 86400000));
                const accrued = mtmPrincipal * mtmRate * daysAccrued / 365;
                const penalty = accrued * 0.25;
                const interestAfterPenalty = accrued - penalty;
                const mtmWht = interestAfterPenalty * 0.10;
                const netMtmInterest = interestAfterPenalty - mtmWht;
                mtmPayout = mtmPrincipal + netMtmInterest;
            } else {
                mtmPayout = mtmPrincipal;
            }
            const cur = pCur(inv.productType);
            const isOverdue = bucket === 'overdue';

            let daysTag = '';
            if (isOverdue) {
                daysTag = `<span style="background:rgba(245,87,108,0.12);color:#f5576c;padding:0.2rem 0.6rem;border-radius:20px;font-size:0.72rem;font-weight:700;">OVERDUE ${Math.abs(daysLeft)}d</span>`;
            } else if (daysLeft <= 30) {
                daysTag = `<span style="background:rgba(246,134,52,0.12);color:#e07520;padding:0.2rem 0.6rem;border-radius:20px;font-size:0.72rem;font-weight:700;">${daysLeft}d left</span>`;
            } else if (daysLeft <= 90) {
                daysTag = `<span style="background:rgba(234,179,8,0.12);color:#a16207;padding:0.2rem 0.6rem;border-radius:20px;font-size:0.72rem;font-weight:700;">${daysLeft}d left</span>`;
            } else {
                daysTag = `<span style="background:rgba(22,163,74,0.1);color:#15803d;padding:0.2rem 0.6rem;border-radius:20px;font-size:0.72rem;font-weight:700;">${daysLeft}d left</span>`;
            }

            return `<tr style="${isOverdue ? 'background:rgba(245,87,108,0.03);' : ''}">
                        <td>
                            <div style="display:flex;align-items:center;gap:0.6rem;">
                                <div style="width:32px;height:32px;border-radius:50%;background:var(--brand-navy-light);color:var(--brand-navy);display:flex;align-items:center;justify-content:center;font-size:0.72rem;font-weight:700;flex-shrink:0;">${ini}</div>
                                <div>
                                    <div style="font-weight:600;font-size:0.88rem;color:var(--brand-navy)">${clientName}</div>
                                    <div style="font-size:0.75rem;color:var(--text-secondary)">${clientEmail}</div>
                                </div>
                            </div>
                        </td>
                        <td><span class="badge ${cur === 'USD' ? 'bo' : 'bn'}" style="font-size:0.75rem">${pLabel(inv.productType)}</span></td>
                        <td style="font-weight:600">${fmtCur(inv.principal, cur)}</td>
                        <td style="color:var(--text-secondary)">${Number(inv.interestRate || 0).toFixed(2)}%</td>
                        <td style="color:var(--text-secondary);font-size:0.83rem">${fmtDate(inv.startDate)}</td>
                        <td style="font-weight:600;color:${color}">${fmtDate(inv.maturityDate)}</td>
                        <td>${daysTag}</td>
                        <td style="color:var(--text-secondary);font-size:0.82rem">${fmtCur(grossInterest, cur)}</td>
                        <td style="color:#f5576c;font-size:0.82rem">-${fmtCur(wht, cur)}</td>
                        <td style="font-weight:700;color:var(--brand-navy)">${fmtCur(totalPayout, cur)}</td>
                    <td style="font-weight:600;color:${isMaturedToday ? 'var(--brand-navy)' : '#7c3aed'};font-size:0.85rem">
    ${fmtCur(mtmPayout, cur)}
    ${!isMaturedToday ? `<div style="font-size:0.68rem;color:#9ca3af;font-weight:400">after penalty & WHT</div>` : ''}
</td>
<td><span class="badge ${inv.status === 'matured' ? 'br' : 'bg'}" style="font-size:0.72rem">${inv.status}</span></td>
                    </tr>`;
        }).join('');

        return `
                <div style="margin-bottom:1.5rem;">
                    <div style="display:flex;align-items:center;justify-content:space-between;padding:0.65rem 1.25rem;background:${gk === 'overdue' ? 'rgba(245,87,108,0.08)' : 'var(--brand-navy-light)'};border-radius:10px 10px 0 0;border:1px solid ${gk === 'overdue' ? 'rgba(245,87,108,0.2)' : 'var(--border-color)'};border-bottom:none;">
                        <div style="display:flex;align-items:center;gap:0.75rem;">
                            <div style="width:8px;height:8px;border-radius:50%;background:${headerColor};flex-shrink:0;"></div>
                            <span style="font-family:'Sora',sans-serif;font-weight:700;font-size:0.95rem;color:var(--brand-navy)">${grp.label}</span>
                            <span style="background:var(--brand-navy);color:#fff;padding:0.15rem 0.6rem;border-radius:10px;font-size:0.72rem;font-weight:700;">${grp.items.length} investment${grp.items.length !== 1 ? 's' : ''}</span>
                        </div>
                        <div style="display:flex;gap:1.25rem;font-size:0.82rem;font-weight:600;">
                            ${grpNGN > 0 ? `<span style="color:var(--brand-navy)">NGN Due: <strong>${fmtCur(grpNGN)}</strong></span>` : ''}
                            ${grpUSD > 0 ? `<span style="color:var(--brand-orange)">USD Due: <strong>${fmtCur(grpUSD, 'USD')}</strong></span>` : ''}
                        </div>
                    </div>
                    <div class="card" style="padding:0;margin-bottom:0;border-radius:0 0 12px 12px;border-top:none;overflow:visible;">
                        <div class="table-wrap" style="overflow-x:auto;">
                            <table>
                                <thead>
                                    <tr>
                                        <th>Client</th>
                                        <th>Product</th>
                                        <th>Principal</th>
                                        <th>Rate</th>
                                        <th>Start Date</th>
                                        <th>Maturity Date</th>
                                        <th>Days Left</th>
                                        <th>Gross Interest</th>
                                        <th>WHT (10%)</th>
                                        <th>Net Payout</th>
                                        <th title="Liquidation value today: interest accrued to date minus early exit penalty (25% of accrued interest) minus WHT (10% of post-penalty interest) plus principal">MTM Value Today ⓘ</th>
                                        <th>Status</th>
                                    </tr>
                                </thead>
                                <tbody>${rows}</tbody>
                            </table>
                        </div>
                    </div>
                </div>`;
    }).join('');
}
// ── POPULATE MONTH/YEAR BUCKET FILTER ────────────────────────────────
function populateAgBucket() {
    const sel = document.getElementById('agBucket');
    // Keep first two options (All + Overdue)
    while (sel.options.length > 2) sel.remove(2);

    const months = new Set();
    const years = new Set();
    (window._agingData || []).forEach(inv => {
        const mat = parseDate(inv.maturityDate);
        if (!mat) return;
        const monthKey = mat.getFullYear() + '-' + String(mat.getMonth() + 1).padStart(2, '0');
        const yearKey = String(mat.getFullYear());
        months.add(monthKey);
        years.add(yearKey);
    });

    // Add months sorted
    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    [...months].sort().forEach(m => {
        const [y, mo] = m.split('-');
        const opt = document.createElement('option');
        opt.value = 'month:' + m;
        opt.textContent = `📅 ${MONTHS[parseInt(mo) - 1]} ${y}`;
        sel.appendChild(opt);
    });

    // Add years sorted
    [...years].sort().forEach(y => {
        const opt = document.createElement('option');
        opt.value = 'year:' + y;
        opt.textContent = `📆 Full Year ${y}`;
        sel.appendChild(opt);
    });
}

// ── PAYOUT BREAKDOWN MODAL ────────────────────────────────────────────
window.openPayoutModal = function () {
    const invs = window._agingData || [];
    if (!invs.length) { toast('No data available', 'info'); return; }

    // Group by month
    const byMonth = {};
    let grandTotal = 0, grandPrincipal = 0, grandGrossInterest = 0, grandWHT = 0, grandNetInterest = 0;

    invs.forEach(inv => {
        const mat = parseDate(inv.maturityDate);
        if (!mat) return;
        const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const key = `${MONTHS[mat.getMonth()]} ${mat.getFullYear()}`;
        if (!byMonth[key]) byMonth[key] = { principal: 0, grossInterest: 0, wht: 0, netInterest: 0, totalPayout: 0, count: 0 };
        const { grossInterest, wht, netInterest, totalPayout } = calcMaturityPayout(inv);


        if (pCur(inv.productType) === 'NGN') {
            byMonth[key].principal += Number(inv.principal || 0);
            byMonth[key].grossInterest += grossInterest;
            byMonth[key].wht += wht;
            byMonth[key].netInterest += netInterest;
            byMonth[key].totalPayout += totalPayout;
            byMonth[key].count++;
            grandPrincipal += Number(inv.principal || 0);
            grandGrossInterest += grossInterest;
            grandWHT += wht;
            grandNetInterest += netInterest;
            grandTotal += totalPayout;
        }
    });

    const rowStyle = 'display:grid;grid-template-columns:1.5fr 1fr 1fr 1fr 1fr;gap:0.5rem;padding:0.65rem 0.75rem;font-size:0.82rem;align-items:center;border-bottom:1px solid var(--border-color);';
    const hdrStyle = rowStyle + 'background:var(--brand-navy);color:white;border-radius:8px 8px 0 0;font-weight:700;border-bottom:none;';

    const rows = Object.entries(byMonth).map(([month, d]) => `
                <div style="${rowStyle}">
                    <div style="font-weight:600;color:var(--brand-navy)">${month} <span style="color:var(--text-secondary);font-weight:400;font-size:0.75rem">(${d.count})</span></div>
                    <div>${fmtCur(d.principal)}</div>
                    <div style="color:#16a34a">+${fmtCur(d.grossInterest)}</div>
                    <div style="color:#f5576c">−${fmtCur(d.wht)}</div>
                    <div style="font-weight:700;color:#f5576c">${fmtCur(d.totalPayout)}</div>
                </div>`).join('');

    document.getElementById('payoutModalBody').innerHTML = `
                <div style="margin-bottom:1rem;">
                    <div style="${hdrStyle}">
                        <div>Month</div>
                        <div>Principal</div>
                        <div>Gross Interest</div>
                        <div>WHT (10%)</div>
                        <div>Net Payout</div>
                    </div>
                    ${rows}
                    <div style="${rowStyle}background:#fff8f0;border-bottom:none;border-top:2px solid var(--brand-orange);border-radius:0 0 8px 8px;">
                        <div style="font-weight:700;color:var(--brand-navy)">TOTAL</div>
                        <div style="font-weight:700">${fmtCur(grandPrincipal)}</div>
                        <div style="font-weight:700;color:#16a34a">+${fmtCur(grandGrossInterest)}</div>
                        <div style="font-weight:700;color:#f5576c">−${fmtCur(grandWHT)}</div>
                        <div style="font-weight:800;color:#f5576c;font-size:0.95rem">${fmtCur(grandTotal)}</div>
                    </div>
                </div>
                <p style="font-size:0.78rem;color:var(--text-secondary);">* Only NGN investments shown. WHT = 10% Withholding Tax deducted from gross interest.</p>`;

    document.getElementById('payoutModal').classList.add('show');
};

document.getElementById('payoutModalClose').addEventListener('click', () => {
    document.getElementById('payoutModal').classList.remove('show');
});




document.getElementById('pastStatusFilter').addEventListener('change', () => renderPastInvestments(window._pastData));



// REPLACE WITH
document.getElementById('pastExportBtn').addEventListener('click', () => {
    const allPastData = window._pastData || [];
    if (!allPastData.length) { toast('No data to export', 'info'); return; }

    const filterVal = document.getElementById('pastStatusFilter')?.value || '';
    const toExport = filterVal ? allPastData.filter(d => {
        if (filterVal === 'liquidated') return d.status === 'liquidation';
        if (filterVal === 'matured') return d.status === 'withdrawal';
        if (filterVal === 'rollover') return d.status === 'rollover_payout';
        return true;
    }) : allPastData;

    if (!toExport.length) { toast('No data matches the current filter', 'info'); return; }

    const filterLabel = filterVal === 'liquidated' ? 'Liquidated'
        : filterVal === 'matured' ? 'Matured'
            : filterVal === 'rollover' ? 'Rollover'
                : 'All';

    const STATUS_TEXT = { liquidation: 'Liquidated', withdrawal: 'Matured', rollover_payout: 'Rollover Payout' };

    const rows = [['Client Name', 'Product', 'Currency', 'Principal', 'Rate (%)', 'Start Date', 'Date Processed', 'Gross Interest', 'Fee/Deduction', 'Net Payout', 'Status']];
    toExport.forEach(inv => {
        rows.push([
            inv.clientName || '—',
            inv.product || '—',
            inv.currency || 'NGN',
            Number(inv.principal || 0).toFixed(2),
            Number(inv.rate || 0).toFixed(2),
            inv.startDate || '—',
            inv.dateLiquidated || '—',
            Number(inv.grossInterest || 0).toFixed(2),
            Number(inv.liquidationFee || 0).toFixed(2),
            Number(inv.netPayout || 0).toFixed(2),
            STATUS_TEXT[inv.status] || inv.status || '—'
        ]);
    });

    const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `STIAM_Past_Investments_${filterLabel}_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast(`Exported ${toExport.length} record${toExport.length !== 1 ? 's' : ''} (${filterLabel})`, 'success');
});
['agCurrency', 'agProduct', 'agBucket'].forEach(id => {
    document.getElementById(id).addEventListener('change', renderAgingTable);
});
document.getElementById('agSearch').addEventListener('input', renderAgingTable);

document.getElementById('agExportBtn').addEventListener('click', () => {
    const relevantInvs = lastFilteredAgingData.length ? lastFilteredAgingData : (window._agingData || []);
    const rows = [['Client Name', 'Email', 'Product', 'Currency', 'Principal', 'Rate (%)', 'Start Date', 'Maturity Date', 'Days Left', 'Tenure (days)', 'Gross Interest', 'WHT (10%)', 'Net Interest', 'Net Payout', 'MTM Value Today', 'Status']];
    relevantInvs.sort((a, b) => {
        const da = parseDate(a.maturityDate), db = parseDate(b.maturityDate);
        return (da || 0) - (db || 0);
    }).forEach(inv => {
        const client = allClients.find(c => c.id === inv.userId);
        const name = client ? `${client.firstName || ''} ${client.lastName || ''}`.trim() : '—';
        const email = client ? (client.email || '') : '';
        const cur = pCur(inv.productType);
        const daysLeft = daysUntilMaturity(inv);
        const { grossInterest, wht, netInterest, totalPayout, days } = calcMaturityPayout(inv);
        // MTM calculation for export
        const mtmToday = new Date();
        const mtmStart = parseDate(inv.startDate);
        const mtmMat = parseDate(inv.maturityDate);
        const mtmPrin = Number(inv.principal || 0);
        const mtmR = Number(inv.interestRate || 0) / 100;
        const mtmIsMatured = mtmMat && mtmToday >= mtmMat;
        let mtmVal;
        if (mtmIsMatured) {
            mtmVal = totalPayout;
        } else if (mtmStart && mtmMat) {
            const mtmDays = Math.max(0, Math.round((mtmToday - mtmStart) / 86400000));
            const mtmAccrued = mtmPrin * mtmR * mtmDays / 365;
            const mtmPenalty = mtmAccrued * 0.25;
            const mtmAfterPenalty = mtmAccrued - mtmPenalty;
            const mtmWhtAmt = mtmAfterPenalty * 0.10;
            mtmVal = mtmPrin + (mtmAfterPenalty - mtmWhtAmt);
        } else {
            mtmVal = mtmPrin;
        }

        rows.push([
            name, email, pLabel(inv.productType), cur,
            Number(inv.principal || 0).toFixed(2),
            Number(inv.interestRate || 0).toFixed(2),
            fmtDate(inv.startDate), fmtDate(inv.maturityDate),
            daysLeft !== null ? daysLeft : '—',
            days || '—',
            grossInterest.toFixed(2), wht.toFixed(2), netInterest.toFixed(2),
            totalPayout.toFixed(2), mtmVal.toFixed(2), inv.status || '—'
        ]);
    });
    const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `STIAM_Aging_Sheet_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast('CSV exported successfully!', 'success');
});

// MARKET INDICATORS
async function loadIndicators() {
    try {
        const { data } = await apiFetch('/admin/market');
        indicatorsData = data.indicators || [];
        renderIndicators();
    } catch (e) {
        document.getElementById('indicatorsGrid').innerHTML = '<div class="empty-state">Could not load indicators</div>';
    }
}
function renderIndicators() {
    const grid = document.getElementById('indicatorsGrid');
    if (!indicatorsData.length) { grid.innerHTML = '<div class="empty-state">No indicators yet. Click "+ Add Indicator" to create one.</div>'; return; }
    grid.innerHTML = indicatorsData.map((ind, i) => {
        const trendColor = ind.trend === 'up' ? '#16a34a' : ind.trend === 'down' ? '#f5576c' : '#6b7a90';
        const trendBg = ind.trend === 'up' ? 'rgba(34,197,94,0.1)' : ind.trend === 'down' ? 'rgba(245,87,108,0.1)' : 'rgba(107,122,144,0.1)';
        const trendIcon = ind.trend === 'up' ? '↑' : ind.trend === 'down' ? '↓' : '→';
        return `
        <div class="indicator-card" style="animation-delay:${i * 0.05}s;border-top:3px solid ${trendColor}">
            <div class="ind-card-top">
                <span class="ind-name">${ind.name || ind.title || ''}</span>
                <button class="btn btn-danger btn-sm del-ind" data-idx="${i}">Remove</button>
            </div>
            <div class="ind-current">${ind.value || ''}</div>
            <div style="margin-bottom:0.75rem">
                <span style="display:inline-flex;align-items:center;gap:0.3rem;padding:0.25rem 0.7rem;border-radius:20px;font-size:0.8rem;font-weight:600;background:${trendBg};color:${trendColor}">
                    ${trendIcon} ${ind.change || ''}
                </span>
                ${ind.period ? `<span style="font-size:0.75rem;color:var(--text-secondary);margin-left:0.5rem">${ind.period}</span>` : ''}
            </div>
            ${ind.description ? `<div class="ind-desc" style="margin-bottom:0.75rem">${ind.description}</div>` : ''}
            <details style="margin-top:0.25rem">
                <summary style="font-size:0.8rem;font-weight:600;color:var(--brand-navy);cursor:pointer;list-style:none;display:flex;align-items:center;gap:0.4rem">
                    ✏️ Edit
                </summary>
                <div style="margin-top:0.75rem">
                    <div class="ind-fields">
                        <div class="ind-fg"><label>Value</label><input type="text" class="iVal" data-idx="${i}" value="${ind.value || ''}"></div>
                        <div class="ind-fg"><label>Change Label</label><input type="text" class="iChg" data-idx="${i}" value="${ind.change || ''}"></div>
                        <div class="ind-fg"><label>Trend</label>
                            <select class="iTrend" data-idx="${i}">
                                <option value="up" ${ind.trend === 'up' ? 'selected' : ''}>↑ Up</option>
                                <option value="down" ${ind.trend === 'down' ? 'selected' : ''}>↓ Down</option>
                                <option value="neutral" ${ind.trend === 'neutral' ? 'selected' : ''}>→ Neutral</option>
                            </select>
                        </div>
                        <div class="ind-fg"><label>Period</label><input type="text" class="iPeriod" data-idx="${i}" value="${ind.period || ''}"></div>
                        <div class="ind-fg" style="grid-column:1/-1"><label>Description</label><input type="text" class="iDesc" data-idx="${i}" value="${ind.description || ''}"></div>
                    </div>
                    <div style="display:flex;justify-content:flex-end;margin-top:0.5rem">
                        <button class="btn btn-primary btn-sm save-ind" data-idx="${i}">Save Changes</button>
                    </div>
                </div>
            </details>
        </div>`;
    }).join('');

    grid.querySelectorAll('.save-ind').forEach(b => b.addEventListener('click', async () => {
        const i = parseInt(b.dataset.idx);
        indicatorsData[i].value = grid.querySelector(`.iVal[data-idx="${i}"]`).value;
        indicatorsData[i].change = grid.querySelector(`.iChg[data-idx="${i}"]`).value;
        indicatorsData[i].trend = grid.querySelector(`.iTrend[data-idx="${i}"]`).value;
        indicatorsData[i].period = grid.querySelector(`.iPeriod[data-idx="${i}"]`).value;
        indicatorsData[i].description = grid.querySelector(`.iDesc[data-idx="${i}"]`).value;
        await saveIndicators();
    }));
    grid.querySelectorAll('.del-ind').forEach(b => b.addEventListener('click', async () => {
        if (!confirm('Remove this indicator?')) return;
        indicatorsData.splice(parseInt(b.dataset.idx), 1);
        await saveIndicators();
    }));
}




async function loadNews() {
    try {
        const { data } = await apiFetch('/admin/market');
        newsData = data.news || [];
        renderNewsAdmin();
    } catch (e) {
        document.getElementById('newsAdminGrid').innerHTML = '<div class="empty-state">Could not load news</div>';
    }
}

function renderNewsAdmin() {
    const grid = document.getElementById('newsAdminGrid');
    if (!newsData.length) { grid.innerHTML = '<div class="empty-state">No news yet. Click "+ Add News" to create one.</div>'; return; }
    grid.innerHTML = newsData.map((n, i) => `
        <div style="background:#fff;border:1px solid var(--border-color);border-radius:12px;padding:1rem 1.25rem;display:flex;justify-content:space-between;align-items:flex-start;gap:1rem;">
            <div style="flex:1;min-width:0">
                <div style="display:flex;align-items:center;gap:0.6rem;margin-bottom:0.3rem">
                    <span class="badge bn" style="font-size:0.72rem">${n.category || '—'}</span>
                    <span style="font-size:0.75rem;color:var(--text-secondary)">${n.date || ''}</span>
                </div>
                <div style="font-weight:700;font-size:0.9rem;color:var(--brand-navy);margin-bottom:0.25rem">${n.title || ''}</div>
                <div style="font-size:0.8rem;color:var(--text-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:500px">${n.excerpt || ''}</div>
                ${n.url && n.url !== '#' ? `<a href="${n.url}" target="_blank" style="font-size:0.75rem;color:var(--brand-orange);text-decoration:none">${n.url}</a>` : ''}
            </div>
            <div style="display:flex;gap:0.4rem;flex-shrink:0">
                <button class="btn btn-secondary btn-sm edit-news" data-idx="${i}">Edit</button>
                <button class="btn btn-danger btn-sm del-news" data-idx="${i}">Remove</button>
            </div>
        </div>`).join('');

    grid.querySelectorAll('.edit-news').forEach(b => b.addEventListener('click', () => openNewsModal(parseInt(b.dataset.idx))));
    grid.querySelectorAll('.del-news').forEach(b => b.addEventListener('click', async () => {
        if (!confirm('Remove this news article?')) return;
        newsData.splice(parseInt(b.dataset.idx), 1);
        await saveNews();
    }));
}

function openNewsModal(idx = null) {
    editingNewsIdx = idx;
    document.getElementById('newsModalTitle').textContent = idx !== null ? 'Edit News Article' : 'Add News Article';
    const n = idx !== null ? newsData[idx] : {};
    document.getElementById('nnCategory').value = n.category || '';
    document.getElementById('nnDate').value = n.date || '';
    document.getElementById('nnTitle').value = n.title || '';
    document.getElementById('nnExcerpt').value = n.excerpt || '';
    document.getElementById('nnUrl').value = (n.url && n.url !== '#') ? n.url : '';
    document.getElementById('addNewsModal').classList.add('show');
}

async function saveNews() {
    try {
        await apiFetch('/admin/market/news', {
            method: 'PATCH',
            body: JSON.stringify({ news: newsData })
        });
        toast('News updated', 'success');
        renderNewsAdmin();
    } catch (e) { toast('Error: ' + e.message, 'error'); }
}

document.getElementById('addNewsBtn').addEventListener('click', () => openNewsModal(null));
['addNewsModalClose', 'addNewsModalCancel'].forEach(id => document.getElementById(id).addEventListener('click', () => document.getElementById('addNewsModal').classList.remove('show')));
document.getElementById('saveNewsBtn').addEventListener('click', async () => {
    const title = document.getElementById('nnTitle').value.trim();
    const excerpt = document.getElementById('nnExcerpt').value.trim();
    if (!title || !excerpt) { toast('Title and excerpt are required', 'error'); return; }
    const btn = document.getElementById('saveNewsBtn');
    btn.disabled = true; btn.textContent = 'Saving…';
    const article = {
        category: document.getElementById('nnCategory').value.trim() || 'General',
        date: document.getElementById('nnDate').value.trim() || new Date().toLocaleDateString('en-NG', { day: 'numeric', month: 'long', year: 'numeric' }),
        title,
        excerpt,
        url: document.getElementById('nnUrl').value.trim() || '#'
    };
    if (editingNewsIdx !== null) {
        newsData[editingNewsIdx] = article;
    } else {
        newsData.unshift(article); // newest first
    }
    await saveNews();
    document.getElementById('addNewsModal').classList.remove('show');
    btn.disabled = false; btn.textContent = 'Save Article';
});
async function saveIndicators() {
    try {
        await apiFetch('/admin/market/indicators', {
            method: 'PATCH',
            body: JSON.stringify({ items: indicatorsData })
        });
        toast('Indicators updated', 'success');
        renderIndicators();
    } catch (e) { toast('Error: ' + e.message, 'error'); }
}

document.getElementById('addIndBtn').addEventListener('click', () => document.getElementById('addIndModal').classList.add('show'));
['addIndModalClose', 'addIndModalCancel'].forEach(id => document.getElementById(id).addEventListener('click', () => document.getElementById('addIndModal').classList.remove('show')));
document.getElementById('saveNewIndBtn').addEventListener('click', async () => {
    const name = document.getElementById('niName').value.trim(), value = document.getElementById('niValue').value.trim();
    if (!name || !value) { toast('Name and value required', 'error'); return; }
    const btn = document.getElementById('saveNewIndBtn');
    btn.disabled = true; btn.textContent = 'Saving…';
    indicatorsData.push({ name, value, change: document.getElementById('niChange').value.trim(), trend: document.getElementById('niTrend').value, period: document.getElementById('niPeriod').value.trim(), description: document.getElementById('niDesc').value.trim() });
    await saveIndicators();
    btn.disabled = false; btn.textContent = 'Add Indicator';
    document.getElementById('addIndModal').classList.remove('show');
    ['niName', 'niValue', 'niChange', 'niPeriod', 'niDesc'].forEach(id => document.getElementById(id).value = '');
});

// MANAGE ADMINS
function buildPermGrid(containerId, perms) { document.getElementById(containerId).innerHTML = PERM_DEFS.map(p => `<div class="perm-item"><span class="perm-label">${p.label}</span><label class="tswitch"><input type="checkbox" id="${containerId}-${p.key}" ${(perms || {})[p.key] ? 'checked' : ''}><span class="tslider"></span></label></div>`).join(''); }

async function loadAdmins() {
    try {
        const { data } = await apiFetch('/admin/admins');
        const admins = data.admins;
        const tbody = document.getElementById('adminsBody');
        if (!admins.length) { tbody.innerHTML = '<tr><td colspan="5" class="empty-state">No admins yet</td></tr>'; return; }
        tbody.innerHTML = admins.map(a => {
            const p = a.permissions || {};
            const pb = PERM_DEFS.filter(x => p[x.key]).map(x => `<span class="badge bg" style="margin:1px 2px;font-size:0.7rem">${x.label.split(' ')[0]}</span>`).join('') || '<span class="badge bgr">None</span>';
            return `<tr><td style="font-weight:600">${a.firstName || ''} ${a.lastName || ''}</td><td style="color:var(--text-secondary)">${a.email || '—'}</td><td>${pb}</td><td>${fmtDate(a.createdAt)}</td><td style="display:flex;gap:0.4rem"><button class="btn btn-secondary btn-sm ea" data-uid="${a.id}">Edit</button><button class="btn btn-danger btn-sm ra" data-uid="${a.id}">Revoke</button></td></tr>`;
        }).join('');
        tbody.querySelectorAll('.ea').forEach(b => b.addEventListener('click', () => {
            editingAdminUid = b.dataset.uid;
            const a = admins.find(x => x.id === b.dataset.uid);
            document.getElementById('editAdminTitle').textContent = `${a.firstName || ''} ${a.lastName || ''} — Permissions`;
            buildPermGrid('editPermGrid', a.permissions);
            document.getElementById('editAdminModal').classList.add('show');
        }));
        tbody.querySelectorAll('.ra').forEach(b => b.addEventListener('click', async () => {
            if (!confirm('Revoke admin access?')) return;
            try {
                await apiFetch(`/admin/admins/${b.dataset.uid}/revoke`, { method: 'PATCH' });
                toast('Access revoked', 'info'); loadAdmins();
            } catch (e) { toast('Error: ' + e.message, 'error'); }
        }));
    } catch (e) { console.error('loadAdmins error:', e); }
}
['editAdminModalClose', 'editAdminModalCancel'].forEach(id => document.getElementById(id).addEventListener('click', () => document.getElementById('editAdminModal').classList.remove('show')));
document.getElementById('savePermsBtn').addEventListener('click', async () => {
    if (!editingAdminUid) return;
    const permissions = {};
    PERM_DEFS.forEach(p => {
        const el = document.getElementById(`editPermGrid-${p.key}`);
        if (el) permissions[p.key] = el.checked;
    });
    const btn = document.getElementById('savePermsBtn');
    btn.disabled = true; btn.textContent = 'Saving…';
    try {
        await apiFetch(`/admin/admins/${editingAdminUid}/permissions`, {
            method: 'PATCH',
            body: JSON.stringify({ permissions })
        });
        document.getElementById('editAdminModal').classList.remove('show');
        toast('Permissions updated', 'success');
        loadAdmins();
    } catch (e) { toast('Error: ' + e.message, 'error'); }
    finally { btn.disabled = false; btn.textContent = 'Save Permissions'; }
});

document.getElementById('newAdminBtn').addEventListener('click', () => { buildPermGrid('newAdminPerms', { viewClients: true, manageRequests: true }); document.getElementById('newAdminModal').classList.add('show'); });
['newAdminModalClose', 'newAdminModalCancel'].forEach(id => document.getElementById(id).addEventListener('click', () => document.getElementById('newAdminModal').classList.remove('show')));

document.getElementById('createAdminBtn').addEventListener('click', async () => {
    const first = document.getElementById('naFirst').value.trim();
    const last = document.getElementById('naLast').value.trim();
    const email = document.getElementById('naEmail').value.trim();
    const pass = document.getElementById('naPass').value;

    if (!first || !last || !email || !pass) { toast('All fields required', 'error'); return; }
    if (pass.length < 8) { toast('Password min 8 chars', 'error'); return; }

    const permissions = {};
    PERM_DEFS.forEach(p => {
        const el = document.getElementById(`newAdminPerms-${p.key}`);
        if (el) permissions[p.key] = el.checked;
    });

    const btn = document.getElementById('createAdminBtn');
    btn.disabled = true; btn.textContent = 'Creating…';
    try {
        await apiFetch('/admin/admins', {
            method: 'POST',
            body: JSON.stringify({ email, password: pass, firstName: first, lastName: last, permissions })
        });
        document.getElementById('newAdminModal').classList.remove('show');
        toast(`Admin created for ${first} ${last}`, 'success');
        loadAdmins();
    } catch (e) { toast('Error: ' + e.message, 'error'); }
    finally { btn.disabled = false; btn.textContent = 'Create Admin'; }
});
// ── RATE GUIDE ────────────────────────────────────────────────────────
function loadRateGuideUI() {
    document.getElementById('rgMMRate').value = rateGuideCache.money_market_note || 10;
    document.getElementById('rgDNRate').value = rateGuideCache.dollar_note || 12;
    const tiers = rateGuideCache.fixed_income_tiers || [];
    const tbody = document.getElementById('rgTierBody');
    tbody.innerHTML = tiers.map((t, i) => `<tr style="border-bottom:1px solid var(--border-color);">
        <td style="padding:0.5rem 1rem;font-weight:600;font-size:0.85rem;">${t.label}</td>
        ${['d30', 'd60', 'd90', 'd180', 'd365'].map(k => `<td style="padding:0.4rem 0.5rem;text-align:center;"><input type="number" step="0.01" style="width:70px;padding:0.35rem 0.4rem;border:1px solid var(--border-color);border-radius:6px;font-size:0.83rem;text-align:center;" data-tier="${i}" data-key="${k}" value="${Number(t[k] || 0).toFixed(2)}"></td>`).join('')}
    </tr>`).join('');
}

document.getElementById('saveRateGuideBtn').addEventListener('click', async () => {
    const mmRate = parseFloat(document.getElementById('rgMMRate').value);
    const dnRate = parseFloat(document.getElementById('rgDNRate').value);
    if (isNaN(mmRate) || isNaN(dnRate)) { toast('Enter valid flat rates', 'error'); return; }
    const tiers = [...rateGuideCache.fixed_income_tiers];
    document.querySelectorAll('#rgTierBody input').forEach(inp => {
        const i = parseInt(inp.dataset.tier), k = inp.dataset.key;
        if (tiers[i]) tiers[i] = { ...tiers[i], [k]: parseFloat(inp.value) || 0 };
    });
    const btn = document.getElementById('saveRateGuideBtn');
    btn.disabled = true; btn.textContent = 'Saving…';
    try {
        await apiFetch('/admin/rates', {
            method: 'PATCH',
            body: JSON.stringify({ money_market_note: mmRate, dollar_note: dnRate, fixed_income_tiers: tiers })
        });
        rateGuideCache = { ...rateGuideCache, money_market_note: mmRate, dollar_note: dnRate, fixed_income_tiers: tiers };
        toast('Rate guide saved successfully!', 'success');
    } catch (e) { toast('Error saving: ' + e.message, 'error'); }
    finally { btn.disabled = false; btn.textContent = 'Save Rate Guide'; }
});
// ── NEW CLIENT ──
document.getElementById('newClientBtn').addEventListener('click', () => {
    document.getElementById('newClientModal').classList.add('show');
});

['newClientModalClose', 'newClientModalCancel'].forEach(id =>
    document.getElementById(id).addEventListener('click', () =>
        document.getElementById('newClientModal').classList.remove('show')
    )
);
function generateSecurePassword() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%';
    let password = '';
    for (let i = 0; i < 12; i++) {
        password += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return password;
}
document.getElementById('createClientBtn').addEventListener('click', async () => {
    const first = document.getElementById('ncFirst').value.trim();
    const last = document.getElementById('ncLast').value.trim();
    const email = document.getElementById('ncEmail').value.trim();
    const phone = document.getElementById('ncPhone').value.trim();
    const pass = generateSecurePassword();

    if (!first || !last || !email) {
        toast('First name, last name, and email are required', 'error');
        return;
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
        toast('Please enter a valid email address', 'error');
        return;
    }

    const btn = document.getElementById('createClientBtn');
    btn.disabled = true; btn.textContent = 'Creating…';
    try {
        const { data } = await apiFetch('/admin/clients', {
            method: 'POST',
            body: JSON.stringify({ email, password: pass, firstName: first, lastName: last, phone: phone || null })
        });
        document.getElementById('newClientModal').classList.remove('show');
        ['ncFirst', 'ncLast', 'ncEmail', 'ncPhone'].forEach(id => document.getElementById(id).value = '');
        await loadClients();
        renderClients();
        toast(`Client account created for ${first} ${last}`, 'success');
        setTimeout(() => showCredentials(email, pass), 300);
    } catch (e) {
        if (e.message.includes('already')) {
            toast('Email already in use', 'error');
        } else {
            toast('Error: ' + e.message, 'error');
        }
    } finally { btn.disabled = false; btn.textContent = 'Create Account'; }
});





// ── PAYMENT ACCOUNTS ─────────────────────────────────────────────────
async function loadPaymentAccountsUI() {
    try {
        const { data } = await apiFetch('/admin/payment-accounts');
        if (data) {
            document.getElementById('paNGNBank').value = data.NGN?.bankName || '';
            document.getElementById('paNGNAcctNum').value = data.NGN?.accountNumber || '';
            document.getElementById('paNGNAcctName').value = data.NGN?.accountName || '';
            document.getElementById('paUSDBank').value = data.USD?.bankName || '';
            document.getElementById('paUSDAcctNum').value = data.USD?.accountNumber || '';
            document.getElementById('paUSDAcctName').value = data.USD?.accountName || '';
        }
    } catch (e) { console.warn('Could not load payment accounts', e); }
}
document.getElementById('savePaymentAccountsBtn').addEventListener('click', async () => {
    const ngnBank = document.getElementById('paNGNBank').value.trim();
    const ngnNum = document.getElementById('paNGNAcctNum').value.trim();
    const ngnName = document.getElementById('paNGNAcctName').value.trim();
    const usdBank = document.getElementById('paUSDBank').value.trim();
    const usdNum = document.getElementById('paUSDAcctNum').value.trim();
    const usdName = document.getElementById('paUSDAcctName').value.trim();
    if (!ngnBank || !ngnNum || !ngnName) { toast('Please fill all NGN account fields', 'error'); return; }
    if (!usdBank || !usdNum || !usdName) { toast('Please fill all USD account fields', 'error'); return; }
    const btn = document.getElementById('savePaymentAccountsBtn');
    btn.disabled = true; btn.textContent = 'Saving…';
    try {
        await apiFetch('/admin/payment-accounts', {
            method: 'PATCH',
            body: JSON.stringify({
                NGN: { bankName: ngnBank, accountNumber: ngnNum, accountName: ngnName },
                USD: { bankName: usdBank, accountNumber: usdNum, accountName: usdName }
            })
        });
        toast('Payment accounts saved!', 'success');
    } catch (e) { toast('Error saving: ' + e.message, 'error'); }
    finally { btn.disabled = false; btn.textContent = 'Save Payment Accounts'; }
});
// ── CREDENTIALS MODAL ─────────────────────────────────────────────
function showCredentials(email, password) {
    document.getElementById('credEmail').textContent = email;
    document.getElementById('credPassword').textContent = password;
    document.getElementById('credentialsModal').classList.add('show');
}

window.copyCred = function (elementId, btnId) {
    const text = document.getElementById(elementId).textContent;
    navigator.clipboard.writeText(text).then(() => {
        const btn = document.getElementById(btnId);
        const original = btn.textContent;
        btn.textContent = '✓ Copied';
        btn.style.color = '#16a34a';
        btn.style.borderColor = '#16a34a';
        setTimeout(() => {
            btn.textContent = original;
            btn.style.color = '';
            btn.style.borderColor = '';
        }, 2000);
    });
};

window.copyBothCreds = function () {
    const email = document.getElementById('credEmail').textContent;
    const pass = document.getElementById('credPassword').textContent;
    const text = `STIAM Login Details\n\nEmail: ${email}\nPassword: ${pass}\n\nPlease change your password after first login.`;
    navigator.clipboard.writeText(text).then(() => {
        const btn = document.getElementById('copyBothBtn');
        btn.textContent = '✓ Copied!';
        btn.style.background = '#16a34a';
        btn.style.color = '#fff';
        setTimeout(() => {
            btn.textContent = '📋 Copy Both';
            btn.style.background = '';
            btn.style.color = '';
        }, 2000);
    });
};
// ── AUDIT LOG ─────────────────────────────────────────────────────────────────
let allAuditLogs = [];

async function loadAuditLog() {
    try {
        const { data } = await apiFetch('/admin/audit-log?limit=200');
        allAuditLogs = data.logs;
        renderAuditLog();
    } catch (err) {
        console.error('Error loading audit log:', err);
        const tbody = document.getElementById('auditLogBody');
        if (tbody) tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;padding:2rem;color:#f5576c;">Error loading audit log.</td></tr>';
    }
}

function renderAuditLog() {
    const filter = document.getElementById('auditActionFilter')?.value || '';
    let list = allAuditLogs;
    if (filter) list = list.filter(l => l.action === filter);

    const tbody = document.getElementById('auditLogBody');
    if (!tbody) return;

    if (!list.length) {
        tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;padding:2rem;color:var(--text-secondary);">No audit records found</td></tr>';
        return;
    }

    const actionColors = {
        APPROVE_REQUEST: { bg: 'rgba(22,163,74,0.1)', color: '#16a34a' },
        REJECT_REQUEST: { bg: 'rgba(245,87,108,0.1)', color: '#f5576c' },
        CREATE_INVESTMENT: { bg: 'rgba(3,54,105,0.1)', color: '#033669' },
        CREATE_CLIENT: { bg: 'rgba(3,54,105,0.1)', color: '#033669' },
        CREATE_ADMIN: { bg: 'rgba(246,134,52,0.1)', color: '#f68634' },
        DELETE_CLIENT: { bg: 'rgba(245,87,108,0.1)', color: '#f5576c' },
        UPDATE_RATES: { bg: 'rgba(246,134,52,0.1)', color: '#f68634' },
        UPDATE_PAYMENT_ACCOUNTS: { bg: 'rgba(246,134,52,0.1)', color: '#f68634' },
        RESOLVE_TICKET: { bg: 'rgba(22,163,74,0.1)', color: '#16a34a' },
    };

    tbody.innerHTML = list.map(log => {
        const ts = log.timestamp ? new Date(log.timestamp).toLocaleString('en-GB', {
            day: 'numeric', month: 'short', year: 'numeric',
            hour: '2-digit', minute: '2-digit'
        }) : '—';

        const admin = allClients.find(c => c.id === log.adminUid) ||
            { firstName: 'Admin', lastName: '' };
        const adminName = log.adminUid === SUPER_ADMIN_UID
            ? 'Super Admin'
            : `${admin.firstName || ''} ${admin.lastName || ''}`.trim() || log.adminUid.slice(0, 8);

        const col = actionColors[log.action] || { bg: 'rgba(107,122,144,0.1)', color: '#6b7a90' };
        const actionLabel = log.action?.replace(/_/g, ' ') || '—';

        const targetLabel = log.targetId
            ? `${log.targetType}: ${log.targetId.slice(0, 8)}...`
            : log.targetType || '—';

        const detailsStr = log.details && Object.keys(log.details).length > 0
            ? Object.entries(log.details)
                .filter(([, v]) => v !== null && v !== undefined && v !== '')
                .map(([k, v]) => `${k}: ${v}`)
                .join(', ')
            : '—';

        return `<tr style="border-bottom:1px solid var(--border-color);">
            <td style="padding:0.75rem 1rem;font-size:0.78rem;color:var(--text-secondary);white-space:nowrap;">${ts}</td>
            <td style="padding:0.75rem 1rem;font-size:0.85rem;font-weight:600;">${adminName}</td>
            <td style="padding:0.75rem 1rem;">
                <span style="background:${col.bg};color:${col.color};padding:0.25rem 0.65rem;border-radius:20px;font-size:0.72rem;font-weight:700;white-space:nowrap;">${actionLabel}</span>
            </td>
            <td style="padding:0.75rem 1rem;font-size:0.78rem;color:var(--text-secondary);font-family:monospace;">${targetLabel}</td>
            <td style="padding:0.75rem 1rem;font-size:0.78rem;color:var(--text-secondary);max-width:250px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${detailsStr}">${detailsStr}</td>
        </tr>`;
    }).join('');
}

document.getElementById('auditActionFilter')?.addEventListener('change', renderAuditLog);
document.getElementById('auditRefreshBtn')?.addEventListener('click', loadAuditLog);

// ── SUPPORT TICKETS ───────────────────────────────────────────────────────────
let allTickets = [];
let selectedTicketId = null;

async function loadTickets() {
    try {
        const { data } = await apiFetch('/support/tickets');
        allTickets = data.tickets;
        const openCount = allTickets.filter(t => t.status === 'open').length;
        const badge = document.getElementById('ticketsBadge');
        if (badge) {
            badge.textContent = openCount;
            badge.style.display = openCount > 0 ? 'inline' : 'none';
        }
        renderTickets();
    } catch (err) {
        console.error('Error loading tickets:', err);
    }
}

function renderTickets() {
    const statusFilter = document.getElementById('ticketStatusFilter')?.value;
    let list = allTickets;
    if (statusFilter) list = list.filter(t => t.status === statusFilter);

    const tbody = document.getElementById('ticketsBody');
    if (!tbody) return;

    if (!list.length) {
        tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:2rem;color:var(--text-secondary);">No tickets found</td></tr>';
        return;
    }

    tbody.innerHTML = list.map(t => {
        const date = t.createdAt ? new Date(t.createdAt).toLocaleDateString('en-GB', {
            day: 'numeric', month: 'short', year: 'numeric'
        }) : '—';
        const statusColor = t.status === 'open' ? '#f68634' : '#16a34a';
        const statusBg = t.status === 'open' ? 'rgba(246,134,52,0.1)' : 'rgba(22,163,74,0.1)';
        return `<tr style="border-bottom:1px solid var(--border-color);">
            <td style="padding:0.85rem 1rem;">
                <div style="font-weight:600;font-size:0.88rem;">${t.name || '—'}</div>
                <div style="font-size:0.75rem;color:var(--text-secondary);">${t.email || ''}</div>
            </td>
            <td style="padding:0.85rem 1rem;font-size:0.85rem;">${t.category || '—'}</td>
            <td style="padding:0.85rem 1rem;font-size:0.85rem;max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${t.subject || '—'}</td>
            <td style="padding:0.85rem 1rem;">
                <span style="background:${statusBg};color:${statusColor};padding:0.25rem 0.75rem;border-radius:20px;font-size:0.75rem;font-weight:700;">${t.status}</span>
            </td>
            <td style="padding:0.85rem 1rem;font-size:0.82rem;color:var(--text-secondary);">${date}</td>
            <td style="padding:0.85rem 1rem;">
                <button class="view-ticket-btn" data-id="${t.id}" style="padding:0.35rem 0.85rem;border-radius:7px;border:1px solid var(--border-color);background:#fff;font-size:0.8rem;cursor:pointer;font-weight:600;">View</button>
            </td>
        </tr>`;
    }).join('');

    tbody.querySelectorAll('.view-ticket-btn').forEach(btn => {
        btn.addEventListener('click', () => openTicketModal(btn.dataset.id));
    });
}

function openTicketModal(id) {
    selectedTicketId = id;
    const t = allTickets.find(x => x.id === id);
    if (!t) return;

    document.getElementById('ticketModalTitle').textContent = t.subject || 'Ticket Details';
    document.getElementById('ticketModalBody').innerHTML = `
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.75rem;background:#f8fafc;border-radius:12px;padding:1.25rem;margin-bottom:1rem;font-size:0.875rem;">
            <div><div style="color:var(--text-secondary);font-size:0.72rem;margin-bottom:0.2rem;">CLIENT</div><div style="font-weight:600;">${t.name || '—'}</div></div>
            <div><div style="color:var(--text-secondary);font-size:0.72rem;margin-bottom:0.2rem;">EMAIL</div><div style="font-weight:600;">${t.email || '—'}</div></div>
            <div><div style="color:var(--text-secondary);font-size:0.72rem;margin-bottom:0.2rem;">PHONE</div><div style="font-weight:600;">${t.phone || '—'}</div></div>
            <div><div style="color:var(--text-secondary);font-size:0.72rem;margin-bottom:0.2rem;">CATEGORY</div><div style="font-weight:600;">${t.category || '—'}</div></div>
            <div><div style="color:var(--text-secondary);font-size:0.72rem;margin-bottom:0.2rem;">STATUS</div><div style="font-weight:600;">${t.status || '—'}</div></div>
            <div><div style="color:var(--text-secondary);font-size:0.72rem;margin-bottom:0.2rem;">DATE</div><div style="font-weight:600;">${t.createdAt ? new Date(t.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}</div></div>
        </div>
        <div style="margin-bottom:1rem;">
            <div style="font-size:0.82rem;font-weight:700;color:var(--brand-navy);margin-bottom:0.5rem;">Message</div>
            <div style="background:#f8fafc;border:1px solid var(--border-color);border-radius:10px;padding:1rem;font-size:0.875rem;line-height:1.6;">${t.message || '—'}</div>
        </div>
        ${t.adminNote ? `<div style="margin-bottom:1rem;">
            <div style="font-size:0.82rem;font-weight:700;color:var(--brand-navy);margin-bottom:0.5rem;">Previous Note</div>
            <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;padding:1rem;font-size:0.875rem;">${t.adminNote}</div>
        </div>` : ''}
        <div>
            <label style="font-size:0.82rem;font-weight:700;color:var(--brand-navy);display:block;margin-bottom:0.4rem;">Admin Note (optional)</label>
            <textarea id="ticketAdminNote" style="width:100%;padding:0.75rem;border-radius:10px;border:1px solid var(--border-color);font-size:0.875rem;resize:vertical;min-height:80px;" placeholder="Add a response or note...">${t.adminNote || ''}</textarea>
        </div>`;

    const resolveBtn = document.getElementById('ticketResolveBtn');
    resolveBtn.style.display = t.status === 'resolved' ? 'none' : 'inline-flex';

    document.getElementById('ticketModal').style.display = 'flex';
}

document.getElementById('ticketResolveBtn').addEventListener('click', async () => {
    if (!selectedTicketId) return;
    const note = document.getElementById('ticketAdminNote')?.value || '';
    const btn = document.getElementById('ticketResolveBtn');
    btn.disabled = true; btn.textContent = 'Resolving…';
    try {
        await apiFetch(`/support/tickets/${selectedTicketId}`, {
            method: 'PATCH',
            body: JSON.stringify({ status: 'resolved', adminNote: note })
        });
        allTickets = allTickets.map(t =>
            t.id === selectedTicketId ? { ...t, status: 'resolved', adminNote: note } : t
        );
        document.getElementById('ticketModal').style.display = 'none';
        renderTickets();
        const openCount = allTickets.filter(t => t.status === 'open').length;
        const badge = document.getElementById('ticketsBadge');
        if (badge) {
            badge.textContent = openCount;
            badge.style.display = openCount > 0 ? 'inline' : 'none';
        }
        toast('Ticket marked as resolved', 'success');
    } catch (err) {
        toast('Error updating ticket', 'error');
    } finally { btn.disabled = false; btn.textContent = 'Mark as Resolved'; }
});

['ticketModalClose', 'ticketModalCancel'].forEach(id => {
    document.getElementById(id)?.addEventListener('click', () => {
        document.getElementById('ticketModal').style.display = 'none';
    });
});


document.getElementById('ticketStatusFilter')?.addEventListener('change', renderTickets);
document.getElementById('credentialsModalClose').addEventListener('click', () => {
    document.getElementById('credentialsModal').classList.remove('show');
});
document.getElementById('credentialsDoneBtn').addEventListener('click', () => {
    document.getElementById('credentialsModal').classList.remove('show');
});

// LOGOUT
document.getElementById('logoutLink').addEventListener('click', async e => { e.preventDefault(); await signOut(auth); window.location.href = 'index.html'; });