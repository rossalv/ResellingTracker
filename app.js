/* Reseller Tracker — inventory, sales, fees, expenses & profit.
 * No build step, no dependencies. Data lives on the device (IndexedDB,
 * with a localStorage fallback). Money is stored as integer cents.
 */
(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Utilities
  // ---------------------------------------------------------------------------
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => Array.from(el.querySelectorAll(sel));
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);
  const pad = (n) => String(n).padStart(2, '0');
  const int = (v) => (Number.isFinite(+v) ? Math.round(+v) : 0);
  const sum = (arr, fn) => arr.reduce((t, x) => t + fn(x), 0);

  function uid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  // Dates are stored as local 'YYYY-MM-DD' strings.
  const isoOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const todayISO = () => isoOf(new Date());
  const isISODate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
  function parseISO(s) {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  function addDays(s, n) {
    const d = parseISO(s);
    d.setDate(d.getDate() + n);
    return isoOf(d);
  }
  function daysBetween(a, b) {
    return Math.round((parseISO(b) - parseISO(a)) / 86400000);
  }
  function fmtDate(s) {
    if (!isISODate(s)) return '—';
    const d = parseISO(s);
    const opts = { month: 'short', day: 'numeric' };
    if (d.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
    return d.toLocaleDateString(undefined, opts);
  }

  // Money ---------------------------------------------------------------------
  const fmtCache = {};
  function moneyFmt(key, opts) {
    const cur = state.settings.currency || 'USD';
    const k = key + cur;
    if (!fmtCache[k]) {
      try { fmtCache[k] = new Intl.NumberFormat(undefined, Object.assign({ style: 'currency', currency: cur }, opts)); }
      catch (e) { fmtCache[k] = new Intl.NumberFormat(undefined, Object.assign({ style: 'currency', currency: 'USD' }, opts)); }
    }
    return fmtCache[k];
  }
  const money = (c) => moneyFmt('std').format((c || 0) / 100);
  const moneyCompact = (c) =>
    moneyFmt('cmp', { notation: 'compact', maximumFractionDigits: 1 }).format((c || 0) / 100);
  const signedMoney = (c) => (c > 0 ? '+' : '') + money(c);
  function currencySymbol() {
    try {
      const p = moneyFmt('sym').formatToParts(0).find((x) => x.type === 'currency');
      return p ? p.value : '$';
    } catch (e) { return '$'; }
  }
  /** Parse a user-entered amount into cents. '' -> 0. Invalid -> null. */
  function parseMoney(v) {
    let s = String(v == null ? '' : v).trim();
    if (!s) return 0;
    s = s.replace(/[^\d.,-]/g, '');
    if (s.includes(',') && !s.includes('.')) {
      // "12,50" -> decimal comma; "1,250" -> thousands separator
      s = /,\d{1,2}$/.test(s) ? s.replace(',', '.') : s.replace(/,/g, '');
    } else {
      s = s.replace(/,/g, '');
    }
    const n = Number(s);
    if (!Number.isFinite(n) || s === '' || s === '-' || s === '.') return null;
    return Math.round(n * 100);
  }
  const moneyInput = (c) => (c ? (c / 100).toFixed(2) : '');
  const pct = (x) => (x == null || !Number.isFinite(x) ? '—' : `${Math.round(x * 100)}%`);
  const toneClass = (c) => (c > 0 ? 'pos' : c < 0 ? 'neg' : '');

  // ---------------------------------------------------------------------------
  // Defaults
  // ---------------------------------------------------------------------------
  // Fee presets are typical published rates; they change, so users can edit them.
  const DEFAULT_PLATFORMS = [
    { name: 'eBay', pct: 13.6, fixed: 40 },
    { name: 'Poshmark', pct: 20, fixed: 0 },
    { name: 'Mercari', pct: 10, fixed: 0 },
    { name: 'Depop', pct: 3.3, fixed: 45 },
    { name: 'Etsy', pct: 9.5, fixed: 45 },
    { name: 'Facebook Marketplace', pct: 10, fixed: 0 },
    { name: 'Local / Cash', pct: 0, fixed: 0 },
  ];
  const EXPENSE_CATEGORIES = [
    'Supplies & packaging',
    'Shipping',
    'Mileage / travel',
    'Subscriptions & software',
    'Storage',
    'Other',
  ];
  const CURRENCIES = ['USD', 'CAD', 'GBP', 'EUR', 'AUD', 'NZD'];

  function defaultSettings() {
    return {
      currency: 'USD',
      staleDays: 60,
      platforms: DEFAULT_PLATFORMS.map((p) => Object.assign({ id: uid() }, p)),
    };
  }

  // ---------------------------------------------------------------------------
  // State + persistence
  // ---------------------------------------------------------------------------
  const state = { items: [], expenses: [], settings: defaultSettings() };

  const store = {
    db: null,
    fallback: false,
    async open() {
      if (!('indexedDB' in window)) { this.fallback = true; return; }
      try {
        this.db = await new Promise((resolve, reject) => {
          const req = indexedDB.open('reseller-tracker', 1);
          req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains('items')) db.createObjectStore('items', { keyPath: 'id' });
            if (!db.objectStoreNames.contains('expenses')) db.createObjectStore('expenses', { keyPath: 'id' });
            if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
          req.onblocked = () => reject(new Error('blocked'));
        });
      } catch (e) {
        this.fallback = true;
      }
    },
    _tx(name, mode, fn) {
      return new Promise((resolve, reject) => {
        const tx = this.db.transaction(name, mode);
        const os = tx.objectStore(name);
        let out;
        const r = fn(os);
        if (r) r.onsuccess = () => { out = r.result; };
        tx.oncomplete = () => resolve(out);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('aborted'));
      });
    },
    async getAll(name) {
      if (this.fallback) {
        try { return JSON.parse(localStorage.getItem('rt:' + name) || '[]'); } catch (e) { return []; }
      }
      return (await this._tx(name, 'readonly', (os) => os.getAll())) || [];
    },
    _saveFallback(name) {
      const data = name === 'meta' ? [{ key: 'settings', value: state.settings }] : state[name];
      localStorage.setItem('rt:' + name, JSON.stringify(data));
    },
    async put(name, rec) {
      if (this.fallback) return this._saveFallback(name);
      return this._tx(name, 'readwrite', (os) => os.put(rec));
    },
    async del(name, id) {
      if (this.fallback) return this._saveFallback(name);
      return this._tx(name, 'readwrite', (os) => os.delete(id));
    },
    async replaceAll(name, recs) {
      if (this.fallback) return this._saveFallback(name);
      return this._tx(name, 'readwrite', (os) => {
        os.clear();
        recs.forEach((r) => os.put(r));
      });
    },
  };

  let persistRequested = false;
  async function save(name, rec) {
    try {
      await store.put(name, rec);
      if (!persistRequested && navigator.storage && navigator.storage.persist) {
        persistRequested = true;
        navigator.storage.persist().catch(() => {});
      }
    } catch (e) {
      console.error(e);
      toast('Could not save — storage may be full.');
    }
  }
  async function remove(name, id) {
    try { await store.del(name, id); } catch (e) { console.error(e); toast('Could not delete.'); }
  }
  const saveSettings = () => save('meta', { key: 'settings', value: state.settings });

  // Normalisers (used for loading, importing) ----------------------------------
  const str = (v, max = 500) => String(v == null ? '' : v).slice(0, max);
  function normalizeSale(s) {
    s = s || {};
    return {
      date: isISODate(s.date) ? s.date : todayISO(),
      platform: str(s.platform, 80),
      price: int(s.price),
      shipCharged: int(s.shipCharged),
      fees: int(s.fees),
      shipCost: int(s.shipCost),
      other: int(s.other),
    };
  }
  function normalizeItem(o) {
    o = o || {};
    let status = ['unlisted', 'listed', 'sold'].includes(o.status) ? o.status : 'unlisted';
    if (status === 'sold' && !o.sale) status = 'unlisted';
    return {
      id: o.id ? str(o.id, 64) : uid(),
      name: str(o.name, 200) || 'Untitled item',
      sku: str(o.sku, 80),
      category: str(o.category, 80),
      source: str(o.source, 120),
      purchaseDate: isISODate(o.purchaseDate) ? o.purchaseDate : '',
      cost: int(o.cost),
      status,
      listPrice: int(o.listPrice),
      platform: str(o.platform, 80),
      listedDate: isISODate(o.listedDate) ? o.listedDate : '',
      notes: str(o.notes, 4000),
      photo: typeof o.photo === 'string' && o.photo.startsWith('data:image/') ? o.photo : '',
      sale: status === 'sold' ? normalizeSale(o.sale) : null,
      createdAt: int(o.createdAt) || Date.now(),
      updatedAt: int(o.updatedAt) || Date.now(),
    };
  }
  function normalizeExpense(o) {
    o = o || {};
    return {
      id: o.id ? str(o.id, 64) : uid(),
      date: isISODate(o.date) ? o.date : todayISO(),
      category: str(o.category, 80) || 'Other',
      description: str(o.description, 300),
      amount: int(o.amount),
      createdAt: int(o.createdAt) || Date.now(),
    };
  }
  function normalizeSettings(o) {
    const d = defaultSettings();
    if (!o || typeof o !== 'object') return d;
    return {
      currency: CURRENCIES.includes(o.currency) ? o.currency : d.currency,
      staleDays: Math.max(1, Math.min(3650, int(o.staleDays) || d.staleDays)),
      platforms: Array.isArray(o.platforms) && o.platforms.length
        ? o.platforms.map((p) => ({
            id: p.id ? str(p.id, 64) : uid(),
            name: str(p.name, 80) || 'Platform',
            pct: Math.max(0, Math.min(100, Number(p.pct) || 0)),
            fixed: Math.max(0, int(p.fixed)),
          }))
        : d.platforms,
    };
  }

  async function loadAll() {
    await store.open();
    const [items, expenses, meta] = await Promise.all([
      store.getAll('items'), store.getAll('expenses'), store.getAll('meta'),
    ]);
    state.items = items.map(normalizeItem);
    state.expenses = expenses.map(normalizeExpense);
    const s = meta.find((m) => m.key === 'settings');
    state.settings = normalizeSettings(s && s.value);
  }

  // ---------------------------------------------------------------------------
  // Domain calculations
  // ---------------------------------------------------------------------------
  const isSold = (it) => it.status === 'sold' && it.sale;
  const saleRevenue = (it) => it.sale.price + it.sale.shipCharged;
  const saleCosts = (it) => it.sale.fees + it.sale.shipCost + it.sale.other;
  const saleProfit = (it) => saleRevenue(it) - saleCosts(it) - it.cost;
  const daysHeld = (it) => (it.purchaseDate ? daysBetween(it.purchaseDate, isSold(it) ? it.sale.date : todayISO()) : null);
  const isStale = (it) => !isSold(it) && it.purchaseDate && daysHeld(it) >= state.settings.staleDays;
  const platformByName = (name) => state.settings.platforms.find((p) => p.name === name);

  function estimateFees(platformName, price, shipCharged) {
    const p = platformByName(platformName);
    if (!p || price <= 0) return 0;
    return Math.round(((price + shipCharged) * p.pct) / 100) + p.fixed;
  }

  const PERIODS = [
    ['month', 'This month'],
    ['lastmonth', 'Last month'],
    ['30d', '30 days'],
    ['year', 'This year'],
    ['all', 'All time'],
  ];
  function rangeFor(period) {
    const t = todayISO();
    const d = new Date();
    switch (period) {
      case 'month': return { start: isoOf(new Date(d.getFullYear(), d.getMonth(), 1)), end: '9999-12-31' };
      case 'lastmonth':
        return {
          start: isoOf(new Date(d.getFullYear(), d.getMonth() - 1, 1)),
          end: isoOf(new Date(d.getFullYear(), d.getMonth(), 0)),
        };
      case '30d': return { start: addDays(t, -29), end: '9999-12-31' };
      case 'year': return { start: `${d.getFullYear()}-01-01`, end: '9999-12-31' };
      default: return null;
    }
  }
  const inRange = (date, r) => !r || (date >= r.start && date <= r.end);
  const periodLabel = (p) => (PERIODS.find((x) => x[0] === p) || PERIODS[4])[1];

  // ---------------------------------------------------------------------------
  // UI state + routing
  // ---------------------------------------------------------------------------
  const ui = {
    route: 'dashboard',
    dashPeriod: localStorage.getItem('rt:dashPeriod') || '30d',
    inv: { filter: 'all', q: '', sort: 'newest' },
    sold: { period: 'all', q: '', sort: 'recent' },
    exp: { period: 'all', q: '' },
  };
  const ROUTES = {
    dashboard: { title: 'Dashboard', render: renderDashboard },
    inventory: { title: 'Inventory', render: renderInventory },
    sold: { title: 'Sold', render: renderSold },
    expenses: { title: 'Expenses', render: renderExpenses },
  };
  const view = $('#view');

  function route() {
    const r = (location.hash || '#dashboard').slice(1);
    ui.route = ROUTES[r] ? r : 'dashboard';
    render();
  }
  function render() {
    const r = ROUTES[ui.route];
    $('#page-title').textContent = r.title;
    document.title = `${r.title} · Reseller Tracker`;
    $$('.tabbar a').forEach((a) => {
      if (a.dataset.tab === ui.route) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    $('#fab').setAttribute('aria-label', ui.route === 'expenses' ? 'Add expense' : 'Add item');
    r.render();
  }
  function rerenderKeepScroll() {
    const y = window.scrollY;
    render();
    window.scrollTo(0, y);
  }

  function segHTML(name, options, current) {
    return `<div class="seg" role="group" data-seg="${name}">${options
      .map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${v === current}">${esc(l)}</button>`)
      .join('')}</div>`;
  }
  function bindSeg(name, fn) {
    const el = $(`[data-seg="${name}"]`, view);
    if (!el) return;
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-v]');
      if (!b) return;
      $$('button', el).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      fn(b.dataset.v);
    });
  }

  function thumbHTML(it) {
    if (it.photo) return `<span class="thumb"><img src="${it.photo}" alt=""></span>`;
    const ch = (it.name || '?').trim().charAt(0).toUpperCase() || '?';
    return `<span class="thumb" aria-hidden="true">${esc(ch)}</span>`;
  }

  // ---------------------------------------------------------------------------
  // Dashboard
  // ---------------------------------------------------------------------------
  function renderDashboard() {
    if (!state.items.length && !state.expenses.length) {
      view.innerHTML = `
        <div class="card empty">
          <h3>Welcome to Reseller Tracker</h3>
          <p>Log what you buy, mark it sold when it sells, and see your real profit after fees, shipping and expenses.</p>
          <div class="btn-row" style="max-width:420px;margin:0 auto">
            <button class="btn primary" data-act="add-item">Add your first item</button>
            <button class="btn" data-act="demo">Try with demo data</button>
          </div>
          <p class="muted" style="margin-top:18px;font-size:13px">Your data stays on this device. Use Settings → Export to back it up.</p>
        </div>`;
      return;
    }

    const period = ui.dashPeriod;
    const r = rangeFor(period);
    const sold = state.items.filter((i) => isSold(i) && inRange(i.sale.date, r));
    const exps = state.expenses.filter((e) => inRange(e.date, r));
    const gross = sum(sold, saleProfit);
    const revenue = sum(sold, saleRevenue);
    const cogs = sum(sold, (i) => i.cost);
    const feesShip = sum(sold, saleCosts);
    const expTotal = sum(exps, (e) => e.amount);
    const net = gross - expTotal;
    const roi = cogs > 0 ? gross / cogs : null;
    const margin = revenue > 0 ? gross / revenue : null;
    const held = sold.map(daysHeld).filter((d) => d != null);
    const avgDays = held.length ? Math.round(sum(held, (d) => d) / held.length) : null;

    const inv = state.items.filter((i) => !isSold(i));
    const invCost = sum(inv, (i) => i.cost);
    const listed = inv.filter((i) => i.status === 'listed');
    const listedValue = sum(listed, (i) => i.listPrice);
    const stale = inv.filter(isStale).sort((a, b) => (a.purchaseDate < b.purchaseDate ? -1 : 1));
    const unlistedCount = inv.length - listed.length;

    const kpi = (label, value, sub, cls = '') =>
      `<div class="kpi ${cls}"><div class="label">${esc(label)}</div><div class="value num">${value}</div>${
        sub ? `<div class="sub">${sub}</div>` : ''
      }</div>`;

    // Platform breakdown
    const byPlat = {};
    sold.forEach((i) => {
      const k = i.sale.platform || 'Other';
      const b = (byPlat[k] = byPlat[k] || { n: 0, rev: 0, profit: 0 });
      b.n++; b.rev += saleRevenue(i); b.profit += saleProfit(i);
    });
    const platRows = Object.entries(byPlat).sort((a, b) => b[1].profit - a[1].profit);

    view.innerHTML = `
      ${segHTML('dash-period', PERIODS, period)}
      <div class="kpis">
        ${kpi(`Net profit · ${periodLabel(period)}`, `<span class="${toneClass(net)}">${money(net)}</span>`,
          `${money(gross)} from sales − ${money(expTotal)} expenses`, 'hero')}
        ${kpi('Revenue', money(revenue), `${sold.length} sale${sold.length === 1 ? '' : 's'}`)}
        ${kpi('Avg profit / sale', sold.length ? money(Math.round(gross / sold.length)) : '—', `Margin ${pct(margin)}`)}
        ${kpi('ROI', pct(roi), `on ${money(cogs)} cost of goods`)}
        ${kpi('Avg days to sell', avgDays == null ? '—' : avgDays, 'purchase → sale')}
        ${kpi('Fees & shipping', money(feesShip), 'paid on sales')}
        ${kpi('Expenses', money(expTotal), `${exps.length} entr${exps.length === 1 ? 'y' : 'ies'}`)}
        ${kpi('In inventory', inv.length, `${money(invCost)} at cost`)}
        ${kpi('Listed value', money(listedValue), `${listed.length} listed · ${unlistedCount} unlisted`)}
      </div>

      <div class="card">
        <h3>Net profit by month · last 12 months</h3>
        <div class="chart-wrap"><div class="chart" id="month-chart"></div></div>
        <details class="table-view"><summary>Show as table</summary><div id="month-table"></div></details>
      </div>

      <div class="card">
        <h3>By platform · ${esc(periodLabel(period))}</h3>
        ${platRows.length ? `
        <table class="tbl">
          <thead><tr><th>Platform</th><th class="r">Sales</th><th class="r">Revenue</th><th class="r">Profit</th></tr></thead>
          <tbody>${platRows.map(([k, b]) => `
            <tr><td>${esc(k)}</td><td class="r num">${b.n}</td><td class="r num">${money(b.rev)}</td>
            <td class="r num ${toneClass(b.profit)}">${money(b.profit)}</td></tr>`).join('')}
          </tbody>
        </table>` : `<p class="muted" style="margin:0">No sales in this period.</p>`}
      </div>

      <div class="card">
        <h3>Sitting too long · ${stale.length} item${stale.length === 1 ? '' : 's'} over ${state.settings.staleDays} days</h3>
        ${stale.length ? `<div class="list">${stale.slice(0, 5).map(invRowHTML).join('')}</div>
          ${stale.length > 5 ? `<div class="btn-row"><a class="btn block" href="#inventory" data-act="show-stale">See all ${stale.length}</a></div>` : ''}`
          : `<p class="muted" style="margin:0">Nothing stale. Nice turnover!</p>`}
      </div>`;

    bindSeg('dash-period', (v) => {
      ui.dashPeriod = v;
      localStorage.setItem('rt:dashPeriod', v);
      rerenderKeepScroll();
    });
    drawMonthlyChart();
  }

  function monthlySeries() {
    const d = new Date();
    const months = [];
    for (let k = 11; k >= 0; k--) {
      const m = new Date(d.getFullYear(), d.getMonth() - k, 1);
      months.push({
        key: `${m.getFullYear()}-${pad(m.getMonth() + 1)}`,
        label: m.toLocaleDateString(undefined, { month: 'short' }),
        full: m.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
        sales: 0, expenses: 0, n: 0,
      });
    }
    const idx = Object.fromEntries(months.map((m, i) => [m.key, i]));
    state.items.forEach((i) => {
      if (!isSold(i)) return;
      const k = idx[i.sale.date.slice(0, 7)];
      if (k != null) { months[k].sales += saleProfit(i); months[k].n++; }
    });
    state.expenses.forEach((e) => {
      const k = idx[e.date.slice(0, 7)];
      if (k != null) months[k].expenses += e.amount;
    });
    months.forEach((m) => { m.value = m.sales - m.expenses; });
    return months;
  }

  function niceTicks(min, max, count) {
    if (min === max) { max = min + 1; }
    const span = max - min;
    const step0 = span / count;
    const mag = Math.pow(10, Math.floor(Math.log10(step0)));
    const norm = step0 / mag;
    const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
    const lo = Math.floor(min / step) * step;
    const hi = Math.ceil(max / step) * step;
    const ticks = [];
    for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v));
    return ticks;
  }

  let chartObserver = null;
  function drawMonthlyChart() {
    const el = $('#month-chart');
    if (!el) return;
    const data = monthlySeries();
    $('#month-table').innerHTML = `<table class="tbl"><thead><tr><th>Month</th><th class="r">Sales profit</th><th class="r">Expenses</th><th class="r">Net</th></tr></thead><tbody>${
      data.slice().reverse().map((m) => `<tr><td>${esc(m.full)}</td><td class="r num">${money(m.sales)}</td><td class="r num">${money(m.expenses)}</td><td class="r num ${toneClass(m.value)}">${money(m.value)}</td></tr>`).join('')
    }</tbody></table>`;

    let lastW = 0;
    const draw = () => {
      const W = Math.max(260, Math.floor(el.clientWidth));
      if (W === lastW) return;
      lastW = W;
      const H = 200, padL = 48, padR = 4, padT = 10, padB = 24;
      const plotW = W - padL - padR, plotH = H - padT - padB;
      const vals = data.map((m) => m.value);
      const ticks = niceTicks(Math.min(0, ...vals), Math.max(0, ...vals, 100), 4);
      const top = ticks[ticks.length - 1], bottom = ticks[0];
      const y = (v) => padT + ((top - v) / (top - bottom)) * plotH;
      const slot = plotW / data.length;
      const bw = Math.min(32, Math.max(6, slot * 0.62));
      const labelEvery = slot < 30 ? 2 : 1;
      const r = Math.min(4, bw / 2);
      const bar = (x, v) => {
        const y0 = y(0), y1 = y(v), h = Math.abs(y1 - y0);
        if (h < 0.5) return '';
        const rr = Math.min(r, h);
        if (v >= 0) {
          return `M${x},${y0}V${y1 + rr}Q${x},${y1} ${x + rr},${y1}H${x + bw - rr}Q${x + bw},${y1} ${x + bw},${y1 + rr}V${y0}Z`;
        }
        return `M${x},${y0}V${y1 - rr}Q${x},${y1} ${x + rr},${y1}H${x + bw - rr}Q${x + bw},${y1} ${x + bw},${y1 - rr}V${y0}Z`;
      };
      let svg = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Bar chart of net profit per month for the last 12 months">`;
      ticks.forEach((t) => {
        const ty = y(t);
        svg += `<line class="${t === 0 ? 'zero' : 'gridline'}" x1="${padL}" x2="${W - padR}" y1="${ty}" y2="${ty}"/>`;
        svg += `<text class="axis-label num" x="${padL - 6}" y="${ty + 4}" text-anchor="end">${esc(moneyCompact(t))}</text>`;
      });
      data.forEach((m, i) => {
        const x = padL + i * slot + (slot - bw) / 2;
        svg += `<rect class="hit" data-i="${i}" x="${padL + i * slot}" y="${padT}" width="${slot}" height="${plotH + padB}"/>`;
        svg += `<path class="bar" data-bar="${i}" d="${bar(x, m.value)}"/>`;
        if (i % labelEvery === (data.length - 1) % labelEvery) {
          svg += `<text class="axis-label" x="${padL + i * slot + slot / 2}" y="${H - 6}" text-anchor="middle">${esc(m.label)}</text>`;
        }
      });
      svg += '</svg>';
      el.innerHTML = svg;
    };
    draw();

    const tip = $('#chart-tip');
    const show = (target) => {
      const i = +target.dataset.i;
      const m = data[i];
      $$('.bar.active', el).forEach((b) => b.classList.remove('active'));
      const b = $(`[data-bar="${i}"]`, el);
      if (b) b.classList.add('active');
      tip.innerHTML = `<b>${esc(m.full)}</b>Net ${esc(money(m.value))} · ${m.n} sale${m.n === 1 ? '' : 's'}`;
      const rect = (b && b.getBBox().height ? b : target).getBoundingClientRect();
      tip.style.left = `${Math.min(window.innerWidth - 90, Math.max(90, rect.left + rect.width / 2))}px`;
      tip.style.top = `${Math.max(48, rect.top)}px`;
      tip.hidden = false;
    };
    const hide = () => {
      tip.hidden = true;
      $$('.bar.active', el).forEach((b) => b.classList.remove('active'));
    };
    el.addEventListener('pointerover', (e) => { const h = e.target.closest('.hit'); if (h) show(h); });
    el.addEventListener('pointerdown', (e) => { const h = e.target.closest('.hit'); if (h) show(h); });
    el.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
    hideChartTip = hide;

    if (chartObserver) chartObserver.disconnect();
    if ('ResizeObserver' in window) {
      chartObserver = new ResizeObserver(() => { hide(); draw(); });
      chartObserver.observe(el);
    }
  }
  let hideChartTip = () => {};
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#month-chart')) hideChartTip(); });
  window.addEventListener('scroll', () => hideChartTip(), { passive: true });

  // ---------------------------------------------------------------------------
  // Inventory
  // ---------------------------------------------------------------------------
  function invRowHTML(it) {
    const d = daysHeld(it);
    const badges = [];
    if (it.status === 'listed') badges.push('<span class="badge listed">Listed</span>');
    else badges.push('<span class="badge">Unlisted</span>');
    if (isStale(it)) badges.push(`<span class="badge stale">${d}d</span>`);
    const sub = [it.category, it.status === 'listed' && it.platform, d != null && !isStale(it) ? `${d}d held` : '']
      .filter(Boolean).map(esc).join(' · ');
    const big = it.status === 'listed' && it.listPrice ? money(it.listPrice) : money(it.cost);
    const small = it.status === 'listed' && it.listPrice ? `cost ${money(it.cost)}` : 'cost';
    return `<button class="row" data-open="${esc(it.id)}">
      ${thumbHTML(it)}
      <span class="row-main">
        <span class="row-title" style="display:block">${esc(it.name)}</span>
        <span class="row-sub" style="display:block">${badges.join(' ')} ${sub}</span>
      </span>
      <span class="row-end"><span class="big num" style="display:block">${big}</span><span class="small num" style="display:block">${small}</span></span>
    </button>`;
  }

  function matches(q, ...fields) {
    if (!q) return true;
    const hay = fields.join(' ').toLowerCase();
    return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
  }

  function renderInventory() {
    const s = ui.inv;
    view.innerHTML = `
      ${segHTML('inv-filter', [['all', 'All'], ['unlisted', 'Unlisted'], ['listed', 'Listed'], ['stale', 'Stale']], s.filter)}
      <div class="toolbar">
        <input class="search" type="search" id="inv-q" placeholder="Search name, SKU, category…" value="${esc(s.q)}" aria-label="Search inventory" enterkeyhint="search">
        <select id="inv-sort" aria-label="Sort">
          <option value="newest">Newest</option>
          <option value="oldest">Oldest</option>
          <option value="cost-desc">Cost ↓</option>
          <option value="price-desc">Price ↓</option>
          <option value="name">Name A–Z</option>
        </select>
      </div>
      <div id="inv-summary" class="list-summary"></div>
      <div id="inv-list" class="list"></div>`;
    $('#inv-sort').value = s.sort;
    bindSeg('inv-filter', (v) => { s.filter = v; renderInvList(); });
    $('#inv-q').addEventListener('input', (e) => { s.q = e.target.value; renderInvList(); });
    $('#inv-sort').addEventListener('change', (e) => { s.sort = e.target.value; renderInvList(); });
    renderInvList();
  }

  function renderInvList() {
    const s = ui.inv;
    let list = state.items.filter((i) => !isSold(i));
    const total = list.length;
    if (s.filter === 'listed') list = list.filter((i) => i.status === 'listed');
    if (s.filter === 'unlisted') list = list.filter((i) => i.status !== 'listed');
    if (s.filter === 'stale') list = list.filter(isStale);
    list = list.filter((i) => matches(s.q, i.name, i.sku, i.category, i.source, i.platform, i.notes));
    const byDate = (i) => i.purchaseDate || '0000';
    const sorters = {
      newest: (a, b) => byDate(b).localeCompare(byDate(a)) || b.createdAt - a.createdAt,
      oldest: (a, b) => byDate(a).localeCompare(byDate(b)) || a.createdAt - b.createdAt,
      'cost-desc': (a, b) => b.cost - a.cost,
      'price-desc': (a, b) => b.listPrice - a.listPrice,
      name: (a, b) => a.name.localeCompare(b.name),
    };
    list.sort(sorters[s.sort] || sorters.newest);
    $('#inv-summary').innerHTML = `<span>${list.length} item${list.length === 1 ? '' : 's'}</span>
      <span class="num">${money(sum(list, (i) => i.cost))} cost · ${money(sum(list, (i) => (i.status === 'listed' ? i.listPrice : 0)))} listed</span>`;
    $('#inv-list').innerHTML = list.length
      ? list.map(invRowHTML).join('')
      : total
        ? `<div class="empty"><p>No items match.</p></div>`
        : `<div class="empty"><h3>No inventory yet</h3><p>Tap + to add something you bought to resell.</p>
           <button class="btn primary" data-act="add-item">Add item</button></div>`;
  }

  // ---------------------------------------------------------------------------
  // Sold
  // ---------------------------------------------------------------------------
  function soldRowHTML(it) {
    const p = saleProfit(it);
    const sub = [`${fmtDate(it.sale.date)}`, it.sale.platform].filter(Boolean).map(esc).join(' · ');
    return `<button class="row" data-open="${esc(it.id)}">
      ${thumbHTML(it)}
      <span class="row-main">
        <span class="row-title" style="display:block">${esc(it.name)}</span>
        <span class="row-sub" style="display:block">${sub}</span>
      </span>
      <span class="row-end"><span class="big num ${toneClass(p)}" style="display:block">${signedMoney(p)}</span>
      <span class="small num" style="display:block">sold ${money(saleRevenue(it))}</span></span>
    </button>`;
  }

  function renderSold() {
    const s = ui.sold;
    view.innerHTML = `
      ${segHTML('sold-period', PERIODS, s.period)}
      <div class="toolbar">
        <input class="search" type="search" id="sold-q" placeholder="Search sold items…" value="${esc(s.q)}" aria-label="Search sold items" enterkeyhint="search">
        <select id="sold-sort" aria-label="Sort">
          <option value="recent">Recent</option>
          <option value="profit-desc">Profit ↓</option>
          <option value="profit-asc">Profit ↑</option>
          <option value="days">Fastest</option>
        </select>
      </div>
      <div id="sold-summary" class="list-summary"></div>
      <div id="sold-list" class="list"></div>`;
    $('#sold-sort').value = s.sort;
    bindSeg('sold-period', (v) => { s.period = v; renderSoldList(); });
    $('#sold-q').addEventListener('input', (e) => { s.q = e.target.value; renderSoldList(); });
    $('#sold-sort').addEventListener('change', (e) => { s.sort = e.target.value; renderSoldList(); });
    renderSoldList();
  }

  function renderSoldList() {
    const s = ui.sold;
    const r = rangeFor(s.period);
    const all = state.items.filter(isSold);
    let list = all.filter((i) => inRange(i.sale.date, r))
      .filter((i) => matches(s.q, i.name, i.sku, i.category, i.sale.platform, i.notes));
    const dh = (i) => { const d = daysHeld(i); return d == null ? 1e9 : d; };
    const sorters = {
      recent: (a, b) => b.sale.date.localeCompare(a.sale.date) || b.updatedAt - a.updatedAt,
      'profit-desc': (a, b) => saleProfit(b) - saleProfit(a),
      'profit-asc': (a, b) => saleProfit(a) - saleProfit(b),
      days: (a, b) => dh(a) - dh(b),
    };
    list.sort(sorters[s.sort] || sorters.recent);
    const profit = sum(list, saleProfit);
    $('#sold-summary').innerHTML = `<span>${list.length} sale${list.length === 1 ? '' : 's'} · ${money(sum(list, saleRevenue))}</span>
      <span class="num">Profit <b class="${toneClass(profit)}">${money(profit)}</b></span>`;
    $('#sold-list').innerHTML = list.length
      ? list.map(soldRowHTML).join('')
      : all.length
        ? `<div class="empty"><p>No sales match.</p></div>`
        : `<div class="empty"><h3>No sales yet</h3><p>Open an item in Inventory and tap “Mark as sold”.</p>
           <a class="btn" href="#inventory">Go to inventory</a></div>`;
  }

  // ---------------------------------------------------------------------------
  // Expenses
  // ---------------------------------------------------------------------------
  function renderExpenses() {
    const s = ui.exp;
    view.innerHTML = `
      ${segHTML('exp-period', PERIODS, s.period)}
      <div class="toolbar">
        <input class="search" type="search" id="exp-q" placeholder="Search expenses…" value="${esc(s.q)}" aria-label="Search expenses" enterkeyhint="search">
      </div>
      <div id="exp-summary" class="list-summary"></div>
      <div id="exp-cats"></div>
      <div id="exp-list" class="list"></div>`;
    bindSeg('exp-period', (v) => { s.period = v; renderExpList(); });
    $('#exp-q').addEventListener('input', (e) => { s.q = e.target.value; renderExpList(); });
    renderExpList();
  }

  function renderExpList() {
    const s = ui.exp;
    const r = rangeFor(s.period);
    const list = state.expenses
      .filter((e) => inRange(e.date, r))
      .filter((e) => matches(s.q, e.category, e.description))
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
    $('#exp-summary').innerHTML = `<span>${list.length} expense${list.length === 1 ? '' : 's'}</span><span class="num">Total <b>${money(sum(list, (e) => e.amount))}</b></span>`;
    const cats = {};
    list.forEach((e) => { cats[e.category] = (cats[e.category] || 0) + e.amount; });
    const catRows = Object.entries(cats).sort((a, b) => b[1] - a[1]);
    $('#exp-cats').innerHTML = catRows.length > 1
      ? `<div class="card" style="margin-bottom:12px;padding:10px 14px"><table class="tbl"><tbody>${catRows
          .map(([c, v]) => `<tr><td>${esc(c)}</td><td class="r num">${money(v)}</td></tr>`).join('')}</tbody></table></div>`
      : '';
    $('#exp-list').innerHTML = list.length
      ? list.map((e) => `<button class="row" data-exp="${esc(e.id)}">
          <span class="thumb" aria-hidden="true">${esc((e.category || '?').charAt(0).toUpperCase())}</span>
          <span class="row-main">
            <span class="row-title" style="display:block">${esc(e.description || e.category)}</span>
            <span class="row-sub" style="display:block">${esc(fmtDate(e.date))} · ${esc(e.category)}</span>
          </span>
          <span class="row-end"><span class="big num" style="display:block">${money(e.amount)}</span></span>
        </button>`).join('')
      : state.expenses.length
        ? `<div class="empty"><p>No expenses match.</p></div>`
        : `<div class="empty"><h3>No expenses yet</h3><p>Track supplies, mileage, subscriptions and other costs so your net profit is real.</p>
           <button class="btn primary" data-act="add-expense">Add expense</button></div>`;
  }

  // ---------------------------------------------------------------------------
  // Sheet (bottom sheet on phones, dialog on desktop)
  // ---------------------------------------------------------------------------
  const sheet = $('#sheet');
  let sheetBody = $('#sheet-body');
  const backdrop = $('#sheet-backdrop');
  let sheetIsOpen = false;
  let sheetReturnFocus = null;
  let sheetDirty = false;

  function openSheet(title, html, onMount) {
    if (!sheetIsOpen) {
      sheetReturnFocus = document.activeElement;
      history.pushState({ sheet: true }, '');
    }
    sheetIsOpen = true;
    sheetDirty = false;
    $('#sheet-title').textContent = title;
    // Fresh element per sheet so listeners from a previous sheet never linger.
    const fresh = sheetBody.cloneNode(false);
    sheetBody.replaceWith(fresh);
    sheetBody = fresh;
    sheetBody.addEventListener('input', () => { sheetDirty = true; });
    sheetBody.innerHTML = html;
    sheetBody.scrollTop = 0;
    sheet.hidden = false;
    backdrop.hidden = false;
    sheet.style.transform = '';
    document.body.classList.add('sheet-open');
    if (onMount) onMount(sheetBody);
    // Focus the dialog itself (not the first input) so phones don't pop the keyboard.
    $('#sheet-close').focus({ preventScroll: true });
  }
  function closeSheet(fromPop) {
    if (!sheetIsOpen) return;
    if (!fromPop && sheetDirty && !confirm('Discard unsaved changes?')) return;
    sheetIsOpen = false;
    sheet.hidden = true;
    backdrop.hidden = true;
    sheetBody.innerHTML = '';
    document.body.classList.remove('sheet-open');
    if (!fromPop && history.state && history.state.sheet) history.back();
    if (sheetReturnFocus && document.contains(sheetReturnFocus)) sheetReturnFocus.focus({ preventScroll: true });
  }
  window.addEventListener('popstate', () => {
    if (sheetIsOpen) {
      if (sheetDirty && !confirm('Discard unsaved changes?')) {
        history.pushState({ sheet: true }, '');
        return;
      }
      closeSheet(true);
    }
  });
  $('#sheet-close').addEventListener('click', () => closeSheet());
  backdrop.addEventListener('click', () => closeSheet());
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && sheetIsOpen) closeSheet();
  });
  // Swipe the sheet header down to dismiss (phones).
  (function enableSwipe() {
    const handle = $('.sheet-header');
    let startY = null, dy = 0;
    const els = [handle, $('.sheet-handle')];
    els.forEach((h) => {
      h.addEventListener('touchstart', (e) => { startY = e.touches[0].clientY; dy = 0; sheet.style.transition = 'none'; }, { passive: true });
      h.addEventListener('touchmove', (e) => {
        if (startY == null) return;
        dy = Math.max(0, e.touches[0].clientY - startY);
        if (window.innerWidth < 700) sheet.style.transform = `translateY(${dy}px)`;
      }, { passive: true });
      h.addEventListener('touchend', () => {
        sheet.style.transition = '';
        if (dy > 90 && window.innerWidth < 700) closeSheet();
        if (sheetIsOpen) sheet.style.transform = '';
        startY = null;
      });
    });
  })();

  // ---------------------------------------------------------------------------
  // Item detail
  // ---------------------------------------------------------------------------
  function openItem(id) {
    const it = state.items.find((i) => i.id === id);
    if (!it) return;
    const d = daysHeld(it);
    const sold = isSold(it);
    const badge = sold
      ? '<span class="badge sold">Sold</span>'
      : it.status === 'listed' ? '<span class="badge listed">Listed</span>' : '<span class="badge">Unlisted</span>';
    const row = (k, v) => (v === '' || v == null ? '' : `<dt>${esc(k)}</dt><dd class="num">${v}</dd>`);
    let saleHTML = '';
    if (sold) {
      const s = it.sale;
      const p = saleProfit(it);
      const rev = saleRevenue(it);
      saleHTML = `
        <div class="form-section" style="margin:16px 0 8px">Sale</div>
        <dl class="kv">
          ${row('Sold', esc(fmtDate(s.date)) + (s.platform ? ` on ${esc(s.platform)}` : ''))}
          ${row('Sale price', money(s.price))}
          ${s.shipCharged ? row('Shipping charged', money(s.shipCharged)) : ''}
          ${row('Platform fees', '−' + money(s.fees))}
          ${s.shipCost ? row('Shipping label', '−' + money(s.shipCost)) : ''}
          ${s.other ? row('Other costs', '−' + money(s.other)) : ''}
          ${row('Item cost', '−' + money(it.cost))}
        </dl>
        <div class="calc" style="margin-top:12px">
          <div class="total"><span>Profit</span><span class="num ${toneClass(p)}">${money(p)}</span></div>
          <div><span class="muted">Margin</span><span class="num">${pct(rev ? p / rev : null)}</span></div>
          <div><span class="muted">ROI</span><span class="num">${pct(it.cost ? p / it.cost : null)}</span></div>
          ${d != null ? `<div><span class="muted">Days to sell</span><span class="num">${d}</span></div>` : ''}
        </div>`;
    }
    const html = `
      <div class="detail-head">
        ${thumbHTML(it)}
        <div style="min-width:0">
          <h3>${esc(it.name)}</h3>
          <div>${badge} ${isStale(it) ? '<span class="badge stale">Stale</span>' : ''}</div>
        </div>
      </div>
      <dl class="kv">
        ${row('SKU', esc(it.sku))}
        ${row('Category', esc(it.category))}
        ${row('Bought', it.purchaseDate ? esc(fmtDate(it.purchaseDate)) + (!sold && d != null ? ` · ${d} days ago` : '') : '')}
        ${row('From', esc(it.source))}
        ${row('Cost', money(it.cost))}
        ${!sold && it.status === 'listed' ? row('List price', money(it.listPrice)) : ''}
        ${!sold && it.status === 'listed' ? row('Listed on', esc(it.platform) + (it.listedDate ? ` · ${esc(fmtDate(it.listedDate))}` : '')) : ''}
        ${!sold && it.status === 'listed' && it.listPrice
          ? row('Est. profit', (() => { const e = it.listPrice - estimateFees(it.platform, it.listPrice, 0) - it.cost; return `<span class="${toneClass(e)}">${money(e)}</span>`; })())
          : ''}
      </dl>
      ${it.notes ? `<p style="white-space:pre-wrap;font-size:14px;background:var(--surface-2);padding:10px 12px;border-radius:10px">${esc(it.notes)}</p>` : ''}
      ${saleHTML}
      <div class="btn-row">
        ${sold
          ? `<button class="btn primary" data-a="edit-sale">Edit sale</button>
             <button class="btn" data-a="edit">Edit item</button>
             <button class="btn" data-a="unsell">Move back to inventory</button>`
          : `<button class="btn good" data-a="sell">Mark as sold</button>
             <button class="btn" data-a="edit">Edit</button>
             <button class="btn" data-a="dup">Duplicate</button>`}
        <button class="btn danger" data-a="delete">Delete</button>
      </div>`;
    openSheet(sold ? 'Sold item' : 'Item', html, (body) => {
      body.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-a]');
        if (!b) return;
        const a = b.dataset.a;
        if (a === 'sell' || a === 'edit-sale') openSaleForm(it.id);
        else if (a === 'edit') openItemForm(it.id);
        else if (a === 'dup') {
          const copy = Object.assign({}, it, { id: uid(), createdAt: Date.now(), updatedAt: Date.now(), sale: null });
          if (copy.status === 'sold') copy.status = 'unlisted';
          state.items.push(copy);
          await save('items', copy);
          rerenderKeepScroll();
          openItemForm(copy.id);
          toast('Duplicated — edit the copy');
        } else if (a === 'unsell') {
          if (!confirm('Move this item back to inventory? The sale details will be removed.')) return;
          const prevSale = it.sale;
          it.status = 'listed'; it.sale = null; it.updatedAt = Date.now();
          await save('items', it);
          closeSheet(); rerenderKeepScroll();
          toast('Moved back to inventory', async () => {
            it.status = 'sold'; it.sale = prevSale; await save('items', it); rerenderKeepScroll();
          });
        } else if (a === 'delete') deleteItem(it);
      });
    });
  }

  async function deleteItem(it) {
    state.items = state.items.filter((i) => i.id !== it.id);
    await remove('items', it.id);
    closeSheet();
    rerenderKeepScroll();
    toast(`Deleted “${it.name.length > 28 ? it.name.slice(0, 27) + '…' : it.name}”`, async () => {
      state.items.push(it);
      await save('items', it);
      rerenderKeepScroll();
    });
  }

  // ---------------------------------------------------------------------------
  // Item form
  // ---------------------------------------------------------------------------
  function uniq(values) {
    return Array.from(new Set(values.filter(Boolean))).sort((a, b) => a.localeCompare(b));
  }
  function datalist(id, values) {
    return `<datalist id="${id}">${uniq(values).map((v) => `<option value="${esc(v)}">`).join('')}</datalist>`;
  }
  function platformOptions(selected) {
    const names = state.settings.platforms.map((p) => p.name);
    if (selected && !names.includes(selected)) names.push(selected);
    return names.map((n) => `<option ${n === selected ? 'selected' : ''}>${esc(n)}</option>`).join('');
  }
  const moneyField = (id, label, value, extra = '') => `
    <div class="field ${extra}">
      <label for="${id}">${esc(label)}</label>
      <div class="money" data-cur="${esc(currencySymbol())}">
        <input id="${id}" name="${id}" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${esc(moneyInput(value))}">
      </div>
    </div>`;

  function openItemForm(id) {
    const existing = id ? state.items.find((i) => i.id === id) : null;
    const it = existing || {
      name: '', sku: '', category: '', source: '', purchaseDate: todayISO(), cost: 0,
      status: 'unlisted', listPrice: 0, platform: state.settings.platforms[0] ? state.settings.platforms[0].name : '',
      listedDate: '', notes: '', photo: '',
    };
    let photo = it.photo || '';
    const sold = existing && isSold(existing);
    const html = `
      <form class="form" id="item-form" novalidate>
        <div class="field full photo-pick">
          <span class="thumb" id="ph-prev">${photo ? `<img src="${photo}" alt="">` : '📷'}</span>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <label class="btn" for="ph-in" style="min-height:40px">${photo ? 'Change photo' : 'Add photo'}</label>
            <button type="button" class="btn danger" id="ph-rm" style="min-height:40px" ${photo ? '' : 'hidden'}>Remove</button>
          </div>
          <input type="file" id="ph-in" accept="image/*">
        </div>
        <div class="field full">
          <label for="f-name">Item name *</label>
          <input id="f-name" name="name" required maxlength="200" autocomplete="off" autocapitalize="sentences" value="${esc(it.name)}" placeholder="e.g. Nike Air Max 90, size 10">
        </div>
        <div class="field">
          <label for="f-cat">Category</label>
          <input id="f-cat" list="dl-cat" autocomplete="off" maxlength="80" value="${esc(it.category)}" placeholder="Shoes">
        </div>
        <div class="field">
          <label for="f-sku">SKU / bin</label>
          <input id="f-sku" autocomplete="off" maxlength="80" value="${esc(it.sku)}" placeholder="Optional">
        </div>
        <div class="form-section">Purchase</div>
        ${moneyField('f-cost', 'Cost (each)', it.cost)}
        <div class="field">
          <label for="f-pdate">Date bought</label>
          <input id="f-pdate" type="date" value="${esc(it.purchaseDate)}">
        </div>
        <div class="field ${existing ? 'full' : ''}">
          <label for="f-src">Bought from</label>
          <input id="f-src" list="dl-src" autocomplete="off" maxlength="120" value="${esc(it.source)}" placeholder="Goodwill, garage sale…">
        </div>
        ${existing ? '' : `
        <div class="field">
          <label for="f-qty">Quantity</label>
          <input id="f-qty" type="number" inputmode="numeric" min="1" max="200" step="1" value="1">
        </div>`}
        ${sold ? '' : `
        <div class="form-section">Listing</div>
        <div class="field">
          <label for="f-status">Status</label>
          <select id="f-status">
            <option value="unlisted" ${it.status !== 'listed' ? 'selected' : ''}>Not listed yet</option>
            <option value="listed" ${it.status === 'listed' ? 'selected' : ''}>Listed</option>
          </select>
        </div>
        ${moneyField('f-list', 'List price', it.listPrice)}
        <div class="field full" id="f-plat-wrap">
          <label for="f-plat">Listed on</label>
          <select id="f-plat">${platformOptions(it.platform)}</select>
        </div>`}
        <div class="field full">
          <label for="f-notes">Notes</label>
          <textarea id="f-notes" maxlength="4000" placeholder="Condition, size, measurements, flaws…">${esc(it.notes)}</textarea>
        </div>
        ${datalist('dl-cat', state.items.map((i) => i.category))}
        ${datalist('dl-src', state.items.map((i) => i.source))}
        <div class="field full"><div class="btn-row" style="margin-top:4px">
          <button type="submit" class="btn primary block">${existing ? 'Save changes' : 'Add to inventory'}</button>
        </div></div>
      </form>`;

    openSheet(existing ? 'Edit item' : 'New item', html, (body) => {
      const form = $('#item-form', body);
      const status = $('#f-status', body);
      const syncPlat = () => { if (status) $('#f-plat-wrap', body).style.opacity = status.value === 'listed' ? '1' : '.5'; };
      if (status) { status.addEventListener('change', syncPlat); syncPlat(); }
      // Typing a list price implies it's listed.
      const lp = $('#f-list', body);
      if (lp && status) lp.addEventListener('input', () => { if (parseMoney(lp.value) > 0) status.value = 'listed'; syncPlat(); });

      $('#ph-in', body).addEventListener('change', async (e) => {
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        try {
          photo = await resizeImage(f, 360, 0.72);
          $('#ph-prev', body).innerHTML = `<img src="${photo}" alt="">`;
          $('#ph-rm', body).hidden = false;
          $('label[for="ph-in"]', body).textContent = 'Change photo';
          sheetDirty = true;
        } catch (err) {
          toast('Could not read that image.');
        }
        e.target.value = '';
      });
      $('#ph-rm', body).addEventListener('click', () => {
        photo = '';
        $('#ph-prev', body).textContent = '📷';
        $('#ph-rm', body).hidden = true;
        $('label[for="ph-in"]', body).textContent = 'Add photo';
        sheetDirty = true;
      });

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = $('#f-name', body).value.trim();
        const cost = parseMoney($('#f-cost', body).value);
        const listPrice = lp ? parseMoney(lp.value) : it.listPrice;
        if (!name) return fieldError('#f-name', 'Give the item a name.');
        if (cost == null || cost < 0) return fieldError('#f-cost', 'Enter a valid cost.');
        if (listPrice == null || listPrice < 0) return fieldError('#f-list', 'Enter a valid price.');
        const newStatus = sold ? 'sold' : status.value;
        const platform = sold ? it.platform : $('#f-plat', body).value;
        const rec = {
          name,
          category: $('#f-cat', body).value.trim(),
          sku: $('#f-sku', body).value.trim(),
          cost,
          purchaseDate: $('#f-pdate', body).value || '',
          source: $('#f-src', body).value.trim(),
          status: newStatus,
          listPrice,
          platform,
          listedDate: newStatus === 'listed' ? (it.status === 'listed' && it.listedDate ? it.listedDate : todayISO()) : it.listedDate || '',
          notes: $('#f-notes', body).value.trim(),
          photo,
          updatedAt: Date.now(),
        };
        if (existing) {
          Object.assign(existing, rec);
          await save('items', existing);
          sheetDirty = false;
          rerenderKeepScroll();
          openItem(existing.id);
          toast('Saved');
        } else {
          const qty = Math.max(1, Math.min(200, int($('#f-qty', body).value) || 1));
          for (let k = 0; k < qty; k++) {
            const item = normalizeItem(Object.assign({}, rec, { id: uid(), createdAt: Date.now() + k, sale: null }));
            state.items.push(item);
            await save('items', item);
          }
          sheetDirty = false;
          closeSheet();
          if (ui.route !== 'inventory') location.hash = '#inventory';
          else rerenderKeepScroll();
          toast(qty > 1 ? `Added ${qty} items` : 'Added to inventory');
        }
      });
    });
  }

  function fieldError(sel, msg) {
    const el = $(sel, sheetBody);
    toast(msg);
    if (el) { el.focus(); el.setAttribute('aria-invalid', 'true'); el.addEventListener('input', () => el.removeAttribute('aria-invalid'), { once: true }); }
    return false;
  }

  function resizeImage(file, max, quality) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(1, Math.round(img.naturalWidth * scale));
        const h = Math.max(1, Math.round(img.naturalHeight * scale));
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad image')); };
      img.src = url;
    });
  }

  // ---------------------------------------------------------------------------
  // Sale form
  // ---------------------------------------------------------------------------
  function openSaleForm(id) {
    const it = state.items.find((i) => i.id === id);
    if (!it) return;
    const editing = isSold(it);
    const s = editing ? Object.assign({}, it.sale) : {
      date: todayISO(),
      platform: it.platform || (state.settings.platforms[0] ? state.settings.platforms[0].name : ''),
      price: it.listPrice || 0, shipCharged: 0, fees: 0, shipCost: 0, other: 0,
    };
    let feesManual = editing;
    if (!editing) s.fees = estimateFees(s.platform, s.price, s.shipCharged);

    const html = `
      <p class="muted" style="margin:0 0 12px">${esc(it.name)} · cost ${money(it.cost)}</p>
      <form class="form" id="sale-form" novalidate>
        <div class="field">
          <label for="s-date">Date sold</label>
          <input id="s-date" type="date" value="${esc(s.date)}">
        </div>
        <div class="field">
          <label for="s-plat">Sold on</label>
          <select id="s-plat">${platformOptions(s.platform)}</select>
        </div>
        ${moneyField('s-price', 'Sale price', s.price)}
        ${moneyField('s-shipc', 'Shipping paid by buyer', s.shipCharged)}
        <div class="field full">
          <label for="s-fees">Platform fees</label>
          <div class="money" data-cur="${esc(currencySymbol())}">
            <input id="s-fees" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${esc(moneyInput(s.fees))}">
          </div>
          <span class="hint" id="fee-hint"></span>
        </div>
        ${moneyField('s-shipcost', 'Shipping label you paid', s.shipCost)}
        ${moneyField('s-other', 'Other (packaging, promo…)', s.other)}
        <div class="calc" id="s-calc" aria-live="polite"></div>
        <div class="field full"><div class="btn-row" style="margin-top:4px">
          <button type="submit" class="btn good block">${editing ? 'Save sale' : 'Mark as sold'}</button>
        </div></div>
      </form>`;

    openSheet(editing ? 'Edit sale' : 'Mark as sold', html, (body) => {
      const g = (sel) => $(sel, body);
      const read = () => ({
        date: g('#s-date').value || todayISO(),
        platform: g('#s-plat').value,
        price: parseMoney(g('#s-price').value),
        shipCharged: parseMoney(g('#s-shipc').value),
        fees: parseMoney(g('#s-fees').value),
        shipCost: parseMoney(g('#s-shipcost').value),
        other: parseMoney(g('#s-other').value),
      });
      const update = () => {
        const v = read();
        const p = platformByName(v.platform);
        if (!feesManual) {
          g('#s-fees').value = moneyInput(estimateFees(v.platform, v.price || 0, v.shipCharged || 0));
          v.fees = parseMoney(g('#s-fees').value);
        }
        const rate = p ? `${p.pct}%${p.fixed ? ' + ' + money(p.fixed) : ''}` : '';
        g('#fee-hint').innerHTML = feesManual
          ? `Entered manually. <a href="#" id="fee-auto">Use ${esc(v.platform)} estimate${rate ? ` (${esc(rate)})` : ''}</a>`
          : p ? `Estimated at ${esc(rate)} of price + shipping. Edit if your fee differs.` : '';
        const ok = [v.price, v.shipCharged, v.fees, v.shipCost, v.other].every((x) => x != null);
        if (!ok) { g('#s-calc').innerHTML = '<div><span class="neg">Check the amounts above.</span></div>'; return; }
        const rev = v.price + v.shipCharged;
        const profit = rev - v.fees - v.shipCost - v.other - it.cost;
        g('#s-calc').innerHTML = `
          <div><span>Buyer paid</span><span class="num">${money(rev)}</span></div>
          <div><span>Fees + shipping + other</span><span class="num">−${money(v.fees + v.shipCost + v.other)}</span></div>
          <div><span>Item cost</span><span class="num">−${money(it.cost)}</span></div>
          <div class="total"><span>Profit</span><span class="num ${toneClass(profit)}">${money(profit)}</span></div>
          <div><span class="muted">Margin · ROI</span><span class="num muted">${pct(rev ? profit / rev : null)} · ${pct(it.cost ? profit / it.cost : null)}</span></div>`;
      };
      body.addEventListener('input', (e) => {
        if (e.target.id === 's-fees') feesManual = true;
        update();
      });
      body.addEventListener('change', (e) => { if (e.target.id === 's-plat') update(); });
      body.addEventListener('click', (e) => {
        if (e.target.id === 'fee-auto') { e.preventDefault(); feesManual = false; update(); }
      });
      update();

      g('#sale-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const v = read();
        if (v.price == null || v.price < 0) return fieldError('#s-price', 'Enter a valid sale price.');
        for (const [k, sel] of [['shipCharged', '#s-shipc'], ['fees', '#s-fees'], ['shipCost', '#s-shipcost'], ['other', '#s-other']]) {
          if (v[k] == null || v[k] < 0) return fieldError(sel, 'Enter a valid amount.');
        }
        it.status = 'sold';
        it.sale = normalizeSale(v);
        it.updatedAt = Date.now();
        await save('items', it);
        sheetDirty = false;
        closeSheet();
        rerenderKeepScroll();
        const p = saleProfit(it);
        toast(editing ? 'Sale updated' : `Sold! ${signedMoney(p)} profit`);
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Expense form
  // ---------------------------------------------------------------------------
  function openExpenseForm(id) {
    const existing = id ? state.expenses.find((e) => e.id === id) : null;
    const ex = existing || { date: todayISO(), category: EXPENSE_CATEGORIES[0], description: '', amount: 0 };
    const cats = uniq(EXPENSE_CATEGORIES.concat(state.expenses.map((e) => e.category)));
    const html = `
      <form class="form" id="exp-form" novalidate>
        ${moneyField('e-amt', 'Amount *', ex.amount)}
        <div class="field">
          <label for="e-date">Date</label>
          <input id="e-date" type="date" value="${esc(ex.date)}">
        </div>
        <div class="field full">
          <label for="e-cat">Category</label>
          <input id="e-cat" list="dl-ecat" autocomplete="off" maxlength="80" value="${esc(ex.category)}">
          ${datalist('dl-ecat', cats)}
        </div>
        <div class="field full">
          <label for="e-desc">Description</label>
          <input id="e-desc" autocomplete="off" maxlength="300" value="${esc(ex.description)}" placeholder="e.g. Poly mailers 100-pack">
        </div>
        <div class="field full"><div class="btn-row" style="margin-top:4px">
          <button type="submit" class="btn primary">${existing ? 'Save' : 'Add expense'}</button>
          ${existing ? '<button type="button" class="btn danger" id="e-del">Delete</button>' : ''}
        </div></div>
      </form>`;
    openSheet(existing ? 'Edit expense' : 'New expense', html, (body) => {
      $('#exp-form', body).addEventListener('submit', async (e) => {
        e.preventDefault();
        const amount = parseMoney($('#e-amt', body).value);
        if (amount == null || amount <= 0) return fieldError('#e-amt', 'Enter an amount.');
        const rec = normalizeExpense(Object.assign({}, existing || {}, {
          date: $('#e-date', body).value || todayISO(),
          category: $('#e-cat', body).value.trim() || 'Other',
          description: $('#e-desc', body).value.trim(),
          amount,
        }));
        if (existing) Object.assign(existing, rec); else state.expenses.push(rec);
        await save('expenses', existing || rec);
        sheetDirty = false;
        closeSheet();
        if (ui.route !== 'expenses' && !existing) location.hash = '#expenses';
        else rerenderKeepScroll();
        toast(existing ? 'Saved' : 'Expense added');
      });
      const del = $('#e-del', body);
      if (del) del.addEventListener('click', async () => {
        state.expenses = state.expenses.filter((e) => e.id !== existing.id);
        await remove('expenses', existing.id);
        sheetDirty = false;
        closeSheet();
        rerenderKeepScroll();
        toast('Expense deleted', async () => {
          state.expenses.push(existing);
          await save('expenses', existing);
          rerenderKeepScroll();
        });
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Settings
  // ---------------------------------------------------------------------------
  function openSettings() {
    const st = state.settings;
    const platRow = (p) => `
      <div class="set-row" data-pid="${esc(p.id)}">
        <input class="p-name" value="${esc(p.name)}" aria-label="Platform name" maxlength="80">
        <input class="p-pct" value="${esc(p.pct)}" inputmode="decimal" aria-label="Fee percent">
        <input class="p-fixed" value="${esc(moneyInput(p.fixed))}" inputmode="decimal" aria-label="Fixed fee per sale" placeholder="0.00">
        <button type="button" class="icon-btn" data-rm aria-label="Remove ${esc(p.name)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
      </div>`;
    const isiOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    const html = `
      ${!standalone ? `<div class="card" style="margin-bottom:16px;background:var(--accent-soft);border-color:transparent;box-shadow:none">
        <b>Install on your phone</b>
        <p style="margin:4px 0 0;font-size:14px">${isiOS
          ? 'In Safari, tap the Share button, then “Add to Home Screen”.'
          : 'In your browser menu, choose “Install app” or “Add to Home screen”.'} It opens full-screen and works offline.</p>
        <button class="btn primary" id="install-btn" style="margin-top:10px" ${deferredInstall ? '' : 'hidden'}>Install app</button>
      </div>` : ''}
      <div class="form">
        <div class="field">
          <label for="set-cur">Currency</label>
          <select id="set-cur">${CURRENCIES.map((c) => `<option ${c === st.currency ? 'selected' : ''}>${c}</option>`).join('')}</select>
        </div>
        <div class="field">
          <label for="set-stale">Flag stale after (days)</label>
          <input id="set-stale" type="number" inputmode="numeric" min="1" max="3650" value="${st.staleDays}">
        </div>
        <div class="form-section">Platforms & fees</div>
        <div class="field full">
          <span class="hint" style="margin-bottom:4px">Used to estimate fees when you mark something sold: % of (price + buyer-paid shipping) + fixed fee per order. Rates change — check yours.</span>
          <div class="set-head"><span>Name</span><span>Fee %</span><span>Fixed</span></div>
          <div class="set-list" id="plat-list">${st.platforms.map(platRow).join('')}</div>
          <button type="button" class="btn" id="plat-add" style="margin-top:8px">Add platform</button>
        </div>
        <div class="field full"><button type="button" class="btn primary block" id="set-save">Save settings</button></div>
        <div class="form-section">Your data</div>
        <div class="field full">
          <span class="hint">${state.items.length} items · ${state.expenses.length} expenses — stored only on this device${store.fallback ? ' (basic storage mode)' : ''}. Export a backup regularly, and to move to another device.</span>
          <div class="btn-row" style="margin-top:8px">
            <button type="button" class="btn" id="d-export">Export backup</button>
            <label class="btn" for="d-import">Import backup</label>
            <input type="file" id="d-import" accept="application/json,.json" hidden>
          </div>
          <div class="btn-row">
            <button type="button" class="btn" id="d-csv-items">Items CSV</button>
            <button type="button" class="btn" id="d-csv-exp">Expenses CSV</button>
          </div>
          <div class="btn-row">
            <button type="button" class="btn" id="d-demo">Load demo data</button>
            <button type="button" class="btn danger" id="d-wipe">Erase everything</button>
          </div>
        </div>
      </div>`;

    openSheet('Settings', html, (body) => {
      const list = $('#plat-list', body);
      $('#plat-add', body).addEventListener('click', () => {
        list.insertAdjacentHTML('beforeend', platRow({ id: uid(), name: '', pct: 0, fixed: 0 }));
        $('.set-row:last-child .p-name', list).focus();
        sheetDirty = true;
      });
      list.addEventListener('click', (e) => {
        const b = e.target.closest('[data-rm]');
        if (b) { b.closest('.set-row').remove(); sheetDirty = true; }
      });
      const ib = $('#install-btn', body);
      if (ib) ib.addEventListener('click', async () => {
        if (!deferredInstall) return;
        deferredInstall.prompt();
        await deferredInstall.userChoice.catch(() => {});
        deferredInstall = null;
        ib.hidden = true;
      });

      $('#set-save', body).addEventListener('click', async () => {
        const platforms = [];
        for (const row of $$('.set-row', list)) {
          const name = $('.p-name', row).value.trim();
          if (!name) continue;
          const pctV = Number(String($('.p-pct', row).value).replace(',', '.').replace('%', '')) || 0;
          const fixed = parseMoney($('.p-fixed', row).value);
          if (pctV < 0 || pctV > 100 || fixed == null || fixed < 0) {
            toast(`Check the fee for ${name}.`);
            $('.p-pct', row).focus();
            return;
          }
          platforms.push({ id: row.dataset.pid, name, pct: Math.round(pctV * 100) / 100, fixed });
        }
        if (!platforms.length) { toast('Keep at least one platform.'); return; }
        const cur = $('#set-cur', body).value;
        if (cur !== state.settings.currency) Object.keys(fmtCache).forEach((k) => delete fmtCache[k]);
        state.settings = normalizeSettings({
          currency: cur,
          staleDays: int($('#set-stale', body).value) || 60,
          platforms,
        });
        await saveSettings();
        sheetDirty = false;
        closeSheet();
        rerenderKeepScroll();
        toast('Settings saved');
      });

      $('#d-export', body).addEventListener('click', () => {
        const data = {
          app: 'reseller-tracker', version: 1, exportedAt: new Date().toISOString(),
          settings: state.settings, items: state.items, expenses: state.expenses,
        };
        download(`reseller-backup-${todayISO()}.json`, JSON.stringify(data), 'application/json');
      });
      $('#d-import', body).addEventListener('change', async (e) => {
        const f = e.target.files && e.target.files[0];
        e.target.value = '';
        if (!f) return;
        try {
          const data = JSON.parse(await f.text());
          if (!data || !Array.isArray(data.items) || !Array.isArray(data.expenses)) throw new Error('shape');
          if (!confirm(`Replace all current data with this backup (${data.items.length} items, ${data.expenses.length} expenses)?`)) return;
          await replaceAllData(data.items.map(normalizeItem), data.expenses.map(normalizeExpense), normalizeSettings(data.settings));
          sheetDirty = false;
          closeSheet();
          toast('Backup restored');
        } catch (err) {
          console.error(err);
          toast('That file isn’t a valid backup.');
        }
      });
      $('#d-csv-items', body).addEventListener('click', () => download(`reseller-items-${todayISO()}.csv`, itemsCSV(), 'text/csv'));
      $('#d-csv-exp', body).addEventListener('click', () => download(`reseller-expenses-${todayISO()}.csv`, expensesCSV(), 'text/csv'));
      $('#d-demo', body).addEventListener('click', async () => {
        if ((state.items.length || state.expenses.length) &&
            !confirm('Replace your current data with demo data? Export a backup first if you want to keep it.')) return;
        await loadDemo();
        sheetDirty = false;
        closeSheet();
      });
      $('#d-wipe', body).addEventListener('click', async () => {
        if (!confirm('Erase ALL items, sales and expenses on this device? This cannot be undone.')) return;
        await replaceAllData([], [], state.settings);
        sheetDirty = false;
        closeSheet();
        toast('All data erased');
      });
    });
  }

  async function replaceAllData(items, expenses, settings) {
    state.items = items;
    state.expenses = expenses;
    state.settings = settings;
    Object.keys(fmtCache).forEach((k) => delete fmtCache[k]);
    try {
      await store.replaceAll('items', items);
      await store.replaceAll('expenses', expenses);
      await saveSettings();
    } catch (e) {
      console.error(e);
      toast('Could not save — storage may be full.');
    }
    rerenderKeepScroll();
  }

  function download(name, text, type) {
    const blob = new Blob([text], { type: `${type};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function csv(rows) {
    const cell = (v) => {
      let s = String(v == null ? '' : v);
      if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s; // spreadsheet formula injection guard
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    return '﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n');
  }
  const dec = (c) => (c / 100).toFixed(2);
  function itemsCSV() {
    const head = ['Name', 'SKU', 'Category', 'Status', 'Bought from', 'Date bought', 'Cost', 'List price', 'Listed on',
      'Date sold', 'Sold on', 'Sale price', 'Shipping charged', 'Fees', 'Shipping cost', 'Other costs', 'Profit', 'Days held', 'Notes'];
    const rows = state.items.map((i) => {
      const s = isSold(i) ? i.sale : null;
      return [i.name, i.sku, i.category, i.status, i.source, i.purchaseDate, dec(i.cost), dec(i.listPrice), i.platform,
        s ? s.date : '', s ? s.platform : '', s ? dec(s.price) : '', s ? dec(s.shipCharged) : '', s ? dec(s.fees) : '',
        s ? dec(s.shipCost) : '', s ? dec(s.other) : '', s ? dec(saleProfit(i)) : '', daysHeld(i) == null ? '' : daysHeld(i), i.notes];
    });
    return csv([head].concat(rows));
  }
  function expensesCSV() {
    return csv([['Date', 'Category', 'Description', 'Amount']].concat(
      state.expenses.slice().sort((a, b) => a.date.localeCompare(b.date)).map((e) => [e.date, e.category, e.description, dec(e.amount)])));
  }

  // ---------------------------------------------------------------------------
  // Demo data (deterministic)
  // ---------------------------------------------------------------------------
  async function loadDemo() {
    let seed = 20261210;
    const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const pick = (a) => a[Math.floor(rnd() * a.length)];
    const catalog = [
      ['Shoes', ['Running sneakers, size 10', 'Leather boots, size 8', 'Retro basketball shoes, size 11', 'Trail runners, size 9']],
      ['Clothing', ['Vintage denim jacket', 'Fleece pullover, M', 'Wool overcoat, L', 'Band tee 1990s, XL', 'Selvedge jeans 32x32']],
      ['Home', ['Cast iron skillet 10"', 'Mid-century table lamp', 'Vintage Pyrex bowl set', 'Stand mixer bowl']],
      ['Electronics', ['Film camera body', 'Wireless headphones', 'Retro handheld console', 'Mechanical keyboard']],
      ['Toys', ['Building set, sealed', 'Die-cast car lot (12)', 'Vintage action figure']],
      ['Books & Media', ['First-edition hardcover', 'Vinyl record lot (8)', 'Video game, complete in box']],
    ];
    const sources = ['Goodwill', 'Garage sale', 'Estate sale', 'Facebook Marketplace', 'Thrift store', 'Retail clearance', 'Flea market'];
    const plats = state.settings.platforms.length ? state.settings.platforms.map((p) => p.name) : DEFAULT_PLATFORMS.map((p) => p.name);
    const today = todayISO();
    const items = [];
    const N = 90;
    for (let n = 0; n < N; n++) {
      const [cat, names] = pick(catalog);
      const purchaseDate = addDays(today, -Math.floor(rnd() * 320) - 1);
      const cost = Math.round((3 + rnd() * rnd() * 70) * 100);
      const listPrice = Math.round((cost * (2.2 + rnd() * 2.4)) / 100) * 100 - 1;
      const it = normalizeItem({
        name: pick(names), category: cat, source: pick(sources), purchaseDate, cost,
        sku: `B${1 + Math.floor(rnd() * 9)}-${String(n + 1).padStart(3, '0')}`,
        status: rnd() < 0.75 ? 'listed' : 'unlisted', listPrice, platform: pick(plats.slice(0, 4)),
        listedDate: addDays(purchaseDate, Math.floor(rnd() * 7)), notes: '', createdAt: Date.now() - (N - n) * 1000,
      });
      const sellAfter = 2 + Math.floor(rnd() * rnd() * 90);
      const saleDate = addDays(purchaseDate, sellAfter);
      if (it.status === 'listed' && saleDate <= today && rnd() < 0.85) {
        const price = Math.max(100, Math.round(listPrice * (0.8 + rnd() * 0.2)));
        const shipCharged = rnd() < 0.5 ? Math.round((5 + rnd() * 8) * 100) : 0;
        const platform = it.platform;
        it.status = 'sold';
        it.sale = normalizeSale({
          date: saleDate, platform, price, shipCharged,
          fees: estimateFees(platform, price, shipCharged),
          shipCost: platform === 'Local / Cash' ? 0 : Math.round((4 + rnd() * 10) * 100),
          other: rnd() < 0.3 ? Math.round(rnd() * 300) : 0,
        });
      }
      items.push(it);
    }
    const expenses = [];
    for (let k = 0; k < 11; k++) {
      const d = new Date();
      const m = new Date(d.getFullYear(), d.getMonth() - k, 5);
      expenses.push(normalizeExpense({ date: isoOf(m), category: 'Subscriptions & software', description: 'Listing tool subscription', amount: 1999 }));
      if (rnd() < 0.7) expenses.push(normalizeExpense({ date: isoOf(new Date(m.getFullYear(), m.getMonth(), 12)), category: 'Supplies & packaging', description: pick(['Poly mailers 100-pack', 'Boxes & tape', 'Thermal labels', 'Bubble wrap']), amount: Math.round((12 + rnd() * 30) * 100) }));
      if (rnd() < 0.6) expenses.push(normalizeExpense({ date: isoOf(new Date(m.getFullYear(), m.getMonth(), 20)), category: 'Mileage / travel', description: 'Sourcing trip', amount: Math.round((8 + rnd() * 25) * 100) }));
    }
    const today2 = todayISO();
    await replaceAllData(items, expenses.filter((e) => e.date <= today2), state.settings);
    toast('Demo data loaded — erase it in Settings');
  }

  // ---------------------------------------------------------------------------
  // Toast
  // ---------------------------------------------------------------------------
  let toastTimer = null;
  function toast(msg, undo) {
    const el = $('#toast');
    el.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button type="button">Undo</button>' : ''}`;
    el.hidden = false;
    if (undo) {
      $('button', el).addEventListener('click', () => { el.hidden = true; clearTimeout(toastTimer); undo(); }, { once: true });
    }
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, undo ? 6000 : 2600);
  }

  // ---------------------------------------------------------------------------
  // Global events
  // ---------------------------------------------------------------------------
  view.addEventListener('click', (e) => {
    const open = e.target.closest('[data-open]');
    if (open) { openItem(open.dataset.open); return; }
    const ex = e.target.closest('[data-exp]');
    if (ex) { openExpenseForm(ex.dataset.exp); return; }
    const act = e.target.closest('[data-act]');
    if (!act) return;
    const a = act.dataset.act;
    if (a === 'add-item') openItemForm();
    else if (a === 'add-expense') openExpenseForm();
    else if (a === 'demo') loadDemo();
    else if (a === 'show-stale') { ui.inv.filter = 'stale'; }
  });
  $('#fab').addEventListener('click', () => (ui.route === 'expenses' ? openExpenseForm() : openItemForm()));
  $('#btn-settings').addEventListener('click', openSettings);
  window.addEventListener('hashchange', () => { route(); window.scrollTo(0, 0); });

  let deferredInstall = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; });

  // Re-render when returning to the app on a new day so "today"-based numbers stay right.
  let lastDay = todayISO();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && todayISO() !== lastDay) { lastDay = todayISO(); rerenderKeepScroll(); }
  });

  // ---------------------------------------------------------------------------
  // Boot
  // ---------------------------------------------------------------------------
  (async function boot() {
    try {
      await loadAll();
    } catch (e) {
      console.error(e);
      toast('Could not load saved data.');
    }
    route();
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  })();
})();
