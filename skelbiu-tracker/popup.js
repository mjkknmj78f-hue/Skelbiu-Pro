'use strict';

// Show version
document.getElementById('version').textContent = 'v' + chrome.runtime.getManifest().version;

// Translation toggle
const toggle = document.getElementById('translate-toggle');
const sub = document.getElementById('translation-sub');

chrome.storage.local.get('skelbiu_translator_enabled', ({ skelbiu_translator_enabled }) => {
  const enabled = skelbiu_translator_enabled !== false;
  toggle.checked = enabled;
  sub.textContent = enabled ? 'Lithuanian → English (on)' : 'Off — site in Lithuanian';
});

toggle.addEventListener('change', () => {
  const enabled = toggle.checked;
  chrome.storage.local.set({ skelbiu_translator_enabled: enabled });
  sub.textContent = enabled ? 'Lithuanian → English (on)' : 'Off — site in Lithuanian';

  // Notify any active skelbiu.lt tab
  chrome.tabs.query({ url: ['https://www.skelbiu.lt/*', 'https://skelbiu.lt/*'], active: true }, tabs => {
    tabs.forEach(tab => {
      chrome.tabs.sendMessage(tab.id, { action: 'toggleTranslation' }).catch(() => {});
    });
  });
});

// Stats
chrome.storage.local.get('skelbiu_listings', ({ skelbiu_listings }) => {
  const listings = skelbiu_listings || {};
  const ids = Object.keys(listings);
  const drops = ids.filter(id => listings[id].priceHistory && listings[id].priceHistory.length > 0).length;

  document.getElementById('stat-saved').textContent = ids.length;
  document.getElementById('stat-drops').textContent = drops;
});

// Dashboard button
document.getElementById('btn-dashboard').addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('pages/dashboard.html') });
  window.close();
});

// Force check button
const checkBtn = document.getElementById('btn-check');
checkBtn.addEventListener('click', () => {
  checkBtn.disabled = true;
  checkBtn.textContent = 'Checking…';
  chrome.runtime.sendMessage({ action: 'forceCheck' }, () => {
    checkBtn.textContent = 'Done!';
    setTimeout(() => {
      checkBtn.disabled = false;
      checkBtn.textContent = 'Check prices now';
    }, 2000);
  });
});
