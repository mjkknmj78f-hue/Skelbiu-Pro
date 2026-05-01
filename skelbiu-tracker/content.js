// Skelbiu Pro — content.js
// Runs on skelbiu.lt and aruodas.lt: translate Lithuanian → English + track property listings.

'use strict';

// ---------------------------------------------------------------------------
// 1. Site config — per-site selectors and patterns
// ---------------------------------------------------------------------------

const SITE_CONFIG = {
  skelbiu: {
    test: () => location.hostname.includes('skelbiu.lt'),
    isListing: () =>
      /\/skelbimai\/[^/]+\/[^/]+\/\d+/.test(location.pathname) ||
      /\/skelbimai\/\d+/.test(location.pathname),
    idFromUrl: url => {
      const m = url.match(/\/(\d{6,})/);
      return m ? 'lst_' + m[1] : null;
    },
    selectors: {
      title:    'h1.title, h1[class*="title"], h1[class*="Title"], .adv-main-header h1, h1',
      price:    '.price, [class*="price"], [class*="Price"], .main-price, span[itemprop="price"]',
      location: '[class*="location"], [class*="Location"], .city, address, span[itemprop="addressLocality"]',
      images:   { fallback: '.gallery img, .photos img, .adv-gallery img' },
    },
    patterns: {
      daysOnMarket: /(?:Paskelbta|Atnaujinta)[^\d]*(\d+)\s*d\b/i,
      priceDrop:    /(\d+[,.]?\d*)\s*%\s*sumažėjo/i,
      views:        /(\d[\d\s]*)\s*(?:peržiūrų|peržiūrėta)/i,
      area:         /(\d+(?:[.,]\d+)?)\s*m[²2]/,
      favourites:   /[Įį]simintas\s+(\d+)/i,
    },
    urgentKeywords: [
      'skubiai', 'skubu', 'parduodu skubiai', 'reikalingi pinigai',
      'išsikrausto', 'išvyksta', 'derybos', 'tarsimės', 'kaina derinama',
      'kaina sutartinė', 'galimos derybos', 'parduodu pigiau',
    ],
  },

  aruodas: {
    test: () => location.hostname.includes('aruodas.lt'),
    isListing: () =>
      /\/(butai|namai|sodai|garazai|patalpos|sklypai|butu-nuoma|namu-nuoma)\//.test(location.pathname) &&
      /\/\d+\//.test(location.pathname),
    idFromUrl: url => {
      const m = url.match(/\/(\d{5,})\//);
      return m ? 'lst_' + m[1] : null;
    },
    selectors: {
      title:    'h1.obj-header-text, h1[class*="obj-header"], .advert-info-header h1, h1',
      price:    '.price-title, [class*="price-title"], span[itemprop="price"], .obj-price',
      location: '.breadcrumb-item:nth-last-child(2), [class*="breadcrumb"] li:last-child, [class*="address"]',
      images:   { fallback: '.photo-container img, .main-photo img, .obj-photos img, [class*="photo"] img' },
    },
    patterns: {
      daysOnMarket: /(?:Paskelbta|Atnaujinta|paskelbtas)[^\d]*(\d+)\s*d\b/i,
      priceDrop:    /Kaina\s+suma[žz]inta[^\d]*(\d+[,.]?\d*)\s*%/i,
      views:        /(\d[\d\s]+)\s*(?:k\.|kartų|peržiūrų|peržiūrėta)/i,
      area:         /(\d+(?:[.,]\d+)?)\s*m[²2]/,
      favourites:   /[Įį]simintas\s+(\d+)|mėgstamiausias\s+(\d+)/i,
    },
    urgentKeywords: [
      'skubiai', 'skubu', 'parduodu skubiai', 'reikalingi pinigai',
      'išsikrausto', 'išvyksta', 'derybos', 'tarsimės', 'kaina derinama',
      'kaina sutartinė', 'galimos derybos', 'neatidėliotinai', 'parduodu pigiau',
    ],
  },
};

// Detect current site — falls back to skelbiu if unknown
const _site = Object.values(SITE_CONFIG).find(s => s.test()) || SITE_CONFIG.skelbiu;

// ---------------------------------------------------------------------------
// 2. Synchronous page cache — runs before translation touches the DOM
// ---------------------------------------------------------------------------

const _pageCache = (() => {
  const bodyText = document.body ? document.body.innerText : '';
  const lowerBody = bodyText.toLowerCase();

  const idMatch = _site.idFromUrl(location.href);

  let daysOnMarket = null;
  const daysMatch = bodyText.match(_site.patterns.daysOnMarket);
  if (daysMatch) daysOnMarket = parseInt(daysMatch[1], 10);

  const urgentKeywords = _site.urgentKeywords.filter(p => lowerBody.includes(p));

  // View count — parse "7K" → 7000, "1 234" → 1234
  let viewCount = null;
  const viewMatch = bodyText.match(_site.patterns.views);
  if (viewMatch) {
    const raw = viewMatch[1].replace(/\s/g, '');
    viewCount = raw.endsWith('k') || raw.endsWith('K')
      ? parseFloat(raw) * 1000
      : parseInt(raw, 10);
  }

  // Favourites/saved count
  let favouriteCount = null;
  const favMatch = bodyText.match(_site.patterns.favourites);
  if (favMatch) favouriteCount = parseInt(favMatch[1] || favMatch[2], 10);

  return { listingId: idMatch, daysOnMarket, urgentKeywords, viewCount, favouriteCount };
})();

// ---------------------------------------------------------------------------
// 3. Helpers
// ---------------------------------------------------------------------------

function isListingPage() {
  return _site.isListing();
}

function hashUrl(url) {
  let h = 5381;
  for (let i = 0; i < url.length; i++) h = ((h << 5) + h) ^ url.charCodeAt(i);
  return 'lst_' + (h >>> 0).toString(16);
}

function getListingId() {
  return _pageCache.listingId || hashUrl(location.href);
}

// ---------------------------------------------------------------------------
// 4. Listing scraper
// ---------------------------------------------------------------------------

function scrapeListing() {
  const sel = _site.selectors;

  const title =
    document.querySelector(sel.title)?.textContent?.trim() || 'Unknown';

  // Price — try site selectors, fall back to body scan
  let price = 0;
  const priceEl = document.querySelector(sel.price);
  if (priceEl) {
    const raw = priceEl.textContent.replace(/\s/g, '').replace(',', '.');
    const m = raw.match(/[\d.]+/);
    if (m) price = parseFloat(m[0]);
  }
  if (!price) {
    const nums = [...document.body.innerText.matchAll(/(\d[\d\s]*\d|\d+)\s*€/g)]
      .map(m => parseInt(m[1].replace(/\s/g, ''), 10))
      .filter(n => n >= 1000 && n <= 9_000_000);
    if (nums.length) price = Math.max(...nums);
  }

  // Area
  const areaMatch = document.body.innerText.match(_site.patterns.area);
  const areaSqm = areaMatch ? parseFloat(areaMatch[1].replace(',', '.')) : null;
  const area = areaSqm ? areaSqm + ' m²' : '';

  // Price per m²
  const pricePerSqm = (price && areaSqm) ? Math.round(price / areaSqm) : null;

  // Location
  const location_ =
    document.querySelector(sel.location)?.textContent?.trim() || '';

  // Images — og:image first, then CSS fallback
  const images = [];
  document.querySelectorAll('meta[property="og:image"]').forEach(m => {
    if (images.length < 3) images.push(m.content);
  });
  if (!images.length && sel.images.fallback) {
    document.querySelectorAll(sel.images.fallback).forEach(img => {
      if (images.length < 3 && img.src && !img.src.startsWith('data:')) images.push(img.src);
    });
  }

  // Price drop indicator (scraped before translation rewrites the text)
  const priceHistory = [];
  const dropMatch = document.body.innerText.match(_site.patterns.priceDrop);
  if (dropMatch && price) {
    const pct = parseFloat(dropMatch[1].replace(',', '.')) / 100;
    const originalPrice = Math.round(price / (1 - pct));
    priceHistory.push({ price: originalPrice, date: Date.now(), pct: parseFloat(dropMatch[1].replace(',', '.')) });
  }

  return {
    id: getListingId(),
    url: location.href,
    site: location.hostname.includes('aruodas') ? 'aruodas' : 'skelbiu',
    title,
    price,
    currentPrice: price,
    pricePerSqm,
    images,
    location: location_,
    area,
    areaSqm,
    daysOnMarketAtSave: _pageCache.daysOnMarket,
    urgentKeywords: _pageCache.urgentKeywords,
    viewCount: _pageCache.viewCount,
    favouriteCount: _pageCache.favouriteCount,
    savedAt: Date.now(),
    priceHistory,
    lastChecked: Date.now(),
    reposted: false,
  };
}

// ---------------------------------------------------------------------------
// 5. Negotiation score
// ---------------------------------------------------------------------------
//
// Max possible score: 12
//   Days on market:  up to 3 pts  (>60d=3, >30d=2, >14d=1)
//   Urgent keywords: 2 pts
//   Price dropped:   2 pts  (+1 extra if drop ≥ 5%)
//   Multiple drops:  1 pt   (priceHistory.length ≥ 2)
//   High views/stale:1 pt   (≥500 views AND >30 days)
//   Re-posted:       1 pt
//   Favourited+stale:1 pt   (≥20 favourites AND >30 days — interest but no sale)
//
// Thresholds: ≥6 🟢 Strong, ≥3 🟡 Some leverage, <3 🔴 Limited

function negotiationScore(listing) {
  let score = 0;
  const signals = [];

  // Days on market (use daysOnMarketAtSave; dashboard.js adds elapsed days)
  const days = listing.daysOnMarketAtSave;
  if (days != null) {
    if (days > 60)      { score += 3; signals.push(`${days}d on market`); }
    else if (days > 30) { score += 2; signals.push(`${days}d on market`); }
    else if (days > 14) { score += 1; signals.push(`${days}d on market`); }
  }

  // Urgent seller language
  if (listing.urgentKeywords?.length > 0) {
    score += 2;
    signals.push(`Urgent language (${listing.urgentKeywords.length} phrase${listing.urgentKeywords.length > 1 ? 's' : ''})`);
  }

  // Price reduction
  if (listing.priceHistory?.length > 0) {
    score += 2;
    const latestPct = listing.priceHistory[listing.priceHistory.length - 1].pct;
    const label = latestPct ? `↓ ${latestPct}% price drop` : 'Price reduced';
    signals.push(label);

    // Extra point for significant drop
    if (latestPct >= 5) {
      score += 1;
      signals.push('Significant reduction ≥5%');
    }

    // Multiple drops
    if (listing.priceHistory.length >= 2) {
      score += 1;
      signals.push(`${listing.priceHistory.length} separate drops`);
    }
  }

  // High view count but still for sale — seller not converting interest
  if (listing.viewCount >= 500 && days > 30) {
    score += 1;
    signals.push(`${(listing.viewCount / 1000).toFixed(1)}K views, still unsold`);
  }

  // Re-posted listing
  if (listing.reposted) {
    score += 1;
    signals.push('Listing re-posted');
  }

  // High favourites but unsold — overpriced relative to demand
  if (listing.favouriteCount >= 20 && days > 30) {
    score += 1;
    signals.push(`${listing.favouriteCount} people saved it, still unsold`);
  }

  let emoji, label;
  if (score >= 6)      { emoji = '🟢'; label = 'Strong position'; }
  else if (score >= 3) { emoji = '🟡'; label = 'Some leverage'; }
  else                 { emoji = '🔴'; label = 'Limited leverage'; }

  return { emoji, label, score, signals };
}

// ---------------------------------------------------------------------------
// 6. Shadow DOM overlay
// ---------------------------------------------------------------------------

const SHADOW_STYLES = `
  * { box-sizing: border-box; margin: 0; padding: 0; }

  #panel {
    font-family: system-ui, -apple-system, sans-serif;
    font-size: 13px;
    line-height: 1.4;
    background: #fff;
    border: 1px solid #ddd;
    border-radius: 10px;
    box-shadow: 0 4px 20px rgba(0,0,0,0.15);
    width: 270px;
    overflow: hidden;
    transition: all 0.2s ease;
  }

  #panel.collapsed { width: 44px; height: 44px; border-radius: 22px; overflow: hidden; }

  #toggle-btn {
    display: flex; align-items: center; justify-content: center;
    width: 44px; height: 44px;
    background: #2563eb; border: none; border-radius: 22px;
    cursor: pointer; color: #fff; font-size: 18px; flex-shrink: 0;
  }

  #panel-header {
    display: flex; align-items: center; gap: 8px;
    padding: 10px 10px 10px 4px;
    background: #2563eb; color: #fff;
  }

  #panel-title { flex: 1; font-weight: 700; font-size: 13px; letter-spacing: 0.3px; }
  #panel-body { padding: 12px; }

  .score-row {
    display: flex; align-items: flex-start; gap: 8px;
    margin-bottom: 10px; padding: 8px;
    background: #f8fafc; border-radius: 6px;
  }
  .score-emoji { font-size: 20px; line-height: 1; padding-top: 1px; }
  .score-label { font-weight: 600; font-size: 12px; color: #374151; }
  .score-signals { font-size: 11px; color: #6b7280; margin-top: 3px; }
  .score-signal-item { margin-top: 1px; }

  .stats-row {
    display: flex; gap: 6px; margin-bottom: 10px;
  }
  .stat-pill {
    flex: 1; background: #f1f5f9; border-radius: 6px;
    padding: 5px 6px; text-align: center;
  }
  .stat-pill .num { font-size: 13px; font-weight: 700; color: #1e40af; }
  .stat-pill .lbl { font-size: 10px; color: #64748b; margin-top: 1px; }

  .action-btn {
    display: block; width: 100%; padding: 9px 12px;
    border: none; border-radius: 6px; cursor: pointer;
    font-size: 13px; font-weight: 600; text-align: center; margin-bottom: 8px;
  }
  .btn-save   { background: #2563eb; color: #fff; }
  .btn-save:hover   { background: #1d4ed8; }
  .btn-unsave { background: #fee2e2; color: #dc2626; }
  .btn-unsave:hover { background: #fecaca; }

  .meta-row {
    font-size: 11px; color: #6b7280; margin-top: 6px;
    display: flex; gap: 8px; flex-wrap: wrap;
  }
  .price-drop { font-size: 11px; color: #16a34a; font-weight: 600; margin-top: 4px; }

  a.dash-link {
    display: block; text-align: center; font-size: 11px;
    color: #2563eb; margin-top: 10px; text-decoration: none; cursor: pointer;
  }
  a.dash-link:hover { text-decoration: underline; }
`;

let _shadowHost = null;
let _shadowRoot = null;
let _collapsed = false;

function mountOverlay() {
  if (_shadowHost) return;

  _shadowHost = document.createElement('div');
  _shadowHost.id = 'skelbiu-pro-host';
  Object.assign(_shadowHost.style, {
    position: 'fixed', bottom: '20px', right: '20px',
    zIndex: '2147483647', lineHeight: '1',
  });

  _shadowRoot = _shadowHost.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = SHADOW_STYLES;
  _shadowRoot.appendChild(style);

  document.body.appendChild(_shadowHost);
  renderOverlay();
}

async function renderOverlay() {
  if (!_shadowRoot) return;

  const old = _shadowRoot.getElementById('panel');
  if (old) old.remove();

  const id = getListingId();
  const data = await chrome.storage.local.get('skelbiu_listings');
  const listings = data.skelbiu_listings || {};
  const saved = listings[id] || null;

  const panel = document.createElement('div');
  panel.id = 'panel';
  if (_collapsed) panel.classList.add('collapsed');

  // Header
  const header = document.createElement('div');
  header.id = 'panel-header';

  const toggleBtn = document.createElement('button');
  toggleBtn.id = 'toggle-btn';
  toggleBtn.textContent = '🏠';
  toggleBtn.title = 'Skelbiu Pro';
  toggleBtn.addEventListener('click', () => {
    _collapsed = !_collapsed;
    panel.classList.toggle('collapsed', _collapsed);
  });

  const titleEl = document.createElement('div');
  titleEl.id = 'panel-title';
  titleEl.textContent = 'Skelbiu Pro';

  header.appendChild(toggleBtn);
  header.appendChild(titleEl);
  panel.appendChild(header);

  if (!_collapsed) {
    const body = document.createElement('div');
    body.id = 'panel-body';

    const listingForScore = saved || scrapeListing();
    const { emoji, label, signals } = negotiationScore(listingForScore);

    // Score row with individual signal lines
    const scoreRow = document.createElement('div');
    scoreRow.className = 'score-row';
    const signalHtml = signals.length
      ? signals.map(s => `<div class="score-signal-item">· ${s}</div>`).join('')
      : '<div class="score-signal-item">No strong signals yet</div>';
    scoreRow.innerHTML = `
      <span class="score-emoji">${emoji}</span>
      <div>
        <div class="score-label">${label}</div>
        <div class="score-signals">${signalHtml}</div>
      </div>`;
    body.appendChild(scoreRow);

    // Live stats pills (views, favourites, price/m²)
    const current = saved || listingForScore;
    const pills = [];
    if (current.viewCount)      pills.push({ num: current.viewCount >= 1000 ? (current.viewCount/1000).toFixed(1)+'K' : current.viewCount, lbl: 'Views' });
    if (current.favouriteCount) pills.push({ num: current.favouriteCount, lbl: 'Saved by' });
    if (current.pricePerSqm)    pills.push({ num: '€'+current.pricePerSqm.toLocaleString(), lbl: '/ m²' });

    if (pills.length) {
      const statsRow = document.createElement('div');
      statsRow.className = 'stats-row';
      pills.forEach(({ num, lbl }) => {
        const pill = document.createElement('div');
        pill.className = 'stat-pill';
        pill.innerHTML = `<div class="num">${num}</div><div class="lbl">${lbl}</div>`;
        statsRow.appendChild(pill);
      });
      body.appendChild(statsRow);
    }

    // Save / unsave
    const actionBtn = document.createElement('button');
    actionBtn.className = 'action-btn ' + (saved ? 'btn-unsave' : 'btn-save');
    actionBtn.textContent = saved ? '✕ Remove listing' : '+ Save listing';
    actionBtn.addEventListener('click', async () => {
      const d = await chrome.storage.local.get('skelbiu_listings');
      const lst = d.skelbiu_listings || {};
      if (saved) {
        delete lst[id];
      } else {
        lst[id] = scrapeListing();
      }
      await chrome.storage.local.set({ skelbiu_listings: lst });
      renderOverlay();
    });
    body.appendChild(actionBtn);

    // Saved meta + price drop
    if (saved) {
      const meta = document.createElement('div');
      meta.className = 'meta-row';
      const savedDate = new Date(saved.savedAt).toLocaleDateString('en-GB');
      meta.textContent = `Saved ${savedDate}`;
      if (saved.area) meta.textContent += ` · ${saved.area}`;
      body.appendChild(meta);

      if (saved.priceHistory?.length > 0) {
        const first = saved.priceHistory[0];
        const drop = first.price - saved.currentPrice;
        if (drop > 0) {
          const dropEl = document.createElement('div');
          dropEl.className = 'price-drop';
          const pctStr = first.pct ? ` (${first.pct}%)` : '';
          dropEl.textContent = `↓ €${drop.toLocaleString()}${pctStr} price drop`;
          body.appendChild(dropEl);
        }
      }
    }

    // Dashboard link
    const dashLink = document.createElement('a');
    dashLink.className = 'dash-link';
    dashLink.textContent = 'Open dashboard →';
    dashLink.href = '#';
    dashLink.addEventListener('click', e => {
      e.preventDefault();
      chrome.runtime.sendMessage({ action: 'openDashboard' });
    });
    body.appendChild(dashLink);

    panel.appendChild(body);
  }

  _shadowRoot.appendChild(panel);
}

// ---------------------------------------------------------------------------
// 7. Translation engine
// ---------------------------------------------------------------------------

const TRANSLATE_URL = 'https://translate.googleapis.com/translate_a/t?client=gtx&sl=lt&tl=en&dt=t';
const SEPARATOR = '\n||||\n';
const BATCH_SIZE = 50;
const BATCH_DELAY = 200;

const _translated = new WeakSet();
let _observer = null;

function collectItems(root) {
  const items = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const text = node.textContent.trim();
      if (!text || text.length < 2) return NodeFilter.FILTER_REJECT;
      if (_translated.has(node)) return NodeFilter.FILTER_REJECT;
      const tag = node.parentElement?.tagName?.toUpperCase();
      if (!tag || ['SCRIPT', 'STYLE', 'NOSCRIPT', 'IFRAME'].includes(tag)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }
  });

  let node;
  while ((node = walker.nextNode())) items.push({ type: 'text', node });

  root.querySelectorAll('[placeholder],[title],[alt]').forEach(el => {
    ['placeholder', 'title', 'alt'].forEach(attr => {
      const val = el.getAttribute(attr);
      if (val?.trim().length > 1 && !_translated.has(el)) {
        items.push({ type: 'attr', node: el, attr });
      }
    });
  });

  return items;
}

async function translateBatch(texts) {
  const resp = await fetch(TRANSLATE_URL + '&q=' + encodeURIComponent(texts.join(SEPARATOR)));
  if (!resp.ok) return null;
  const json = await resp.json();
  if (!Array.isArray(json)) return null;
  return json.map(pair => (Array.isArray(pair) ? pair[0] : pair));
}

async function processItems(items) {
  for (let i = 0; i < items.length; i += BATCH_SIZE) {
    const batch = items.slice(i, i + BATCH_SIZE);
    const texts = batch.map(item =>
      item.type === 'text' ? item.node.textContent : item.node.getAttribute(item.attr)
    );

    const translated = await translateBatch(texts).catch(() => null);
    if (!translated) continue;

    translated.forEach((t, idx) => {
      if (!t) return;
      const item = batch[idx];
      if (item.type === 'text') {
        const orig = item.node.textContent;
        item.node.textContent = orig.match(/^\s*/)[0] + t + orig.match(/\s*$/)[0];
        _translated.add(item.node);
      } else {
        item.node.setAttribute(item.attr, t);
        _translated.add(item.node);
      }
    });

    if (i + BATCH_SIZE < items.length) await new Promise(r => setTimeout(r, BATCH_DELAY));
  }
}

function startTranslating() {
  processItems(collectItems(document.body));

  _observer = new MutationObserver(mutations => {
    const newItems = [];
    mutations.forEach(mut => {
      mut.addedNodes.forEach(node => {
        if (node.nodeType === Node.TEXT_NODE) {
          if (node.textContent.trim().length > 1 && !_translated.has(node))
            newItems.push({ type: 'text', node });
        } else if (node.nodeType === Node.ELEMENT_NODE) {
          newItems.push(...collectItems(node));
        }
      });
      if (mut.type === 'characterData' && !_translated.has(mut.target) && mut.target.textContent.trim().length > 1)
        newItems.push({ type: 'text', node: mut.target });
    });
    if (newItems.length) processItems(newItems);
  });

  _observer.observe(document.body, { childList: true, subtree: true, characterData: true });
}

function stopTranslating() {
  if (_observer) { _observer.disconnect(); _observer = null; }
}

// ---------------------------------------------------------------------------
// 8. Bootstrap
// ---------------------------------------------------------------------------

async function init() {
  const { skelbiu_translator_enabled } = await chrome.storage.local.get('skelbiu_translator_enabled');
  if (skelbiu_translator_enabled !== false) startTranslating();
  if (isListingPage()) mountOverlay();

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.skelbiu_listings && isListingPage()) renderOverlay();
    if (changes.skelbiu_translator_enabled) {
      changes.skelbiu_translator_enabled.newValue === false ? stopTranslating() : startTranslating();
    }
  });
}

chrome.runtime.onMessage.addListener(msg => {
  if (msg.action === 'toggleTranslation') {
    chrome.storage.local.get('skelbiu_translator_enabled', ({ skelbiu_translator_enabled }) =>
      chrome.storage.local.set({ skelbiu_translator_enabled: skelbiu_translator_enabled === false ? true : false })
    );
  }
});

init();
