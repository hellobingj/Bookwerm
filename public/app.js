/* ==========================================================================
   Bookwerm — San Mateo Main Library Family App Frontend (V2 Discovery)
   ========================================================================== */

const state = {
  dashboard: null,
  activeView: 'grab',
  discoverMode: 'foryou',
  activeAisle: 'funny_aloud',
  activeFeed: 'nyt_best',
  aislePage: 1,
  forYouOffset: 0,
  mainOnly: true,
  hideRead: true,
  logFilter: 'to_borrow',
  logSearchText: '',
  selectedLogIds: new Set(),
  discoverResults: [],
  discoverSourceLabel: '',
  autocompleteResults: [],
  autocompleteSeq: 0,
  detailHistory: [],
  currentDetailData: null,
  activeDetailTab: 'similar',
  isSyncing: false,
  isCheckingAvail: false,
  isScouting: false,
};

let toastTimer = null;
let autocompleteDebounce = null;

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
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // Reject malformed or unsafe scheme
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

function showToast(message, link = null) {
  const el = document.getElementById('toast');
  if (!el) return;
  if (toastTimer) clearTimeout(toastTimer);
  const cleanHref = link?.url ? safeUrl(link.url, '') : '';
  el.innerHTML =
    link && cleanHref
      ? `<span>${esc(message)}</span><a href="${esc(cleanHref)}" target="_blank" rel="noopener noreferrer">${esc(link.label)} ↗</a>`
      : `<span>${esc(message)}</span>`;
  el.classList.remove('hidden');
  toastTimer = setTimeout(() => el.classList.add('hidden'), link ? 6500 : 3200);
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
  if (diffDays === 0) return { label: `Pickup TODAY (${label})`, urgent: true };
  if (diffDays === 1) return { label: `Pickup by tomorrow (${label})`, urgent: true };
  if (diffDays <= 2) return { label: `Pickup by ${label} (${diffDays}d left)`, urgent: true };
  return { label: `Pickup by ${label}`, urgent: false };
}

function formatRelativeTime(iso) {
  if (!iso) return 'Not yet';
  const diffSec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 45) return 'just now';
  if (diffSec < 3600) return `${Math.round(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.round(diffSec / 3600)}h ago`;
  return `${Math.round(diffSec / 86400)}d ago`;
}

function formatLogStatusBadge(status) {
  const map = {
    to_borrow: { text: 'To Borrow', cls: 'tag-shelf' },
    on_hold: { text: 'On Hold', cls: 'tag-transit' },
    loved: { text: 'Loved ❤️', cls: 'tag-reason' },
    liked: { text: 'Liked 👍', cls: 'tag-available' },
    read: { text: 'Read', cls: '' },
    skip: { text: "Didn't Love", cls: '' },
  };
  return map[status] || { text: 'To Borrow', cls: '' };
}

async function healBookCover(imgEl) {
  if (!imgEl || !imgEl.isConnected) return;
  if (imgEl.dataset.healTried === '1') {
    const title = imgEl.dataset.coverTitle || 'Book';
    const sizeClass = imgEl.dataset.sizeClass || 'book-cover-sm';
    const div = document.createElement('div');
    div.className = `${sizeClass} cover-placeholder`;
    div.textContent = title.slice(0, 24);
    imgEl.replaceWith(div);
    return;
  }
  imgEl.dataset.healTried = '1';
  const title = imgEl.dataset.coverTitle || '';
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
  div.className = `${imgEl.dataset.sizeClass || 'book-cover-sm'} cover-placeholder`;
  div.textContent = title.slice(0, 24);
  imgEl.replaceWith(div);
}

function coverMarkup(coverUrl, title, sizeClass = 'book-cover-sm', author = '', logId = '') {
  const cleanSrc = safeUrl(coverUrl, '');
  if (cleanSrc) {
    return `<img class="${esc(sizeClass)}" src="${esc(cleanSrc)}" alt="Cover of ${esc(title)}" loading="lazy" data-cover-title="${esc(title)}" data-cover-author="${esc(author)}" data-log-id="${esc(logId)}" data-size-class="${esc(sizeClass)}" />`;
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
      title="Tap to see description, series & similar books"
    >
      ${coverMarkup(book.coverUrl, book.title, sizeClass, book.author, logId)}
    </button>
  `;
}

/* ==========================================================================
   Optimistic State Helpers (0ms UI Latency for Book Log!)
   ========================================================================== */

function findLoggedEntryByTitle(title) {
  const norm = normalizeTitleLocal(title);
  return (state.dashboard?.bookLog || []).find((b) => normalizeTitleLocal(b.title) === norm) || null;
}

function recomputeLocalSummary() {
  const d = state.dashboard;
  if (!d) return;
  const log = d.bookLog || [];
  d.summary.toBorrowCount = log.filter((b) => b.status === 'to_borrow').length;
  d.summary.lovedCount = log.filter((b) => b.status === 'loved' || b.status === 'liked').length;
  d.summary.onShelfAtMainCount = log.filter(
    (b) => b.status === 'to_borrow' && b.smplAvailability?.status === 'on_shelf_main'
  ).length;
  d.summary.logCount = log.length;

  for (const id of ['badge-desktop-log', 'badge-mobile-log']) {
    const el = document.getElementById(id);
    if (el) {
      el.textContent = String(d.summary.toBorrowCount);
      el.dataset.count = String(d.summary.toBorrowCount);
    }
  }
}

async function optimisticRateLog(id, requestedStatus) {
  const d = state.dashboard;
  if (!d) return;
  const entry = d.bookLog.find((b) => b.id === id);
  if (!entry) return;

  const prevStatus = entry.status;
  const nextStatus = prevStatus === requestedStatus ? 'to_borrow' : requestedStatus;
  entry.status = nextStatus;
  if (nextStatus !== 'to_borrow') state.selectedLogIds.delete(id);
  recomputeLocalSummary();
  renderBookLog(d);
  updateBatchBar();

  showToast(
    nextStatus === 'loved'
      ? `Marked “${entry.title}” as Loved ❤️`
      : nextStatus === 'skip'
        ? `Marked “${entry.title}” as Didn’t Love 👎`
        : `Moved “${entry.title}” back to To Borrow`
  );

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
    renderBookLog(d);
    showToast(`Couldn’t save change: ${err.message}`);
  }
}

async function optimisticAddBookToLog(payload) {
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
    source: payload.source || 'Added by Us',
    theme: payload.theme || 'Picture Book',
    notes: payload.notes || '',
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
  renderBookLog(d);
  renderAutocompleteResults();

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
      renderBookLog(d);
    }
    return res.entry;
  } catch (err) {
    d.bookLog = prevLog;
    recomputeLocalSummary();
    renderBookLog(d);
    renderAutocompleteResults();
    showToast(`Couldn’t save book: ${err.message}`);
    return null;
  }
}

async function optimisticDeleteLog(id) {
  const d = state.dashboard;
  if (!d) return;
  const idx = d.bookLog.findIndex((b) => b.id === id);
  if (idx === -1) return;
  const [removed] = d.bookLog.splice(idx, 1);
  state.selectedLogIds.delete(id);
  recomputeLocalSummary();
  renderBookLog(d);
  updateBatchBar();
  showToast(`Removed “${removed.title}” from Book Log.`);

  try {
    await api(`/api/log/${encodeURIComponent(id)}?title=${encodeURIComponent(removed.title)}`, {
      method: 'DELETE',
    });
  } catch (err) {
    d.bookLog.splice(idx, 0, removed);
    recomputeLocalSummary();
    renderBookLog(d);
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

function switchView(viewName) {
  state.activeView = viewName;
  document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
  document.getElementById(`view-${viewName}`)?.classList.add('active');

  document.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.nav === viewName);
  });

  if (viewName === 'discover' && state.discoverResults.length === 0) {
    loadCurrentDiscoverMode();
  }
  updateBatchBar();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ==========================================================================
   Rendering: Grab & Go Dashboard
   ========================================================================== */

function applyChildPersonalization(childName) {
  const tab = document.getElementById('tab-picked-for-child');
  if (tab) tab.textContent = `Picked for ${childName}`;

  const optPicker = document.getElementById('opt-picker-child');
  if (optPicker) optPicker.textContent = `For: ${childName} (Kids)`;

  const optManual = document.getElementById('opt-manual-child');
  if (optManual) optManual.textContent = `${childName} (Kids)`;

  const fySub = document.getElementById('foryou-subtitle');
  if (fySub) {
    fySub.textContent = `6 high-confidence unread picks matched to ${childName}’s ❤️ favorites via children’s librarian lists & award winners—zero spin-off clutter.`;
  }

  const discHero = document.getElementById('discover-hero-subtitle');
  if (discHero) {
    discHero.textContent = `Curated next reads for ${childName}, NYT & B&N winners, and librarian read-alikes—tap any book or author to explore series & similar titles.`;
  }

  const logSub = document.getElementById('log-subtitle-text');
  if (logSub) {
    logSub.textContent = `Vetted picks from NYT, B&N, Caldecott & ${childName}’s favorites (plus Parents’ own reads!). Tap any book or author to explore series & read-alikes.`;
  }
}

function renderDashboard() {
  const d = state.dashboard;
  if (!d) return;

  applyChildPersonalization(getChildName());

  const readyCount = d.summary.readyCount;
  const toBorrowCount = d.summary.toBorrowCount ?? d.summary.logCount ?? 0;
  for (const id of ['badge-desktop-ready', 'badge-mobile-ready']) {
    const el = document.getElementById(id);
    if (el) {
      el.textContent = String(readyCount);
      el.dataset.count = String(readyCount);
    }
  }
  for (const id of ['badge-desktop-log', 'badge-mobile-log']) {
    const el = document.getElementById(id);
    if (el) {
      el.textContent = String(toBorrowCount);
      el.dataset.count = String(toBorrowCount);
    }
  }

  document.getElementById('preview-banner')?.classList.toggle('hidden', d.mode !== 'demo');

  const grabSubtitle = document.getElementById('grab-subtitle');
  if (grabSubtitle) {
    if (readyCount > 0) {
      grabSubtitle.textContent = `${readyCount} ${readyCount === 1 ? 'book is' : 'books are'} waiting on the Main Library hold shelf for ${d.settings.familyName}. Walk in, grab, and go!`;
    } else if (d.summary.transitCount > 0) {
      grabSubtitle.textContent = `Nothing on the shelf yet—${d.summary.transitCount} ${d.summary.transitCount === 1 ? 'book is' : 'books are'} on the way to San Mateo Main.`;
    } else {
      grabSubtitle.textContent = `All caught up! Check Picked for ${getChildName()} or Book Log and 1-click reserve.`;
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
  renderWaitingHolds(d);
  renderBookLog(d);
  renderAisleChips(d.aisles || []);
  renderFeedChips(d.awardFeeds || []);
  renderSettings(d);
  populateCardSelector(d);
  updateBatchBar();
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
      readyHolds.length === 0 ? '0 ready' : `${remainingCount} left to grab · ${readyHolds.length} total`;
  }

  if (readyHolds.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <h3>No holds waiting on the Main Library shelf yet</h3>
        <p>Open Picked for ${esc(getChildName())} or your Book Log and 1-click reserve books sitting on the shelf at Main!</p>
        <div style="display:flex; gap:10px; justify-content:center; flex-wrap:wrap;">
          <button type="button" class="btn btn-primary" data-nav="discover">Picked for ${esc(getChildName())}</button>
          <button type="button" class="btn btn-secondary" data-nav="log">Open Book Log</button>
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
              class="rate-pill-btn"
              data-quick-rate-hold="${esc(item.id)}"
              data-rate-val="loved"
              title="Loved it ❤️ — save to Book Log"
            >
              ❤️
            </button>
            <button
              type="button"
              class="rate-pill-btn"
              data-quick-rate-hold="${esc(item.id)}"
              data-rate-val="skip"
              title="Didn't love 👎 — hide from future picks"
            >
              👎
            </button>
            <button
              type="button"
              class="grab-btn ${item.grabbed ? 'grabbed' : ''}"
              data-toggle-grab="${esc(item.id)}"
              aria-pressed="${item.grabbed ? 'true' : 'false'}"
            >
              <span>${item.grabbed ? '✓ Grabbed' : 'Mark Grabbed'}</span>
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
          ? `<div class="all-grabbed-banner">All ${readyHolds.length} ${readyHolds.length === 1 ? 'book' : 'books'} grabbed! Head to self-checkout on the 1st floor and you’re good to go.</div>`
          : ''
      }
      <div class="pickup-list">${rowsHtml}</div>
    </article>
  `;

  container.querySelectorAll('[data-toggle-grab]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const hold = d.holds.find((h) => h.id === btn.dataset.toggleGrab);
      if (hold) {
        hold.grabbed = !hold.grabbed;
        renderReadyHolds(d);
      }
      try {
        await api(`/api/holds/${encodeURIComponent(btn.dataset.toggleGrab)}/grab`, { method: 'PATCH', body: {} });
      } catch (err) {
        if (hold) hold.grabbed = !hold.grabbed;
        renderReadyHolds(d);
        showToast(err.message);
      }
    });
  });

  container.querySelectorAll('[data-quick-rate-hold]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const hold = readyHolds.find((h) => h.id === btn.dataset.quickRateHold);
      const val = btn.dataset.rateVal;
      if (!hold) return;
      showToast(val === 'loved' ? `Marked “${hold.title}” as Loved ❤️!` : `Marked “${hold.title}” as Didn’t Love 👎`);
      optimisticAddBookToLog({
        title: hold.title,
        author: hold.author,
        status: val,
        coverUrl: hold.coverUrl,
        catalogUrl: hold.catalogUrl,
        bibId: hold.bibId,
      });
    });
  });
}

function renderWaitingHolds(d) {
  const container = document.getElementById('waiting-holds-container');
  const countLabel = document.getElementById('waiting-count-label');
  if (!container) return;

  const waiting = d.holds.filter((h) => h.status !== 'ready');
  if (countLabel) {
    countLabel.textContent = `${waiting.length} ${waiting.length === 1 ? 'title' : 'titles'}`;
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
                Catalog ↗
              </a>
              ${
                item.isDemo
                  ? `<button type="button" class="btn btn-ghost btn-sm" data-mark-ready="${esc(item.id)}">Simulate Ready</button>`
                  : ''
              }
              <button type="button" class="btn btn-danger-ghost btn-sm" data-cancel-hold="${esc(item.id)}">
                Cancel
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
        btn.textContent = 'Cancel';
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
        showToast('Moved to Ready on Hold Shelf!');
        await loadDashboard();
      } catch (err) {
        showToast(err.message);
      }
    });
  });
}

/* ==========================================================================
   Rendering: Curated Family Book Log (Instant Optimistic Rating + Search Picker)
   ========================================================================== */

function updateBatchBar() {
  const bar = document.getElementById('batch-reserve-bar');
  const countEl = document.getElementById('batch-count-text');
  const reserveBtn = document.getElementById('btn-batch-reserve');
  if (!bar) return;

  const count = state.selectedLogIds.size;
  const shouldShow = state.activeView === 'log' && count > 0;
  bar.classList.toggle('hidden', !shouldShow);

  if (countEl) {
    countEl.textContent = `${count} ${count === 1 ? 'book' : 'books'} selected`;
  }
  if (reserveBtn) {
    reserveBtn.textContent = `Reserve ${count} at Main`;
  }
}

function renderAutocompleteResults() {
  const container = document.getElementById('log-search-results');
  const q = document.getElementById('log-search-input')?.value.trim() || '';
  if (!container) return;

  if (q.length < 2) {
    container.innerHTML = `
      <p class="meta-caption">
        Start typing or tap <strong>📷 Scan ISBN</strong> to search San Mateo Main Library &amp; add in 1 tap.
      </p>
    `;
    return;
  }

  if (state.autocompleteResults.length === 0) {
    container.innerHTML = `
      <p class="meta-caption">
        No catalog matches found for “${esc(q)}”. Open “Can’t find a title?” below to add a custom book manually.
      </p>
    `;
    return;
  }

  container.innerHTML = state.autocompleteResults
    .map((book, idx) => {
      const existing = findLoggedEntryByTitle(book.title);
      let availTag = '';
      if (book.onShelfAtMain) {
        availTag = `<span class="tag tag-available">✓ On shelf at Main</span>`;
      } else if (book.status === 'AVAILABLE') {
        availTag = `<span class="tag tag-shelf">Ships free to Main</span>`;
      } else if (book.status === 'CHECKED_OUT') {
        availTag = `<span class="tag tag-transit">Waitlist</span>`;
      }

      const existingBadge = existing
        ? `<span class="tag tag-reason">✓ In Log (${esc(formatLogStatusBadge(existing.status).text)})</span>`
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
              existing
                ? `<button type="button" class="btn btn-ghost btn-sm" disabled>Added ✓</button>`
                : `<button type="button" class="btn btn-primary btn-sm" data-pick-autocomplete="${idx}">+ Add</button>`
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
      const chosenStatus = document.getElementById('log-picker-status')?.value || 'to_borrow';
      const chosenReader = document.getElementById('log-picker-reader')?.value || '4-Year-Old';
      const isParent = /parent|adult/i.test(chosenReader);
      showToast(`Added “${book.title}” to your Book Log!`);
      optimisticAddBookToLog({
        title: book.title,
        author: book.author,
        reader: chosenReader,
        status: chosenStatus,
        source: 'Added by Us',
        theme: isParent
          ? 'Adult Fiction / Nonfiction'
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
    showToast('Camera barcode API unavailable in this browser — tap the search box to type or iOS Scan Text the 978 ISBN!');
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

    // If full-frame photo missed a small barcode, retry bottom-half center crop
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

function renderBookLog(d) {
  const container = document.getElementById('book-log-list');
  const caption = document.getElementById('log-count-caption');
  const scoutMeta = document.getElementById('scout-meta-text');
  const openSheetBtn = document.getElementById('log-open-sheet-btn');
  if (!container || !d) return;

  if (scoutMeta) {
    scoutMeta.textContent = d.settings.lastScoutAt
      ? `Last scouted ${formatRelativeTime(d.settings.lastScoutAt)} · Auto-adds vetted kids books monthly`
      : `Automatically finds vetted new picture books every month for your Book Log`;
  }

  if (openSheetBtn) {
    const cleanSheetUrl = safeUrl(d.settings.googleSheetUrl, '');
    if (cleanSheetUrl) {
      openSheetBtn.href = cleanSheetUrl;
      openSheetBtn.classList.remove('hidden');
    } else {
      openSheetBtn.classList.add('hidden');
    }
  }

  const all = d.bookLog || [];
  const validToBorrowIds = new Set(all.filter((b) => b.status === 'to_borrow').map((b) => b.id));
  for (const id of [...state.selectedLogIds]) {
    if (!validToBorrowIds.has(id)) state.selectedLogIds.delete(id);
  }

  const searchLower = state.logSearchText.toLowerCase().trim();
  const filtered = all.filter((entry) => {
    if (searchLower) {
      const hay = `${entry.title} ${entry.author} ${entry.theme || ''} ${entry.source || ''} ${entry.reader || ''}`.toLowerCase();
      if (!hay.includes(searchLower)) return false;
    }
    if (state.logFilter === 'to_borrow') return entry.status === 'to_borrow';
    if (state.logFilter === 'on_shelf_main') {
      return entry.status === 'to_borrow' && entry.smplAvailability?.status === 'on_shelf_main';
    }
    if (state.logFilter === 'awards') {
      return entry.status === 'to_borrow' && /nyt|b&n|caldecott/i.test(entry.source || '');
    }
    if (state.logFilter === 'loved') return entry.status === 'loved' || entry.status === 'liked';
    if (state.logFilter === 'parents') return /parent|adult/i.test(entry.reader || '');
    if (state.logFilter === 'scout') return /scout/i.test(entry.source || '');
    return true;
  });

  const availOrder = { on_shelf_main: 0, available_system: 1, waitlist: 2, not_found: 3 };
  filtered.sort((a, b) => {
    const oa = a.smplAvailability ? availOrder[a.smplAvailability.status] ?? 4 : 4;
    const ob = b.smplAvailability ? availOrder[b.smplAvailability.status] ?? 4 : 4;
    return oa - ob;
  });

  if (caption) {
    const onShelf = d.summary.onShelfAtMainCount || 0;
    caption.textContent = `${filtered.length} shown${onShelf ? ` · ${onShelf} on shelf at Main` : ''}`;
  }

  if (filtered.length === 0) {
    const emptyMsg = searchLower
      ? `No books in this filter match “${state.logSearchText}”. Try switching to All Books or searching above to add it!`
      : state.logFilter === 'on_shelf_main'
        ? 'Tap “Check Main Library” above to scan live San Mateo Main Library shelf availability across your To Borrow books!'
        : state.logFilter === 'parents'
          ? 'Open “+ Search, Scan ISBN & Add a Book” above and choose “For: Parents / Adults” to track & reserve your own reads!'
          : state.logFilter === 'scout'
            ? 'Tap “✦ Scout New Books” above to pull fresh vetted picture books from San Mateo Main right now!'
            : 'Open “+ Search, Scan ISBN & Add a Book” above or browse Discover to add fresh picks.';
    container.innerHTML = `
      <div class="empty-state">
        <h3>No books in this view</h3>
        <p>${esc(emptyMsg)}</p>
      </div>
    `;
    return;
  }

  container.innerHTML = filtered
    .map((entry) => {
      const st = formatLogStatusBadge(entry.status);
      const canSelect = entry.status === 'to_borrow';
      const isSelected = state.selectedLogIds.has(entry.id);
      const avail = entry.smplAvailability;
      const effectiveBibId = entry.bibId || avail?.bibId || '';
      const isParentBook = /parent|adult/i.test(entry.reader || '');

      let availBadge = '';
      if (avail) {
        if (avail.status === 'on_shelf_main') {
          availBadge = `<span class="tag tag-available">✓ On shelf at Main (${avail.availableCopies || 1} avail)</span>`;
        } else if (avail.status === 'available_system') {
          availBadge = `<span class="tag tag-shelf">Ships free to Main (${avail.availableCopies || 1} avail)</span>`;
        } else if (avail.status === 'waitlist') {
          availBadge = `<span class="tag tag-transit">Waitlist (${avail.holdsCount || 1} holds)</span>`;
        }
      }

      const ratingBadge =
        avail?.rating && avail.rating > 0
          ? `<span class="tag tag-rating" title="BiblioCommons library reader rating">★ ${avail.rating.toFixed(1)}</span>`
          : '';
      const readerBadge = isParentBook ? `<span class="tag tag-reader">Parents</span>` : '';

      return `
        <article class="log-card ${isSelected ? 'selected' : ''} ${canSelect ? '' : 'no-checkbox'}">
          ${
            canSelect
              ? `
                <label class="select-box-label" aria-label="Select ${esc(entry.title)} to reserve">
                  <input type="checkbox" data-select-log="${esc(entry.id)}" ${isSelected ? 'checked' : ''} />
                </label>
              `
              : ''
          }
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
                  : 'Author not listed'
              }
            </p>
            <div class="book-badges">
              ${readerBadge}
              ${availBadge}
              ${entry.source ? `<span class="tag tag-source">${esc(entry.source)}</span>` : ''}
              ${!canSelect ? `<span class="tag ${st.cls}">${esc(st.text)}</span>` : ''}
              ${ratingBadge}
              ${entry.theme ? `<span class="tag">${esc(entry.theme)}</span>` : ''}
            </div>
            ${entry.notes ? `<p class="log-note">${esc(entry.notes)}</p>` : ''}
          </div>
          <div class="log-card-actions">
            <button
              type="button"
              class="rate-pill-btn ${entry.status === 'loved' ? 'active' : ''}"
              data-rate-log="${esc(entry.id)}"
              data-rate-status="loved"
              title="Mark as Loved ❤️"
            >
              ❤️
            </button>
            <button
              type="button"
              class="rate-pill-btn ${entry.status === 'skip' ? 'active' : ''}"
              data-rate-log="${esc(entry.id)}"
              data-rate-status="skip"
              title="Didn't love 👎"
            >
              👎
            </button>
            ${
              canSelect
                ? `<button type="button" class="btn btn-primary btn-sm" data-log-reserve="${esc(entry.id)}">Reserve</button>`
                : `<button type="button" class="btn btn-secondary btn-sm" data-open-book="1" data-bib-id="${esc(effectiveBibId)}" data-book-title="${esc(entry.title)}" data-book-author="${esc(entry.author || '')}">Explore</button>`
            }
          </div>
        </article>
      `;
    })
    .join('');

  container.querySelectorAll('[data-select-log]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const id = cb.dataset.selectLog;
      if (cb.checked) state.selectedLogIds.add(id);
      else state.selectedLogIds.delete(id);
      cb.closest('.log-card')?.classList.toggle('selected', cb.checked);
      updateBatchBar();
    });
  });

  // Instant 0ms optimistic rating!
  container.querySelectorAll('[data-rate-log]').forEach((btn) => {
    btn.addEventListener('click', () => {
      optimisticRateLog(btn.dataset.rateLog, btn.dataset.rateStatus);
    });
  });

  container.querySelectorAll('[data-log-reserve]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const entry = all.find((b) => b.id === btn.dataset.logReserve);
      if (!entry) return;
      btn.disabled = true;
      btn.textContent = 'Reserving…';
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
        state.selectedLogIds.delete(entry.id);
        showToast(res.message || `Reserved “${entry.title}” at Main Library!`);
        await loadDashboard();
      } catch (err) {
        btn.disabled = false;
        btn.textContent = 'Reserve';
        showToast(err.message, err.fallbackUrl ? { url: err.fallbackUrl, label: 'Reserve on SMPL' } : null);
      }
    });
  });
}

/* ==========================================================================
   Rendering: Discover Books (Picked for Liam, NYT & B&N Best, Themes, Similar)
   ========================================================================== */

function populateCardSelector(d) {
  const cardSelect = document.getElementById('reserve-card-select');
  if (!cardSelect) return;
  const prev = cardSelect.value;
  cardSelect.innerHTML = d.cards
    .map((c) => `<option value="${esc(c.id)}">${esc(c.label)} (${esc(c.shelfName)})</option>`)
    .join('');
  if (prev && d.cards.some((c) => c.id === prev)) {
    cardSelect.value = prev;
  }
}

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
  document.getElementById('panel-aisles')?.classList.toggle('hidden', mode !== 'aisles');
  document.getElementById('similar-form')?.classList.toggle('hidden', mode !== 'similar');
  document.getElementById('catalog-search-form')?.classList.toggle('hidden', mode !== 'search');

  const shuffleBtn = document.getElementById('btn-shuffle-picks');
  if (shuffleBtn) {
    shuffleBtn.classList.toggle('hidden', mode !== 'foryou' && mode !== 'aisles');
    shuffleBtn.textContent = mode === 'foryou' ? '↻ Next 6 Picks' : '↻ More Shelf Picks';
  }

  if (mode === 'foryou' || mode === 'feeds' || mode === 'aisles') {
    loadCurrentDiscoverMode();
  }
}

function loadCurrentDiscoverMode() {
  if (state.discoverMode === 'foryou') loadForYouPicks();
  else if (state.discoverMode === 'feeds') loadAwardFeed(state.activeFeed);
  else if (state.discoverMode === 'aisles') loadCuratedAisle(state.activeAisle, state.aislePage);
  else if (state.discoverMode === 'similar') {
    const q = document.getElementById('similar-query')?.value.trim();
    if (q) runSimilarSearch(q);
  } else if (state.discoverMode === 'search') {
    const q = document.getElementById('catalog-query')?.value.trim();
    if (q) runCatalogSearch(q);
  }
}

async function loadForYouPicks() {
  const container = document.getElementById('discover-results');
  const sourceEl = document.getElementById('discover-source-label');
  if (container) {
    container.innerHTML = `<p class="meta-caption">Curating 6 high-confidence next reads for ${esc(getChildName())}…</p>`;
  }
  try {
    const data = await api(
      `/api/catalog/for-you?mainOnly=${state.mainOnly}&offset=${state.forYouOffset}`
    );
    state.discoverResults = data.results || [];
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
    if (container) container.innerHTML = `<div class="empty-state"><h3>Couldn’t load award feed</h3><p>${esc(err.message)}</p></div>`;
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
    if (container) container.innerHTML = `<div class="empty-state"><h3>Couldn’t load shelf</h3><p>${esc(err.message)}</p></div>`;
  }
}

async function runSimilarSearch(queryOverride) {
  const input = document.getElementById('similar-query');
  const query = queryOverride !== undefined ? queryOverride : input?.value || '';
  if (input && queryOverride !== undefined) input.value = queryOverride;
  if (!query.trim()) return;

  const container = document.getElementById('discover-results');
  const sourceEl = document.getElementById('discover-source-label');
  if (container) container.innerHTML = `<p class="meta-caption">Finding librarian read-alikes for “${esc(query)}”…</p>`;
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

function renderDiscoverResults() {
  const container = document.getElementById('discover-results');
  if (!container) return;

  if (state.discoverResults.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <h3>No unread copies on the Main shelf right now</h3>
        <p>Turn off “On shelf at Main now” to include copies shipped free from sister Peninsula libraries in 1–2 days.</p>
        ${
          state.mainOnly
            ? `<button type="button" class="btn btn-secondary btn-sm" id="btn-empty-show-all">Include Free Ship-to-Main Copies</button>`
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
      let availBadge = `<span class="tag">San Mateo Catalog</span>`;
      if (book.onShelfAtMain) {
        availBadge = `<span class="tag tag-available">✓ On shelf at Main${book.availableCopies ? ` · ${book.availableCopies} avail` : ''}</span>`;
      } else if (book.status === 'AVAILABLE') {
        availBadge = `<span class="tag tag-shelf">Ships free to Main${book.availableCopies ? ` · ${book.availableCopies} avail` : ''}</span>`;
      } else if (book.status === 'CHECKED_OUT') {
        availBadge = `<span class="tag tag-transit">Waitlist · ${book.holdsCount ?? 0} holds</span>`;
      }

      const ratingBadge =
        book.rating && book.rating > 0
          ? `<span class="tag tag-rating" title="BiblioCommons public library community rating">★ ${book.rating.toFixed(1)}${book.ratingCount ? ` (${book.ratingCount})` : ''}</span>`
          : '';
      const reasonBadge = book.matchReason ? `<span class="tag tag-reason">${esc(book.matchReason)}</span>` : '';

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
            <button type="button" class="btn btn-primary btn-sm" data-reserve-idx="${idx}">
              Reserve at Main
            </button>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              data-addlog-idx="${idx}"
              ${existing ? 'disabled' : ''}
            >
              ${existing ? '✓ In Log' : '+ Book Log'}
            </button>
            <button
              type="button"
              class="btn btn-ghost btn-sm"
              data-open-book="1"
              data-bib-id="${esc(book.bibId || '')}"
              data-book-title="${esc(book.title)}"
              data-book-author="${esc(book.author || '')}"
              title="Explore series, author & similar books"
            >
              Series &amp; More →
            </button>
          </div>
        </article>
      `;
    })
    .join('');

  container.querySelectorAll('[data-reserve-idx]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const book = state.discoverResults[Number(btn.dataset.reserveIdx)];
      if (!book) return;
      const cardId = document.getElementById('reserve-card-select')?.value || '';
      btn.disabled = true;
      btn.textContent = 'Reserving…';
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
        btn.textContent = '✓ Reserved';
        showToast(res.message || 'Reserved at San Mateo Main Library!');
        await loadDashboard();
      } catch (err) {
        btn.disabled = false;
        btn.textContent = 'Reserve at Main';
        showToast(err.message, err.fallbackUrl ? { url: err.fallbackUrl, label: 'Place hold on SMPL' } : null);
      }
    });
  });

  container.querySelectorAll('[data-addlog-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const book = state.discoverResults[Number(btn.dataset.addlogIdx)];
      if (!book) return;
      btn.textContent = '✓ In Log';
      btn.disabled = true;
      showToast(`Added “${book.title}” to your Book Log!`);
      optimisticAddBookToLog({
        title: book.title,
        author: book.author,
        status: 'to_borrow',
        source: book.matchReason && /NYT|B&N|Caldecott|SLJ/i.test(book.matchReason) ? book.matchReason : 'Discover Pick',
        theme: book.format === 'Graphic Novel' ? 'Early Graphic Novels' : 'Picture Book',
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

/* ==========================================================================
   Interactive Book & Author Deep-Dive Explorer Sheet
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
    topLabel.textContent = !title && author ? `Books by ${author}` : 'Book, Series & Author Explorer';
  }
  body.innerHTML = `<p class="meta-caption" style="padding:20px 4px;">Loading series, author works &amp; librarian read-alikes from San Mateo Main Library…</p>`;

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
    ? `<span class="tag tag-available">✓ On shelf at Main${book.availableCopies ? ` (${book.availableCopies} avail)` : ''}</span>`
    : book.status === 'AVAILABLE'
      ? `<span class="tag tag-shelf">Ships free to Main (${book.availableCopies || 1} avail)</span>`
      : book.status === 'CHECKED_OUT'
        ? `<span class="tag tag-transit">Waitlist (${book.holdsCount || 0} holds)</span>`
        : '';

  const ratingBadge =
    book.rating && book.rating > 0
      ? `<span class="tag tag-rating">★ ${book.rating.toFixed(1)} (${book.ratingCount || 0} library reader ratings)</span>`
      : '';

  const callBadge = book.callNumber ? `<span class="tag">Shelf Call #: ${esc(book.callNumber)}</span>` : '';

  const heroHtml =
    data.mode === 'author'
      ? `
        <div class="card-surface" style="padding:14px 16px;">
          <h2 id="detail-modal-title" class="detail-title">Books by ${esc(book.author)}</h2>
          <p class="meta-caption" style="margin-top:4px;">
            Physical children’s books carried by San Mateo Public Library — tap any book to inspect or reserve at Main.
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
              <button type="button" class="btn btn-primary btn-sm" id="btn-detail-reserve">
                Reserve at Main
              </button>
              <button type="button" class="btn btn-secondary btn-sm" id="btn-detail-addlog" ${existing ? 'disabled' : ''}>
                ${existing ? `✓ In Log (${formatLogStatusBadge(existing.status).text})` : '+ Add to Book Log'}
              </button>
              <button type="button" class="btn btn-ghost btn-sm" id="btn-detail-love">
                ❤️ Loved
              </button>
              ${
                existing
                  ? `<button type="button" class="btn btn-danger-ghost btn-sm" id="btn-detail-remove">Remove from Log</button>`
                  : ''
              }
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
            Librarian Read-Alikes (${similarCount})
          </button>
        </div>
      `;

  const shelfHtml =
    activeList.length === 0
      ? `<p class="meta-caption" style="padding:12px 4px;">No additional titles found in this tab—try one of the other tabs above!</p>`
      : `
        <div class="detail-shelf-grid">
          ${activeList
            .map((item, idx) => {
              const inLog = findLoggedEntryByTitle(item.title);
              const miniAvail = item.onShelfAtMain
                ? `<span class="tag tag-available">✓ Main</span>`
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
                      ${inLog ? '✓' : '+ Log'}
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

  document.getElementById('btn-detail-reserve')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Reserving…';
    try {
      const cardId = document.getElementById('reserve-card-select')?.value || '';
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
      btn.textContent = '✓ Reserved at Main';
      showToast(res.message || `Reserved “${book.title}” at San Mateo Main!`);
      await loadDashboard();
    } catch (err) {
      btn.disabled = false;
      btn.textContent = 'Reserve at Main';
      showToast(err.message, err.fallbackUrl ? { url: err.fallbackUrl, label: 'Place hold on SMPL' } : null);
    }
  });

  document.getElementById('btn-detail-addlog')?.addEventListener('click', () => {
    showToast(`Added “${book.title}” to Book Log!`);
    optimisticAddBookToLog({
      title: book.title,
      author: book.author,
      status: 'to_borrow',
      source: 'Explorer Pick',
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

  document.getElementById('btn-detail-love')?.addEventListener('click', () => {
    showToast(`Marked “${book.title}” as Loved ❤️!`);
    optimisticAddBookToLog({
      title: book.title,
      author: book.author,
      status: 'loved',
      source: 'Your Favorite',
      theme: book.format === 'Graphic Novel' ? 'Early Graphic Novels' : 'Picture Book',
      coverUrl: book.coverUrl,
      catalogUrl: book.catalogUrl,
      bibId: book.bibId,
    });
    renderBookExplorerBody();
  });

  document.getElementById('btn-detail-remove')?.addEventListener('click', () => {
    if (existing) {
      optimisticDeleteLog(existing.id);
      closeBookExplorer();
    }
  });

  body.querySelectorAll('[data-detail-mini-add]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = activeList[Number(btn.dataset.detailMiniAdd)];
      if (!item) return;
      btn.textContent = '✓';
      btn.disabled = true;
      showToast(`Added “${item.title}” to Book Log!`);
      optimisticAddBookToLog({
        title: item.title,
        author: item.author,
        status: 'to_borrow',
        source: 'Series / Explorer',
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
   Rendering: Settings & Vault
   ========================================================================== */

function renderSettings(d) {
  const passcodeLine = document.getElementById('passcode-status-line');
  if (passcodeLine) {
    passcodeLine.innerHTML = d.passcodeEnabled
      ? `<strong>Family Passcode Gate:</strong> Active — only family members with your passcode can open this app.`
      : `<strong>Family Passcode Gate:</strong> Set <code>APP_PASSCODE</code> on your cloud host before sharing the URL.`;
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
  const prefScout = document.getElementById('pref-auto-scout');
  if (famName && document.activeElement !== famName) famName.value = d.settings.familyName || 'Our Family';
  if (childNameInput && document.activeElement !== childNameInput) {
    childNameInput.value = d.settings.childName || 'Liam';
  }
  if (prefSync) prefSync.value = String(d.settings.autoSyncMinutes ?? 30);
  if (prefScout) prefScout.checked = d.settings.autoScoutMonthly !== false;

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
                ${esc(c.maskedCardNumber)} · Shelf: <strong>${esc(c.shelfName)}</strong>
                ${c.lastSyncedAt ? ` · Synced ${esc(formatRelativeTime(c.lastSyncedAt))}` : ''}
              </div>
              ${c.lastSyncError ? `<div class="form-error">${esc(c.lastSyncError)}</div>` : ''}
            </div>
          </div>
          <div>
            ${
              !c.isDemo
                ? `<button type="button" class="btn btn-secondary btn-sm" data-sync-card="${esc(c.id)}">Sync</button>`
                : `<span class="tag">Sample Card</span>`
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
        if (!confirm('Remove this library card from your private server vault?')) return;
        await api(`/api/cards/${encodeURIComponent(btn.dataset.deleteCard)}`, { method: 'DELETE' });
        showToast('Card removed from vault.');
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
      <p><strong>Parking &amp; Pickup:</strong> ${esc(b.pickupTip)}</p>
    `;
  }
}

/* ==========================================================================
   Actions & Event Wiring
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
      showToast('Preview Mode active — connect your SMPL card in Card & Sheet for live sync.');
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
    btn.textContent = 'Checking Main…';
  }
  try {
    const res = await api('/api/log/check-availability', { method: 'POST', body: { force } });
    await loadDashboard();
    showToast(`Checked San Mateo Main! ${res.onShelfMain} of your To Borrow books are on the shelf right now.`);
  } catch (err) {
    showToast(err.message);
  } finally {
    state.isCheckingAvail = false;
    if (btn) {
      btn.disabled = false;
      btn.textContent = orig || 'Check Main Library';
    }
  }
}

async function triggerMonthlyScout() {
  if (state.isScouting) return;
  state.isScouting = true;
  const btn = document.getElementById('btn-run-scout');
  const orig = btn?.textContent;
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Scouting…';
  }
  try {
    const res = await api('/api/scout/run', { method: 'POST', body: { maxAdd: 6 } });
    await loadDashboard();
    showToast(res.message || `Added ${res.addedCount} new books to your Book Log!`);
  } catch (err) {
    showToast(err.message);
  } finally {
    state.isScouting = false;
    if (btn) {
      btn.disabled = false;
      btn.textContent = orig || '✦ Scout New Books';
    }
  }
}

async function triggerBatchReserve() {
  const ids = [...state.selectedLogIds];
  if (ids.length === 0) return;
  const btn = document.getElementById('btn-batch-reserve');
  if (btn) {
    btn.disabled = true;
    btn.textContent = `Reserving ${ids.length}…`;
  }
  try {
    const cardId = document.getElementById('reserve-card-select')?.value || '';
    const res = await api('/api/holds/place-batch', { method: 'POST', body: { logIds: ids, cardId } });
    state.selectedLogIds.clear();
    await loadDashboard();
    showToast(res.message || `Reserved ${res.succeeded} books at San Mateo Main Library!`);
    if (res.succeeded > 0) switchView('grab');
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
    showToast(`Google Sheet synced! ${res.total} total books loaded.`);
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

  // Delegated navigation + Book & Author Deep-Dive Explorer clicks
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
  document.getElementById('btn-sync-all-settings')?.addEventListener('click', () => triggerSync());
  document.getElementById('btn-check-main-avail')?.addEventListener('click', () => triggerAvailabilityCheck(true));
  document.getElementById('btn-run-scout')?.addEventListener('click', () => triggerMonthlyScout());
  document.getElementById('btn-batch-reserve')?.addEventListener('click', () => triggerBatchReserve());
  document.getElementById('btn-batch-clear')?.addEventListener('click', () => {
    state.selectedLogIds.clear();
    renderBookLog(state.dashboard);
    updateBatchBar();
  });

  document.getElementById('btn-sync-sheet-top')?.addEventListener('click', () => triggerSheetSync());
  document.getElementById('btn-sync-sheet-settings')?.addEventListener('click', () => triggerSheetSync());

  // Live Book Log Search-to-Add input (debounced 250ms) + Reader toggle + Camera ISBN Scanner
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

  // Instant Quick Filter inside Book Log
  document.getElementById('log-quick-filter')?.addEventListener('input', (e) => {
    state.logSearchText = e.target.value;
    renderBookLog(state.dashboard);
  });

  // Book Log filter chips
  document.querySelectorAll('#log-filters .chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      state.logFilter = chip.dataset.logFilter;
      document.querySelectorAll('#log-filters .chip').forEach((c) => c.classList.toggle('active', c === chip));
      renderBookLog(state.dashboard);
    });
  });

  // Manual fallback Add to Book Log
  document.getElementById('log-add-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = document.getElementById('log-title').value.trim();
    if (!title) return;
    const author = document.getElementById('log-author').value.trim();
    const reader = document.getElementById('log-reader')?.value || '4-Year-Old';
    const status = document.getElementById('log-status').value;
    const theme = document.getElementById('log-theme').value;
    const notes = document.getElementById('log-notes').value.trim();
    e.target.reset();
    applyChildPersonalization(getChildName());
    showToast(`Saved “${title}” to Book Log!`);
    await optimisticAddBookToLog({
      title,
      author,
      reader,
      status,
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
      showToast(`Imported ${res.added} new books (${res.total} total in Book Log)!`);
      await loadDashboard();
    } catch (err) {
      showToast(err.message);
    }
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
      loadForYouPicks();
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
      showToast('Google Sheet connection saved securely!');
      await loadDashboard();
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById('add-card-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('btn-save-card');
    btn.disabled = true;
    btn.textContent = 'Encrypting & Syncing…';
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
          : 'Library card encrypted on server & synced with San Mateo Main Library!'
      );
    } catch (err) {
      showToast(err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Save Encrypted & Sync Holds';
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
          autoScoutMonthly: document.getElementById('pref-auto-scout').checked,
        },
      });
      showToast('Preferences saved!');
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
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  try {
    const auth = await api('/api/auth/status');
    if (auth.passcodeEnabled && !auth.authenticated) {
      showPasscodeLock();
      return;
    }
    await loadDashboard();
  } catch (err) {
    if (err.message !== 'Family passcode required') {
      showToast('Unable to connect to Bookwerm server.');
    }
  }
}

init();
