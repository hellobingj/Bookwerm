/* ==========================================================================
   Bookwerm — 5-Tab Library Lifecycle Frontend
   Discover -> Book Pile -> Hold Shelf -> Milestones -> Card
   ========================================================================== */

const state = {
  dashboard: null,
  activeView: 'discover',
  discoverMode: 'foryou',
  activeAisle: 'funny_aloud',
  activeFeed: 'timeless_classics',
  aislePage: 1,
  newFindsPage: 1,
  forYouOffset: 0,
  forYouSeen: new Set(),
  forYouReserve: [],
  mainOnly: true,
  hideRead: true,
  pileFilter: 'all',
  pileSort: 'avail',
  pileSearchText: '',
  milestoneFilter: 'finished',
  selectedPileIds: new Set(),
  discoverResults: [],
  discoverSourceLabel: '',
  autocompleteResults: [],
  autocompleteSeq: 0,
  milestoneAcResults: [],
  milestoneAcSeq: 0,
  detailHistory: [],
  currentDetailData: null,
  activeDetailTab: 'similar',
  isSyncing: false,
  isCheckingAvail: false,
};

let toastTimer = null;
let autocompleteDebounce = null;
let milestoneAcDebounce = null;

function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function safeUrl(rawUrl, fallback = '#') {
  if (!rawUrl || typeof rawUrl !== 'string') return fallback;
  const trimmed = rawUrl.trim();
  if (!trimmed) return fallback;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  try {
    const upgraded = trimmed.replace(/^http:\/\/(?!127\.0\.0\.1|localhost)/i, 'https://');
    const parsed = new URL(upgraded);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // Reject invalid or unsafe scheme
  }
  return fallback;
}

function safeColor(rawColor, fallback = '#1F5E4B') {
  const s = String(rawColor || '').trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(s) ? s : fallback;
}

function normalizeTitleLocal(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function getChildName() {
  return state.dashboard?.settings?.childName || 'Liam';
}

function getActiveCardId() {
  return state.dashboard?.cards?.[0]?.id || '';
}

function isParentReader(readerVal) {
  return /parent|adult|grown/i.test(String(readerVal || ''));
}

function showToast(message, linkOrAction = null) {
  const el = document.getElementById('toast');
  if (!el) return;
  if (toastTimer) clearTimeout(toastTimer);

  if (linkOrAction && typeof linkOrAction.onClick === 'function') {
    el.innerHTML = `<span>${esc(message)}</span><button type="button" class="toast-action-btn" id="toast-inline-action">${esc(linkOrAction.label || 'Undo')}</button>`;
    document.getElementById('toast-inline-action')?.addEventListener(
      'click',
      () => {
        el.classList.add('hidden');
        if (toastTimer) clearTimeout(toastTimer);
        linkOrAction.onClick();
      },
      { once: true }
    );
    el.classList.remove('hidden');
    toastTimer = setTimeout(() => el.classList.add('hidden'), 6500);
    return;
  }

  const cleanHref = linkOrAction?.url ? safeUrl(linkOrAction.url, '') : '';
  el.innerHTML =
    linkOrAction && cleanHref
      ? `<span>${esc(message)}</span><a href="${esc(cleanHref)}" target="_blank" rel="noopener noreferrer">${esc(linkOrAction.label)} ↗</a>`
      : `<span>${esc(message)}</span>`;
  el.classList.remove('hidden');
  toastTimer = setTimeout(() => el.classList.add('hidden'), linkOrAction ? 6500 : 3200);
}

async function api(url, options = {}) {
  const opts = {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  };
  if (opts.body && typeof opts.body !== 'string') {
    opts.body = JSON.stringify(opts.body);
  }
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && data.locked) {
    showPasscodeLock();
    throw new Error('Family passcode required');
  }
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.fallbackUrl = data.fallbackUrl || null;
    throw err;
  }
  return data;
}

function formatDateFriendly(isoDate) {
  if (!isoDate) return null;
  const parts = String(isoDate).slice(0, 10).split('-').map(Number);
  if (parts.length !== 3) return { label: isoDate, urgent: false };
  const target = new Date(parts[0], parts[1] - 1, parts[2]);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.round((target - today) / (1000 * 60 * 60 * 24));
  const label = target.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  if (diffDays < 0) return { label: `Expired (${label})`, urgent: true };
  if (diffDays === 0) return { label: `Pick up TODAY (${label})`, urgent: true };
  if (diffDays === 1) return { label: `Pick up by tomorrow (${label})`, urgent: true };
  if (diffDays <= 2) return { label: `Pick up by ${label} (${diffDays}d left)`, urgent: true };
  return { label: `Pick up by ${label}`, urgent: false };
}

function formatRelativeTime(iso) {
  if (!iso) return 'Not yet';
  const diffSec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 45) return 'just now';
  if (diffSec < 3600) return `${Math.round(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.round(diffSec / 3600)}h ago`;
  return `${Math.round(diffSec / 86400)}d ago`;
}

function formatStatusBadge(status) {
  const map = {
    to_borrow: { text: 'In Book Pile', cls: 'tag-shelf' },
    on_hold: { text: 'On Hold', cls: 'tag-transit' },
    checked_out: { text: 'Reading Now 📖', cls: 'tag-shelf' },
    loved: { text: 'Loved ❤️', cls: 'tag-reason' },
    liked: { text: 'Liked 👍', cls: 'tag-available' },
    read: { text: 'Finished ✓', cls: 'tag-available' },
    skip: { text: 'Disliked 👎', cls: '' },
    didnt_read: { text: 'Didn’t Read ⏭️', cls: '' },
    dismissed: { text: 'Hidden ✕', cls: '' },
  };
  return map[status] || { text: 'In Book Pile', cls: 'tag-shelf' };
}

/* ==========================================================================
   Bulletproof Self-Healing Book Cover Pipeline (CSP-Compliant + Auto-Resolve)
   ========================================================================== */

async function healBookCover(imgEl) {
  if (!imgEl || !imgEl.isConnected) return;
  const title = imgEl.dataset.coverTitle || 'Book';
  const sizeClass = imgEl.dataset.sizeClass || 'book-cover-sm';

  if (imgEl.dataset.healTried === '1') {
    const div = document.createElement('div');
    div.className = `${sizeClass} cover-placeholder`;
    div.textContent = title.slice(0, 24);
    imgEl.replaceWith(div);
    return;
  }

  imgEl.dataset.healTried = '1';
  const author = imgEl.dataset.coverAuthor || '';
  const logId = imgEl.dataset.logId || '';
  try {
    const params = new URLSearchParams({ title, author });
    if (logId && !logId.startsWith('tmp_')) params.set('logId', logId);
    const data = await api(`/api/covers/resolve?${params.toString()}`);
    const cleanResolved = safeUrl(data.url, '');
    if (cleanResolved && cleanResolved !== imgEl.src && imgEl.isConnected) {
      imgEl.src = cleanResolved;
      return;
    }
  } catch {
    // Fall back cleanly to styled bookplate
  }
  if (!imgEl.isConnected) return;
  const div = document.createElement('div');
  div.className = `${sizeClass} cover-placeholder`;
  div.textContent = title.slice(0, 24);
  imgEl.replaceWith(div);
}

function buildAutoCoverEndpoint(title, author = '', logId = '') {
  const params = new URLSearchParams({ title: String(title || '') });
  if (author) params.set('author', String(author));
  if (logId && !String(logId).startsWith('tmp_')) params.set('logId', String(logId));
  return `/api/covers/image?${params.toString()}`;
}

function coverMarkup(coverUrl, title, sizeClass = 'book-cover-sm', author = '', logId = '') {
  const directSrc = safeUrl(coverUrl, '');
  const finalSrc = directSrc || (title ? buildAutoCoverEndpoint(title, author, logId) : '');
  const alreadyViaResolver = !directSrc ? '1' : '0';
  if (finalSrc) {
    return `<img class="${esc(sizeClass)}" src="${esc(finalSrc)}" alt="Cover of ${esc(title)}" loading="lazy" referrerpolicy="no-referrer" data-cover-title="${esc(title)}" data-cover-author="${esc(author)}" data-log-id="${esc(logId)}" data-size-class="${esc(sizeClass)}" data-heal-tried="${alreadyViaResolver}" />`;
  }
  return `<div class="${esc(sizeClass)} cover-placeholder">${esc(String(title || '').slice(0, 24))}</div>`;
}

function clickableCoverMarkup(book, sizeClass = 'book-cover-sm', logId = '') {
  return `
    <button
      type="button"
      class="cover-click-btn"
      data-open-book="1"
      data-bib-id="${esc(book.bibId || '')}"
      data-book-title="${esc(book.title || '')}"
      data-book-author="${esc(book.author || '')}"
      title="Tap to see summary, shelf call #, series & similar books"
    >
      ${coverMarkup(book.coverUrl, book.title, sizeClass, book.author, logId)}
    </button>
  `;
}

/* ==========================================================================
   Optimistic State Helpers (0ms UI Latency Across Pile, Holds & Milestones)
   ========================================================================== */

function findLoggedEntryByTitle(title) {
  const norm = normalizeTitleLocal(title);
  return (state.dashboard?.bookLog || []).find((b) => normalizeTitleLocal(b.title) === norm) || null;
}

function recomputeLocalSummary() {
  const d = state.dashboard;
  if (!d) return;
  const log = d.bookLog || [];
  const finishedSet = new Set(['loved', 'liked', 'skip', 'read']);
  d.summary.pileCount = log.filter((b) => b.status === 'to_borrow').length;
  d.summary.toBorrowCount = d.summary.pileCount;
  d.summary.checkedOutCount = log.filter((b) => b.status === 'checked_out').length;
  d.summary.finishedCount = log.filter((b) => finishedSet.has(b.status) && !isParentReader(b.reader)).length;
  d.summary.lovedCount = log.filter(
    (b) => (b.status === 'loved' || b.status === 'liked') && !isParentReader(b.reader)
  ).length;
  d.summary.dismissedCount = log.filter((b) => b.status === 'dismissed').length;
  d.summary.onShelfAtMainCount = log.filter(
    (b) => b.status === 'to_borrow' && b.smplAvailability?.status === 'on_shelf_main'
  ).length;
  d.summary.logCount = log.length;

  updateNavBadges();
}

function updateNavBadges() {
  const d = state.dashboard;
  if (!d) return;
  const readyCount = d.holds ? d.holds.filter((h) => h.status === 'ready' && !h.grabbed).length : d.summary.readyCount;
  const pileCount = d.summary.pileCount ?? d.summary.toBorrowCount ?? 0;
  const finishedCount = d.summary.finishedCount ?? 0;

  for (const id of ['badge-desktop-ready', 'badge-mobile-ready']) {
    const el = document.getElementById(id);
    if (el) {
      el.textContent = String(readyCount);
      el.dataset.count = String(readyCount);
    }
  }
  for (const id of ['badge-desktop-pile', 'badge-mobile-pile']) {
    const el = document.getElementById(id);
    if (el) {
      el.textContent = String(pileCount);
      el.dataset.count = String(pileCount);
    }
  }
  for (const id of ['badge-desktop-milestones', 'badge-mobile-milestones']) {
    const el = document.getElementById(id);
    if (el) {
      el.textContent = String(finishedCount);
      el.dataset.count = String(finishedCount);
    }
  }
}

async function optimisticSetBookStatus(id, nextStatus, { toastMsg = '' } = {}) {
  const d = state.dashboard;
  if (!d) return;
  const entry = d.bookLog.find((b) => b.id === id);
  if (!entry) return;

  const prevStatus = entry.status;
  entry.status = nextStatus;
  if (nextStatus !== 'to_borrow') state.selectedPileIds.delete(id);

  recomputeLocalSummary();
  renderAllViews();

  if (toastMsg) {
    showToast(toastMsg);
  } else {
    const labelMap = {
      loved: `Saved “${entry.title}” as Loved ❤️ in Milestones! 🎉`,
      liked: `Saved “${entry.title}” as Liked 👍 in Milestones! 🎉`,
      skip: `Logged “${entry.title}” as Disliked 👎 in Milestones.`,
      didnt_read: `Marked “${entry.title}” as Didn’t Read ⏭️ (not counted toward badges).`,
      dismissed: `Hidden “${entry.title}” from suggestions.`,
      to_borrow: `Added “${entry.title}” to your Book Pile!`,
      checked_out: `Moved “${entry.title}” to Reading at Home!`,
    };
    showToast(labelMap[nextStatus] || `Updated “${entry.title}”`);
  }

  try {
    const res = await api(`/api/log/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: { status: nextStatus, title: entry.title },
    });
    if (res.entry?.id && entry.id !== res.entry.id) {
      entry.id = res.entry.id;
    }
  } catch (err) {
    entry.status = prevStatus;
    recomputeLocalSummary();
    renderAllViews();
    showToast(`Couldn’t save change: ${err.message}`);
  }
}

async function optimisticAddBook(payload) {
  const d = state.dashboard;
  if (!d) return null;

  const norm = normalizeTitleLocal(payload.title);
  const existing = d.bookLog.find((b) => normalizeTitleLocal(b.title) === norm);
  const tempId = existing?.id || `tmp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  const availFromBook =
    payload.onShelfAtMain
      ? {
          checkedAt: new Date().toISOString(),
          found: true,
          bibId: payload.bibId || '',
          status: 'on_shelf_main',
          availableCopies: payload.availableCopies || 1,
          holdsCount: payload.holdsCount || 0,
          rating: payload.rating || null,
        }
      : existing?.smplAvailability || null;

  const optimisticEntry = {
    id: tempId,
    date: new Date().toISOString().slice(0, 10),
    title: payload.title,
    author: payload.author || '',
    reader: payload.reader || existing?.reader || '4-Year-Old',
    status: payload.status || 'to_borrow',
    source: payload.source || 'From Discover',
    theme: payload.theme || existing?.theme || 'Picture Book',
    notes: payload.notes ?? existing?.notes ?? '',
    coverUrl: payload.coverUrl || existing?.coverUrl || '',
    catalogUrl: payload.catalogUrl || existing?.catalogUrl || '',
    bibId: payload.bibId || existing?.bibId || '',
    smplAvailability: availFromBook,
  };

  const prevLog = [...d.bookLog];
  if (existing) {
    Object.assign(existing, optimisticEntry);
  } else {
    d.bookLog.unshift(optimisticEntry);
  }

  recomputeLocalSummary();
  renderAllViews();
  renderAutocompleteResults();
  renderMilestoneAcResults();

  try {
    const res = await api('/api/log', { method: 'POST', body: optimisticEntry });
    if (res.entry) {
      const idx = d.bookLog.findIndex((b) => b.id === tempId || normalizeTitleLocal(b.title) === norm);
      if (idx >= 0) {
        d.bookLog[idx] = {
          ...res.entry,
          smplAvailability: res.entry.smplAvailability || availFromBook,
        };
      }
      renderAllViews();
    }
    return res.entry;
  } catch (err) {
    d.bookLog = prevLog;
    recomputeLocalSummary();
    renderAllViews();
    showToast(`Couldn’t save book: ${err.message}`);
    return null;
  }
}

async function optimisticDeleteBook(id) {
  const d = state.dashboard;
  if (!d) return;
  const idx = d.bookLog.findIndex((b) => b.id === id);
  if (idx === -1) return;
  const [removed] = d.bookLog.splice(idx, 1);
  state.selectedPileIds.delete(id);
  recomputeLocalSummary();
  renderAllViews();
  showToast(`Removed “${removed.title}”.`);

  try {
    await api(`/api/log/${encodeURIComponent(id)}?title=${encodeURIComponent(removed.title)}`, {
      method: 'DELETE',
    });
  } catch (err) {
    d.bookLog.splice(idx, 0, removed);
    recomputeLocalSummary();
    renderAllViews();
    showToast(`Couldn’t remove book: ${err.message}`);
  }
}

/* ==========================================================================
   Navigation & Passcode Gate
   ========================================================================== */

function showPasscodeLock() {
  document.getElementById('passcode-overlay')?.classList.remove('hidden');
  document.getElementById('passcode-input')?.focus();
}

function hidePasscodeLock() {
  document.getElementById('passcode-overlay')?.classList.add('hidden');
}

function normalizeViewName(raw) {
  const map = { grab: 'holds', log: 'pile' };
  const clean = map[raw] || raw;
  return ['discover', 'pile', 'holds', 'milestones', 'settings'].includes(clean) ? clean : 'discover';
}

function switchView(rawViewName) {
  const viewName = normalizeViewName(rawViewName);
  state.activeView = viewName;
  document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
  document.getElementById(`view-${viewName}`)?.classList.add('active');

  document.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.classList.toggle('active', normalizeViewName(btn.dataset.nav) === viewName);
  });

  if (viewName === 'discover' && state.discoverResults.length === 0) {
    loadCurrentDiscoverMode();
  }
  updateBatchBar();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ==========================================================================
   Personalization & Master Render
   ========================================================================== */

function applyChildPersonalization(childName) {
  const tab = document.getElementById('tab-picked-for-child');
  if (tab) tab.textContent = `Picked for ${childName}`;

  const optPicker = document.getElementById('opt-picker-child');
  if (optPicker) optPicker.textContent = `For: ${childName} (Kids)`;

  const optManual = document.getElementById('opt-manual-child');
  if (optManual) optManual.textContent = `${childName} (Kids)`;

  const optMs = document.getElementById('opt-milestone-child');
  if (optMs) optMs.textContent = `Read by: ${childName}`;

  const chipPileChild = document.getElementById('chip-pile-child');
  if (chipPileChild) chipPileChild.textContent = `For ${childName}`;

  document.querySelectorAll('.js-child-name').forEach((el) => {
    el.textContent = childName;
  });

  const fySub = document.getElementById('foryou-subtitle');
  if (fySub) {
    fySub.innerHTML = `6 unread books matched to <strong>${esc(childName)}</strong>’s ❤️ favorites across timeless classics, NYT/Amazon/B&amp;N bestsellers &amp; librarian lists—tap <strong>+ Book Pile</strong> to save, or <strong>✕ Hide</strong> to skip!`;
  }

  const discHero = document.getElementById('discover-hero-subtitle');
  if (discHero) {
    discHero.textContent = `Browse picks for ${childName}, timeless classics, NYT/Amazon/B&N bestsellers & new library arrivals.`;
  }

  const badgesTitle = document.getElementById('badges-section-title');
  if (badgesTitle) {
    badgesTitle.textContent = `${childName}’s Collectible Bookwerm Badges`;
  }
}

function renderAllViews() {
  const d = state.dashboard;
  if (!d) return;
  applyChildPersonalization(getChildName());
  updateNavBadges();
  document.getElementById('preview-banner')?.classList.toggle('hidden', d.mode !== 'demo');

  renderHoldShelfView(d);
  renderBookPileView(d);
  renderMilestonesView(d);
  renderSettings(d);
  renderDiscoverResults();
  updateBatchBar();
}

function renderDashboard() {
  const d = state.dashboard;
  if (!d) return;
  renderAisleChips(d.aisles || []);
  renderFeedChips(d.awardFeeds || []);
  renderAllViews();
}

/* ==========================================================================
   TAB 1: DISCOVER (Picked for Liam, Award Winners, New Finds, Themes, Search)
   ========================================================================== */

function renderFeedChips(feeds) {
  const container = document.getElementById('feed-chips');
  const subtitle = document.getElementById('feed-subtitle');
  if (!container || !feeds.length) return;

  container.innerHTML = feeds
    .map(
      (f) => `
      <button type="button" class="aisle-chip ${state.activeFeed === f.id ? 'active' : ''}" data-feed-id="${esc(f.id)}">
        ${esc(f.label)}
      </button>
    `
    )
    .join('');

  const current = feeds.find((f) => f.id === state.activeFeed) || feeds[0];
  if (subtitle && current) subtitle.textContent = current.subtitle;

  container.querySelectorAll('[data-feed-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeFeed = btn.dataset.feedId;
      renderFeedChips(feeds);
      loadAwardFeed(state.activeFeed);
    });
  });
}

function renderAisleChips(aisles) {
  const container = document.getElementById('aisle-chips');
  const subtitle = document.getElementById('aisle-subtitle');
  if (!container || !aisles.length) return;

  if (!aisles.some((a) => a.id === state.activeAisle)) {
    state.activeAisle = aisles[0].id;
  }

  container.innerHTML = aisles
    .map(
      (a) => `
      <button type="button" class="aisle-chip ${state.activeAisle === a.id ? 'active' : ''}" data-aisle-id="${esc(a.id)}">
        ${esc(a.label)}
      </button>
    `
    )
    .join('');

  const current = aisles.find((a) => a.id === state.activeAisle) || aisles[0];
  if (subtitle && current) subtitle.textContent = current.subtitle;

  container.querySelectorAll('[data-aisle-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeAisle = btn.dataset.aisleId;
      state.aislePage = 1;
      renderAisleChips(aisles);
      loadCuratedAisle(state.activeAisle, 1);
    });
  });
}

function switchDiscoverMode(mode) {
  state.discoverMode = mode;
  document.querySelectorAll('[data-discover-mode]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.discoverMode === mode);
  });
  document.getElementById('panel-foryou')?.classList.toggle('hidden', mode !== 'foryou');
  document.getElementById('panel-feeds')?.classList.toggle('hidden', mode !== 'feeds');
  document.getElementById('panel-newfinds')?.classList.toggle('hidden', mode !== 'newfinds');
  document.getElementById('panel-aisles')?.classList.toggle('hidden', mode !== 'aisles');
  document.getElementById('similar-form')?.classList.toggle('hidden', mode !== 'similar');
  document.getElementById('catalog-search-form')?.classList.toggle('hidden', mode !== 'search');

  const shuffleBtn = document.getElementById('btn-shuffle-picks');
  if (shuffleBtn) {
    const canPage = mode === 'foryou' || mode === 'aisles' || mode === 'newfinds';
    shuffleBtn.classList.toggle('hidden', !canPage);
    shuffleBtn.textContent = mode === 'foryou' ? '↻ Show 6 More' : '↻ Load More';
  }

  if (mode === 'foryou' || mode === 'feeds' || mode === 'newfinds' || mode === 'aisles') {
    loadCurrentDiscoverMode();
  }
}

function loadCurrentDiscoverMode() {
  if (state.discoverMode === 'foryou') loadForYouPicks({ isShowMore: false });
  else if (state.discoverMode === 'feeds') loadAwardFeed(state.activeFeed);
  else if (state.discoverMode === 'newfinds') loadNewFinds(state.newFindsPage);
  else if (state.discoverMode === 'aisles') loadCuratedAisle(state.activeAisle, state.aislePage);
  else if (state.discoverMode === 'similar') {
    const q = document.getElementById('similar-query')?.value.trim();
    if (q) runSimilarSearch(q);
  } else if (state.discoverMode === 'search') {
    const q = document.getElementById('catalog-query')?.value.trim();
    if (q) runCatalogSearch(q);
  }
}

async function loadForYouPicks({ isShowMore = false } = {}) {
  const container = document.getElementById('discover-results');
  const sourceEl = document.getElementById('discover-source-label');
  if (!isShowMore) {
    state.forYouOffset = 0;
    state.forYouSeen.clear();
  }
  if (container) {
    container.innerHTML = `<p class="meta-caption">Finding 6 personalized next reads for ${esc(getChildName())}…</p>`;
  }
  try {
    const params = new URLSearchParams({
      mainOnly: String(state.mainOnly),
      offset: String(state.forYouOffset),
    });
    if (isShowMore && state.forYouSeen.size > 0) {
      params.set('exclude', [...state.forYouSeen].slice(-200).join('|'));
    }
    const data = await api(`/api/catalog/for-you?${params.toString()}`);
    if (data.wrappedAround && isShowMore) {
      state.forYouSeen.clear();
      state.forYouOffset = 0;
      showToast(`You’ve browsed all ${data.totalCandidates || ''} recommendations! Starting fresh from #1.`);
    }
    state.discoverResults = data.results || [];
    state.forYouReserve = data.reservePool || [];
    for (const item of state.discoverResults) {
      const n = normalizeTitleLocal(item.title);
      if (n) state.forYouSeen.add(n);
    }
    if (sourceEl) sourceEl.textContent = data.sourceLabel || '';
    renderDiscoverResults();
  } catch (err) {
    if (container) container.innerHTML = `<div class="empty-state"><h3>Couldn’t load picks</h3><p>${esc(err.message)}</p></div>`;
  }
}

async function loadAwardFeed(feedId) {
  const container = document.getElementById('discover-results');
  const sourceEl = document.getElementById('discover-source-label');
  if (container) container.innerHTML = `<p class="meta-caption">Checking live San Mateo Main shelf status…</p>`;
  try {
    const data = await api(
      `/api/catalog/feeds?feed=${encodeURIComponent(feedId)}&mainOnly=${state.mainOnly}&hideRead=${state.hideRead}`
    );
    state.discoverResults = data.results || [];
    if (sourceEl) sourceEl.textContent = data.sourceLabel || '';
    renderDiscoverResults();
  } catch (err) {
    if (container) container.innerHTML = `<div class="empty-state"><h3>Couldn’t load award winners</h3><p>${esc(err.message)}</p></div>`;
  }
}

async function loadNewFinds(page = 1) {
  const container = document.getElementById('discover-results');
  const sourceEl = document.getElementById('discover-source-label');
  if (container) container.innerHTML = `<p class="meta-caption">Checking brand-new picture books at San Mateo Main…</p>`;
  try {
    const data = await api(`/api/catalog/new-finds?mainOnly=${state.mainOnly}&hideRead=${state.hideRead}&page=${page}`);
    state.discoverResults = data.results || [];
    if (sourceEl) sourceEl.textContent = data.sourceLabel || '';
    renderDiscoverResults();
  } catch (err) {
    if (container) container.innerHTML = `<div class="empty-state"><h3>Couldn’t load New Finds</h3><p>${esc(err.message)}</p></div>`;
  }
}

async function loadCuratedAisle(aisleId, page = 1) {
  const container = document.getElementById('discover-results');
  const sourceEl = document.getElementById('discover-source-label');
  if (container) container.innerHTML = `<p class="meta-caption">Browsing San Mateo Main Library…</p>`;
  try {
    const data = await api(
      `/api/catalog/discover?aisle=${encodeURIComponent(aisleId)}&mainOnly=${state.mainOnly}&hideRead=${state.hideRead}&page=${page}`
    );
    state.discoverResults = data.results || [];
    if (sourceEl) sourceEl.textContent = data.sourceLabel || '';
    renderDiscoverResults();
  } catch (err) {
    if (container) container.innerHTML = `<div class="empty-state"><h3>Couldn’t load theme</h3><p>${esc(err.message)}</p></div>`;
  }
}

async function runSimilarSearch(queryOverride) {
  const input = document.getElementById('similar-query');
  const query = queryOverride !== undefined ? queryOverride : input?.value || '';
  if (input && queryOverride !== undefined) input.value = queryOverride;
  if (!query.trim()) return;

  const container = document.getElementById('discover-results');
  const sourceEl = document.getElementById('discover-source-label');
  if (container) container.innerHTML = `<p class="meta-caption">Finding books similar to “${esc(query)}”…</p>`;
  try {
    const data = await api(
      `/api/catalog/similar?q=${encodeURIComponent(query.trim())}&mainOnly=${state.mainOnly}&hideRead=${state.hideRead}`
    );
    state.discoverResults = data.results || [];
    if (sourceEl) sourceEl.textContent = data.sourceLabel || '';
    renderDiscoverResults();
  } catch (err) {
    if (container) container.innerHTML = `<div class="empty-state"><h3>Couldn’t find matches</h3><p>${esc(err.message)}</p></div>`;
  }
}

async function runCatalogSearch(queryOverride) {
  const input = document.getElementById('catalog-query');
  const query = queryOverride !== undefined ? queryOverride : input?.value || '';
  if (input && queryOverride !== undefined) input.value = queryOverride;

  const format = document.getElementById('search-format-select')?.value || 'physical';
  const audience = document.getElementById('search-audience-select')?.value || 'kids';
  const container = document.getElementById('discover-results');
  const sourceEl = document.getElementById('discover-source-label');
  if (container) container.innerHTML = `<p class="meta-caption">Searching San Mateo Main Library…</p>`;

  try {
    const data = await api(
      `/api/catalog/search?q=${encodeURIComponent(query.trim())}&format=${format}&audience=${audience}&mainOnly=${state.mainOnly}&hideRead=${state.hideRead}`
    );
    state.discoverResults = data.results || [];
    if (sourceEl) sourceEl.textContent = data.sourceLabel || '';
    renderDiscoverResults();
  } catch (err) {
    if (container) container.innerHTML = `<div class="empty-state"><h3>Search hiccup</h3><p>${esc(err.message)}</p></div>`;
  }
}

function dismissSuggestedBookAt(idx) {
  const book = state.discoverResults[idx];
  if (!book) return;

  const prevDiscover = [...state.discoverResults];
  const prevReserve = [...state.forYouReserve];
  const isAdultSearch =
    state.discoverMode === 'search' && document.getElementById('search-audience-select')?.value === 'adult';

  // Replace in-place immediately on Picked for Liam if we have a reserve candidate ready; otherwise remove card
  if (state.discoverMode === 'foryou') {
    const visibleNorms = new Set(state.discoverResults.map((b) => normalizeTitleLocal(b.title)));
    const nextIdx = state.forYouReserve.findIndex((cand) => {
      const n = normalizeTitleLocal(cand.title);
      return n && !visibleNorms.has(n) && !findLoggedEntryByTitle(cand.title);
    });
    if (nextIdx >= 0) {
      const [replacement] = state.forYouReserve.splice(nextIdx, 1);
      state.discoverResults.splice(idx, 1, replacement);
      state.forYouSeen.add(normalizeTitleLocal(replacement.title));
    } else {
      state.discoverResults.splice(idx, 1);
    }
  } else {
    state.discoverResults.splice(idx, 1);
  }

  optimisticAddBook({
    title: book.title,
    author: book.author,
    reader: isAdultSearch ? 'Parents' : '4-Year-Old',
    status: 'dismissed',
    source: 'Hidden Suggestion',
    theme: isAdultSearch
      ? 'Grown-Up Read'
      : book.format === 'Graphic Novel'
        ? 'Early Graphic Novels'
        : 'Picture Book',
    coverUrl: book.coverUrl,
    catalogUrl: book.catalogUrl,
    bibId: book.bibId,
  });

  showToast(`Hidden “${book.title}” from suggestions.`, {
    label: 'Undo',
    onClick: async () => {
      const entry = findLoggedEntryByTitle(book.title);
      state.discoverResults = prevDiscover;
      state.forYouReserve = prevReserve;
      if (entry) {
        await optimisticDeleteBook(entry.id);
      } else {
        renderDiscoverResults();
      }
      showToast(`Restored “${book.title}”.`);
    },
  });

  if (state.discoverMode === 'foryou' && state.discoverResults.length === 0) {
    loadForYouPicks({ isShowMore: true });
  }
}

function renderDiscoverResults() {
  const container = document.getElementById('discover-results');
  if (!container || !state.dashboard) return;
  if (state.discoverResults.length === 0) {
    if (!container.innerHTML || container.innerHTML.includes('meta-caption')) return;
    container.innerHTML = `
      <div class="empty-state">
        <h3>No unread copies on the Main shelf right now</h3>
        <p>Uncheck “On shelf at Main now” to include copies that ship free from sister Peninsula libraries in 1–2 days.</p>
        ${
          state.mainOnly
            ? `<button type="button" class="btn btn-secondary btn-sm" id="btn-empty-show-all">Show All Available Copies</button>`
            : ''
        }
      </div>
    `;
    document.getElementById('btn-empty-show-all')?.addEventListener('click', () => {
      state.mainOnly = false;
      const toggle = document.getElementById('toggle-main-only');
      if (toggle) toggle.checked = false;
      loadCurrentDiscoverMode();
    });
    return;
  }

  container.innerHTML = state.discoverResults
    .map((book, idx) => {
      const existing = findLoggedEntryByTitle(book.title);
      let availBadge = `<span class="tag">Library Catalog</span>`;
      if (book.onShelfAtMain) {
        availBadge = `<span class="tag tag-available">✓ On shelf now${book.availableCopies ? ` (${book.availableCopies})` : ''}</span>`;
      } else if (book.status === 'AVAILABLE') {
        availBadge = `<span class="tag tag-shelf">Ships free to Main</span>`;
      } else if (book.status === 'CHECKED_OUT') {
        availBadge = `<span class="tag tag-transit">Waitlist · ${book.holdsCount ?? 0} holds</span>`;
      }

      const ratingBadge =
        book.rating && book.rating > 0
          ? `<span class="tag tag-rating" title="Library reader rating">★ ${book.rating.toFixed(1)}</span>`
          : '';
      const reasonBadge = book.matchReason ? `<span class="tag tag-reason">${esc(book.matchReason)}</span>` : '';

      let pileBtnLabel = '+ Book Pile';
      let pileBtnDisabled = false;
      if (existing) {
        if (existing.status === 'to_borrow') {
          pileBtnLabel = '✓ In Book Pile';
          pileBtnDisabled = true;
        } else if (existing.status === 'on_hold' || existing.status === 'checked_out') {
          pileBtnLabel = 'On Hold Shelf';
          pileBtnDisabled = true;
        } else if (existing.status === 'dismissed') {
          pileBtnLabel = '+ Restore to Pile';
          pileBtnDisabled = false;
        } else {
          pileBtnLabel = `✓ ${formatStatusBadge(existing.status).text}`;
          pileBtnDisabled = true;
        }
      }

      const thirdActionHtml = !existing
        ? `<button
             type="button"
             class="btn btn-sm btn-hide-pick"
             data-dismiss-idx="${idx}"
             title="Hide permanently from suggested books"
             aria-label="Hide ${esc(book.title)} permanently from suggestions"
           >
             ✕ Hide
           </button>`
        : `<button
             type="button"
             class="btn btn-ghost btn-sm"
             data-open-book="1"
             data-bib-id="${esc(book.bibId || '')}"
             data-book-title="${esc(book.title)}"
             data-book-author="${esc(book.author || '')}"
           >
             Details →
           </button>`;

      return `
        <article class="book-card">
          <div class="book-card-top">
            ${clickableCoverMarkup(book, 'book-cover-md')}
            <div class="book-info">
              <h3 class="book-title">
                <button
                  type="button"
                  class="book-title-btn"
                  data-open-book="1"
                  data-bib-id="${esc(book.bibId || '')}"
                  data-book-title="${esc(book.title)}"
                  data-book-author="${esc(book.author || '')}"
                >
                  ${esc(book.title)}
                </button>
              </h3>
              <p class="book-author">
                ${
                  book.author
                    ? `<button type="button" class="book-author-btn" data-open-author="${esc(book.author)}">${esc(book.author)}</button>`
                    : 'San Mateo Public Library'
                }${book.year ? ` · ${esc(book.year)}` : ''}
              </p>
              <div class="book-badges">
                ${reasonBadge}
                ${availBadge}
                ${ratingBadge}
                <span class="tag">${esc(book.format || 'Picture Book')}</span>
              </div>
              ${book.description ? `<p class="book-desc">${esc(book.description)}</p>` : ''}
            </div>
          </div>
          <div class="book-card-actions">
            <button
              type="button"
              class="btn btn-primary btn-sm"
              data-addpile-idx="${idx}"
              ${pileBtnDisabled ? 'disabled' : ''}
            >
              ${esc(pileBtnLabel)}
            </button>
            <button type="button" class="btn btn-secondary btn-sm" data-reserve-idx="${idx}">
              Place Hold
            </button>
            ${thirdActionHtml}
          </div>
        </article>
      `;
    })
    .join('');

  container.querySelectorAll('[data-addpile-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const book = state.discoverResults[Number(btn.dataset.addpileIdx)];
      if (!book) return;
      const isAdultSearch =
        state.discoverMode === 'search' && document.getElementById('search-audience-select')?.value === 'adult';
      showToast(`Saved “${book.title}” to your Book Pile!`);
      optimisticAddBook({
        title: book.title,
        author: book.author,
        reader: isAdultSearch ? 'Parents' : '4-Year-Old',
        status: 'to_borrow',
        source: 'From Discover',
        theme: isAdultSearch
          ? 'Grown-Up Read'
          : book.format === 'Graphic Novel'
            ? 'Early Graphic Novels'
            : 'Picture Book',
        coverUrl: book.coverUrl,
        catalogUrl: book.catalogUrl,
        bibId: book.bibId,
        onShelfAtMain: book.onShelfAtMain,
        availableCopies: book.availableCopies,
        holdsCount: book.holdsCount,
        rating: book.rating,
      });
    });
  });

  container.querySelectorAll('[data-dismiss-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      dismissSuggestedBookAt(Number(btn.dataset.dismissIdx));
    });
  });

  container.querySelectorAll('[data-reserve-idx]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const book = state.discoverResults[Number(btn.dataset.reserveIdx)];
      if (!book) return;
      const cardId = getActiveCardId();
      btn.disabled = true;
      btn.textContent = 'Placing Hold…';
      try {
        const res = await api('/api/holds/place', {
          method: 'POST',
          body: {
            title: book.title,
            author: book.author,
            format: book.format,
            coverUrl: book.coverUrl,
            bibId: book.bibId,
            catalogUrl: book.catalogUrl,
            cardId,
          },
        });
        btn.textContent = '✓ On Hold';
        showToast(res.message || 'Hold placed! Check your Hold Shelf tab.');
        await loadDashboard();
      } catch (err) {
        btn.disabled = false;
        btn.textContent = 'Place Hold';
        showToast(err.message, err.fallbackUrl ? { url: err.fallbackUrl, label: 'Place hold on library site' } : null);
      }
    });
  });
}

/* ==========================================================================
   TAB 2: BOOK PILE (Manage ONLY Books You Saved to Borrow Next!)
   ========================================================================== */

function updateBatchBar() {
  const bar = document.getElementById('batch-reserve-bar');
  const countEl = document.getElementById('batch-count-text');
  const reserveBtn = document.getElementById('btn-batch-reserve');
  if (!bar) return;

  const count = state.selectedPileIds.size;
  const shouldShow = state.activeView === 'pile' && count > 0;
  bar.classList.toggle('hidden', !shouldShow);

  if (countEl) {
    countEl.textContent = `${count} ${count === 1 ? 'book' : 'books'} selected`;
  }
  if (reserveBtn) {
    reserveBtn.textContent = `Place Hold on ${count}`;
  }
}

function renderAutocompleteResults() {
  const container = document.getElementById('log-search-results');
  const q = document.getElementById('log-search-input')?.value.trim() || '';
  if (!container) return;

  if (q.length < 2) {
    container.innerHTML = `
      <p class="meta-caption">
        Start typing or tap <strong>📷 Scan ISBN</strong> to search San Mateo Main Library &amp; add to your Book Pile.
      </p>
    `;
    return;
  }

  if (state.autocompleteResults.length === 0) {
    container.innerHTML = `
      <p class="meta-caption">
        No catalog matches found for “${esc(q)}”. Open “Can’t find a title?” below to add a book manually.
      </p>
    `;
    return;
  }

  container.innerHTML = state.autocompleteResults
    .map((book, idx) => {
      const existing = findLoggedEntryByTitle(book.title);
      let availTag = '';
      if (book.onShelfAtMain) {
        availTag = `<span class="tag tag-available">✓ On shelf now</span>`;
      } else if (book.status === 'AVAILABLE') {
        availTag = `<span class="tag tag-shelf">Ships free to Main</span>`;
      } else if (book.status === 'CHECKED_OUT') {
        availTag = `<span class="tag tag-transit">Waitlist</span>`;
      }

      const existingBadge = existing
        ? `<span class="tag tag-reason">${esc(formatStatusBadge(existing.status).text)}</span>`
        : '';

      return `
        <div class="autocomplete-item">
          ${clickableCoverMarkup(book, 'book-cover-xs')}
          <div class="book-info">
            <div>
              <button
                type="button"
                class="book-title-btn"
                data-open-book="1"
                data-bib-id="${esc(book.bibId || '')}"
                data-book-title="${esc(book.title)}"
                data-book-author="${esc(book.author || '')}"
              >
                ${esc(book.title)}
              </button>
            </div>
            <div class="meta-caption">
              ${esc(book.author || 'Unknown Author')}${book.year ? ` · ${esc(book.year)}` : ''}
            </div>
            <div class="book-badges" style="margin-top:4px;">
              ${availTag}
              ${existingBadge}
            </div>
          </div>
          <div>
            ${
              existing && existing.status === 'to_borrow'
                ? `<button type="button" class="btn btn-ghost btn-sm" disabled>In Pile ✓</button>`
                : `<button type="button" class="btn btn-primary btn-sm" data-pick-autocomplete="${idx}">+ Book Pile</button>`
            }
          </div>
        </div>
      `;
    })
    .join('');

  container.querySelectorAll('[data-pick-autocomplete]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const book = state.autocompleteResults[Number(btn.dataset.pickAutocomplete)];
      if (!book) return;
      const chosenReader = document.getElementById('log-picker-reader')?.value || '4-Year-Old';
      const isParent = isParentReader(chosenReader);
      showToast(`Added “${book.title}” to your Book Pile!`);
      optimisticAddBook({
        title: book.title,
        author: book.author,
        reader: chosenReader,
        status: 'to_borrow',
        source: 'Added by Us',
        theme: isParent
          ? 'Grown-Up Read'
          : book.format === 'Graphic Novel'
            ? 'Early Graphic Novels'
            : 'Picture Book',
        coverUrl: book.coverUrl,
        catalogUrl: book.catalogUrl,
        bibId: book.bibId,
        onShelfAtMain: book.onShelfAtMain,
        availableCopies: book.availableCopies,
        holdsCount: book.holdsCount,
        rating: book.rating,
      });
    });
  });
}

async function runBookLogAutocomplete(query) {
  const clean = String(query || '').trim();
  const container = document.getElementById('log-search-results');
  if (clean.length < 2) {
    state.autocompleteResults = [];
    renderAutocompleteResults();
    return;
  }

  const reader = document.getElementById('log-picker-reader')?.value || '4-Year-Old';
  const seq = ++state.autocompleteSeq;
  if (container) {
    container.innerHTML = `<p class="meta-caption">Searching San Mateo Main Library for “${esc(clean)}”…</p>`;
  }

  try {
    const data = await api(
      `/api/catalog/autocomplete?q=${encodeURIComponent(clean)}&reader=${encodeURIComponent(reader)}`
    );
    if (seq !== state.autocompleteSeq) return;
    state.autocompleteResults = data.results || [];
    renderAutocompleteResults();
  } catch (err) {
    if (seq !== state.autocompleteSeq) return;
    if (container) container.innerHTML = `<p class="form-error">${esc(err.message)}</p>`;
  }
}

async function handleIsbnImageFile(file) {
  if (!file) return;
  const searchInput = document.getElementById('log-search-input');
  const drawer = document.getElementById('add-book-drawer');
  if (drawer) drawer.open = true;

  if (typeof window.BarcodeDetector !== 'function') {
    if (searchInput) {
      searchInput.focus();
      searchInput.placeholder = 'Type or Live-Text scan 13-digit ISBN (978…)…';
    }
    showToast('Tap the search box to type or iPhone Scan Text the 13-digit 978 ISBN!');
    return;
  }

  const scanBtn = document.getElementById('btn-scan-isbn');
  const origLabel = scanBtn?.textContent;
  if (scanBtn) {
    scanBtn.disabled = true;
    scanBtn.textContent = 'Scanning…';
  }

  try {
    const detector = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a'] });
    const bitmap = await createImageBitmap(file);
    let codes = await detector.detect(bitmap);

    if ((!codes || codes.length === 0) && bitmap.width > 200 && bitmap.height > 200) {
      const cropped = await createImageBitmap(
        file,
        Math.floor(bitmap.width * 0.1),
        Math.floor(bitmap.height * 0.4),
        Math.floor(bitmap.width * 0.8),
        Math.floor(bitmap.height * 0.55)
      );
      codes = await detector.detect(cropped);
      cropped.close?.();
    }
    bitmap.close?.();

    const isbnHit = (codes || []).find((c) => /^97[89]\d{10}$/.test(String(c.rawValue || '').trim())) || codes?.[0];
    if (isbnHit?.rawValue) {
      const code = String(isbnHit.rawValue).trim();
      if (searchInput) searchInput.value = code;
      showToast(`Scanned ISBN ${code} — looking up San Mateo Main Library!`);
      await runBookLogAutocomplete(code);
    } else {
      showToast('Couldn’t spot a clear 978 ISBN barcode — try moving closer or typing the ISBN.');
      searchInput?.focus();
    }
  } catch {
    showToast('Couldn’t read barcode from photo — type the 13-digit 978 ISBN above.');
    searchInput?.focus();
  } finally {
    if (scanBtn) {
      scanBtn.disabled = false;
      scanBtn.textContent = origLabel || '📷 Scan ISBN';
    }
  }
}

function renderBookPileView(d) {
  const container = document.getElementById('book-pile-list');
  const caption = document.getElementById('pile-count-caption');
  if (!container || !d) return;

  // Book Pile ONLY shows books saved to borrow (status === 'to_borrow')!
  const allPile = (d.bookLog || []).filter((b) => b.status === 'to_borrow');
  const validPileIds = new Set(allPile.map((b) => b.id));
  for (const id of [...state.selectedPileIds]) {
    if (!validPileIds.has(id)) state.selectedPileIds.delete(id);
  }

  const searchLower = state.pileSearchText.toLowerCase().trim();
  const filtered = allPile.filter((entry) => {
    if (searchLower) {
      const hay = `${entry.title} ${entry.author} ${entry.theme || ''} ${entry.notes || ''}`.toLowerCase();
      if (!hay.includes(searchLower)) return false;
    }
    if (state.pileFilter === 'on_shelf_main') {
      return entry.smplAvailability?.status === 'on_shelf_main';
    }
    if (state.pileFilter === 'kids') {
      return !isParentReader(entry.reader);
    }
    if (state.pileFilter === 'parents') {
      return isParentReader(entry.reader);
    }
    return true;
  });

  const availOrder = { on_shelf_main: 0, available_system: 1, waitlist: 2, not_found: 3 };
  if (state.pileSort === 'avail') {
    filtered.sort((a, b) => {
      const oa = a.smplAvailability ? availOrder[a.smplAvailability.status] ?? 4 : 4;
      const ob = b.smplAvailability ? availOrder[b.smplAvailability.status] ?? 4 : 4;
      return oa - ob;
    });
  } else if (state.pileSort === 'title') {
    filtered.sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')));
  } else if (state.pileSort === 'author') {
    filtered.sort((a, b) => String(a.author || '').localeCompare(String(b.author || '')));
  } else {
    // 'recent' — preserve insertion order / newest date first
    filtered.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  }

  if (caption) {
    const onShelf = d.summary.onShelfAtMainCount || 0;
    caption.textContent = `${filtered.length} in pile${onShelf ? ` · ${onShelf} on shelf now` : ''}`;
  }

  if (filtered.length === 0) {
    let emptyTitle = 'Your Book Pile is empty!';
    let emptyBody = `Browse Discover and tap “+ Book Pile” on any book ${getChildName()} (or you!) want to borrow next.`;
    if (allPile.length > 0 && state.pileFilter === 'on_shelf_main') {
      emptyTitle = 'No checked books marked “On Shelf Now” yet';
      emptyBody = 'Tap “Check Shelf Status” at the top right to check live San Mateo Main Library shelves!';
    } else if (allPile.length > 0 && state.pileFilter === 'parents') {
      emptyTitle = 'No Grown-Up books in your pile yet';
      emptyBody = 'Open “+ Search or Scan a Book” above and choose “For: Grown-Ups” to save a read for Mom or Dad!';
    } else if (allPile.length > 0) {
      emptyTitle = 'No books match this filter';
      emptyBody = 'Try switching back to “All in Pile” or clearing your search box.';
    }

    container.innerHTML = `
      <div class="empty-state">
        <h3>${esc(emptyTitle)}</h3>
        <p>${esc(emptyBody)}</p>
        ${
          allPile.length === 0
            ? `<button type="button" class="btn btn-primary" data-nav="discover">Browse Discover →</button>`
            : ''
        }
      </div>
    `;
    return;
  }

  container.innerHTML = filtered
    .map((entry) => {
      const isSelected = state.selectedPileIds.has(entry.id);
      const avail = entry.smplAvailability;
      const effectiveBibId = entry.bibId || avail?.bibId || '';
      const isParent = isParentReader(entry.reader);

      let availBadge = '';
      if (avail) {
        if (avail.status === 'on_shelf_main') {
          availBadge = `<span class="tag tag-available">✓ On shelf now (${avail.availableCopies || 1})</span>`;
        } else if (avail.status === 'available_system') {
          availBadge = `<span class="tag tag-shelf">Ships free to Main</span>`;
        } else if (avail.status === 'waitlist') {
          availBadge = `<span class="tag tag-transit">Waitlist (${avail.holdsCount || 1} holds)</span>`;
        }
      }

      const readerBadge = isParent ? `<span class="tag tag-reader">For Grown-Ups</span>` : '';

      return `
        <article class="log-card ${isSelected ? 'selected' : ''}">
          <label class="select-box-label" aria-label="Select ${esc(entry.title)} to place hold">
            <input type="checkbox" data-select-pile="${esc(entry.id)}" ${isSelected ? 'checked' : ''} />
          </label>
          ${clickableCoverMarkup({ ...entry, bibId: effectiveBibId }, 'book-cover-sm', entry.id)}
          <div class="book-info">
            <h3 class="book-title">
              <button
                type="button"
                class="book-title-btn"
                data-open-book="1"
                data-bib-id="${esc(effectiveBibId)}"
                data-book-title="${esc(entry.title)}"
                data-book-author="${esc(entry.author || '')}"
              >
                ${esc(entry.title)}
              </button>
            </h3>
            <p class="book-author">
              ${
                entry.author
                  ? `<button type="button" class="book-author-btn" data-open-author="${esc(entry.author)}">${esc(entry.author)}</button>`
                  : 'San Mateo Public Library'
              }
            </p>
            <div class="book-badges">
              ${readerBadge}
              ${availBadge}
              ${entry.theme ? `<span class="tag">${esc(entry.theme)}</span>` : ''}
            </div>
            ${entry.notes ? `<p class="log-note">${esc(entry.notes)}</p>` : ''}
          </div>
          <div class="log-card-actions">
            <button type="button" class="btn btn-primary btn-sm" data-pile-hold="${esc(entry.id)}">
              Place Hold
            </button>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              data-open-book="1"
              data-bib-id="${esc(effectiveBibId)}"
              data-book-title="${esc(entry.title)}"
              data-book-author="${esc(entry.author || '')}"
            >
              Details
            </button>
            <button
              type="button"
              class="btn btn-danger-ghost btn-sm"
              data-pile-remove="${esc(entry.id)}"
              title="Remove from Book Pile"
              aria-label="Remove ${esc(entry.title)} from Book Pile"
            >
              ✕
            </button>
          </div>
        </article>
      `;
    })
    .join('');

  container.querySelectorAll('[data-select-pile]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const id = cb.dataset.selectPile;
      if (cb.checked) state.selectedPileIds.add(id);
      else state.selectedPileIds.delete(id);
      cb.closest('.log-card')?.classList.toggle('selected', cb.checked);
      updateBatchBar();
    });
  });

  container.querySelectorAll('[data-pile-hold]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const entry = allPile.find((b) => b.id === btn.dataset.pileHold);
      if (!entry) return;
      btn.disabled = true;
      btn.textContent = 'Placing…';
      try {
        const res = await api('/api/holds/place', {
          method: 'POST',
          body: {
            title: entry.title,
            author: entry.author,
            reader: entry.reader || '4-Year-Old',
            format: entry.theme || 'Picture Book',
            coverUrl: entry.coverUrl,
            bibId: entry.bibId || entry.smplAvailability?.bibId || '',
            catalogUrl: entry.catalogUrl,
          },
        });
        state.selectedPileIds.delete(entry.id);
        showToast(res.message || `Placed hold on “${entry.title}”! Moved to Hold Shelf.`);
        await loadDashboard();
      } catch (err) {
        btn.disabled = false;
        btn.textContent = 'Place Hold';
        showToast(err.message, err.fallbackUrl ? { url: err.fallbackUrl, label: 'Open library catalog' } : null);
      }
    });
  });

  container.querySelectorAll('[data-pile-remove]').forEach((btn) => {
    btn.addEventListener('click', () => {
      optimisticDeleteBook(btn.dataset.pileRemove);
    });
  });
}

/* ==========================================================================
   TAB 3: HOLD SHELF (Ready Holds + Rate Rentals After Reading + In Line)
   ========================================================================== */

function renderHoldShelfView(d) {
  const readyCount = d.holds.filter((h) => h.status === 'ready' && !h.grabbed).length;
  const grabSubtitle = document.getElementById('grab-subtitle');
  if (grabSubtitle) {
    if (readyCount > 0) {
      grabSubtitle.textContent = `${readyCount} ${readyCount === 1 ? 'book is' : 'books are'} ready for pickup on the 1st-floor Hold Shelf for ${d.settings.familyName}!`;
    } else if (d.summary.transitCount > 0) {
      grabSubtitle.textContent = `Nothing waiting on the shelf yet—${d.summary.transitCount} ${d.summary.transitCount === 1 ? 'book is' : 'books are'} in transit to San Mateo Main.`;
    } else {
      grabSubtitle.textContent = `No holds waiting right now. Place holds from Discover or your Book Pile!`;
    }
  }

  const newestSync = d.cards
    .map((c) => c.lastSyncedAt)
    .filter(Boolean)
    .sort()
    .pop();
  const lastSyncEl = document.getElementById('last-synced-text');
  if (lastSyncEl) {
    lastSyncEl.textContent = d.mode === 'demo' ? 'Preview Mode' : `Synced ${formatRelativeTime(newestSync)}`;
  }

  renderMainLibraryBanner(d.branch);
  renderReadyHolds(d);
  renderCheckedOutRentals(d);
  renderWaitingHolds(d);
}

function renderMainLibraryBanner(branch) {
  const el = document.getElementById('main-library-banner');
  if (!el || !branch) return;
  const dotClass = branch.live.isOpen ? (branch.live.closingSoon ? 'closing' : 'open') : 'closed';

  el.innerHTML = `
    <div class="main-branch-left">
      <div class="main-branch-title-row">
        <span class="main-branch-name">${esc(branch.name)}</span>
        <span class="status-dot-label ${dotClass}">${esc(branch.live.statusLabel)} · ${esc(branch.live.detail)}</span>
      </div>
      <div class="main-branch-meta">${esc(branch.address)} · ${esc(branch.pickupTip)}</div>
    </div>
    <a class="btn btn-secondary btn-sm" href="${esc(safeUrl(branch.mapsUrl))}" target="_blank" rel="noopener noreferrer">
      Directions ↗
    </a>
  `;
}

function renderReadyHolds(d) {
  const container = document.getElementById('ready-holds-container');
  const countLabel = document.getElementById('ready-count-label');
  if (!container) return;

  const readyHolds = d.holds.filter((h) => h.status === 'ready');
  const remainingCount = readyHolds.filter((h) => !h.grabbed).length;
  if (countLabel) {
    countLabel.textContent =
      readyHolds.length === 0 ? '0 ready' : `${remainingCount} to pick up · ${readyHolds.length} total`;
  }

  if (readyHolds.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <h3>No books ready on the Hold Shelf yet</h3>
        <p>Pick books from your Book Pile or Discover and tap “Place Hold”—they’ll appear here when ready for pickup!</p>
        <div style="display:flex; gap:10px; justify-content:center; flex-wrap:wrap;">
          <button type="button" class="btn btn-primary" data-nav="pile">Open Book Pile</button>
          <button type="button" class="btn btn-secondary" data-nav="discover">Browse Discover</button>
        </div>
      </div>
    `;
    return;
  }

  const allGrabbed = readyHolds.every((i) => i.grabbed);
  const rowsHtml = readyHolds
    .map((item) => {
      const deadline = formatDateFriendly(item.pickupBy);
      return `
        <div class="pickup-row ${item.grabbed ? 'grabbed' : ''}" data-hold-id="${esc(item.id)}">
          ${clickableCoverMarkup(item, 'book-cover-sm')}
          <div class="book-info">
            <h3 class="book-title">
              <button type="button" class="book-title-btn" data-open-book="1" data-bib-id="${esc(item.bibId || '')}" data-book-title="${esc(item.title)}" data-book-author="${esc(item.author || '')}">
                ${esc(item.title)}
              </button>
            </h3>
            <p class="book-author">
              ${
                item.author
                  ? `<button type="button" class="book-author-btn" data-open-author="${esc(item.author)}">${esc(item.author)}</button>`
                  : 'San Mateo Main Library'
              }
            </p>
            <div class="book-badges">
              <span class="tag tag-shelf">Shelf: ${esc(item.shelfName)}</span>
              <span class="tag">${esc(item.format || 'Picture Book')}</span>
              ${
                deadline
                  ? `<span class="tag ${deadline.urgent ? 'tag-urgent' : 'tag-deadline'}">${esc(deadline.label)}</span>`
                  : ''
              }
            </div>
          </div>
          <div style="display:flex; align-items:center; gap:8px;">
            <button
              type="button"
              class="grab-btn ${item.grabbed ? 'grabbed' : ''}"
              data-toggle-grab="${esc(item.id)}"
              aria-pressed="${item.grabbed ? 'true' : 'false'}"
            >
              <span>${item.grabbed ? '✓ Picked Up' : 'Mark Picked Up'}</span>
            </button>
          </div>
        </div>
      `;
    })
    .join('');

  container.innerHTML = `
    <article class="pickup-group">
      ${
        allGrabbed
          ? `<div class="all-grabbed-banner">All ${readyHolds.length} ${readyHolds.length === 1 ? 'book' : 'books'} picked up! When you finish reading at home, rate them in Step 2 below to unlock Milestones badges!</div>`
          : ''
      }
      <div class="pickup-list">${rowsHtml}</div>
    </article>
  `;

  container.querySelectorAll('[data-toggle-grab]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const hold = d.holds.find((h) => h.id === btn.dataset.toggleGrab);
      if (!hold) return;
      try {
        await api(`/api/holds/${encodeURIComponent(hold.id)}/grab`, { method: 'PATCH', body: {} });
        await loadDashboard();
        if (!hold.grabbed) {
          showToast(`Picked up “${hold.title}”! Rate it below after reading to earn Milestones.`);
        }
      } catch (err) {
        showToast(err.message);
      }
    });
  });
}

function renderCheckedOutRentals(d) {
  const container = document.getElementById('checked-out-container');
  const countLabel = document.getElementById('checked-out-count-label');
  if (!container) return;

  // Books currently checked out / picked up waiting for post-rental rating!
  const rentals = (d.bookLog || []).filter((b) => b.status === 'checked_out');
  if (countLabel) {
    countLabel.textContent = `${rentals.length} reading now`;
  }

  if (rentals.length === 0) {
    container.innerHTML = `
      <div class="card-surface" style="padding:14px 16px;">
        <p class="meta-caption" style="margin:0;">
          When you tap <strong>Mark Picked Up</strong> on a hold above, it moves here so you can log whether
          <strong>${esc(getChildName())}</strong> <strong>Loved ❤️</strong>, <strong>Liked 👍</strong>,
          <strong>Disliked 👎</strong>, or <strong>Didn’t Read ⏭️</strong> it!
        </p>
      </div>
    `;
    return;
  }

  container.innerHTML = rentals
    .map(
      (entry) => `
      <article class="rental-card">
        ${clickableCoverMarkup(entry, 'book-cover-sm', entry.id)}
        <div class="book-info">
          <h3 class="book-title">
            <button
              type="button"
              class="book-title-btn"
              data-open-book="1"
              data-bib-id="${esc(entry.bibId || '')}"
              data-book-title="${esc(entry.title)}"
              data-book-author="${esc(entry.author || '')}"
            >
              ${esc(entry.title)}
            </button>
          </h3>
          <p class="book-author">${esc(entry.author || 'San Mateo Main Library')}</p>
          <div class="rental-rate-bar" role="group" aria-label="Rate ${esc(entry.title)} after reading">
            <button type="button" class="rental-rate-btn loved" data-rate-rental="${esc(entry.id)}" data-rate-val="loved">
              ❤️ Loved
            </button>
            <button type="button" class="rental-rate-btn" data-rate-rental="${esc(entry.id)}" data-rate-val="liked">
              👍 Liked
            </button>
            <button type="button" class="rental-rate-btn" data-rate-rental="${esc(entry.id)}" data-rate-val="skip">
              👎 Disliked
            </button>
            <button type="button" class="rental-rate-btn" data-rate-rental="${esc(entry.id)}" data-rate-val="didnt_read">
              ⏭️ Didn’t Read
            </button>
          </div>
        </div>
      </article>
    `
    )
    .join('');

  container.querySelectorAll('[data-rate-rental]').forEach((btn) => {
    btn.addEventListener('click', () => {
      optimisticSetBookStatus(btn.dataset.rateRental, btn.dataset.rateVal);
    });
  });
}

function renderWaitingHolds(d) {
  const container = document.getElementById('waiting-holds-container');
  const countLabel = document.getElementById('waiting-count-label');
  if (!container) return;

  const waiting = d.holds.filter((h) => h.status !== 'ready');
  if (countLabel) {
    countLabel.textContent = `${waiting.length} ${waiting.length === 1 ? 'book' : 'books'}`;
  }

  if (waiting.length === 0) {
    container.innerHTML = `<p class="meta-caption">No books currently in transit or waiting in line.</p>`;
    return;
  }

  container.innerHTML = waiting
    .map((item) => {
      const statusBadge =
        item.status === 'in_transit'
          ? `<span class="tag tag-transit">In transit to Main Library</span>`
          : item.status === 'paused'
            ? `<span class="tag">Paused</span>`
            : `<span class="tag">${
                item.queuePosition
                  ? `#${item.queuePosition}${item.totalHolds ? ` of ${item.totalHolds}` : ''} in line`
                  : 'Waiting in queue'
              }</span>`;

      return `
        <article class="waiting-card">
          ${clickableCoverMarkup(item, 'book-cover-sm')}
          <div class="waiting-card-body">
            <h3 class="book-title">
              <button type="button" class="book-title-btn" data-open-book="1" data-bib-id="${esc(item.bibId || '')}" data-book-title="${esc(item.title)}" data-book-author="${esc(item.author || '')}">
                ${esc(item.title)}
              </button>
            </h3>
            <p class="book-author">
              ${
                item.author
                  ? `<button type="button" class="book-author-btn" data-open-author="${esc(item.author)}">${esc(item.author)}</button>`
                  : 'San Mateo Main Library'
              }
            </p>
            <div class="book-badges">
              ${statusBadge}
              <span class="tag">${esc(item.format || 'Picture Book')}</span>
            </div>
            <div class="waiting-card-actions">
              <a class="btn btn-ghost btn-sm" href="${esc(safeUrl(item.catalogUrl))}" target="_blank" rel="noopener noreferrer">
                Library Page ↗
              </a>
              ${
                item.isDemo
                  ? `<button type="button" class="btn btn-ghost btn-sm" data-mark-ready="${esc(item.id)}">Simulate Ready</button>`
                  : ''
              }
              <button type="button" class="btn btn-danger-ghost btn-sm" data-cancel-hold="${esc(item.id)}">
                Cancel Hold
              </button>
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  container.querySelectorAll('[data-cancel-hold]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      btn.textContent = 'Cancelling…';
      try {
        await api(`/api/holds/${encodeURIComponent(btn.dataset.cancelHold)}`, { method: 'DELETE' });
        showToast('Hold cancelled.');
        await loadDashboard();
      } catch (err) {
        btn.disabled = false;
        btn.textContent = 'Cancel Hold';
        showToast(err.message);
      }
    });
  });

  container.querySelectorAll('[data-mark-ready]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await api(`/api/holds/${encodeURIComponent(btn.dataset.markReady)}`, {
          method: 'PATCH',
          body: { status: 'ready' },
        });
        showToast('Moved to Ready for Pickup!');
        await loadDashboard();
      } catch (err) {
        showToast(err.message);
      }
    });
  });
}

/* ==========================================================================
   TAB 4: MILESTONES (Kids Badges + Parent Stats + Finished Books History)
   ========================================================================== */

function computeKidsMilestones(logEntries) {
  const finishedSet = new Set(['loved', 'liked', 'skip', 'read']);
  const kidFinished = logEntries.filter((b) => finishedSet.has(b.status) && !isParentReader(b.reader));
  const kidLoved = kidFinished.filter((b) => b.status === 'loved');

  const nowMonth = new Date().toISOString().slice(0, 7);
  const thisMonthCount = kidFinished.filter((b) => String(b.date || '').startsWith(nowMonth)).length;

  const countTheme = (regex) =>
    kidFinished.filter((b) => regex.test(`${b.theme || ''} ${b.title || ''} ${b.notes || ''}`)).length;

  const funnyCount = countTheme(/funny|silly|humor|laugh|taco|warrior|pigeon/i);
  const dinoAnimalCount = countTheme(/animal|dino|dragon|monkey|dog|cat|bear|owl/i);
  const vehicleCount = countTheme(/truck|train|construction|go|car|bus|bicycle|plane/i);
  const totalFinished = kidFinished.length;

  const badges = [
    {
      id: 'b_1',
      emoji: '🐛',
      name: 'First Werm',
      desc: 'Finish your very 1st library book!',
      current: totalFinished,
      target: 1,
    },
    {
      id: 'b_5',
      emoji: '🖐️',
      name: 'High-Five Reader',
      desc: 'Finish 5 books together!',
      current: totalFinished,
      target: 5,
    },
    {
      id: 'b_10',
      emoji: '⭐',
      name: 'Storytime Star',
      desc: 'Finish 10 library books!',
      current: totalFinished,
      target: 10,
    },
    {
      id: 'b_25',
      emoji: '🧭',
      name: 'Library Explorer',
      desc: 'Finish 25 books on your journey!',
      current: totalFinished,
      target: 25,
    },
    {
      id: 'b_50',
      emoji: '🏆',
      name: 'Golden Bookwerm',
      desc: 'Finish 50 awesome books!',
      current: totalFinished,
      target: 50,
    },
    {
      id: 'b_100',
      emoji: '👑',
      name: '100-Book Club',
      desc: 'Legendary 100 finished books!',
      current: totalFinished,
      target: 100,
    },
    {
      id: 'b_heart',
      emoji: '❤️',
      name: 'Heart Collector',
      desc: 'Find 5 all-time Loved ❤️ favorites!',
      current: kidLoved.length,
      target: 5,
    },
    {
      id: 'b_funny',
      emoji: '😄',
      name: 'Giggle Box',
      desc: 'Finish 3 Funny & Silly stories!',
      current: funnyCount,
      target: 3,
    },
    {
      id: 'b_critter',
      emoji: '🦕',
      name: 'Dino & Critter Pal',
      desc: 'Finish 3 Animal or Dino adventures!',
      current: dinoAnimalCount,
      target: 3,
    },
    {
      id: 'b_trucks',
      emoji: '🚜',
      name: 'Big Rig Reader',
      desc: 'Finish 3 Truck, Train, or Vehicle books!',
      current: vehicleCount,
      target: 3,
    },
  ].map((b) => ({
    ...b,
    earned: b.current >= b.target,
  }));

  const countLadder = [
    { target: 1, label: '🐛 First Werm' },
    { target: 5, label: '🖐️ High-Five Reader' },
    { target: 10, label: '⭐ Storytime Star' },
    { target: 25, label: '🧭 Library Explorer' },
    { target: 50, label: '🏆 Golden Bookwerm' },
    { target: 100, label: '👑 100-Book Club' },
  ];
  const nextRung = countLadder.find((r) => totalFinished < r.target) || countLadder[countLadder.length - 1];
  const prevTarget =
    countLadder.slice(0, countLadder.indexOf(nextRung)).pop()?.target || 0;
  const pct =
    totalFinished >= 100
      ? 100
      : Math.max(6, Math.min(100, Math.round(((totalFinished - prevTarget) / (nextRung.target - prevTarget)) * 100)));

  return {
    totalFinished,
    lovedCount: kidLoved.length,
    thisMonthCount,
    earnedCount: badges.filter((b) => b.earned).length,
    totalBadges: badges.length,
    badges,
    nextRung,
    booksRemainingToNext: Math.max(0, nextRung.target - totalFinished),
    progressPct: pct,
  };
}

function renderMilestoneAcResults() {
  const container = document.getElementById('milestone-search-results');
  const q = document.getElementById('milestone-search-input')?.value.trim() || '';
  if (!container) return;

  if (q.length < 2) {
    container.innerHTML = `<p class="meta-caption">Search above to log any finished book toward your Milestones!</p>`;
    return;
  }

  if (state.milestoneAcResults.length === 0) {
    container.innerHTML = `<p class="meta-caption">No matches found for “${esc(q)}”.</p>`;
    return;
  }

  container.innerHTML = state.milestoneAcResults
    .map(
      (book, idx) => `
      <div class="autocomplete-item">
        ${clickableCoverMarkup(book, 'book-cover-xs')}
        <div class="book-info">
          <div class="book-title" style="font-size:0.9rem;">${esc(book.title)}</div>
          <div class="meta-caption">${esc(book.author || '')}</div>
        </div>
        <div>
          <button type="button" class="btn btn-primary btn-sm" data-pick-milestone-ac="${idx}">Log Book</button>
        </div>
      </div>
    `
    )
    .join('');

  container.querySelectorAll('[data-pick-milestone-ac]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const book = state.milestoneAcResults[Number(btn.dataset.pickMilestoneAc)];
      if (!book) return;
      const reader = document.getElementById('milestone-picker-reader')?.value || '4-Year-Old';
      const status = document.getElementById('milestone-picker-status')?.value || 'loved';
      optimisticAddBook({
        title: book.title,
        author: book.author,
        reader,
        status,
        source: 'Logged in Milestones',
        theme: isParentReader(reader)
          ? 'Grown-Up Read'
          : book.format === 'Graphic Novel'
            ? 'Early Graphic Novels'
            : 'Picture Book',
        coverUrl: book.coverUrl,
        catalogUrl: book.catalogUrl,
        bibId: book.bibId,
      });
      showToast(`Logged “${book.title}” to Milestones! 🎉`);
      const input = document.getElementById('milestone-search-input');
      if (input) input.value = '';
      state.milestoneAcResults = [];
      renderMilestoneAcResults();
    });
  });
}

async function runMilestoneAutocomplete(query) {
  const clean = String(query || '').trim();
  const container = document.getElementById('milestone-search-results');
  if (clean.length < 2) {
    state.milestoneAcResults = [];
    renderMilestoneAcResults();
    return;
  }
  const reader = document.getElementById('milestone-picker-reader')?.value || '4-Year-Old';
  const seq = ++state.milestoneAcSeq;
  if (container) container.innerHTML = `<p class="meta-caption">Searching “${esc(clean)}”…</p>`;
  try {
    const data = await api(
      `/api/catalog/autocomplete?q=${encodeURIComponent(clean)}&reader=${encodeURIComponent(reader)}`
    );
    if (seq !== state.milestoneAcSeq) return;
    state.milestoneAcResults = data.results || [];
    renderMilestoneAcResults();
  } catch (err) {
    if (seq !== state.milestoneAcSeq) return;
    if (container) container.innerHTML = `<p class="form-error">${esc(err.message)}</p>`;
  }
}

function renderMilestonesView(d) {
  const heroEl = document.getElementById('milestones-hero-card');
  const badgesGrid = document.getElementById('milestones-badges-grid');
  const unlockedLabel = document.getElementById('badges-unlocked-label');
  const booksList = document.getElementById('milestones-books-list');
  const historyCount = document.getElementById('milestones-history-count');
  if (!heroEl || !badgesGrid || !booksList || !d) return;

  const childName = getChildName();
  const log = d.bookLog || [];
  const stats = computeKidsMilestones(log);

  const goalText =
    stats.booksRemainingToNext === 0
      ? `🎉 Amazing! ${childName} unlocked the 100-Book Club!`
      : `${stats.booksRemainingToNext} more ${stats.booksRemainingToNext === 1 ? 'book' : 'books'} to unlock ${stats.nextRung.label}!`;

  heroEl.innerHTML = `
    <div class="milestones-hero-top">
      <div class="milestones-kid-headline">
        <div class="milestones-mascot-bubble" aria-hidden="true">🐛</div>
        <div>
          <h2 class="milestones-kid-title">${esc(childName)}’s Reading Adventure</h2>
          <p class="milestones-next-goal">${esc(goalText)}</p>
        </div>
      </div>
      <span class="tag tag-available">${stats.totalFinished} / ${stats.nextRung.target} books</span>
    </div>
    <div class="milestone-progress-track" role="progressbar" aria-valuenow="${stats.progressPct}" aria-valuemin="0" aria-valuemax="100">
      <div class="milestone-progress-fill" style="width:${stats.progressPct}%"></div>
    </div>
    <div class="milestone-stats-grid">
      <div class="milestone-stat-card">
        <span class="milestone-stat-num">${stats.totalFinished}</span>
        <span class="milestone-stat-label">Books Finished</span>
      </div>
      <div class="milestone-stat-card">
        <span class="milestone-stat-num">${stats.lovedCount}</span>
        <span class="milestone-stat-label">Loved Favorites ❤️</span>
      </div>
      <div class="milestone-stat-card">
        <span class="milestone-stat-num">${stats.earnedCount} / ${stats.totalBadges}</span>
        <span class="milestone-stat-label">Badges Earned 🏅</span>
      </div>
      <div class="milestone-stat-card">
        <span class="milestone-stat-num">${stats.thisMonthCount}</span>
        <span class="milestone-stat-label">Finished This Month</span>
      </div>
    </div>
  `;

  if (unlockedLabel) {
    unlockedLabel.textContent = `${stats.earnedCount} of ${stats.totalBadges} unlocked`;
  }

  badgesGrid.innerHTML = stats.badges
    .map(
      (b) => `
      <div class="badge-card ${b.earned ? 'earned' : 'locked'}">
        <div class="badge-emoji" aria-hidden="true">${b.emoji}</div>
        <div class="badge-name">${esc(b.name)}</div>
        <div class="badge-desc">${esc(b.desc)}</div>
        <span class="badge-pill">
          ${b.earned ? 'Unlocked ✓' : `${Math.min(b.current, b.target)} / ${b.target}`}
        </span>
      </div>
    `
    )
    .join('');

  const hiddenChip = document.getElementById('chip-milestone-hidden');
  const dismissedItems = log.filter((b) => b.status === 'dismissed');
  if (hiddenChip) {
    hiddenChip.textContent =
      dismissedItems.length > 0 ? `Hidden ✕ (${dismissedItems.length})` : 'Hidden ✕';
    hiddenChip.classList.toggle('hidden', dismissedItems.length === 0 && state.milestoneFilter !== 'dismissed');
  }

  // History list: finished + didnt_read books (plus dismissed ONLY when viewing Hidden ✕ filter)
  const milestoneStatuses = new Set(['loved', 'liked', 'skip', 'didnt_read', 'read', 'dismissed']);
  const allHistory = log.filter((b) => milestoneStatuses.has(b.status));
  const filteredHistory = allHistory.filter((entry) => {
    if (state.milestoneFilter === 'dismissed') return entry.status === 'dismissed';
    if (entry.status === 'dismissed') return false;
    if (state.milestoneFilter === 'parents') return isParentReader(entry.reader);
    if (state.milestoneFilter === 'finished') {
      return entry.status !== 'didnt_read' && !isParentReader(entry.reader);
    }
    if (state.milestoneFilter === 'loved') return entry.status === 'loved';
    if (state.milestoneFilter === 'liked') return entry.status === 'liked' || entry.status === 'read';
    if (state.milestoneFilter === 'skip') return entry.status === 'skip';
    if (state.milestoneFilter === 'didnt_read') return entry.status === 'didnt_read';
    return true;
  });

  if (historyCount) {
    historyCount.textContent = `${filteredHistory.length} ${filteredHistory.length === 1 ? 'book' : 'books'}`;
  }

  if (filteredHistory.length === 0) {
    booksList.innerHTML = `
      <div class="empty-state">
        <h3>No books in this filter yet</h3>
        <p>${
          state.milestoneFilter === 'dismissed'
            ? 'No hidden suggestions right now.'
            : 'Rate books on your Hold Shelf after reading (or use “+ Log a Book We Already Read” above) to build your Milestones!'
        }</p>
      </div>
    `;
    return;
  }

  booksList.innerHTML = filteredHistory
    .map((entry) => {
      const badge = formatStatusBadge(entry.status);
      const isParent = isParentReader(entry.reader);
      return `
        <article class="log-card no-checkbox">
          ${clickableCoverMarkup(entry, 'book-cover-sm', entry.id)}
          <div class="book-info">
            <h3 class="book-title">
              <button
                type="button"
                class="book-title-btn"
                data-open-book="1"
                data-bib-id="${esc(entry.bibId || '')}"
                data-book-title="${esc(entry.title)}"
                data-book-author="${esc(entry.author || '')}"
              >
                ${esc(entry.title)}
              </button>
            </h3>
            <p class="book-author">
              ${
                entry.author
                  ? `<button type="button" class="book-author-btn" data-open-author="${esc(entry.author)}">${esc(entry.author)}</button>`
                  : 'Author not listed'
              }
            </p>
            <div class="book-badges">
              <span class="tag ${badge.cls}">${esc(badge.text)}</span>
              ${isParent ? `<span class="tag tag-reader">Grown-Ups</span>` : ''}
              ${entry.theme ? `<span class="tag">${esc(entry.theme)}</span>` : ''}
            </div>
            ${entry.notes ? `<p class="log-note">${esc(entry.notes)}</p>` : ''}
          </div>
          <div class="log-card-actions">
            <select
              class="pile-sort-select"
              data-change-milestone-status="${esc(entry.id)}"
              aria-label="Change rating for ${esc(entry.title)}"
            >
              <option value="loved" ${entry.status === 'loved' ? 'selected' : ''}>❤️ Loved</option>
              <option value="liked" ${entry.status === 'liked' || entry.status === 'read' ? 'selected' : ''}>👍 Liked</option>
              <option value="skip" ${entry.status === 'skip' ? 'selected' : ''}>👎 Disliked</option>
              <option value="didnt_read" ${entry.status === 'didnt_read' ? 'selected' : ''}>⏭️ Didn’t Read</option>
              ${entry.status === 'dismissed' ? `<option value="dismissed" selected>✕ Hidden Suggestion</option>` : ''}
              <option value="to_borrow">↩ Move to Book Pile</option>
            </select>
            <button
              type="button"
              class="btn btn-danger-ghost btn-sm"
              data-milestone-remove="${esc(entry.id)}"
              title="${entry.status === 'dismissed' ? 'Un-hide book' : 'Delete entry'}"
            >
              ${entry.status === 'dismissed' ? 'Un-hide' : '✕'}
            </button>
          </div>
        </article>
      `;
    })
    .join('');

  booksList.querySelectorAll('[data-change-milestone-status]').forEach((sel) => {
    sel.addEventListener('change', () => {
      optimisticSetBookStatus(sel.dataset.changeMilestoneStatus, sel.value);
    });
  });

  booksList.querySelectorAll('[data-milestone-remove]').forEach((btn) => {
    btn.addEventListener('click', () => {
      optimisticDeleteBook(btn.dataset.milestoneRemove);
    });
  });
}

/* ==========================================================================
   Book, Series & Author Deep-Dive Sheet
   ========================================================================== */

function closeBookExplorer() {
  document.getElementById('book-detail-overlay')?.classList.add('hidden');
  document.body.style.overflow = '';
  state.detailHistory = [];
  state.currentDetailData = null;
}

async function openBookExplorer({ bibId = '', title = '', author = '', initialTab = '' }, pushHistory = true) {
  const overlay = document.getElementById('book-detail-overlay');
  const body = document.getElementById('book-detail-body');
  const backBtn = document.getElementById('btn-detail-back');
  const topLabel = document.getElementById('detail-topbar-label');
  if (!overlay || !body) return;

  if (pushHistory && state.currentDetailData) {
    state.detailHistory.push({
      data: state.currentDetailData,
      tab: state.activeDetailTab,
    });
  }

  overlay.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  backBtn?.classList.toggle('hidden', state.detailHistory.length === 0);
  if (topLabel) {
    topLabel.textContent = !title && author ? `Books by ${author}` : 'Book Details & Series';
  }
  body.innerHTML = `<p class="meta-caption" style="padding:20px 4px;">Loading book details, series &amp; similar stories…</p>`;

  try {
    const params = new URLSearchParams();
    if (bibId) params.set('bibId', bibId);
    if (title) params.set('title', title);
    if (author) params.set('author', author);
    const data = await api(`/api/catalog/book-details?${params.toString()}`);
    state.currentDetailData = data;

    if (initialTab) {
      state.activeDetailTab = initialTab;
    } else if (data.mode === 'author') {
      state.activeDetailTab = 'author';
    } else if ((data.seriesBooks || []).length > 0) {
      state.activeDetailTab = 'series';
    } else if ((data.similarBooks || []).length > 0) {
      state.activeDetailTab = 'similar';
    } else {
      state.activeDetailTab = 'author';
    }

    renderBookExplorerBody();
  } catch (err) {
    body.innerHTML = `<div class="empty-state"><h3>Couldn’t load book details</h3><p>${esc(err.message)}</p></div>`;
  }
}

function renderBookExplorerBody() {
  const body = document.getElementById('book-detail-body');
  const backBtn = document.getElementById('btn-detail-back');
  const data = state.currentDetailData;
  if (!body || !data) return;

  backBtn?.classList.toggle('hidden', state.detailHistory.length === 0);

  const book = data.book || {};
  const existing = findLoggedEntryByTitle(book.title);
  const seriesCount = (data.seriesBooks || []).length;
  const authorCount = (data.authorBooks || []).length;
  const similarCount = (data.similarBooks || []).length;

  let activeList = data.similarBooks || [];
  if (state.activeDetailTab === 'series') activeList = data.seriesBooks || [];
  else if (state.activeDetailTab === 'author') activeList = data.authorBooks || [];

  const availBadge = book.onShelfAtMain
    ? `<span class="tag tag-available">✓ On shelf at Main${book.availableCopies ? ` (${book.availableCopies})` : ''}</span>`
    : book.status === 'AVAILABLE'
      ? `<span class="tag tag-shelf">Ships free to Main</span>`
      : book.status === 'CHECKED_OUT'
        ? `<span class="tag tag-transit">Waitlist (${book.holdsCount || 0} holds)</span>`
        : '';

  const ratingBadge =
    book.rating && book.rating > 0
      ? `<span class="tag tag-rating">★ ${book.rating.toFixed(1)} (${book.ratingCount || 0} ratings)</span>`
      : '';

  const callBadge = book.callNumber ? `<span class="tag">Shelf Call #: ${esc(book.callNumber)}</span>` : '';

  const inPile = existing?.status === 'to_borrow';

  const heroHtml =
    data.mode === 'author'
      ? `
        <div class="card-surface" style="padding:14px 16px;">
          <h2 id="detail-modal-title" class="detail-title">Books by ${esc(book.author)}</h2>
          <p class="meta-caption" style="margin-top:4px;">
            Physical children’s books at San Mateo Public Library — tap any book to add to your Book Pile or place a hold.
          </p>
        </div>
      `
      : `
        <div class="detail-hero">
          ${coverMarkup(book.coverUrl, book.title || 'Book', 'book-cover-lg', book.author || '')}
          <div class="book-info">
            <h2 id="detail-modal-title" class="detail-title">${esc(book.title)}</h2>
            <p class="book-author" style="margin-top:4px;">
              ${
                book.author
                  ? `<button type="button" class="book-author-btn" data-detail-switch-tab="author">By ${esc(book.author)} (see all ${authorCount}) →</button>`
                  : ''
              }
              ${book.year ? ` · ${esc(book.year)}` : ''}
            </p>
            <div class="book-badges">
              ${availBadge}
              ${ratingBadge}
              ${callBadge}
              ${data.seriesName ? `<span class="tag tag-source">Series: ${esc(data.seriesName)}</span>` : ''}
            </div>
            ${book.description ? `<p class="detail-desc">${esc(book.description)}</p>` : ''}
            <div class="detail-actions">
              <button type="button" class="btn btn-primary btn-sm" id="btn-detail-addpile" ${inPile ? 'disabled' : ''}>
                ${inPile ? '✓ In Book Pile' : '+ Book Pile'}
              </button>
              <button type="button" class="btn btn-secondary btn-sm" id="btn-detail-reserve">
                Place Hold
              </button>
              ${
                existing
                  ? `<button type="button" class="btn btn-danger-ghost btn-sm" id="btn-detail-remove">Remove</button>`
                  : `<button type="button" class="btn btn-sm btn-hide-pick" id="btn-detail-dismiss" title="Hide permanently from suggested books">✕ Hide</button>`
              }
            </div>
            <div style="margin-top:12px; padding-top:10px; border-top:1px solid var(--border-warm);">
              <span class="meta-caption" style="display:block; margin-bottom:6px;">Already read this book? Log for Milestones:</span>
              <div class="rental-rate-bar" style="margin-top:0;">
                <button type="button" class="rental-rate-btn loved ${existing?.status === 'loved' ? 'active' : ''}" data-detail-rate="loved">❤️ Loved</button>
                <button type="button" class="rental-rate-btn ${existing?.status === 'liked' ? 'active' : ''}" data-detail-rate="liked">👍 Liked</button>
                <button type="button" class="rental-rate-btn ${existing?.status === 'skip' ? 'active' : ''}" data-detail-rate="skip">👎 Disliked</button>
                <button type="button" class="rental-rate-btn ${existing?.status === 'didnt_read' ? 'active' : ''}" data-detail-rate="didnt_read">⏭️ Didn’t Read</button>
              </div>
            </div>
          </div>
        </div>
      `;

  const tabsHtml =
    data.mode === 'author'
      ? ''
      : `
        <div class="detail-tabs" role="tablist">
          <button type="button" class="aisle-chip ${state.activeDetailTab === 'series' ? 'active' : ''}" data-detail-tab="series">
            More in Series (${seriesCount})
          </button>
          <button type="button" class="aisle-chip ${state.activeDetailTab === 'author' ? 'active' : ''}" data-detail-tab="author">
            More by ${esc(book.author ? book.author.split(' ')[0] : 'Author')} (${authorCount})
          </button>
          <button type="button" class="aisle-chip ${state.activeDetailTab === 'similar' ? 'active' : ''}" data-detail-tab="similar">
            Similar Books (${similarCount})
          </button>
        </div>
      `;

  const shelfHtml =
    activeList.length === 0
      ? `<p class="meta-caption" style="padding:12px 4px;">No additional titles in this tab—check one of the other tabs above!</p>`
      : `
        <div class="detail-shelf-grid">
          ${activeList
            .map((item, idx) => {
              const inLog = findLoggedEntryByTitle(item.title);
              const miniAvail = item.onShelfAtMain
                ? `<span class="tag tag-available">✓ On shelf</span>`
                : item.status === 'AVAILABLE'
                  ? `<span class="tag tag-shelf">Available</span>`
                  : `<span class="tag">Waitlist</span>`;
              return `
                <div class="detail-mini-card">
                  ${clickableCoverMarkup(item, 'book-cover-sm')}
                  <div class="book-info">
                    <button
                      type="button"
                      class="book-title-btn"
                      style="font-size:0.88rem;"
                      data-open-book="1"
                      data-bib-id="${esc(item.bibId || '')}"
                      data-book-title="${esc(item.title)}"
                      data-book-author="${esc(item.author || '')}"
                    >
                      ${esc(item.title)}
                    </button>
                    <div class="meta-caption">${esc(item.author || '')}</div>
                    <div class="book-badges" style="margin-top:4px;">
                      ${miniAvail}
                      ${item.rating ? `<span class="tag tag-rating">★ ${item.rating.toFixed(1)}</span>` : ''}
                    </div>
                  </div>
                  <div>
                    <button
                      type="button"
                      class="btn btn-secondary btn-sm"
                      data-detail-mini-add="${idx}"
                      ${inLog ? 'disabled' : ''}
                    >
                      ${inLog ? '✓' : '+ Pile'}
                    </button>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      `;

  body.innerHTML = `${heroHtml}${tabsHtml}${shelfHtml}`;

  body.querySelectorAll('[data-detail-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeDetailTab = btn.dataset.detailTab;
      renderBookExplorerBody();
    });
  });

  body.querySelector('[data-detail-switch-tab]')?.addEventListener('click', () => {
    state.activeDetailTab = 'author';
    renderBookExplorerBody();
  });

  document.getElementById('btn-detail-addpile')?.addEventListener('click', () => {
    showToast(`Added “${book.title}” to your Book Pile!`);
    optimisticAddBook({
      title: book.title,
      author: book.author,
      status: 'to_borrow',
      source: 'From Discover',
      theme: book.format === 'Graphic Novel' ? 'Early Graphic Novels' : 'Picture Book',
      coverUrl: book.coverUrl,
      catalogUrl: book.catalogUrl,
      bibId: book.bibId,
      onShelfAtMain: book.onShelfAtMain,
      availableCopies: book.availableCopies,
      holdsCount: book.holdsCount,
      rating: book.rating,
    });
    renderBookExplorerBody();
  });

  document.getElementById('btn-detail-reserve')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Placing Hold…';
    try {
      const cardId = getActiveCardId();
      const res = await api('/api/holds/place', {
        method: 'POST',
        body: {
          title: book.title,
          author: book.author,
          format: book.format || 'Picture Book',
          coverUrl: book.coverUrl,
          bibId: book.bibId,
          catalogUrl: book.catalogUrl,
          cardId,
        },
      });
      btn.textContent = '✓ On Hold';
      showToast(res.message || `Placed hold on “${book.title}”!`);
      await loadDashboard();
    } catch (err) {
      btn.disabled = false;
      btn.textContent = 'Place Hold';
      showToast(err.message, err.fallbackUrl ? { url: err.fallbackUrl, label: 'Open library catalog' } : null);
    }
  });

  document.getElementById('btn-detail-dismiss')?.addEventListener('click', () => {
    const idxInDiscover = state.discoverResults.findIndex(
      (b) => normalizeTitleLocal(b.title) === normalizeTitleLocal(book.title)
    );
    if (idxInDiscover >= 0) {
      dismissSuggestedBookAt(idxInDiscover);
    } else {
      optimisticAddBook({
        title: book.title,
        author: book.author,
        status: 'dismissed',
        source: 'Hidden Suggestion',
        theme: book.format === 'Graphic Novel' ? 'Early Graphic Novels' : 'Picture Book',
        coverUrl: book.coverUrl,
        catalogUrl: book.catalogUrl,
        bibId: book.bibId,
      });
      showToast(`Hidden “${book.title}” from suggestions.`);
    }
    closeBookExplorer();
  });

  body.querySelectorAll('[data-detail-rate]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = btn.dataset.detailRate;
      optimisticAddBook({
        title: book.title,
        author: book.author,
        status: val,
        source: 'Logged in Milestones',
        theme: book.format === 'Graphic Novel' ? 'Early Graphic Novels' : 'Picture Book',
        coverUrl: book.coverUrl,
        catalogUrl: book.catalogUrl,
        bibId: book.bibId,
      });
      showToast(`Saved “${book.title}” to Milestones! 🎉`);
      renderBookExplorerBody();
    });
  });

  document.getElementById('btn-detail-remove')?.addEventListener('click', () => {
    if (existing) {
      optimisticDeleteBook(existing.id);
      closeBookExplorer();
    }
  });

  body.querySelectorAll('[data-detail-mini-add]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = activeList[Number(btn.dataset.detailMiniAdd)];
      if (!item) return;
      btn.textContent = '✓';
      btn.disabled = true;
      showToast(`Added “${item.title}” to your Book Pile!`);
      optimisticAddBook({
        title: item.title,
        author: item.author,
        status: 'to_borrow',
        source: 'From Discover',
        theme: item.format === 'Graphic Novel' ? 'Early Graphic Novels' : 'Picture Book',
        coverUrl: item.coverUrl,
        catalogUrl: item.catalogUrl,
        bibId: item.bibId,
        onShelfAtMain: item.onShelfAtMain,
        availableCopies: item.availableCopies,
        holdsCount: item.holdsCount,
        rating: item.rating,
      });
    });
  });
}

/* ==========================================================================
   TAB 5: CARD & SETTINGS
   ========================================================================== */

function renderSettings(d) {
  const passcodeLine = document.getElementById('passcode-status-line');
  if (passcodeLine) {
    passcodeLine.innerHTML = d.passcodeEnabled
      ? `<strong>Family Passcode Gate:</strong> Active — protected by your family passcode.`
      : `<strong>Family Passcode Gate:</strong> Set <code>APP_PASSCODE</code> on Vercel before sharing your link.`;
  }

  const sheetUrlInput = document.getElementById('sheet-url-input');
  const openSheetLink = document.getElementById('open-google-sheet-link');
  if (sheetUrlInput && document.activeElement !== sheetUrlInput) {
    sheetUrlInput.value = d.settings.googleSheetUrl || '';
  }
  if (openSheetLink) {
    const cleanSheetUrl = safeUrl(d.settings.googleSheetUrl, '');
    if (cleanSheetUrl) {
      openSheetLink.href = cleanSheetUrl;
      openSheetLink.classList.remove('hidden');
    } else {
      openSheetLink.classList.add('hidden');
    }
  }

  const famName = document.getElementById('pref-family-name');
  const childNameInput = document.getElementById('pref-child-name');
  const prefSync = document.getElementById('pref-sync-mins');
  if (famName && document.activeElement !== famName) famName.value = d.settings.familyName || 'Our Family';
  if (childNameInput && document.activeElement !== childNameInput) {
    childNameInput.value = d.settings.childName || 'Liam';
  }
  if (prefSync) prefSync.value = String(d.settings.autoSyncMinutes ?? 30);

  const cardsList = document.getElementById('cards-list');
  if (cardsList) {
    cardsList.innerHTML = d.cards
      .map(
        (c) => `
        <div class="vault-card-row">
          <div class="vault-card-identity">
            <div class="card-avatar" style="background:${esc(safeColor(c.avatarColor))}">${esc(c.label.slice(0, 1).toUpperCase())}</div>
            <div>
              <strong>${esc(c.label)}</strong>
              <div class="meta-caption">
                ${esc(c.maskedCardNumber)} · Hold Shelf Name: <strong>${esc(c.shelfName)}</strong>
                ${c.lastSyncedAt ? ` · Synced ${esc(formatRelativeTime(c.lastSyncedAt))}` : ''}
              </div>
              ${c.lastSyncError ? `<div class="form-error">${esc(c.lastSyncError)}</div>` : ''}
            </div>
          </div>
          <div>
            ${
              !c.isDemo
                ? `<button type="button" class="btn btn-secondary btn-sm" data-sync-card="${esc(c.id)}">Sync</button>`
                : `<span class="tag">Preview Card</span>`
            }
            ${
              !c.fromEnv && !c.isDemo
                ? `<button type="button" class="btn btn-danger-ghost btn-sm" data-delete-card="${esc(c.id)}">Remove</button>`
                : ''
            }
          </div>
        </div>
      `
      )
      .join('');

    cardsList.querySelectorAll('[data-sync-card]').forEach((btn) => {
      btn.addEventListener('click', () => triggerSync(btn.dataset.syncCard));
    });
    cardsList.querySelectorAll('[data-delete-card]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('Remove this library card?')) return;
        await api(`/api/cards/${encodeURIComponent(btn.dataset.deleteCard)}`, { method: 'DELETE' });
        showToast('Card removed.');
        await loadDashboard();
      });
    });
  }

  const dir = document.getElementById('branch-directory');
  if (dir && d.branch) {
    const b = d.branch;
    const dotClass = b.live.isOpen ? (b.live.closingSoon ? 'closing' : 'open') : 'closed';
    dir.innerHTML = `
      <p><span class="status-dot-label ${dotClass}">${esc(b.live.statusLabel)} · ${esc(b.live.detail)}</span></p>
      <p><strong>Address:</strong> ${esc(b.address)}</p>
      <p><strong>Phone:</strong> ${esc(b.phone)}</p>
      <p><strong>Hours:</strong> ${esc(b.hoursSummary)}</p>
      <p><strong>Hold Shelf Tip:</strong> ${esc(b.pickupTip)}</p>
    `;
  }
}

/* ==========================================================================
   Server Sync Actions & Event Wiring
   ========================================================================== */

async function loadDashboard() {
  state.dashboard = await api('/api/dashboard');
  renderDashboard();
}

async function triggerSync(cardId = null) {
  if (state.isSyncing) return;
  state.isSyncing = true;
  const headerBtn = document.getElementById('btn-sync-header');
  headerBtn?.classList.add('spinning');
  if (headerBtn) headerBtn.disabled = true;

  try {
    const res = await api('/api/holds/sync', { method: 'POST', body: cardId ? { cardId } : {} });
    await loadDashboard();
    if (state.dashboard?.mode === 'demo') {
      showToast('Preview Mode active — connect your library card in Card for live Hold Shelf sync.');
    } else if (res.ok) {
      const total = res.results.reduce((acc, r) => acc + (r.syncedCount || 0), 0);
      showToast(`Synced ${total} ${total === 1 ? 'hold' : 'holds'} from San Mateo Main Library!`);
    } else {
      const firstErr = res.results.find((r) => !r.ok)?.error || 'Sync returned a library notice.';
      showToast(firstErr, { url: 'https://smplibrary.bibliocommons.com/v2/holds', label: 'Open SMPL Holds' });
    }
  } catch (err) {
    showToast(err.message);
  } finally {
    state.isSyncing = false;
    headerBtn?.classList.remove('spinning');
    if (headerBtn) headerBtn.disabled = false;
  }
}

async function triggerAvailabilityCheck(force = true) {
  if (state.isCheckingAvail) return;
  state.isCheckingAvail = true;
  const btn = document.getElementById('btn-check-main-avail');
  const orig = btn?.textContent;
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Checking Shelves…';
  }
  try {
    const res = await api('/api/log/check-availability', { method: 'POST', body: { force } });
    await loadDashboard();
    showToast(`Checked Main Library! ${res.onShelfMain} of your Book Pile titles are on the shelf right now.`);
  } catch (err) {
    showToast(err.message);
  } finally {
    state.isCheckingAvail = false;
    if (btn) {
      btn.disabled = false;
      btn.textContent = orig || 'Check Shelf Status';
    }
  }
}

async function triggerBatchReserve() {
  const ids = [...state.selectedPileIds];
  if (ids.length === 0) return;
  const btn = document.getElementById('btn-batch-reserve');
  if (btn) {
    btn.disabled = true;
    btn.textContent = `Placing ${ids.length}…`;
  }
  try {
    const cardId = getActiveCardId();
    const res = await api('/api/holds/place-batch', { method: 'POST', body: { logIds: ids, cardId } });
    state.selectedPileIds.clear();
    await loadDashboard();
    showToast(res.message || `Placed holds on ${res.succeeded} books!`);
    if (res.succeeded > 0) switchView('holds');
  } catch (err) {
    showToast(err.message, err.fallbackUrl ? { url: err.fallbackUrl, label: 'Open SMPL' } : null);
  } finally {
    if (btn) btn.disabled = false;
    updateBatchBar();
  }
}

async function triggerSheetSync() {
  try {
    const res = await api('/api/sheets/sync', { method: 'POST', body: {} });
    await loadDashboard();
    showToast(`Google Sheet synced (${res.total} saved items)!`);
  } catch (err) {
    showToast(err.message);
  }
}

function wireEvents() {
  // Delegated CSP-compliant self-healing for broken or 1x1 placeholder book cover images
  document.addEventListener(
    'error',
    (e) => {
      const img = e.target;
      if (img instanceof HTMLImageElement && img.dataset.coverTitle !== undefined) {
        healBookCover(img);
      }
    },
    true
  );

  document.addEventListener(
    'load',
    (e) => {
      const img = e.target;
      if (
        img instanceof HTMLImageElement &&
        img.dataset.coverTitle !== undefined &&
        (img.naturalWidth < 20 || img.naturalHeight < 20)
      ) {
        healBookCover(img);
      }
    },
    true
  );

  // Delegated navigation + Book & Author Details Sheet clicks
  document.addEventListener('click', (e) => {
    const bookBtn = e.target.closest('[data-open-book]');
    if (bookBtn) {
      e.preventDefault();
      openBookExplorer({
        bibId: bookBtn.dataset.bibId || '',
        title: bookBtn.dataset.bookTitle || '',
        author: bookBtn.dataset.bookAuthor || '',
      });
      return;
    }

    const authorBtn = e.target.closest('[data-open-author]');
    if (authorBtn) {
      e.preventDefault();
      openBookExplorer({
        author: authorBtn.dataset.openAuthor || '',
        initialTab: 'author',
      });
      return;
    }

    const navTarget = e.target.closest('[data-nav]');
    if (navTarget) {
      e.preventDefault();
      switchView(navTarget.dataset.nav);
    }
  });

  // Detail modal close & back
  document.getElementById('btn-detail-close')?.addEventListener('click', closeBookExplorer);
  document.getElementById('book-detail-overlay')?.addEventListener('click', (e) => {
    if (e.target.id === 'book-detail-overlay') closeBookExplorer();
  });
  document.getElementById('btn-detail-back')?.addEventListener('click', () => {
    const prev = state.detailHistory.pop();
    if (!prev) return;
    state.currentDetailData = prev.data;
    state.activeDetailTab = prev.tab;
    renderBookExplorerBody();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeBookExplorer();
  });

  document.getElementById('btn-sync-header')?.addEventListener('click', () => triggerSync());
  document.getElementById('btn-sync-holds-view')?.addEventListener('click', () => triggerSync());
  document.getElementById('btn-sync-all-settings')?.addEventListener('click', () => triggerSync());
  document.getElementById('btn-check-main-avail')?.addEventListener('click', () => triggerAvailabilityCheck(true));
  document.getElementById('btn-batch-reserve')?.addEventListener('click', () => triggerBatchReserve());
  document.getElementById('btn-batch-clear')?.addEventListener('click', () => {
    state.selectedPileIds.clear();
    renderBookPileView(state.dashboard);
    updateBatchBar();
  });

  document.getElementById('btn-sync-sheet-settings')?.addEventListener('click', () => triggerSheetSync());

  // Book Pile Search-to-Add input + Reader toggle + Camera ISBN Scanner
  document.getElementById('log-search-input')?.addEventListener('input', (e) => {
    const val = e.target.value;
    if (autocompleteDebounce) clearTimeout(autocompleteDebounce);
    autocompleteDebounce = setTimeout(() => runBookLogAutocomplete(val), 250);
  });

  document.getElementById('log-picker-reader')?.addEventListener('change', () => {
    const val = document.getElementById('log-search-input')?.value.trim() || '';
    if (val.length >= 2) runBookLogAutocomplete(val);
  });

  document.getElementById('btn-scan-isbn')?.addEventListener('click', () => {
    const fileInput = document.getElementById('isbn-camera-input');
    if (fileInput) {
      fileInput.value = '';
      fileInput.click();
    }
  });

  document.getElementById('isbn-camera-input')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) handleIsbnImageFile(file);
  });

  // Book Pile Filter, Sort & Quick Search
  document.querySelectorAll('#pile-filters .chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      state.pileFilter = chip.dataset.pileFilter;
      document.querySelectorAll('#pile-filters .chip').forEach((c) => c.classList.toggle('active', c === chip));
      renderBookPileView(state.dashboard);
    });
  });

  document.getElementById('pile-sort-select')?.addEventListener('change', (e) => {
    state.pileSort = e.target.value;
    renderBookPileView(state.dashboard);
  });

  document.getElementById('pile-quick-filter')?.addEventListener('input', (e) => {
    state.pileSearchText = e.target.value;
    renderBookPileView(state.dashboard);
  });

  // Manual fallback Add to Book Pile
  document.getElementById('log-add-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = document.getElementById('log-title').value.trim();
    if (!title) return;
    const author = document.getElementById('log-author').value.trim();
    const reader = document.getElementById('log-reader')?.value || '4-Year-Old';
    const theme = document.getElementById('log-theme').value;
    const notes = document.getElementById('log-notes').value.trim();
    e.target.reset();
    applyChildPersonalization(getChildName());
    showToast(`Added “${title}” to your Book Pile!`);
    await optimisticAddBook({
      title,
      author,
      reader,
      status: 'to_borrow',
      source: 'Added by Us',
      theme,
      notes,
    });
  });

  document.getElementById('csv-import-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = document.getElementById('csv-import-text').value.trim();
    if (!text) return;
    try {
      const res = await api('/api/log/import-csv', { method: 'POST', body: { csv: text } });
      document.getElementById('csv-import-text').value = '';
      showToast(`Imported ${res.added} books into your Book Pile!`);
      await loadDashboard();
    } catch (err) {
      showToast(err.message);
    }
  });

  // Milestones Search-to-Log + Filter chips
  document.getElementById('milestone-search-input')?.addEventListener('input', (e) => {
    const val = e.target.value;
    if (milestoneAcDebounce) clearTimeout(milestoneAcDebounce);
    milestoneAcDebounce = setTimeout(() => runMilestoneAutocomplete(val), 250);
  });

  document.getElementById('milestone-picker-reader')?.addEventListener('change', () => {
    const val = document.getElementById('milestone-search-input')?.value.trim() || '';
    if (val.length >= 2) runMilestoneAutocomplete(val);
  });

  document.querySelectorAll('#milestone-filters .chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      state.milestoneFilter = chip.dataset.milestoneFilter;
      document.querySelectorAll('#milestone-filters .chip').forEach((c) => c.classList.toggle('active', c === chip));
      renderMilestonesView(state.dashboard);
    });
  });

  // Discover events
  document.querySelectorAll('[data-discover-mode]').forEach((btn) => {
    btn.addEventListener('click', () => switchDiscoverMode(btn.dataset.discoverMode));
  });
  document.getElementById('toggle-main-only')?.addEventListener('change', (e) => {
    state.mainOnly = e.target.checked;
    loadCurrentDiscoverMode();
  });
  document.getElementById('toggle-hide-read')?.addEventListener('change', (e) => {
    state.hideRead = e.target.checked;
    loadCurrentDiscoverMode();
  });
  document.getElementById('btn-shuffle-picks')?.addEventListener('click', () => {
    if (state.discoverMode === 'foryou') {
      state.forYouOffset += 1;
      loadForYouPicks({ isShowMore: true });
    } else if (state.discoverMode === 'newfinds') {
      state.newFindsPage = (state.newFindsPage % 5) + 1;
      loadNewFinds(state.newFindsPage);
    } else {
      state.aislePage = (state.aislePage % 6) + 1;
      loadCuratedAisle(state.activeAisle, state.aislePage);
    }
  });
  document.getElementById('similar-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    runSimilarSearch();
  });
  document.querySelectorAll('[data-similar-pick]').forEach((btn) => {
    btn.addEventListener('click', () => runSimilarSearch(btn.dataset.similarPick));
  });
  document.getElementById('catalog-search-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    runCatalogSearch();
  });
  for (const id of ['search-format-select', 'search-audience-select']) {
    document.getElementById(id)?.addEventListener('change', () => {
      if (document.getElementById('catalog-query')?.value.trim()) runCatalogSearch();
    });
  }

  // Settings forms
  document.getElementById('sheet-config-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const body = { googleSheetUrl: document.getElementById('sheet-url-input').value.trim() };
      const webhookVal = document.getElementById('sheet-webhook-input').value.trim();
      if (webhookVal) body.webhookUrl = webhookVal;
      await api('/api/sheets/config', { method: 'PUT', body });
      document.getElementById('sheet-webhook-input').value = '';
      showToast('Google Sheet backup saved!');
      await loadDashboard();
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById('add-card-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('btn-save-card');
    btn.disabled = true;
    btn.textContent = 'Saving & Syncing…';
    try {
      const res = await api('/api/cards', {
        method: 'POST',
        body: {
          label: document.getElementById('card-label').value.trim(),
          shelfName: document.getElementById('card-shelf-name').value.trim(),
          cardNumber: document.getElementById('card-number').value.trim(),
          pin: document.getElementById('card-pin').value.trim(),
        },
      });
      e.target.reset();
      await loadDashboard();
      showToast(
        res.syncResult && !res.syncResult.ok
          ? `Card saved! Sync note: ${res.syncResult.error}`
          : 'Library card saved & synced with San Mateo Main Library!'
      );
    } catch (err) {
      showToast(err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Save Card & Sync Holds';
    }
  });

  document.getElementById('family-prefs-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/settings', {
        method: 'PUT',
        body: {
          familyName: document.getElementById('pref-family-name').value.trim(),
          childName: document.getElementById('pref-child-name')?.value.trim() || 'Liam',
          autoSyncMinutes: Number(document.getElementById('pref-sync-mins').value),
        },
      });
      showToast('Profile saved!');
      await loadDashboard();
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById('passcode-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = document.getElementById('passcode-input');
    const errEl = document.getElementById('passcode-error');
    errEl?.classList.add('hidden');
    try {
      await api('/api/auth/login', { method: 'POST', body: { passcode: input.value } });
      input.value = '';
      hidePasscodeLock();
      await loadDashboard();
      loadCurrentDiscoverMode();
    } catch (err) {
      if (errEl) {
        errEl.textContent = err.message;
        errEl.classList.remove('hidden');
      }
    }
  });
}

async function init() {
  wireEvents();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => reg.update().catch(() => {}))
      .catch(() => {});
  }

  // Respect URL hash (#holds, #pile, #milestones, #discover, #settings)
  const initialHash = window.location.hash.replace('#', '').trim();
  if (initialHash) {
    state.activeView = normalizeViewName(initialHash);
  }

  try {
    const auth = await api('/api/auth/status');
    if (auth.passcodeEnabled && !auth.authenticated) {
      showPasscodeLock();
      return;
    }
    await loadDashboard();
    switchView(state.activeView);
    if (state.activeView === 'discover') {
      loadCurrentDiscoverMode();
    }
  } catch (err) {
    if (err.message !== 'Family passcode required') {
      showToast('Unable to connect to Bookwerm server.');
    }
  }
}

init();
