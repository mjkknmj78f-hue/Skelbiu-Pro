// Skelbiu Pro — background.js (MV3 service worker)
// Periodically checks saved listings for price changes and re-post detection.

'use strict';

const CHECK_INTERVAL_HOURS = 6;
const ALARM_NAME = 'skelbiu-price-check';

// ---------------------------------------------------------------------------
// Alarm setup
// ---------------------------------------------------------------------------

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create(ALARM_NAME, {
    delayInMinutes: 1,
    periodInMinutes: CHECK_INTERVAL_HOURS * 60
  });
});

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === ALARM_NAME) checkAllListings();
});

// ---------------------------------------------------------------------------
// Price + repost check
// ---------------------------------------------------------------------------

async function checkAllListings() {
  const data = await chrome.storage.local.get('skelbiu_listings');
  const listings = data.skelbiu_listings || {};

  const ids = Object.keys(listings);
  if (!ids.length) return;

  let changed = false;

  for (const id of ids) {
    const listing = listings[id];
    try {
      const result = await checkListing(listing);
      if (result.updated) {
        listings[id] = result.listing;
        changed = true;
      }
    } catch {
      // Network failure — skip silently, try next cycle
    }
  }

  if (changed) {
    await chrome.storage.local.set({ skelbiu_listings: listings });
  }
}

async function checkListing(listing) {
  const resp = await fetch(listing.url, { cache: 'no-store' });
  if (!resp.ok) return { updated: false, listing };

  const html = await resp.text();
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');

  let updated = false;
  const now = Date.now();

  // --- Price check ---
  const newPrice = extractPrice(doc);
  if (newPrice && newPrice !== listing.currentPrice) {
    if (newPrice < listing.currentPrice) {
      // Price dropped — record in history
      listing.priceHistory = listing.priceHistory || [];
      listing.priceHistory.push({ price: listing.currentPrice, date: now });
    }
    listing.currentPrice = newPrice;
    updated = true;
  }

  // --- Re-post detection ---
  // Signal: listing was saved >7 days ago but page "Updated" date is <2 days ago
  const updatedDateMatch = doc.body.innerText.match(/(?:Atnaujinta)[^\d]*(\d+)\s*d\b/i);
  if (updatedDateMatch) {
    const daysAgoUpdated = parseInt(updatedDateMatch[1], 10);
    const daysSinceSave = (now - listing.savedAt) / 86400000;

    if (daysSinceSave > 7 && daysAgoUpdated < 2 && !listing.reposted) {
      listing.reposted = true;
      updated = true;
    }
  }

  listing.lastChecked = now;
  return { updated, listing };
}

function extractPrice(doc) {
  // Try known price selectors
  const priceEl = doc.querySelector(
    '.price, [class*="price"], [class*="Price"], .main-price, span[itemprop="price"]'
  );
  if (priceEl) {
    const raw = priceEl.textContent.replace(/\s/g, '').replace(',', '.');
    const m = raw.match(/[\d.]+/);
    if (m) return parseFloat(m[0]);
  }

  // Fallback: largest number in body between 1000–9,000,000 followed by €
  const nums = [...doc.body.innerText.matchAll(/(\d[\d\s]*\d|\d+)\s*€/g)]
    .map(m => parseInt(m[1].replace(/\s/g, ''), 10))
    .filter(n => n >= 1000 && n <= 9000000);
  return nums.length ? Math.max(...nums) : null;
}

// ---------------------------------------------------------------------------
// Message handlers
// ---------------------------------------------------------------------------

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.action === 'openDashboard') {
    chrome.tabs.create({ url: chrome.runtime.getURL('pages/dashboard.html') });
    sendResponse({ ok: true });
    return true;
  }
  if (msg.action === 'forceCheck') {
    checkAllListings().then(() => sendResponse({ ok: true }));
    return true; // async
  }
});
