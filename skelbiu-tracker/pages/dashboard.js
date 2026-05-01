'use strict';

// ---------------------------------------------------------------------------
// Negotiation score — keep in sync with content.js thresholds
// ---------------------------------------------------------------------------

function daysOnMarket(listing) {
  if (listing.daysOnMarketAtSave == null) return null;
  const elapsed = Math.floor((Date.now() - listing.savedAt) / 86400000);
  return listing.daysOnMarketAtSave + elapsed;
}

function negotiationScore(listing) {
  let score = 0;
  const signals = [];

  const days = daysOnMarket(listing);
  if (days !== null) {
    if (days > 60)      { score += 3; signals.push(`${days}d on market`); }
    else if (days > 30) { score += 2; signals.push(`${days}d on market`); }
    else if (days > 14) { score += 1; signals.push(`${days}d on market`); }
  }

  if (listing.urgentKeywords?.length > 0) {
    score += 2;
    signals.push(`Urgent language (${listing.urgentKeywords.length} phrase${listing.urgentKeywords.length > 1 ? 's' : ''})`);
  }

  if (listing.priceHistory?.length > 0) {
    score += 2;
    const latestPct = listing.priceHistory[listing.priceHistory.length - 1].pct;
    signals.push(latestPct ? `↓ ${latestPct}% price drop` : 'Price reduced');
    if (latestPct >= 5) { score += 1; signals.push('Significant reduction ≥5%'); }
    if (listing.priceHistory.length >= 2) { score += 1; signals.push(`${listing.priceHistory.length} separate drops`); }
  }

  if (listing.viewCount >= 500 && days > 30) {
    score += 1;
    signals.push(`${(listing.viewCount / 1000).toFixed(1)}K views, still unsold`);
  }

  if (listing.reposted) {
    score += 1;
    signals.push('Listing re-posted');
  }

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
// Render
// ---------------------------------------------------------------------------

function formatPrice(p) {
  if (!p) return '—';
  return '€' + p.toLocaleString('en-GB');
}

function buildCard(listing, onRemove) {
  const { emoji, label, signals } = negotiationScore(listing);

  const card = document.createElement('div');
  card.className = 'card';
  card.dataset.id = listing.id;

  // Image
  if (listing.images && listing.images.length > 0) {
    const img = document.createElement('img');
    img.className = 'card-img';
    img.src = listing.images[0];
    img.alt = listing.title;
    img.onerror = () => img.replaceWith(placeholder());
    card.appendChild(img);
  } else {
    card.appendChild(placeholder());
  }

  const body = document.createElement('div');
  body.className = 'card-body';

  // Title
  const titleDiv = document.createElement('div');
  titleDiv.className = 'card-title';
  const titleLink = document.createElement('a');
  titleLink.href = listing.url;
  titleLink.target = '_blank';
  titleLink.rel = 'noopener';
  titleLink.textContent = listing.title;
  titleDiv.appendChild(titleLink);
  body.appendChild(titleDiv);

  // Price
  const priceDiv = document.createElement('div');
  priceDiv.className = 'card-price';
  priceDiv.textContent = formatPrice(listing.currentPrice);
  body.appendChild(priceDiv);

  // Price drop
  if (listing.priceHistory && listing.priceHistory.length > 0) {
    const first = listing.priceHistory[0].price;
    const drop = first - listing.currentPrice;
    if (drop > 0) {
      const dropEl = document.createElement('div');
      dropEl.className = 'price-drop';
      dropEl.textContent = `↓ ${formatPrice(drop)} drop from ${formatPrice(first)}`;
      body.appendChild(dropEl);
    }
  }

  // Meta
  const meta = document.createElement('div');
  meta.className = 'card-meta';
  const parts = [];
  if (listing.location) parts.push(listing.location);
  if (listing.area) parts.push(listing.area);
  if (listing.pricePerSqm) parts.push(`€${listing.pricePerSqm.toLocaleString('en-GB')}/m²`);
  const days = daysOnMarket(listing);
  if (days !== null) parts.push(`~${days}d on market`);
  if (listing.viewCount) parts.push(`${listing.viewCount >= 1000 ? (listing.viewCount/1000).toFixed(1)+'K' : listing.viewCount} views`);
  if (listing.favouriteCount) parts.push(`${listing.favouriteCount} saved`);
  meta.textContent = parts.join(' · ');
  body.appendChild(meta);

  // Score badge + signal list
  const badge = document.createElement('div');
  badge.className = 'score-badge';
  badge.textContent = `${emoji} ${label}`;
  body.appendChild(badge);
  if (signals.length) {
    const sigList = document.createElement('div');
    sigList.className = 'card-signals';
    sigList.textContent = signals.join(' · ');
    body.appendChild(sigList);
  }

  // Re-post badge
  if (listing.reposted) {
    const r = document.createElement('div');
    r.className = 'repost-badge';
    r.textContent = '⚠ Re-posted';
    body.appendChild(r);
  }

  card.appendChild(body);

  // Footer buttons
  const footer = document.createElement('div');
  footer.className = 'card-footer';

  const visitBtn = document.createElement('a');
  visitBtn.className = 'btn btn-visit';
  visitBtn.href = listing.url;
  visitBtn.target = '_blank';
  visitBtn.rel = 'noopener';
  visitBtn.textContent = 'View listing';
  footer.appendChild(visitBtn);

  const removeBtn = document.createElement('button');
  removeBtn.className = 'btn btn-remove';
  removeBtn.textContent = 'Remove';
  removeBtn.addEventListener('click', () => onRemove(listing.id));
  footer.appendChild(removeBtn);

  card.appendChild(footer);
  return card;
}

function placeholder() {
  const div = document.createElement('div');
  div.className = 'card-img-placeholder';
  div.textContent = '🏠';
  return div;
}

function renderStats(listings) {
  const bar = document.getElementById('stats-bar');
  bar.innerHTML = '';

  const total = listings.length;
  const drops = listings.filter(l => l.priceHistory && l.priceHistory.length > 0).length;
  const reposts = listings.filter(l => l.reposted).length;
  const strong = listings.filter(l => negotiationScore(l).score >= 5).length;

  const stats = [
    { num: total, lbl: 'Saved' },
    { num: drops, lbl: 'Price drops' },
    { num: strong, lbl: 'Strong buys' },
    { num: reposts, lbl: 'Re-posted' },
  ];

  stats.forEach(({ num, lbl }) => {
    const div = document.createElement('div');
    div.className = 'stat';
    div.innerHTML = `<div class="stat-num">${num}</div><div class="stat-lbl">${lbl}</div>`;
    bar.appendChild(div);
  });
}

function sortListings(listings, sortBy) {
  return [...listings].sort((a, b) => {
    switch (sortBy) {
      case 'price':     return (a.currentPrice || 0) - (b.currentPrice || 0);
      case 'priceDesc': return (b.currentPrice || 0) - (a.currentPrice || 0);
      case 'daysOnMarket': return (daysOnMarket(b) || 0) - (daysOnMarket(a) || 0);
      case 'score':     return negotiationScore(b).score - negotiationScore(a).score;
      default:          return b.savedAt - a.savedAt; // newest first
    }
  });
}

function filterListings(listings, query) {
  if (!query) return listings;
  const q = query.toLowerCase();
  return listings.filter(l =>
    (l.title || '').toLowerCase().includes(q) ||
    (l.location || '').toLowerCase().includes(q)
  );
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

let _allListings = [];

async function loadAndRender() {
  const data = await chrome.storage.local.get('skelbiu_listings');
  const raw = data.skelbiu_listings || {};
  _allListings = Object.values(raw);

  const query = document.getElementById('search').value;
  const sortBy = document.getElementById('sort').value;

  const filtered = filterListings(_allListings, query);
  const sorted = sortListings(filtered, sortBy);

  renderStats(_allListings);

  const grid = document.getElementById('listings-grid');
  grid.innerHTML = '';

  if (!sorted.length) {
    grid.innerHTML = `
      <div class="empty">
        <h2>No saved listings${query ? ' matching your search' : ''}</h2>
        <p>Visit a property listing on skelbiu.lt and click "Save listing".</p>
      </div>`;
    return;
  }

  const gridEl = document.createElement('div');
  gridEl.className = 'grid';

  sorted.forEach(listing => {
    const card = buildCard(listing, removeListing);
    gridEl.appendChild(card);
  });

  grid.appendChild(gridEl);

  // Last checked hint
  const lastChecked = _allListings.reduce((max, l) => Math.max(max, l.lastChecked || 0), 0);
  if (lastChecked) {
    document.getElementById('last-checked').textContent =
      'Prices last checked ' + new Date(lastChecked).toLocaleString('en-GB');
  }
}

async function removeListing(id) {
  const data = await chrome.storage.local.get('skelbiu_listings');
  const listings = data.skelbiu_listings || {};
  delete listings[id];
  await chrome.storage.local.set({ skelbiu_listings: listings });
  loadAndRender();
}

document.getElementById('search').addEventListener('input', loadAndRender);
document.getElementById('sort').addEventListener('change', loadAndRender);

// Reload if storage changes (e.g. price check ran in background)
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.skelbiu_listings) loadAndRender();
});

loadAndRender();
