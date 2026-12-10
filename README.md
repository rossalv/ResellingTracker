# Reseller Tracker

A mobile-first web app for tracking a reselling business: what you bought, what's listed,
what sold, and what you actually made after platform fees, shipping and expenses.

No accounts, no server, no build step. Data is stored on your device (IndexedDB).

## Features

- **Inventory** – name, photo (taken with your phone camera), category, SKU/bin, cost,
  where and when you bought it, list price and platform. Add several identical units at once.
  Filter by unlisted / listed / stale, search, sort.
- **Mark as sold** – sale price, buyer-paid shipping, platform fees (auto-estimated from
  editable per-platform presets), label cost and other costs, with a live profit / margin / ROI breakdown.
- **Expenses** – supplies, mileage, subscriptions, etc., so net profit is real.
- **Dashboard** – net profit, revenue, average profit per sale, ROI, average days to sell,
  fees, inventory value, profit by month (last 12 months), profit by platform, and items that
  have been sitting too long.
- **Backups** – export / import a JSON backup; export items and expenses as CSV for taxes or spreadsheets.
- **Installable & offline** – add it to your home screen; it runs full-screen and works without a connection.
- Light and dark mode, phone bottom-sheet forms, desktop sidebar layout.

## Run it

Any static file server works:

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

To use it on your phone, host the folder on any HTTPS static host (GitHub Pages, Netlify,
Cloudflare Pages…), open the URL on your phone and choose **Add to Home Screen**
(Safari: Share → Add to Home Screen; Chrome: menu → Install app).

> Your data lives only in that browser on that device. Use **Settings → Export backup**
> regularly, and to move data to another device.

## Files

| File | Purpose |
|---|---|
| `index.html` | App shell |
| `styles.css` | Styles (mobile-first, dark mode) |
| `app.js` | All app logic |
| `sw.js` | Service worker for offline use |
| `manifest.webmanifest`, `icons/` | Install metadata and icons |
