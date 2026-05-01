// Skelbiu Pro — content.js
// Runs on skelbiu.lt: translates Lithuanian → English + tracks property listings.

'use strict';

// ---------------------------------------------------------------------------
// 1. Synchronous page cache — must run before any translation touches the DOM
// ---------------------------------------------------------------------------
const _pageCache = (() => {
  const url = location.href;

  // Stable listing ID from URL slug or query param
  const idMatch = url.match(/\/(\d{6,})/);
  const listingId = idMatch ? 'lst_' + idMatch[1] : null;

  // Days on market — scrape raw Lithuanian text before translation rewrites it
  let daysOnMarket = null;
  const bodyText = document.body ? document.body.innerText : '';

  // skelbiu.lt shows "Atnaujinta: X d." or "Paskelbta: X d." in the meta bar
  const daysMatch = bodyText.match(/(?:Paskelbta|Atnaujinta)[^\d]*(\d+)\s*d\b/i);
  if (daysMatch) daysOnMarket = parseInt(daysMatch[1], 10);

  // Urgent seller keywords (Lithuanian)
  const urgentPhrases = [
    'skubiai', 'skubu', 'parduodu skubiai', 'reikalingi pinigai',
    'išsikrausto', 'išvyksta', 'derybos', 'tarsimės', 'kaina derinama'
  ];
  const lowerBody = bodyText.toLowerCase();
  const urgentKeywords = urgentPhrases.filter(p => lowerBody.includes(p));

  return { listingId, daysOnMarket, urgentKeywords };
})();

// ---------------------------------------------------------------------------
// 2. Helpers
// ---------------------------------------------------------------------------

function isListingPage() {
  // skelbiu.lt listing URLs: /skelbimai/.../<numeric-id>.html or similar
  return /\/skelbimai\/[^/]+\/[^/]+\/\d+/.test(location.pathname) ||
         /\/skelbimai\/\d+/.test(location.pathname);
}

function hashUrl(url) {
  // Simple djb2 hash → hex string used as part of listing ID
  let h = 5381;
  for (let i = 0; i < url.length; i++) h = ((h << 5) + h) ^ url.charCodeAt(i);
  return 'lst_' + (h >>> 0).toString(16);
}

function getListingId() {
  return _pageCache.listingId || hashUrl(location.href);
}

// ---------------------------------------------------------------------------
// 3. Listing scraper
// ---------------------------------------------------------------------------

function scrapeListing() {
  const title =
    document.querySelector('h1.title, h1[class*="title"], h1[class*="Title"], .adv-main-header h1, h1')?.textContent?.trim() || 'Unknown';

  // Price — try known selectors first, fall back to largest number scan
  let price = 0;
  const priceEl = document.querySelector(
    '.price, [class*="price"], [class*="Price"], .main-price, span[itemprop="price"]'
  );
  if (priceEl) {
    const raw = priceEl.textContent.replace(/\s/g, '').replace(',', '.');
    const m = raw.match(/[\d.]+/);
    if (m) price = parseFloat(m[0]);
  }
  if (!price) {
    // Fallback: largest number in body text between 1000 and 9,000,000
    const nums = [...document.body.innerText.matchAll(/(\d[\d\s]*\d|\d+)\s*€/g)]
      .map(m => parseInt(m[1].replace(/\s/g, ''), 10))
      .filter(n => n >= 1000 && n <= 9000000);
    if (nums.length) price = Math.max(...nums);
  }

  // Location
  const location_ =
    document.querySelector('[class*="location"], [class*="Location"], .city, address')?.textContent?.trim() ||
    document.querySelector('span[itemprop="addressLocality"]')?.textContent?.trim() || '';

  // Area (m²)
  const areaMatch = document.body.innerText.match(/(\d+(?:[.,]\d+)?)\s*m[²2]/);
  const area = areaMatch ? areaMatch[1].replace(',', '.') + ' m²' : '';

  // Images — first 3 og:image or visible img tags
  const images = [];
  document.querySelectorAll('meta[property="og:image"]').forEach(m => {
    if (images.length < 3) images.push(m.content);
  });
  if (!images.length) {
    document.querySelectorAll('.gallery img, .photos img, .adv-gallery img').forEach(img => {
      if (images.length < 3 && img.src) images.push(img.src);
    });
  }

  // Detect skelbiu's built-in price-drop indicator, e.g. "↓ 3,1% sumažėjo"
  // Scrape it now — once translation runs the Lithuanian text will be gone.
  const priceHistory = [];
  const dropMatch = document.body.innerText.match(/(\d+[,.]?\d*)\s*%\s*sumažėjo/i);
  if (dropMatch && price) {
    const pct = parseFloat(dropMatch[1].replace(',', '.')) / 100;
    const originalPrice = Math.round(price / (1 - pct));
    priceHistory.push({ price: originalPrice, date: Date.now() });
  }

  return {
    id: getListingId(),
    url: location.href,
    title,
    price,
    currentPrice: price,
    images,
    location: location_,
    area,
    daysOnMarketAtSave: _pageCache.daysOnMarket,
    urgentKeywords: _pageCache.urgentKeywords,
    savedAt: Date.now(),
    priceHistory,
    lastChecked: Date.now(),
    reposted: false
  };
}

// ---------------------------------------------------------------------------
// 4. Negotiation score
// ---------------------------------------------------------------------------

function negotiationScore(listing) {
  let score = 0;
  const signals = [];

  const days = listing.daysOnMarketAtSave;
  if (days !== null && days !== undefined) {
    if (days > 60) { score += 3; signals.push(`${days} days on market`); }
    else if (days > 30) { score += 2; signals.push(`${days} days on market`); }
    else if (days > 14) { score += 1; signals.push(`${days} days on market`); }
  }

  if (listing.urgentKeywords && listing.urgentKeywords.length > 0) {
    score += 2;
    signals.push('Urgent keywords detected');
  }

  if (listing.priceHistory && listing.priceHistory.length > 0) {
    score += 2;
    signals.push('Price has been reduced');
  }

  if (listing.reposted) {
    score += 1;
    signals.push('Listing was re-posted');
  }

  let emoji, label;
  if (score >= 5) { emoji = '🟢'; label = 'Strong position'; }
  else if (score >= 2) { emoji = '🟡'; label = 'Some leverage'; }
  else { emoji = '🔴'; label = 'Limited leverage'; }

  return { emoji, label, score, signals };
}

// ---------------------------------------------------------------------------
// 5. Shadow DOM overlay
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
    width: 260px;
    overflow: hidden;
    transition: all 0.2s ease;
  }

  #panel.collapsed { width: 44px; height: 44px; border-radius: 22px; overflow: hidden; }

  #toggle-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    background: #2563eb;
    border: none;
    border-radius: 22px;
    cursor: pointer;
    color: #fff;
    font-size: 18px;
    flex-shrink: 0;
  }

  #panel.collapsed #toggle-btn { border-radius: 22px; }

  #panel-header {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 10px 10px 4px;
    background: #2563eb;
    color: #fff;
  }

  #panel-title {
    flex: 1;
    font-weight: 700;
    font-size: 13px;
    letter-spacing: 0.3px;
  }

  #panel-body { padding: 12px; }

  .score-row {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 10px;
    padding: 8px;
    background: #f8fafc;
    border-radius: 6px;
  }

  .score-emoji { font-size: 20px; }
  .score-label { font-weight: 600; font-size: 12px; color: #374151; }
  .score-signals { font-size: 11px; color: #6b7280; margin-top: 2px; }

  .action-btn {
    display: block;
    width: 100%;
    padding: 9px 12px;
    border: none;
    border-radius: 6px;
    cursor: pointer;
    font-size: 13px;
    font-weight: 600;
    text-align: center;
    margin-bottom: 8px;
  }

  .btn-save { background: #2563eb; color: #fff; }
  .btn-save:hover { background: #1d4ed8; }
  .btn-unsave { background: #fee2e2; color: #dc2626; }
  .btn-unsave:hover { background: #fecaca; }

  .meta-row {
    font-size: 11px;
    color: #6b7280;
    margin-top: 6px;
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }

  .price-drop {
    font-size: 11px;
    color: #16a34a;
    font-weight: 600;
    margin-top: 4px;
  }

  a.dash-link {
    display: block;
    text-align: center;
    font-size: 11px;
    color: #2563eb;
    margin-top: 10px;
    text-decoration: none;
    cursor: pointer;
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
    position: 'fixed',
    bottom: '20px',
    right: '20px',
    zIndex: '2147483647',
    lineHeight: '1',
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

  // Remove old panel if present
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

  const title = document.createElement('div');
  title.id = 'panel-title';
  title.textContent = 'Skelbiu Pro';

  header.appendChild(toggleBtn);
  header.appendChild(title);
  panel.appendChild(header);

  if (!_collapsed) {
    const body = document.createElement('div');
    body.id = 'panel-body';

    // Negotiation score
    const listingForScore = saved || scrapeListing();
    const { emoji, label, signals } = negotiationScore(listingForScore);

    const scoreRow = document.createElement('div');
    scoreRow.className = 'score-row';
    scoreRow.innerHTML = `
      <span class="score-emoji">${emoji}</span>
      <div>
        <div class="score-label">${label}</div>
        <div class="score-signals">${signals.length ? signals.join(' · ') : 'No strong signals'}</div>
      </div>
    `;
    body.appendChild(scoreRow);

    // Save / unsave button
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

    // Saved meta
    if (saved) {
      const meta = document.createElement('div');
      meta.className = 'meta-row';
      const savedDate = new Date(saved.savedAt).toLocaleDateString('en-GB');
      meta.textContent = `Saved ${savedDate}`;
      if (saved.area) meta.textContent += ` · ${saved.area}`;
      body.appendChild(meta);

      if (saved.priceHistory && saved.priceHistory.length > 0) {
        const lastDrop = saved.priceHistory[saved.priceHistory.length - 1];
        const drop = lastDrop.price - saved.currentPrice;
        if (drop > 0) {
          const dropEl = document.createElement('div');
          dropEl.className = 'price-drop';
          dropEl.textContent = `↓ €${drop.toLocaleString()} price drop`;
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
// 6. Translation engine
// ---------------------------------------------------------------------------

const TRANSLATE_URL = 'https://translate.googleapis.com/translate_a/t?client=gtx&sl=lt&tl=en&dt=t';
const SEPARATOR = '\n||||\n';
const BATCH_SIZE = 50;
const BATCH_DELAY = 200;

const _translated = new WeakSet();
let _observer = null;

function collectItems(root) {
  const items = [];
  const walker = document.createTreeWalker(
    root,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
    {
      acceptNode(node) {
        if (node.nodeType === Node.TEXT_NODE) {
          const text = node.textContent.trim();
          if (!text || text.length < 2) return NodeFilter.FILTER_REJECT;
          if (_translated.has(node)) return NodeFilter.FILTER_REJECT;
          // Skip script/style content
          const parent = node.parentElement;
          if (!parent) return NodeFilter.FILTER_REJECT;
          const tag = parent.tagName.toUpperCase();
          if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'IFRAME'].includes(tag)) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
        if (node.nodeType === Node.ELEMENT_NODE) {
          // Collect placeholder/title/alt attributes
          return NodeFilter.FILTER_SKIP;
        }
        return NodeFilter.FILTER_SKIP;
      }
    }
  );

  let node;
  while ((node = walker.nextNode())) {
    if (node.nodeType === Node.TEXT_NODE) {
      items.push({ type: 'text', node });
    }
  }

  // Also grab translatable attributes
  root.querySelectorAll('[placeholder],[title],[alt]').forEach(el => {
    ['placeholder', 'title', 'alt'].forEach(attr => {
      const val = el.getAttribute(attr);
      if (val && val.trim().length > 1 && !_translated.has(el)) {
        items.push({ type: 'attr', node: el, attr });
      }
    });
  });

  return items;
}

async function translateBatch(texts) {
  const q = texts.join(SEPARATOR);
  const resp = await fetch(TRANSLATE_URL + '&q=' + encodeURIComponent(q));
  if (!resp.ok) return null;
  const json = await resp.json();
  // Response is array of [translated, original] pairs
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
        // Preserve leading/trailing whitespace
        const orig = item.node.textContent;
        const leadingWS = orig.match(/^\s*/)[0];
        const trailingWS = orig.match(/\s*$/)[0];
        item.node.textContent = leadingWS + t + trailingWS;
        _translated.add(item.node);
      } else {
        item.node.setAttribute(item.attr, t);
        _translated.add(item.node);
      }
    });

    if (i + BATCH_SIZE < items.length) {
      await new Promise(r => setTimeout(r, BATCH_DELAY));
    }
  }
}

function startTranslating() {
  const initialItems = collectItems(document.body);
  processItems(initialItems);

  _observer = new MutationObserver(mutations => {
    const newItems = [];
    mutations.forEach(mut => {
      mut.addedNodes.forEach(node => {
        if (node.nodeType === Node.TEXT_NODE) {
          const text = node.textContent.trim();
          if (text.length > 1 && !_translated.has(node)) {
            newItems.push({ type: 'text', node });
          }
        } else if (node.nodeType === Node.ELEMENT_NODE) {
          newItems.push(...collectItems(node));
        }
      });
      if (mut.type === 'characterData') {
        const text = mut.target.textContent.trim();
        if (text.length > 1 && !_translated.has(mut.target)) {
          newItems.push({ type: 'text', node: mut.target });
        }
      }
    });
    if (newItems.length) processItems(newItems);
  });

  _observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true
  });
}

function stopTranslating() {
  if (_observer) {
    _observer.disconnect();
    _observer = null;
  }
}

// ---------------------------------------------------------------------------
// 7. Bootstrap
// ---------------------------------------------------------------------------

async function init() {
  const { skelbiu_translator_enabled } = await chrome.storage.local.get('skelbiu_translator_enabled');

  if (skelbiu_translator_enabled !== false) {
    startTranslating();
  }

  if (isListingPage()) {
    mountOverlay();
  }

  // Keep overlay in sync if user saves/unsaves from dashboard
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.skelbiu_listings && isListingPage()) {
      renderOverlay();
    }
    if (area === 'local' && changes.skelbiu_translator_enabled) {
      if (changes.skelbiu_translator_enabled.newValue === false) {
        stopTranslating();
      } else {
        startTranslating();
      }
    }
  });
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.action === 'toggleTranslation') {
    chrome.storage.local.get('skelbiu_translator_enabled', ({ skelbiu_translator_enabled }) => {
      const next = skelbiu_translator_enabled === false ? true : false;
      chrome.storage.local.set({ skelbiu_translator_enabled: next });
    });
  }
});

init();
