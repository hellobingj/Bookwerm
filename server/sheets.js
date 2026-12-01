/**
 * Two-way Google Sheet Book Log integration (10-column schema with SSRF & Formula-Injection protection).
 */
import {
  cleanBoundedString,
  isAllowedGoogleWebhookUrl,
  sanitizeHttpUrl,
  sanitizeSheetCell,
} from './security.js';

function parseCsvLine(line) {
  const cols = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cols.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

export function normalizeBookTitle(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function normalizeIsoDate(raw) {
  const fallback = new Date().toISOString().slice(0, 10);
  if (!raw) return fallback;
  const s = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return fallback;
}

export function normalizeStatus(raw) {
  const s = String(raw || '').toLowerCase().trim();
  if (!s) return 'to_borrow';
  if (
    s === 'dismissed' ||
    s === 'hidden' ||
    s.includes('hidden') ||
    s.includes('not interested') ||
    s.includes('not for us') ||
    s.includes('✕')
  ) {
    return 'dismissed';
  }
  if (
    s === 'didnt_read' ||
    s.includes("didn't read") ||
    s.includes('didnt read') ||
    s.includes('not read') ||
    s.includes('unread') ||
    s.includes('⏭')
  ) {
    return 'didnt_read';
  }
  if (
    s === 'skip' ||
    s === 'dislike' ||
    s === 'disliked' ||
    s.includes('dislike') ||
    s.includes("didn't love") ||
    s.includes('didnt love') ||
    s.includes('👎')
  ) {
    return 'skip';
  }
  if (s === 'checked_out' || s.includes('checked out') || s.includes('rented') || s.includes('reading')) {
    return 'checked_out';
  }
  if (s === 'to_borrow' || s.includes('borrow') || s.includes('pile') || s.includes('want') || s.includes('reserve')) {
    return 'to_borrow';
  }
  if (s === 'on_hold' || s.includes('hold')) {
    return 'on_hold';
  }
  if (s === 'loved' || s.includes('love') || s.includes('❤') || s.includes('favorite')) {
    return 'loved';
  }
  if (s === 'liked' || s.includes('like') || s.includes('👍')) {
    return 'liked';
  }
  return 'read';
}

export function formatStatusForSheet(status) {
  const map = {
    to_borrow: 'Book Pile',
    on_hold: 'On Hold',
    checked_out: 'Checked Out 📖',
    loved: 'Loved ❤️',
    liked: 'Liked 👍',
    read: 'Read ✓',
    skip: 'Disliked 👎',
    didnt_read: "Didn't Read ⏭️",
    dismissed: 'Hidden ✕',
  };
  return map[status] || 'Book Pile';
}

export function parseBookLogCsv(csvText) {
  const lines = String(csvText || '')
    .slice(0, 250000)
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0)
    .slice(0, 600);

  if (lines.length === 0) return [];

  const firstRow = parseCsvLine(lines[0]).map((c) => c.toLowerCase());
  const hasHeader = firstRow.some((c) => c === 'title' || c === 'book' || c === 'date');

  let colMap = {
    date: 0,
    title: 1,
    author: 2,
    reader: 3,
    status: 4,
    source: 5,
    theme: 6,
    notes: 7,
    catalogUrl: 8,
    bibId: 9,
  };

  if (hasHeader) {
    const findIdx = (names) => firstRow.findIndex((h) => names.some((n) => h.includes(n)));
    const tIdx = findIdx(['title', 'book']);
    colMap = {
      date: findIdx(['date']),
      title: tIdx >= 0 ? tIdx : 0,
      author: findIdx(['author']),
      reader: findIdx(['reader', 'who', 'kid']),
      status: findIdx(['status', 'rating', 'liked']),
      source: findIdx(['source', 'list']),
      theme: findIdx(['theme', 'genre', 'topic']),
      notes: findIdx(['note', 'reaction', 'why', 'comment']),
      catalogUrl: findIdx(['link', 'url']),
      bibId: findIdx(['bib']),
    };
  } else if (firstRow.length <= 3) {
    colMap = {
      date: -1,
      title: 0,
      author: 1,
      reader: -1,
      status: 2,
      source: -1,
      theme: -1,
      notes: -1,
      catalogUrl: -1,
      bibId: -1,
    };
  }

  const start = hasHeader ? 1 : 0;
  const rows = [];
  for (let i = start; i < lines.length; i += 1) {
    const cols = parseCsvLine(lines[i]);
    const get = (idx) => (idx >= 0 && idx < cols.length ? cols[idx].trim() : '');
    const title = cleanBoundedString(get(colMap.title).replace(/^'+/, ''), 240);
    if (!title) continue;
    rows.push({
      date: normalizeIsoDate(get(colMap.date)),
      title,
      author: cleanBoundedString(get(colMap.author).replace(/^'+/, ''), 180),
      reader: cleanBoundedString(get(colMap.reader), 60, '4-Year-Old'),
      status: normalizeStatus(get(colMap.status) || 'to_borrow'),
      source: cleanBoundedString(get(colMap.source), 80, 'Added by Us'),
      theme: cleanBoundedString(get(colMap.theme), 80, 'Picture Book'),
      notes: cleanBoundedString(get(colMap.notes).replace(/^'+/, ''), 800),
      catalogUrl: sanitizeHttpUrl(get(colMap.catalogUrl)),
      bibId: cleanBoundedString(get(colMap.bibId), 40),
    });
  }
  return rows;
}

export function exportBookLogCsv(entries) {
  const escCsv = (val) => {
    const s = sanitizeSheetCell(val);
    return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  const header = [
    'Date',
    'Title',
    'Author',
    'Reader',
    'Status',
    'Source',
    'Theme',
    "Notes / Why It's Great",
    'SMPL Link',
    'BibID',
  ];
  const lines = [header.map((h) => (/[",\n\r]/.test(h) ? `"${h}"` : h)).join(',')];
  for (const e of entries) {
    lines.push(
      [
        normalizeIsoDate(e.date),
        e.title,
        e.author || '',
        e.reader || '4-Year-Old',
        formatStatusForSheet(e.status),
        e.source || 'Added by Us',
        e.theme || 'Picture Book',
        e.notes || '',
        sanitizeHttpUrl(e.catalogUrl || ''),
        e.bibId || '',
      ]
        .map(escCsv)
        .join(',')
    );
  }
  return lines.join('\n');
}

function buildWebhookUrlWithOptionalToken(webhookUrl) {
  const secret = process.env.GOOGLE_SHEET_WEBHOOK_SECRET?.trim();
  if (!secret) return webhookUrl;
  const u = new URL(webhookUrl);
  u.searchParams.set('token', secret);
  return u.toString();
}

export async function pullFromSheetWebhook(webhookUrl) {
  if (!webhookUrl) throw new Error('Google Sheet sync URL is not configured yet.');
  if (!isAllowedGoogleWebhookUrl(webhookUrl)) {
    throw new Error('Invalid Google Sheet webhook host. Must be https://script.google.com/macros/...');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(buildWebhookUrlWithOptionalToken(webhookUrl), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      redirect: 'follow',
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Google Sheet sync returned status ${res.status}`);
    const data = await res.json();
    const rows = Array.isArray(data?.rows) ? data.rows : [];
    return rows
      .filter((r) => r && r.title)
      .map((r) => ({
        date: normalizeIsoDate(r.date),
        title: cleanBoundedString(r.title, 240),
        author: cleanBoundedString(r.author, 180),
        reader: cleanBoundedString(r.reader, 60, '4-Year-Old'),
        status: normalizeStatus(r.status),
        source: cleanBoundedString(r.source, 80, 'Added by Us'),
        theme: cleanBoundedString(r.theme, 80, 'Picture Book'),
        notes: cleanBoundedString(r.notes, 800),
        catalogUrl: sanitizeHttpUrl(r.catalogUrl),
        bibId: cleanBoundedString(r.bibId, 40),
      }));
  } finally {
    clearTimeout(timer);
  }
}

export async function pushEntryToSheetWebhook(webhookUrl, entry) {
  if (!webhookUrl || !isAllowedGoogleWebhookUrl(webhookUrl)) return { ok: false, skipped: true };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const secret = process.env.GOOGLE_SHEET_WEBHOOK_SECRET?.trim() || undefined;
    const res = await fetch(buildWebhookUrlWithOptionalToken(webhookUrl), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'follow',
      signal: controller.signal,
      body: JSON.stringify({
        action: 'upsert',
        token: secret,
        date: normalizeIsoDate(entry.date),
        title: sanitizeSheetCell(entry.title),
        author: sanitizeSheetCell(entry.author || ''),
        reader: sanitizeSheetCell(entry.reader || '4-Year-Old'),
        status: formatStatusForSheet(entry.status),
        source: sanitizeSheetCell(entry.source || 'Added by Us'),
        theme: sanitizeSheetCell(entry.theme || 'Picture Book'),
        notes: sanitizeSheetCell(entry.notes || ''),
        catalogUrl: sanitizeHttpUrl(entry.catalogUrl || ''),
        bibId: sanitizeSheetCell(entry.bibId || ''),
      }),
    });
    return { ok: res.ok };
  } catch (err) {
    return { ok: false, error: err.message };
  } finally {
    clearTimeout(timer);
  }
}

export async function deleteEntryFromSheetWebhook(webhookUrl, title) {
  if (!webhookUrl || !title || !isAllowedGoogleWebhookUrl(webhookUrl)) return { ok: false, skipped: true };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const secret = process.env.GOOGLE_SHEET_WEBHOOK_SECRET?.trim() || undefined;
    const res = await fetch(buildWebhookUrlWithOptionalToken(webhookUrl), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'follow',
      signal: controller.signal,
      body: JSON.stringify({ action: 'delete', token: secret, title: String(title).slice(0, 240) }),
    });
    return { ok: res.ok };
  } catch (err) {
    return { ok: false, error: err.message };
  } finally {
    clearTimeout(timer);
  }
}
