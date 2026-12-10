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
  // localStorage can throw (e.g. Safari with all cookies blocked): never let that break the app.
  const ls = {
    get(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { window.localStorage.setItem(k, v); return true; } catch (e) { return false; } },
    del(k) { try { window.localStorage.removeItem(k); } catch (e) { /* ignore */ } },
  };

  // Theme: 'system' follows the phone; 'light' / 'dark' are explicit. index.html applies it before paint.
  const theme = {
    mem: null,
    pref() { const p = this.mem || ls.get('rt:theme'); return p === 'light' || p === 'dark' ? p : 'system'; },
    isDark() {
      const p = this.pref();
      return p === 'dark' || (p === 'system' && !!window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    },
    apply() {
      const dark = this.isDark();
      document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
      const m = document.querySelector('meta[name="theme-color"]');
      if (m) m.setAttribute('content', dark ? '#0b0d12' : '#f4f5f9');
      const b = document.getElementById('btn-theme');
      if (b) b.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
    },
    set(p) {
      this.mem = p === 'system' ? null : p;
      if (p === 'system') ls.del('rt:theme'); else ls.set('rt:theme', p);
      this.apply();
    },
  };

  // Icons (24px stroke) ----------------------------------------------------------
  const ICONS = {
    revenue: '<path d="M12 2v20M17 6.5c0-1.9-2.2-3-5-3s-5 1.1-5 3.1c0 4.9 10 2.6 10 7.6 0 2.1-2.2 3.3-5 3.3s-5-1.2-5-3.2"/>',
    roi: '<path d="M19 5 5 19"/><circle cx="6.5" cy="6.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    receipt: '<path d="M5 3h14v18l-2.5-1.5L14 21l-2-1.5L10 21l-2.5-1.5L5 21zM9 8h6M9 12h6"/>',
    wallet: '<path d="M3 7a2 2 0 0 1 2-2h13v4"/><path d="M3 7v10a2 2 0 0 0 2 2h15V9H5a2 2 0 0 1-2-2Z"/><circle cx="16" cy="14" r="1.2"/>',
    box: '<path d="M21 8 12 3 3 8v8l9 5 9-5zM3 8l9 5 9-5M12 13v8"/>',
    tag: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z"/><circle cx="7.5" cy="7.5" r="1.2"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
    up: '<path d="M12 19V5M5 12l7-7 7 7"/>',
    down: '<path d="M12 5v14M19 12l-7 7-7-7"/>',
    camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
    truck: '<path d="M3 6h11v10H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="18" r="1.8"/><circle cx="17" cy="18" r="1.8"/>',
    car: '<path d="M5 16v-5l2-5h10l2 5v5M3 11h18M5 16h14"/><circle cx="7.5" cy="16.5" r="1.5"/><circle cx="16.5" cy="16.5" r="1.5"/>',
    repeat: '<path d="M20 11a8 8 0 0 0-14.9-3M4 4v4h4M4 13a8 8 0 0 0 14.9 3M20 20v-4h-4"/>',
    home: '<path d="M3 21V9l9-5 9 5v12M7 21v-8h10v8M7 17h10"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
  };
  const icon = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ''}</svg>`;
  function expenseIcon(cat) {
    const c = String(cat || '').toLowerCase();
    if (/ship|postage|label/.test(c)) return 'truck';
    if (/mile|travel|gas|fuel|car/.test(c)) return 'car';
    if (/subscr|software|app|membership/.test(c)) return 'repeat';
    if (/stor|rent|unit/.test(c)) return 'home';
    if (/suppl|pack|box|mailer|tape/.test(c)) return 'box';
    return 'receipt';
  }
  const EMPTY_ART = `<svg class="empty-art" viewBox="0 0 112 88" aria-hidden="true" style="stroke:none;fill:none">
    <ellipse cx="56" cy="81" rx="42" ry="5" style="fill:var(--surface-2)"/>
    <rect x="16" y="38" width="46" height="40" rx="7" style="fill:var(--accent-soft)"/>
    <rect x="16" y="48" width="46" height="3" style="fill:var(--accent);opacity:.25"/>
    <rect x="48" y="18" width="44" height="60" rx="7" style="fill:var(--surface);stroke:var(--surface-3);stroke-width:2"/>
    <rect x="57" y="31" width="24" height="4" rx="2" style="fill:var(--text-3)"/>
    <rect x="57" y="40" width="16" height="4" rx="2" style="fill:var(--text-3);opacity:.6"/>
    <path d="M70 56 83 43l11 11-13 13H70z" style="fill:var(--accent-fill)"/>
    <circle cx="77.5" cy="51" r="2.2" style="fill:var(--surface)"/>
  </svg>`;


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
      const p = moneyFmt('sym', { currencyDisplay: 'narrowSymbol' }).formatToParts(0).find((x) => x.type === 'currency');
      return p ? p.value : '$';
    } catch (e) { return '$'; }
  }
  /** Parse a user-entered amount into cents. '' -> 0. Invalid -> null. */
  const localeDecimalIsComma = (() => {
    try { return (new Intl.NumberFormat().formatToParts(1.5).find((p) => p.type === 'decimal') || {}).value === ','; }
    catch (e) { return false; }
  })();
  function parseMoney(v) {
    let s = String(v == null ? '' : v).replace(/[\s\u00a0\u202f']/g, '');
    if (!s) return 0;
    s = s.replace(/[^\d.,-]/g, '');
    const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
    if (lc >= 0 && ld >= 0) {
      // Both separators: whichever comes last is the decimal point ("1.234,56" / "1,234.56").
      s = lc > ld ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    } else if (lc >= 0) {
      // "12,50" -> decimal comma; "1,250" / "1,250,000" -> thousands separators
      s = /^-?\d*,\d{1,2}$/.test(s) ? s.replace(',', '.') : s.replace(/,/g, '');
    } else if (/^-?\d{1,3}(\.\d{3})+$/.test(s) && (localeDecimalIsComma || (s.match(/\./g) || []).length > 1)) {
      // "1.250" in a decimal-comma locale, or "1.234.567" anywhere -> thousands dots
      s = s.replace(/\./g, '');
    }
    if (!/^-?(\d+\.?\d*|\.\d+)$/.test(s)) return null;
    return Math.round(Number(s) * 100);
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
        await this._openDb();
      } catch (e) {
        this.fallback = true;
      }
    },
    async _openDb() {
      const db = await new Promise((resolve, reject) => {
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
      // The browser can close the connection (iOS does when the app is backgrounded): reopen lazily.
      db.onclose = () => { if (this.db === db) this.db = null; };
      db.onversionchange = () => { db.close(); if (this.db === db) this.db = null; };
      this.db = db;
      return db;
    },
    async _tx(name, mode, fn) {
      if (!this.db) await this._openDb();
      try {
        return await this._run(name, mode, fn);
      } catch (e) {
        if (e && e.name === 'InvalidStateError') {
          this.db = null;
          await this._openDb();
          return this._run(name, mode, fn);
        }
        throw e;
      }
    },
    _run(name, mode, fn) {
      return new Promise((resolve, reject) => {
        let tx;
        try { tx = this.db.transaction(name, mode); } catch (e) { reject(e); return; }
        let out;
        const r = fn(Array.isArray(name) ? tx : tx.objectStore(name));
        if (r) r.onsuccess = () => { out = r.result; };
        tx.oncomplete = () => resolve(out);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('aborted'));
      });
    },
    async getAll(name) {
      if (this.fallback) {
        try { return JSON.parse(ls.get('rt:' + name) || '[]'); } catch (e) { return []; }
      }
      return (await this._tx(name, 'readonly', (os) => os.getAll())) || [];
    },
    _saveFallback(name) {
      if (this.memoryOnly) return; // storage blocked: keep working for this session only
      const data = name === 'meta' ? [{ key: 'settings', value: state.settings }] : state[name];
      window.localStorage.setItem('rt:' + name, JSON.stringify(data)); // throws when full -> caller reports it
    },
    async put(name, rec) {
      if (this.fallback) return this._saveFallback(name);
      return this._tx(name, 'readwrite', (os) => os.put(rec));
    },
    async del(name, id) {
      if (this.fallback) return this._saveFallback(name);
      return this._tx(name, 'readwrite', (os) => os.delete(id));
    },
    /** Write to several stores in one transaction: all of it lands or none of it does. */
    async putAcross(byStore) {
      const names = Object.keys(byStore);
      if (this.fallback) { names.forEach((n) => this._saveFallback(n)); return; }
      return this._tx(names, 'readwrite', (tx) => {
        names.forEach((n) => byStore[n].forEach((r) => tx.objectStore(n).put(r)));
      });
    },
    async putMany(name, recs) {
      if (this.fallback) return this._saveFallback(name);
      return this._tx(name, 'readwrite', (os) => { recs.forEach((r) => os.put(r)); });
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
  // Every write resolves to true/false. On false an error toast is already showing and the
  // caller must roll back its in-memory change and NOT show a success message.
  async function save(name, rec) {
    return saveMany(name, [rec]);
  }
  async function saveMany(name, recs) {
    try {
      if (recs.length === 1) await store.put(name, recs[0]);
      else await store.putMany(name, recs);
      if (!persistRequested && navigator.storage && navigator.storage.persist) {
        persistRequested = true;
        navigator.storage.persist().catch(() => {});
      }
      return true;
    } catch (e) {
      console.error(e);
      saveFailed();
      return false;
    }
  }
  async function remove(name, id) {
    try { await store.del(name, id); return true; }
    catch (e) { console.error(e); saveFailed(); return false; }
  }
  function saveFailed() {
    toast('Couldn’t save — your device storage may be full. Export a backup in Settings.', null, 8000);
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
      feesAuto: s.feesAuto === true,
      prevStatus: s.prevStatus === 'unlisted' || s.prevStatus === 'listed' ? s.prevStatus : '',
    };
  }
  // Only plain base64 raster data URLs: anything else could smuggle markup into the page.
  const isSafePhoto = (p) =>
    typeof p === 'string' && p.length < 3e6 && /^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(p);
  function normalizeCredit(c) {
    if (!c || typeof c !== 'object') return null;
    const url = typeof c.url === 'string' && /^https:\/\/[^\s"'<>]+$/.test(c.url) ? c.url.slice(0, 600) : '';
    return { text: str(c.text, 300), url };
  }
  function normalizeItem(o) {
    o = o || {};
    const photo = isSafePhoto(o.photo) ? o.photo : '';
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
      photo,
      // '' = no photo yet; 'none' = the user chose no photo, so automatic lookups leave it alone.
      photoSource: photo ? (o.photoSource === 'stock' ? 'stock' : 'user') : o.photoSource === 'none' ? 'none' : '',
      photoCredit: photo && o.photoSource === 'stock' ? normalizeCredit(o.photoCredit) : null,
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
      case 'month':
        return { start: isoOf(new Date(d.getFullYear(), d.getMonth(), 1)), end: isoOf(new Date(d.getFullYear(), d.getMonth() + 1, 0)) };
      case 'lastmonth':
        return {
          start: isoOf(new Date(d.getFullYear(), d.getMonth() - 1, 1)),
          end: isoOf(new Date(d.getFullYear(), d.getMonth(), 0)),
        };
      case '30d': return { start: addDays(t, -29), end: t };
      case 'year': return { start: `${d.getFullYear()}-01-01`, end: `${d.getFullYear()}-12-31` };
      default: return null;
    }
  }
  /** The comparable earlier window for a period's "vs" figure, or null. */
  function prevRangeFor(period) {
    const d = new Date();
    const y = d.getFullYear(), m = d.getMonth(), day = d.getDate();
    const t = todayISO();
    const clampDay = (yy, mm) => Math.min(day, new Date(yy, mm + 1, 0).getDate());
    switch (period) {
      case 'month':
        return { start: isoOf(new Date(y, m - 1, 1)), end: isoOf(new Date(y, m - 1, clampDay(y, m - 1))), label: 'this point last month' };
      case 'lastmonth':
        return { start: isoOf(new Date(y, m - 2, 1)), end: isoOf(new Date(y, m - 1, 0)), label: 'the month before' };
      case '30d': return { start: addDays(t, -59), end: addDays(t, -30), label: 'the 30 days before' };
      case 'year': return { start: `${y - 1}-01-01`, end: isoOf(new Date(y - 1, m, clampDay(y - 1, m))), label: 'this point last year' };
      default: return null;
    }
  }
  const inRange = (date, r) => !r || (date >= r.start && date <= r.end);
  const periodLabel = (p) => (PERIODS.find((x) => x[0] === p) || PERIODS[4])[1];

  // ---------------------------------------------------------------------------
  // UI state + routing
  // ---------------------------------------------------------------------------
  const PAGE = 100; // rows rendered per list before "Show more"
  const ui = {
    route: 'dashboard',
    dashPeriod: ls.get('rt:dashPeriod') || '30d',
    inv: { filter: 'all', q: '', sort: 'newest', limit: PAGE },
    sold: { period: 'all', q: '', sort: 'recent', limit: PAGE },
    exp: { period: 'all', q: '', limit: PAGE },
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
    const addLabel = ui.route === 'expenses' ? 'Add expense' : 'Add item';
    $('#fab').setAttribute('aria-label', addLabel);
    $('#fab .add-label').textContent = addLabel;
    r.render();
    hydratePhotos(view);
  }
  function rerenderKeepScroll() {
    const y = window.scrollY;
    render();
    window.scrollTo(0, y);
  }

  function segHTMLRaw(name, options, current) {
    return `<div class="seg" role="group" data-seg="${name}" style="margin:0">${options
      .map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${v === current}">${esc(l)}</button>`)
      .join('')}</div>`;
  }
  function segHTML(name, options, current) {
    return `<div class="seg" role="group" data-seg="${name}">${options
      .map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${v === current}">${esc(l)}</button>`)
      .join('')}</div>`;
  }
  function bindSeg(name, fn) {
    const el = $(`[data-seg="${name}"]`, view);
    if (!el) return;
    // On narrow phones the strip scrolls sideways: keep the selected option visible.
    const reveal = () => {
      const p = $('[aria-pressed="true"]', el);
      if (p && el.scrollWidth > el.clientWidth) el.scrollLeft = p.offsetLeft - (el.clientWidth - p.offsetWidth) / 2;
    };
    reveal();
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-v]');
      if (!b) return;
      $$('button', el).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      fn(b.dataset.v);
      if (document.contains(el)) reveal(); // (the dashboard re-renders and re-binds its own strip)
    });
  }
  function debounce(fn, ms) {
    let t;
    return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  }
  function moreButton(shown, total, act) {
    return shown < total
      ? `<button class="btn block" data-act="${act}" style="margin-top:4px">Show ${Math.min(PAGE, total - shown)} more (${total - shown} left)</button>`
      : '';
  }

  /** No photo, and the user hasn't opted out of one: a candidate for a stock photo. */
  const wantsPhoto = (i) => !i.photo && i.photoSource !== 'none';

  // Photos are attached after rendering (hydratePhotos) so big data URLs never pass through HTML strings.
  function thumbHTML(it) {
    return it.photo ? `<span class="thumb"><img alt="" data-photo="${esc(it.id)}" decoding="async"></span>` : '';
  }

  // ---------------------------------------------------------------------------
  // Dashboard
  // ---------------------------------------------------------------------------
  function netFor(r) {
    const sold = state.items.filter((i) => isSold(i) && inRange(i.sale.date, r));
    const exps = state.expenses.filter((e) => inRange(e.date, r));
    return { sold, exps, gross: sum(sold, saleProfit), expTotal: sum(exps, (e) => e.amount) };
  }

  function welcomeHTML() {
    return `
      <div class="card welcome">
        ${EMPTY_ART}
        <h2>Know what you really make reselling.</h2>
        <p>Log what you buy, mark it sold when it sells, and see your profit after fees, shipping and expenses.</p>
        <ul>
          <li><span>${icon('image')}</span>Inventory with photos, found from the item name</li>
          <li><span>${icon('receipt')}</span>Platform fees estimated for you</li>
          <li><span>${icon('chart')}</span>Profit by month and by platform</li>
        </ul>
        <div class="btn-row">
          <button class="btn primary" data-act="add-item">Add your first item</button>
          <button class="btn" data-act="demo">Try with demo data</button>
        </div>
        <p class="fine">Your data stays on this device. Back it up any time from Settings.</p>
      </div>`;
  }

  function renderDashboard() {
    if (!state.items.length && !state.expenses.length) {
      view.innerHTML = welcomeHTML();
      return;
    }

    const period = ui.dashPeriod;
    const { sold, exps, gross, expTotal } = netFor(rangeFor(period));
    const net = gross - expTotal;
    const revenue = sum(sold, saleRevenue);
    const cogs = sum(sold, (i) => i.cost);
    const feesShip = sum(sold, saleCosts);
    const roi = cogs > 0 ? gross / cogs : null;
    const margin = revenue > 0 ? gross / revenue : null;
    const held = sold.map(daysHeld).filter((d) => d != null && d >= 0);
    const avgDays = held.length ? Math.round(sum(held, (d) => d) / held.length) : null;

    let delta = '';
    const pr = prevRangeFor(period);
    if (pr) {
      const prev = netFor(pr);
      if (prev.sold.length || prev.exps.length) {
        const diff = net - (prev.gross - prev.expTotal);
        delta = `<span class="hero-delta">${icon(diff >= 0 ? 'up' : 'down')}<span class="num">${diff >= 0 ? '+' : '−'}${money(Math.abs(diff))}</span>&nbsp;vs ${esc(pr.label)}</span>`;
      }
    }

    const inv = state.items.filter((i) => !isSold(i));
    const invCost = sum(inv, (i) => i.cost);
    const listed = inv.filter((i) => i.status === 'listed');
    const listedValue = sum(listed, (i) => i.listPrice);
    const stale = inv.filter(isStale).sort((a, b) => (a.purchaseDate < b.purchaseDate ? -1 : 1));

    const kpi = (ic, label, value, sub) => `
      <div class="kpi">
        <div class="kpi-head"><span class="kpi-icon">${icon(ic)}</span><span class="label">${esc(label)}</span></div>
        <div class="value num">${value}</div>
        ${sub ? `<div class="sub">${sub}</div>` : ''}
      </div>`;

    const byPlat = {};
    sold.forEach((i) => {
      const k = i.sale.platform || 'Other';
      const b = (byPlat[k] = byPlat[k] || { n: 0, rev: 0, profit: 0 });
      b.n++; b.rev += saleRevenue(i); b.profit += saleProfit(i);
    });
    const platRows = Object.entries(byPlat).sort((a, b) => b[1].profit - a[1].profit);
    const maxRev = Math.max(1, ...platRows.map(([, b]) => b.rev));

    view.innerHTML = `
      ${segHTML('dash-period', PERIODS, period)}
      <section class="hero" aria-label="Net profit">
        <div class="hero-label">Net profit · ${esc(periodLabel(period))}</div>
        <div class="hero-value num">${money(net)}</div>
        <div class="hero-sub num">${money(gross)} from sales − ${money(expTotal)} expenses</div>
        ${delta}
        <div class="hero-stats">
          <div class="hero-stat"><div class="k">Revenue</div><div class="v num">${money(revenue)}</div></div>
          <div class="hero-stat"><div class="k">Sales</div><div class="v num">${sold.length}</div></div>
          <div class="hero-stat"><div class="k">Avg profit</div><div class="v num">${sold.length ? money(Math.round(gross / sold.length)) : '—'}</div></div>
        </div>
      </section>

      <div class="kpis">
        ${kpi('roi', 'Return on cost', pct(roi), `Margin ${pct(margin)}`)}
        ${kpi('clock', 'Days to sell', avgDays == null ? '—' : avgDays, 'average, bought → sold')}
        ${kpi('receipt', 'Fees & shipping', money(feesShip), 'paid on these sales')}
        ${kpi('wallet', 'Expenses', money(expTotal), `${exps.length} entr${exps.length === 1 ? 'y' : 'ies'}`)}
        ${kpi('box', 'In inventory', inv.length, `${money(invCost)} at cost`)}
        ${kpi('tag', 'Listed value', money(listedValue), `${listed.length} listed · ${inv.length - listed.length} not yet`)}
      </div>

      <div class="card">
        <h3 class="card-title">Net profit by month <small>Last 12 months</small></h3>
        <div class="chart-wrap"><div class="chart" id="month-chart"></div></div>
        <details class="table-view"><summary>Show as table</summary><div id="month-table"></div></details>
      </div>

      <div class="card">
        <h3 class="card-title">By platform <small>${esc(periodLabel(period))}</small></h3>
        ${platRows.length ? platRows.map(([k, b]) => `
          <div class="plat">
            <span class="name">${esc(k)}</span>
            <span class="amt num ${toneClass(b.profit)}">${money(b.profit)}</span>
            <span class="meta num">${b.n} sale${b.n === 1 ? '' : 's'} · ${money(b.rev)} revenue</span>
            <span class="meta" style="text-align:right">profit</span>
            <div class="share" aria-hidden="true"><i style="width:${Math.max(2, Math.round((b.rev / maxRev) * 100))}%"></i></div>
          </div>`).join('') : `<p class="muted" style="margin:0">No sales in this period.</p>`}
      </div>

      <h3 class="card-title section-title">Sitting too long <small>${stale.length} over ${state.settings.staleDays} days</small></h3>
      ${stale.length ? `<div class="list">${stale.slice(0, 5).map(invRowHTML).join('')}</div>
        ${stale.length > 5 ? `<div class="btn-row"><a class="btn block" href="#inventory" data-act="show-stale">See all ${stale.length}</a></div>` : ''}`
        : `<div class="card"><p class="muted" style="margin:0">Nothing stale. Nice turnover!</p></div>`}`;

    bindSeg('dash-period', (v) => {
      ui.dashPeriod = v;
      ls.set('rt:dashPeriod', v);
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
    const stale = isStale(it);
    const listed = it.status === 'listed';
    const badges = (listed ? '<span class="badge listed">Listed</span>' : '<span class="badge">Unlisted</span>') +
      (stale ? `<span class="badge stale">${d}d</span>` : '');
    const meta = [it.category, listed && it.platform, d != null && !stale ? (d === 0 ? 'today' : `${d}d`) : ''].filter(Boolean).map(esc).join(' · ');
    const big = listed && it.listPrice ? money(it.listPrice) : money(it.cost);
    const small = listed && it.listPrice ? `cost ${money(it.cost)}` : 'cost';
    return `<button class="row" data-open="${esc(it.id)}">
      ${thumbHTML(it)}
      <span class="row-main">
        <span class="row-title">${esc(it.name)}</span>
        <span class="row-sub">${badges}<span class="meta">${meta}</span></span>
      </span>
      <span class="row-end"><span class="big num">${big}</span><span class="small num">${small}</span></span>
    </button>`;
  }

  function hydratePhotos(root) {
    const imgs = $$('img[data-photo]', root);
    if (!imgs.length) return;
    const byId = new Map(state.items.map((i) => [i.id, i]));
    imgs.forEach((img) => {
      const it = byId.get(img.dataset.photo);
      if (it && isSafePhoto(it.photo)) img.src = it.photo;
      img.removeAttribute('data-photo');
    });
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
      <div id="inv-tip"></div>
      <div id="inv-summary" class="list-summary"></div>
      <div id="inv-list" class="list"></div>`;
    $('#inv-sort').value = s.sort;
    bindSeg('inv-filter', (v) => { s.filter = v; s.limit = PAGE; renderInvList(); });
    $('#inv-q').addEventListener('input', debounce((e) => { s.q = e.target.value; s.limit = PAGE; if (document.contains(e.target)) renderInvList(); }, 150));
    $('#inv-sort').addEventListener('change', (e) => { s.sort = e.target.value; s.limit = PAGE; renderInvList(); });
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
    const missing = state.items.filter(wantsPhoto).length;
    $('#inv-tip').innerHTML = missing >= 3 && !bulkPhotos.running && !ls.get('rt:photoTipDone')
      ? `<div class="tip"><span class="kpi-icon">${icon('image')}</span>
          <span class="tip-text"><b>${missing} items have no photo.</b> Find stock photos from their names?</span>
          <button class="btn sm primary" data-act="bulk-photos">Find</button>
          <button class="icon-btn" data-act="tip-close" aria-label="Dismiss">${icon('x')}</button></div>`
      : '';
    $('#inv-summary').innerHTML = `<span>${list.length} item${list.length === 1 ? '' : 's'}</span>
      <span class="num">${money(sum(list, (i) => i.cost))} cost · ${money(sum(list, (i) => (i.status === 'listed' ? i.listPrice : 0)))} listed</span>`;
    $('#inv-list').innerHTML = list.length
      ? list.slice(0, s.limit).map(invRowHTML).join('') + moreButton(Math.min(s.limit, list.length), list.length, 'more-inv')
      : total
        ? `<div class="empty"><p>No items match.</p></div>`
        : `<div class="empty">${EMPTY_ART}<h3>No inventory yet</h3><p>Tap + to add something you bought to resell.</p>
           <button class="btn primary" data-act="add-item">Add item</button></div>`;
    hydratePhotos($('#inv-list'));
  }

  // ---------------------------------------------------------------------------
  // Sold
  // ---------------------------------------------------------------------------
  function soldRowHTML(it) {
    const p = saleProfit(it);
    const meta = [fmtDate(it.sale.date), it.sale.platform].filter(Boolean).map(esc).join(' · ');
    return `<button class="row" data-open="${esc(it.id)}">
      ${thumbHTML(it)}
      <span class="row-main">
        <span class="row-title">${esc(it.name)}</span>
        <span class="row-sub"><span class="meta">${meta}</span></span>
      </span>
      <span class="row-end"><span class="big num ${toneClass(p)}">${signedMoney(p)}</span>
      <span class="small num">sold ${money(saleRevenue(it))}</span></span>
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
    bindSeg('sold-period', (v) => { s.period = v; s.limit = PAGE; renderSoldList(); });
    $('#sold-q').addEventListener('input', debounce((e) => { s.q = e.target.value; s.limit = PAGE; if (document.contains(e.target)) renderSoldList(); }, 150));
    $('#sold-sort').addEventListener('change', (e) => { s.sort = e.target.value; s.limit = PAGE; renderSoldList(); });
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
      ? list.slice(0, s.limit).map(soldRowHTML).join('') + moreButton(Math.min(s.limit, list.length), list.length, 'more-sold')
      : all.length
        ? `<div class="empty"><p>No sales match.</p></div>`
        : `<div class="empty">${EMPTY_ART}<h3>No sales yet</h3><p>Open an item in Inventory and tap “Mark as sold”.</p>
           <a class="btn" href="#inventory">Go to inventory</a></div>`;
    hydratePhotos($('#sold-list'));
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
    bindSeg('exp-period', (v) => { s.period = v; s.limit = PAGE; renderExpList(); });
    $('#exp-q').addEventListener('input', debounce((e) => { s.q = e.target.value; s.limit = PAGE; if (document.contains(e.target)) renderExpList(); }, 150));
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
      ? `<div class="card" style="margin-bottom:12px;padding:6px 16px"><table class="tbl"><tbody>${catRows
          .map(([c, v]) => `<tr><td>${esc(c)}</td><td class="r num"><b>${money(v)}</b></td></tr>`).join('')}</tbody></table></div>`
      : '';
    $('#exp-list').innerHTML = list.length
      ? list.slice(0, s.limit).map((e) => `<button class="row" data-exp="${esc(e.id)}">
          <span class="row-icon">${icon(expenseIcon(e.category))}</span>
          <span class="row-main">
            <span class="row-title">${esc(e.description || e.category)}</span>
            <span class="row-sub"><span class="meta">${esc(fmtDate(e.date))} · ${esc(e.category)}</span></span>
          </span>
          <span class="row-end"><span class="big num">${money(e.amount)}</span></span>
        </button>`).join('') + moreButton(Math.min(s.limit, list.length), list.length, 'more-exp')
      : state.expenses.length
        ? `<div class="empty"><p>No expenses match.</p></div>`
        : `<div class="empty">${EMPTY_ART}<h3>No expenses yet</h3><p>Track supplies, mileage, subscriptions and other costs so your net profit is real.</p>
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
    // An Undo toast must never sit over (and catch taps meant for) the sheet's controls.
    if (toastHasUndo) { $('#toast').hidden = true; clearTimeout(toastTimer); }
    $('#sheet-title').textContent = title;
    // Fresh element per sheet so listeners from a previous sheet never linger.
    const fresh = sheetBody.cloneNode(false);
    sheetBody.replaceWith(fresh);
    sheetBody = fresh;
    sheetBody.addEventListener('input', () => { sheetDirty = true; });
    sheetBody.innerHTML = html;
    hydratePhotos(sheetBody);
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
  /** Close the sheet after a successful save, optionally switching tab, without racing history.back(). */
  function finishSheet(hash) {
    sheetDirty = false;
    if (!hash || hash === '#' + ui.route) {
      closeSheet();
      rerenderKeepScroll();
      return;
    }
    const hadEntry = history.state && history.state.sheet;
    closeSheet(true);
    // Turn the sheet's own history entry into the destination tab.
    if (hadEntry) history.replaceState(null, '', hash);
    else history.pushState(null, '', hash);
    route();
    window.scrollTo(0, 0);
  }
  /** Run an async submit handler once at a time (no double-tap duplicates). */
  function guardSubmit(form, handler) {
    let busy = false;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy) return;
      busy = true;
      const btns = $$('button', form);
      btns.forEach((b) => { b.disabled = true; });
      try { await handler(e); }
      finally { busy = false; btns.forEach((b) => { b.disabled = false; }); }
    });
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
        <div class="sub-title">Sale</div>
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
    const credit = it.photoSource === 'stock' && it.photoCredit && it.photoCredit.text
      ? `<p class="credit">Stock photo: ${it.photoCredit.url
          ? `<a href="${esc(it.photoCredit.url)}" target="_blank" rel="noopener noreferrer">${esc(it.photoCredit.text)}</a>`
          : esc(it.photoCredit.text)}</p>`
      : '';
    const html = `
      ${it.photo ? `<div class="detail-photo"><img alt="" data-photo="${esc(it.id)}">${it.photoSource === 'stock' ? '<span class="badge stock">Stock photo</span>' : ''}</div>${credit}` : ''}
      <div class="detail-head">
        <h3>${esc(it.name)}</h3>
        <div class="badges">${badge}${isStale(it) ? '<span class="badge stale">Stale</span>' : ''}</div>
      </div>
      <dl class="kv">
        ${row('SKU', esc(it.sku))}
        ${row('Category', esc(it.category))}
        ${row('Bought', it.purchaseDate ? esc(fmtDate(it.purchaseDate)) + (!sold && d != null ? ` · ${d === 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`}` : '') : '')}
        ${row('From', esc(it.source))}
        ${row('Cost', money(it.cost))}
        ${!sold && it.status === 'listed' ? row('List price', money(it.listPrice)) : ''}
        ${!sold && it.status === 'listed' ? row('Listed on', esc(it.platform) + (it.listedDate ? ` · ${esc(fmtDate(it.listedDate))}` : '')) : ''}
        ${!sold && it.status === 'listed' && it.listPrice
          ? row('Est. profit', (() => { const e = it.listPrice - estimateFees(it.platform, it.listPrice, 0) - it.cost; return `<span class="${toneClass(e)}">${money(e)}</span>`; })())
          : ''}
      </dl>
      ${it.notes ? `<p class="notes">${esc(it.notes)}</p>` : ''}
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
          if (!(await save('items', copy))) { state.items.pop(); return; }
          rerenderKeepScroll();
          openItemForm(copy.id);
          toast('Duplicated — edit the copy');
        } else if (a === 'unsell') {
          if (!confirm('Move this item back to inventory? The sale details will be removed.')) return;
          const prevSale = it.sale;
          const prevStatus = it.status;
          it.status = prevSale.prevStatus || (it.listedDate ? 'listed' : 'unlisted');
          it.sale = null; it.updatedAt = Date.now();
          if (!(await save('items', it))) { it.status = prevStatus; it.sale = prevSale; return; }
          const restoredStatus = it.status;
          finishSheet();
          toast('Moved back to inventory', async () => {
            it.status = 'sold'; it.sale = prevSale;
            if (await save('items', it)) rerenderKeepScroll();
            else { it.status = restoredStatus; it.sale = null; }
          });
        } else if (a === 'delete') deleteItem(it);
      });
    });
  }

  async function deleteItem(it) {
    const before = state.items;
    state.items = state.items.filter((i) => i.id !== it.id);
    if (!(await remove('items', it.id))) { state.items = before; return; }
    finishSheet();
    toast(`Deleted “${it.name.length > 28 ? it.name.slice(0, 27) + '…' : it.name}”`, async () => {
      state.items.push(it);
      if (await save('items', it)) rerenderKeepScroll();
      else state.items = state.items.filter((i) => i !== it);
    });
  }

  // ---------------------------------------------------------------------------
  // Stock photos — free, keyless sources searched from the item name.
  //   1. Openverse (Creative Commons images that allow commercial use)
  //   2. Wikipedia page images (free-licensed) as a fallback
  // A chosen image is downloaded, shrunk and stored with the item (works offline).
  // ---------------------------------------------------------------------------
  const stock = {
    cache: new Map(),
    openverseBlockedUntil: 0,

    /** "Nike Air Max 90, size 10 (NWT)" -> "nike air max 90" */
    cleanQuery(name) {
      const q = String(name || '').toLowerCase()
        .replace(/['’]/g, '')
        .replace(/\(.*?\)|\[.*?\]/g, ' ')
        .replace(/\b(?:size|sz|sizes|us|uk|eu|w|l)\s*\d+(?:\.\d+)?\b/g, ' ')
        .replace(/\b\d+(?:\.\d+)?\s*[x×]\s*\d+(?:\.\d+)?\b/g, ' ')
        .replace(/\b(?:xxs|xs|s|m|l|xl|xxl|xxxl|[2-5]xl|os|osfa)\b/g, ' ')
        .replace(/\b(?:nwt|nwot|nwob|nib|bnib|euc|guc|vguc|lot of \d+|set of \d+|lot|bundle|qty|pcs)\b/g, ' ')
        .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      return q.split(' ').slice(0, 6).join(' ');
    },

    async getJSON(url) {
      const ctl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = ctl ? setTimeout(() => ctl.abort(), 9000) : null;
      try {
        const res = await fetch(url, { signal: ctl ? ctl.signal : undefined, credentials: 'omit', referrerPolicy: 'no-referrer' });
        if (res.status === 429) {
          // Openverse says how long to wait: {"detail":"… Expected available in 199 seconds."}
          const body = await res.text().catch(() => '');
          const m = /available in (\d+) second/i.exec(body);
          const e = new Error('rate limited');
          e.rateLimited = true;
          e.retryAfter = m ? Math.min(+m[1], 86400) : 60;
          throw e;
        }
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return await res.json();
      } finally {
        if (timer) clearTimeout(timer);
      }
    },

    async openverse(q) {
      if (Date.now() < this.openverseBlockedUntil) return [];
      try {
        const d = await this.getJSON('https://api.openverse.org/v1/images/?q=' + encodeURIComponent(q) +
          '&page_size=12&license_type=commercial&mature=false');
        const lic = (r) => {
          const l = String(r.license || '').toLowerCase();
          if (l === 'cc0') return 'CC0';
          if (l === 'pdm') return 'Public domain';
          return ('CC ' + l.toUpperCase() + ' ' + (r.license_version || '')).trim();
        };
        return (Array.isArray(d && d.results) ? d.results : [])
          .filter((r) => r && typeof r.thumbnail === 'string' && /^https:\/\/api\.openverse\.org\//.test(r.thumbnail))
          .map((r) => ({
            thumb: r.thumbnail,
            credit: {
              text: `“${String(r.title || 'Photo').slice(0, 80)}”${r.creator ? ' by ' + String(r.creator).slice(0, 60) : ''} · ${lic(r)} · via Openverse`,
              url: typeof r.foreign_landing_url === 'string' ? r.foreign_landing_url : '',
            },
          }));
      } catch (e) {
        if (e.rateLimited) this.openverseBlockedUntil = Date.now() + e.retryAfter * 1000;
        return [];
      }
    },

    async wikipedia(q) {
      try {
        const d = await this.getJSON('https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*' +
          '&generator=search&gsrnamespace=0&gsrlimit=8&gsrsearch=' + encodeURIComponent(q) +
          '&prop=pageimages&piprop=thumbnail&pithumbsize=480&pilicense=free');
        const pages = Object.values((d && d.query && d.query.pages) || {}).sort((a, b) => (a.index || 0) - (b.index || 0));
        return pages
          .filter((pg) => pg.thumbnail && /^https:\/\/upload\.wikimedia\.org\//.test(pg.thumbnail.source))
          .map((pg) => ({
            thumb: pg.thumbnail.source,
            credit: {
              text: `${String(pg.title).slice(0, 80)} · Wikipedia`,
              url: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(String(pg.title).replace(/ /g, '_')),
            },
          }));
      } catch (e) {
        return [];
      }
    },

    /** Up to 8 candidate images for an item name ([] when nothing suitable is found). */
    async search(name) {
      const q = this.cleanQuery(name);
      if (q.length < 3) return [];
      if (this.cache.has(q)) return this.cache.get(q);
      let results = await this.openverse(q);
      const words = q.split(' ');
      if (results.length < 3 && words.length > 3) results = results.concat(await this.openverse(words.slice(0, 3).join(' ')));
      if (results.length < 3) results = results.concat(await this.wikipedia(q));
      const seen = new Set();
      results = results.filter((r) => !seen.has(r.thumb) && seen.add(r.thumb)).slice(0, 8);
      if (results.length) this.cache.set(q, results);
      return results;
    },

    /** Download a candidate and shrink it to a stored JPEG data URL. */
    async toDataURL(url) {
      const ctl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = ctl ? setTimeout(() => ctl.abort(), 15000) : null;
      try {
        const res = await fetch(url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctl ? ctl.signal : undefined });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const blob = await res.blob();
        if (blob.type && !/^image\//.test(blob.type)) throw new Error('not an image');
        return await resizeImage(blob, 420, 0.8);
      } finally {
        if (timer) clearTimeout(timer);
      }
    },
  };

  /** Items saved before their photo search finished: look one up quietly afterwards. */
  async function photoInBackground(items) {
    try {
      const results = await stock.search(items[0].name);
      for (const r of results.slice(0, 3)) {
        let photo;
        try { photo = await stock.toDataURL(r.thumb); } catch (e) { continue; }
        const live = items.filter((it) => state.items.includes(it) && wantsPhoto(it));
        if (!live.length) return;
        live.forEach((it) => { it.photo = photo; it.photoSource = 'stock'; it.photoCredit = r.credit; });
        if (!(await saveMany('items', live))) {
          live.forEach((it) => { it.photo = ''; it.photoSource = ''; it.photoCredit = null; });
          return;
        }
        rerenderKeepScroll();
        return;
      }
    } catch (e) { /* no photo is fine */ }
  }

  /** Fill in stock photos for every item that has none (one search per distinct name). */
  const bulkPhotos = { running: false, waiting: false, done: 0, total: 0 };
  const bulkLabel = (short) => !bulkPhotos.running ? 'Done'
    : `${bulkPhotos.waiting ? 'Waiting for the photo service…' : short ? '' : 'Finding photos…'} ${bulkPhotos.done}/${bulkPhotos.total}`.trim();
  // Every on-screen bulk button (Settings, Inventory tip) shows the same progress.
  function onBulkProgress() {
    const b = document.getElementById('ph-bulk');
    if (b) { b.disabled = true; b.textContent = bulkLabel(false); }
    const t = document.querySelector('[data-act="bulk-photos"]');
    if (t) { t.disabled = true; t.textContent = bulkLabel(true); }
  }
  async function findMissingPhotos() {
    const onProgress = onBulkProgress;
    if (bulkPhotos.running) return;
    const groups = new Map();
    state.items.filter(wantsPhoto).forEach((i) => {
      const q = stock.cleanQuery(i.name);
      if (q.length < 3) return;
      if (!groups.has(q)) groups.set(q, []);
      groups.get(q).push(i);
    });
    if (!groups.size) {
      toast(state.items.some(wantsPhoto) ? 'Those item names are too short to search for.' : 'Every item already has a photo.');
      return;
    }
    Object.assign(bulkPhotos, { running: true, done: 0, total: groups.size });
    let added = 0, missed = 0, failed = false;
    try {
      // Openverse asked us to slow down: wait out a short pause rather than settle for worse matches.
      const waitOutThrottle = async () => {
        const wait = stock.openverseBlockedUntil - Date.now();
        if (wait <= 0 || wait > 90000) return false;
        bulkPhotos.waiting = true;
        if (onProgress) onProgress();
        await new Promise((r) => setTimeout(r, wait + 500));
        bulkPhotos.waiting = false;
        if (onProgress) onProgress();
        return true;
      };
      for (const items of groups.values()) {
        await waitOutThrottle();
        let results = await stock.search(items[0].name);
        if (!results.length && await waitOutThrottle()) results = await stock.search(items[0].name); // throttled mid-search
        let photo = '', credit = null;
        for (const r of results.slice(0, 3)) {
          try { photo = await stock.toDataURL(r.thumb); credit = r.credit; break; } catch (e) { /* try the next one */ }
        }
        const live = items.filter((it) => state.items.includes(it) && wantsPhoto(it));
        if (photo && live.length) {
          const prev = live.map((it) => [it, it.photo, it.photoSource, it.photoCredit]);
          live.forEach((it) => { it.photo = photo; it.photoSource = 'stock'; it.photoCredit = credit; });
          if (!(await saveMany('items', live))) {
            prev.forEach(([it, a, b, c]) => { it.photo = a; it.photoSource = b; it.photoCredit = c; });
            failed = true;
            break;
          }
          added += live.length;
        } else if (!photo) {
          missed += items.length;
        }
        bulkPhotos.done++;
        if (onProgress) onProgress();
        await new Promise((r) => setTimeout(r, 350)); // be gentle with the free APIs
      }
    } finally {
      bulkPhotos.running = false; bulkPhotos.waiting = false;
      if (onProgress) onProgress();
    }
    rerenderKeepScroll();
    if (!failed) {
      toast(added
        ? `Added stock photos to ${added} item${added === 1 ? '' : 's'}${missed ? ` · ${missed} had no match` : ''}`
        : navigator.onLine === false ? 'You’re offline — try again when connected.' : 'No stock photos found for those names.', null, 4000);
    }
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
      <div class="money"><span class="cur" aria-hidden="true">${esc(currencySymbol())}</span>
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
    // Photo state: what will be saved, plus the stock-photo candidates on offer.
    const ph = {
      photo: it.photo || '',
      source: it.photo ? (it.photoSource === 'stock' ? 'stock' : 'user') : '',
      credit: it.photoCredit || null,
      results: [],
      selected: -1,        // index of the stock candidate being shown, -1 = none
      pending: null,       // download of the chosen candidate
      cleared: !!(existing && existing.photoSource === 'none'), // user chose "no photo": stop auto-picking
      lastQuery: '',
      searching: false,
    };
    const autoPhoto = !existing || wantsPhoto(existing); // only auto-pick when there's no photo yet (and none wasn't chosen)
    const sold = existing && isSold(existing);
    const html = `
      <form class="form" id="item-form" novalidate>
        <div class="field full">
          <label for="f-name">Item name *</label>
          <input id="f-name" name="name" required maxlength="200" autocomplete="off" autocapitalize="sentences" value="${esc(it.name)}" placeholder="e.g. Nike Air Max 90, size 10">
        </div>
        <div class="field full photo-field">
          <span class="label">Photo</span>
          <div class="photo-main">
            <div class="photo-prev" id="ph-prev"></div>
            <div class="photo-actions">
              <label class="btn sm" for="ph-in">${icon('camera')}<span>Your photo</span></label>
              <button type="button" class="btn sm" id="ph-find">${icon('search')}Stock photo</button>
              <button type="button" class="btn sm danger" id="ph-rm" hidden>Remove</button>
              <input type="file" id="ph-in" accept="image/*">
            </div>
          </div>
          <div class="stock-strip" id="ph-strip" role="group" aria-label="Stock photo choices" hidden></div>
          <div class="photo-note" id="ph-note" aria-live="polite"></div>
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

      // ---- photo picker -------------------------------------------------------
      const prevEl = $('#ph-prev', body);
      const strip = $('#ph-strip', body);
      const note = (t) => { $('#ph-note', body).textContent = t || ''; };
      const showImg = (el, src) => {
        el.textContent = '';
        const img = document.createElement('img');
        img.alt = '';
        img.decoding = 'async';
        img.referrerPolicy = 'no-referrer';
        img.src = src;
        el.appendChild(img);
        return img;
      };
      const renderPreview = () => {
        const cand = ph.selected >= 0 ? ph.results[ph.selected] : null;
        if (cand) showImg(prevEl, cand.thumb);
        else if (ph.photo) showImg(prevEl, ph.photo);
        else prevEl.innerHTML = icon('image');
        const isStock = cand || (ph.photo && ph.source === 'stock');
        if (isStock) prevEl.insertAdjacentHTML('beforeend', '<span class="badge stock">Stock</span>');
        prevEl.classList.toggle('has', !!(cand || ph.photo));
        $('#ph-rm', body).hidden = !(cand || ph.photo);
      };
      const renderStrip = () => {
        strip.textContent = '';
        if (ph.searching) {
          strip.hidden = false;
          for (let k = 0; k < 4; k++) strip.insertAdjacentHTML('beforeend', '<span class="stock-opt loading" aria-hidden="true"></span>');
          return;
        }
        strip.hidden = !ph.results.length;
        ph.results.forEach((r, i) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'stock-opt';
          b.dataset.i = String(i);
          b.setAttribute('aria-pressed', String(i === ph.selected));
          b.setAttribute('aria-label', `Stock photo ${i + 1}`);
          showImg(b, r.thumb).loading = 'lazy';
          strip.appendChild(b);
        });
        if (ph.results.length) {
          strip.insertAdjacentHTML('beforeend',
            `<button type="button" class="stock-opt none" data-i="-1" aria-pressed="${ph.selected < 0 && !ph.photo}">None</button>`);
        }
      };
      let pickToken = 0;
      const choose = (i, auto) => {
        const token = ++pickToken;
        if (i < 0) {
          ph.selected = -1; ph.photo = ''; ph.source = ''; ph.credit = null; ph.cleared = true; ph.pending = null;
          renderPreview(); renderStrip();
          if (!auto) sheetDirty = true;
          return;
        }
        const r = ph.results[i];
        ph.selected = i; ph.cleared = false;
        renderPreview(); renderStrip();
        if (!auto) sheetDirty = true;
        ph.pending = stock.toDataURL(r.thumb).then((url) => {
          if (token !== pickToken) return;
          ph.photo = url; ph.source = 'stock'; ph.credit = r.credit;
        }).catch(() => {
          if (token !== pickToken) return;
          ph.selected = -1;
          renderPreview(); renderStrip();
          note('Couldn’t download that photo — pick another.');
        });
      };
      let searchToken = 0;
      const search = async (auto) => {
        // The debounced call can land after the sheet closed (saved right after typing).
        const nameInput = $('#f-name', body);
        if (!nameInput || !document.contains(prevEl)) return;
        const name = nameInput.value.trim();
        const q = stock.cleanQuery(name);
        if (q.length < 3) { if (!auto) note('Type the item name first.'); return; }
        if (auto && q === ph.lastQuery) return;
        ph.lastQuery = q;
        const token = ++searchToken;
        ph.searching = true; renderStrip(); note('Looking for stock photos…');
        const results = await stock.search(name);
        if (token !== searchToken || !document.contains(prevEl)) return;
        ph.searching = false;
        const keepUser = ph.source === 'user';
        ph.results = results;
        ph.selected = -1;
        if (!results.length) {
          renderStrip(); renderPreview();
          note(navigator.onLine === false ? 'You’re offline — can’t search stock photos right now.'
            : stock.openverseBlockedUntil > Date.now() ? 'The photo service is busy — tap “Stock photo” again in a minute.'
              : 'No stock photo found for this name.');
          return;
        }
        note('Stock photos for “' + q + '” — tap one to use it.');
        // Auto-pick the best match unless the user has their own photo or chose "None".
        if (!keepUser && !ph.cleared && (auto ? autoPhoto || ph.source === 'stock' : !ph.photo)) choose(0, auto);
        else { renderStrip(); renderPreview(); }
      };
      renderPreview();
      strip.addEventListener('click', (e) => {
        const b = e.target.closest('[data-i]');
        if (b) choose(+b.dataset.i, false);
      });
      $('#ph-find', body).addEventListener('click', () => search(false));
      $('#ph-in', body).addEventListener('change', async (e) => {
        const f = e.target.files && e.target.files[0];
        e.target.value = '';
        if (!f) return;
        try {
          const url = await resizeImage(f, 420, 0.78);
          pickToken++;
          Object.assign(ph, { photo: url, source: 'user', credit: null, selected: -1, pending: null, cleared: false });
          renderPreview(); renderStrip(); note('');
          sheetDirty = true;
        } catch (err) {
          toast('Could not read that image.');
        }
      });
      $('#ph-rm', body).addEventListener('click', () => { choose(-1, false); note(''); });
      if (autoPhoto) {
        const nameEl = $('#f-name', body);
        nameEl.addEventListener('input', debounce(() => { if (!ph.cleared && ph.source !== 'user') search(true); }, 850));
        if (nameEl.value.trim()) search(true);
      }

      guardSubmit(form, async () => {
        const name = $('#f-name', body).value.trim();
        const cost = parseMoney($('#f-cost', body).value);
        const listPrice = lp ? parseMoney(lp.value) : it.listPrice;
        if (!name) return fieldError('#f-name', 'Give the item a name.');
        if (cost == null || cost < 0) return fieldError('#f-cost', 'Enter a valid cost.');
        if (listPrice == null || listPrice < 0) return fieldError('#f-list', 'Enter a valid price.');
        const pdate = $('#f-pdate', body).value || '';
        if (sold && pdate && pdate > existing.sale.date) return fieldError('#f-pdate', 'Purchase date is after the sale date.');
        // A stock photo still downloading: give it a moment, then save with whatever we have.
        if (ph.pending) await Promise.race([ph.pending, new Promise((r) => setTimeout(r, 10000))]);
        // Saved before the name search got to run (or finish): look a photo up afterwards.
        const lookupLater = autoPhoto && !ph.photo && !ph.cleared &&
          (ph.searching || ph.lastQuery !== stock.cleanQuery(name)) && stock.cleanQuery(name).length >= 3;
        const newStatus = sold ? 'sold' : status.value;
        const platform = sold ? it.platform : $('#f-plat', body).value;
        const rec = {
          name,
          category: $('#f-cat', body).value.trim(),
          sku: $('#f-sku', body).value.trim(),
          cost,
          purchaseDate: pdate,
          source: $('#f-src', body).value.trim(),
          status: newStatus,
          listPrice,
          platform,
          listedDate: newStatus === 'listed' ? (it.status === 'listed' && it.listedDate ? it.listedDate : todayISO()) : it.listedDate || '',
          photo: ph.photo,
          photoSource: ph.photo ? ph.source || 'user' : ph.cleared ? 'none' : '',
          photoCredit: ph.photo && ph.source === 'stock' ? ph.credit : null,
          notes: $('#f-notes', body).value.trim(),
          updatedAt: Date.now(),
        };
        if (existing) {
          const prev = Object.assign({}, existing);
          Object.assign(existing, rec);
          existing.photoCredit = normalizeItem(existing).photoCredit;
          if (!(await save('items', existing))) { Object.assign(existing, prev); return; }
          sheetDirty = false;
          rerenderKeepScroll();
          openItem(existing.id);
          toast('Saved');
          if (lookupLater) photoInBackground([existing]);
        } else {
          const qty = Math.max(1, Math.min(200, int($('#f-qty', body).value) || 1));
          const now = Date.now();
          const added = [];
          for (let k = 0; k < qty; k++) {
            added.push(normalizeItem(Object.assign({}, rec, { id: uid(), createdAt: now + k, sale: null })));
          }
          state.items.push(...added);
          if (!(await saveMany('items', added))) {
            const ids = new Set(added.map((i) => i.id));
            state.items = state.items.filter((i) => !ids.has(i.id));
            return;
          }
          finishSheet('#inventory');
          toast(qty > 1 ? `Added ${qty} items` : 'Added to inventory');
          if (lookupLater) photoInBackground(added);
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
    // Fees follow the platform estimate unless the user typed their own.
    // Fees follow the platform estimate unless the user typed their own. An existing sale keeps
    // its recorded fee until price, shipping or platform is changed here.
    let feesManual = editing && !it.sale.feesAuto;
    if (!editing) s.fees = estimateFees(s.platform, s.price, s.shipCharged);

    const html = `
      <p class="muted" style="margin:0 0 12px">${esc(it.name)} · cost ${money(it.cost)}</p>
      <form class="form" id="sale-form" novalidate>
        <div class="field">
          <label for="s-date">Date sold</label>
          <input id="s-date" type="date" value="${esc(s.date)}" ${it.purchaseDate ? `min="${esc(it.purchaseDate)}"` : ''}>
        </div>
        <div class="field">
          <label for="s-plat">Sold on</label>
          <select id="s-plat">${platformOptions(s.platform)}</select>
        </div>
        ${moneyField('s-price', 'Sale price', s.price)}
        ${moneyField('s-shipc', 'Shipping paid by buyer', s.shipCharged)}
        <div class="field full">
          <label for="s-fees">Platform fees</label>
          <div class="money"><span class="cur" aria-hidden="true">${esc(currencySymbol())}</span>
            <input id="s-fees" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${esc(moneyInput(s.fees))}">
          </div>
          <span class="hint" id="fee-hint"></span>
        </div>
        ${moneyField('s-shipcost', 'Shipping label you paid', s.shipCost)}
        ${moneyField('s-other', 'Other costs', s.other)}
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
      // recalc: may the fee be re-estimated now? Only when something the fee depends on changed
      // (price, buyer-paid shipping, platform) — or on open for a new sale.
      const update = (recalc) => {
        const v = read();
        const p = platformByName(v.platform);
        if (!feesManual && recalc) {
          g('#s-fees').value = p ? moneyInput(estimateFees(v.platform, v.price || 0, v.shipCharged || 0)) : '';
          v.fees = parseMoney(g('#s-fees').value);
        }
        const rate = p ? `${p.pct}%${p.fixed ? ' + ' + money(p.fixed) : ''}` : '';
        g('#fee-hint').innerHTML = feesManual
          ? `Entered manually. <a href="#" id="fee-auto">Use ${esc(v.platform)} estimate${rate ? ` (${esc(rate)})` : ''}</a>`
          : p ? `Estimated: ${esc(p.pct + '%')} of price + shipping${p.fixed ? `, plus ${esc(money(p.fixed))}` : ''}. Edit if your fee differs.`
            : `No fee preset for ${esc(v.platform || 'this platform')} — enter the fee (add rates in Settings).`;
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
        update(e.target.id === 's-price' || e.target.id === 's-shipc');
      });
      body.addEventListener('change', (e) => { if (e.target.id === 's-plat') update(true); });
      body.addEventListener('click', (e) => {
        if (e.target.id === 'fee-auto') { e.preventDefault(); feesManual = false; update(true); }
      });
      update(!editing);

      guardSubmit(g('#sale-form'), async () => {
        const v = read();
        if (v.price == null || v.price < 0) return fieldError('#s-price', 'Enter a valid sale price.');
        if (it.purchaseDate && v.date < it.purchaseDate) return fieldError('#s-date', `Sale date is before the purchase date (${fmtDate(it.purchaseDate)}).`);
        for (const [k, sel] of [['shipCharged', '#s-shipc'], ['fees', '#s-fees'], ['shipCost', '#s-shipcost'], ['other', '#s-other']]) {
          if (v[k] == null || v[k] < 0) return fieldError(sel, 'Enter a valid amount.');
        }
        const prev = { status: it.status, sale: it.sale, updatedAt: it.updatedAt };
        v.feesAuto = !feesManual && !!platformByName(v.platform);
        v.prevStatus = editing ? it.sale.prevStatus : it.status;
        it.status = 'sold';
        it.sale = normalizeSale(v);
        it.updatedAt = Date.now();
        if (!(await save('items', it))) { Object.assign(it, prev); return; }
        finishSheet();
        const p = saleProfit(it);
        toast(editing ? 'Sale updated' : p >= 0 ? `Sold! ${money(p)} profit` : `Sold — ${money(-p)} loss`);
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
      guardSubmit($('#exp-form', body), async () => {
        const amount = parseMoney($('#e-amt', body).value);
        if (amount == null || amount <= 0) return fieldError('#e-amt', 'Enter an amount.');
        const rec = normalizeExpense(Object.assign({}, existing || {}, {
          date: $('#e-date', body).value || todayISO(),
          category: $('#e-cat', body).value.trim() || 'Other',
          description: $('#e-desc', body).value.trim(),
          amount,
        }));
        const prev = existing && Object.assign({}, existing);
        if (existing) Object.assign(existing, rec); else state.expenses.push(rec);
        if (!(await save('expenses', existing || rec))) {
          if (existing) Object.assign(existing, prev); else state.expenses = state.expenses.filter((x) => x !== rec);
          return;
        }
        finishSheet(existing ? null : '#expenses');
        toast(existing ? 'Saved' : 'Expense added');
      });
      const del = $('#e-del', body);
      if (del) del.addEventListener('click', async () => {
        const before = state.expenses;
        state.expenses = state.expenses.filter((e) => e.id !== existing.id);
        if (!(await remove('expenses', existing.id))) { state.expenses = before; return; }
        finishSheet();
        toast('Expense deleted', async () => {
          state.expenses.push(existing);
          if (await save('expenses', existing)) rerenderKeepScroll();
          else state.expenses = state.expenses.filter((x) => x !== existing);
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
    const missingPhotos = state.items.filter(wantsPhoto).length;
    const html = `
      ${!standalone ? `<div class="install-card">
        <b>Install on your phone</b>
        <p>${isiOS
          ? 'In Safari, tap the Share button, then “Add to Home Screen”.'
          : 'In your browser menu, choose “Install app” or “Add to Home screen”.'} It opens full-screen and works offline.</p>
        <button class="btn primary" id="install-btn" style="margin-top:10px" ${deferredInstall ? '' : 'hidden'}>Install app</button>
      </div>` : ''}
      <div class="form">
        <div class="form-section">Appearance</div>
        <div class="field full">
          ${segHTMLRaw('theme', [['system', 'Match phone'], ['light', 'Light'], ['dark', 'Dark']], theme.pref())}
        </div>
        <div class="form-section">Stock photos</div>
        <div class="field full">
          <span class="hint">New items get a photo found from their name (Openverse and Wikipedia, free-licensed images). Fill in the rest here.</span>
          <button type="button" class="btn" id="ph-bulk" style="margin-top:6px" ${missingPhotos && !bulkPhotos.running ? '' : 'disabled'}>
            ${bulkPhotos.running ? bulkLabel(false) : missingPhotos ? `Find photos for ${missingPhotos} item${missingPhotos === 1 ? '' : 's'} without one` : 'Every item has a photo'}
          </button>
        </div>
        <div class="form-section">General</div>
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
      const themeSeg = $('[data-seg="theme"]', body);
      themeSeg.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-v]');
        if (!b) return;
        $$('button', themeSeg).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        theme.set(b.dataset.v);
      });
      const bulkBtn = $('#ph-bulk', body);
      bulkBtn.addEventListener('click', () => {
        bulkBtn.disabled = true;
        findMissingPhotos();
      });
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
          const rawPct = String($('.p-pct', row).value).replace(',', '.').replace('%', '').trim();
          const pctV = rawPct === '' ? 0 : Number(rawPct);
          const fixed = parseMoney($('.p-fixed', row).value);
          if (!Number.isFinite(pctV) || pctV < 0 || pctV > 100 || fixed == null || fixed < 0) {
            toast(`Check the fee for ${name}.`);
            $('.p-pct', row).focus();
            return;
          }
          platforms.push({ id: row.dataset.pid, name, pct: Math.round(pctV * 100) / 100, fixed });
        }
        if (!platforms.length) { toast('Keep at least one platform.'); return; }
        const names = platforms.map((p) => p.name.toLowerCase());
        if (new Set(names).size !== names.length) { toast('Two platforms have the same name.'); return; }
        const cur = $('#set-cur', body).value;
        const prevSettings = state.settings;
        state.settings = normalizeSettings({
          currency: cur,
          staleDays: int($('#set-stale', body).value) || 60,
          platforms,
        });
        // A renamed platform keeps its items and sales: rewrite the name they refer to.
        const oldNames = new Map(prevSettings.platforms.map((p) => [p.id, p.name]));
        const renames = new Map();
        state.settings.platforms.forEach((p) => {
          const old = oldNames.get(p.id);
          if (old && old !== p.name) renames.set(old, p.name);
        });
        const changed = [];
        const undoRenames = [];
        if (renames.size) {
          state.items.forEach((it) => {
            const before = { platform: it.platform, sale: it.sale && Object.assign({}, it.sale) };
            let hit = false;
            if (renames.has(it.platform)) { it.platform = renames.get(it.platform); hit = true; }
            if (it.sale && renames.has(it.sale.platform)) { it.sale.platform = renames.get(it.sale.platform); hit = true; }
            if (hit) { changed.push(it); undoRenames.push([it, before]); }
          });
        }
        let ok = true;
        try {
          await store.putAcross({ meta: [{ key: 'settings', value: state.settings }], items: changed });
        } catch (err) {
          console.error(err);
          saveFailed();
          ok = false;
        }
        if (!ok) {
          state.settings = prevSettings;
          undoRenames.forEach(([it, b]) => { it.platform = b.platform; it.sale = b.sale; });
          return;
        }
        Object.keys(fmtCache).forEach((k) => delete fmtCache[k]);
        finishSheet();
        toast(changed.length ? `Settings saved · ${changed.length} item${changed.length === 1 ? '' : 's'} updated` : 'Settings saved');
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
          if (!(await replaceAllData(dedupe(data.items.map(normalizeItem)), dedupe(data.expenses.map(normalizeExpense)),
            normalizeSettings(data.settings)))) return;
          finishSheet();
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
        if (await loadDemo()) finishSheet();
      });
      $('#d-wipe', body).addEventListener('click', async () => {
        if (!confirm('Erase ALL items, sales and expenses on this device? This cannot be undone.')) return;
        if (!(await replaceAllData([], [], state.settings))) return;
        finishSheet();
        toast('All data erased');
      });
    });
  }

  /** Records with the same id would overwrite each other in storage: give later copies a new id. */
  function dedupe(recs) {
    const seen = new Set();
    return recs.map((r) => {
      if (seen.has(r.id)) r = Object.assign({}, r, { id: uid() });
      seen.add(r.id);
      return r;
    });
  }

  async function replaceAllData(items, expenses, settings) {
    const prev = { items: state.items, expenses: state.expenses, settings: state.settings };
    state.items = items;
    state.expenses = expenses;
    state.settings = settings;
    Object.keys(fmtCache).forEach((k) => delete fmtCache[k]);
    try {
      await store.replaceAll('items', items);
      await store.replaceAll('expenses', expenses);
      if (store.fallback) store._saveFallback('meta');
      else await store.put('meta', { key: 'settings', value: state.settings });
    } catch (e) {
      console.error(e);
      // Put the previous data back (in memory and, as far as possible, in storage).
      Object.assign(state, prev);
      Object.keys(fmtCache).forEach((k) => delete fmtCache[k]);
      try {
        await store.replaceAll('items', prev.items);
        await store.replaceAll('expenses', prev.expenses);
      } catch (e2) { console.error(e2); }
      saveFailed();
      rerenderKeepScroll();
      return false;
    }
    rerenderKeepScroll();
    return true;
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
      const wasListed = i.status === 'listed' || (s && s.prevStatus === 'listed');
      return [i.name, i.sku, i.category, i.status, i.source, i.purchaseDate, dec(i.cost), wasListed ? dec(i.listPrice) : '', wasListed ? i.platform : '',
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
        listedDate: '', notes: '', createdAt: Date.now() - (N - n) * 1000,
      });
      if (it.status === 'listed') it.listedDate = addDays(purchaseDate, Math.floor(rnd() * 7));
      const sellAfter = 2 + Math.floor(rnd() * rnd() * 90);
      const saleDate = addDays(purchaseDate, sellAfter);
      if (it.status === 'listed' && saleDate <= today && rnd() < 0.85) {
        const price = Math.max(100, Math.round(listPrice * (0.8 + rnd() * 0.2)));
        const shipCharged = rnd() < 0.5 ? Math.round((5 + rnd() * 8) * 100) : 0;
        const platform = it.platform;
        it.status = 'sold';
        it.sale = normalizeSale({
          date: saleDate, platform, price, shipCharged,
          fees: estimateFees(platform, price, shipCharged), feesAuto: true, prevStatus: 'listed',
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
    if (!(await replaceAllData(items, expenses.filter((e) => e.date <= today2), state.settings))) return false;
    toast('Demo data loaded — erase it in Settings');
    return true;
  }

  // ---------------------------------------------------------------------------
  // Toast
  // ---------------------------------------------------------------------------
  let toastTimer = null;
  let toastHasUndo = false;
  function toast(msg, undo, ms) {
    const el = $('#toast');
    el.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button type="button">Undo</button>' : ''}`;
    el.hidden = false;
    toastHasUndo = !!undo;
    if (undo) {
      $('button', el).addEventListener('click', () => { el.hidden = true; clearTimeout(toastTimer); undo(); }, { once: true });
    }
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, ms || (undo ? 6000 : 2600));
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
    else if (a === 'show-stale') { ui.inv.filter = 'stale'; ui.inv.limit = PAGE; }
    else if (a === 'more-inv') { ui.inv.limit += PAGE; renderInvList(); }
    else if (a === 'tip-close') { ls.set('rt:photoTipDone', '1'); renderInvList(); }
    else if (a === 'bulk-photos') {
      ls.set('rt:photoTipDone', '1');
      act.disabled = true;
      act.textContent = 'Finding…';
      findMissingPhotos();
    }
    else if (a === 'more-sold') { ui.sold.limit += PAGE; renderSoldList(); }
    else if (a === 'more-exp') { ui.exp.limit += PAGE; renderExpList(); }
  });
  $('#fab').addEventListener('click', () => (ui.route === 'expenses' ? openExpenseForm() : openItemForm()));
  $('#btn-settings').addEventListener('click', openSettings);
  $('#btn-theme').addEventListener('click', () => theme.set(theme.isDark() ? 'light' : 'dark'));
  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onScheme = () => theme.apply();
    if (mq.addEventListener) mq.addEventListener('change', onScheme); else if (mq.addListener) mq.addListener(onScheme);
  }
  theme.apply();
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
      toast('Could not load saved data.', null, 6000);
    }
    if (store.fallback && !ls.set('rt:probe', '1')) {
      store.memoryOnly = true;
      toast('Storage is blocked in this browser — changes last only until you close this tab.', null, 10000);
    }
    // A reload/tab restore while a sheet was open leaves its history entry behind: step off it.
    if (history.state && history.state.sheet) history.back();
    route();
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  })();
})();
