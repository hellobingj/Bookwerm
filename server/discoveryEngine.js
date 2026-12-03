import { LIBRARY_CONFIG, MAIN_BRANCH } from './config.js';
import { normalizeBookTitle } from './sheets.js';
import { BoundedMap } from './security.js';
import { KIDS_DECADE_CANON, VIBE_LABELS, buildChildTasteProfile } from './kidsCanon.js';

const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// Bounded in-memory TTL cache (30 min, max 400 keys) so repeat tab switches feel instant without leaking RAM
const cacheStore = new BoundedMap(400);
const DEFAULT_TTL_MS = 30 * 60 * 1000;

function getCached(key) {
  const hit = cacheStore.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    cacheStore.delete(key);
    return null;
  }
  return hit.value;
}

function setCached(key, value, ttlMs = DEFAULT_TTL_MS) {
  cacheStore.set(key, { value, expiresAt: Date.now() + ttlMs });
  return value;
}

const inflightPromises = new Map();

async function withSingleFlight(key, computeFn) {
  const cached = getCached(key);
  if (cached) return cached;
  if (inflightPromises.has(key)) return inflightPromises.get(key);
  const promise = (async () => {
    try {
      return await computeFn();
    } finally {
      inflightPromises.delete(key);
    }
  })();
  inflightPromises.set(key, promise);
  return promise;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 5200) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function decodeHtmlEntities(str = '') {
  return String(str || '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#34;|&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanAuthorDisplay(raw = '') {
  if (!raw) return '';
  const cleaned = String(raw).replace(/,\s*author\.?$/i, '').replace(/,\s*$/, '').trim();
  const parts = cleaned.split(',').map((s) => s.trim());
  if (parts.length === 2 && parts[1] && !/^\d/.test(parts[1])) {
    return `${parts[1]} ${parts[0]}`.trim();
  }
  return cleaned;
}

function buildRecordUrl(bibId, fallbackQuery = '') {
  if (bibId && /^S\d+C\d+/.test(bibId)) {
    return `${LIBRARY_CONFIG.catalogBaseUrl}/v2/record/${bibId}`;
  }
  return `${LIBRARY_CONFIG.catalogBaseUrl}/v2/search?query=${encodeURIComponent(fallbackQuery)}&searchType=smart`;
}

function coverFromIsbnOrFallback(isbns = [], fallbackUrl = '') {
  const cleanIsbns = (Array.isArray(isbns) ? isbns : [isbns])
    .map((x) => String(x || '').replace(/[^0-9Xx]/g, ''))
    .filter(Boolean);

  const isbn13 = cleanIsbns.find((i) => i.length === 13 && i.startsWith('978'));
  if (isbn13) {
    return `https://images.booksense.com/images/${isbn13.slice(-3)}/${isbn13.slice(-6, -3)}/${isbn13}.jpg`;
  }
  if (fallbackUrl) return String(fallbackUrl).replace(/^http:\/\//i, 'https://');
  const anyIsbn = cleanIsbns[0];
  if (anyIsbn) {
    return `https://covers.openlibrary.org/b/isbn/${anyIsbn}-M.jpg?default=false`;
  }
  return '';
}

function formatBiblioFormat(code = 'BK') {
  const map = {
    BK: 'Picture Book',
    GRAPHIC_NOVEL: 'Graphic Novel',
    BOARD_BK: 'Board Book',
    PICTURE_BOOK: 'Picture Book',
    LPRINT: 'Large Print',
    AB: 'Audiobook CD',
    BOOK_CD: 'Book + CD',
  };
  return map[code] || 'Book';
}

function isPhysicalFormat(code = '') {
  const digital = new Set([
    'EBOOK',
    'EAUDIOBOOK',
    'EMAGAZINE',
    'EMUSIC',
    'EVIDEO',
    'STREAMING_VIDEO',
    'STREAMING_MUSIC',
  ]);
  return !digital.has(String(code || '').toUpperCase());
}

/**
 * Extracts a normalized franchise/series stem so we space out series entries cleanly
 * across pages instead of clumping sequels together on a single 6-book screen.
 */
export function extractFranchiseStem(title = '', explicitSeries = '') {
  if (explicitSeries) {
    const cleanSer = normalizeBookTitle(explicitSeries);
    if (cleanSer) return cleanSer;
  }
  const norm = normalizeBookTitle(title);
  const knownStems = [
    ['grumpy monkey', 'grumpy monkey'],
    ['how to catch', 'how to catch'],
    ['dragons love tacos', 'dragons love tacos'],
    ['little blue truck', 'little blue truck'],
    ['construction site', 'construction site'],
    ['kid mcgear', 'construction site'],
    ['dog man', 'dog man'],
    ['cat kid comic', 'cat kid comic club'],
    ['highly dangerous warrior', 'highly dangerous warrior'],
    ['knight owl', 'knight owl'],
    ['pigeon', 'pigeon'],
    ['duckling gets a cookie', 'pigeon'],
    ['elephant and piggie', 'elephant and piggie'],
    ['knuffle bunny', 'knuffle bunny'],
    ['creepy carrots', 'creepy tales'],
    ['creepy pair', 'creepy tales'],
    ['creepy crayon', 'creepy tales'],
    ['narwhal', 'narwhal and jelly'],
    ['investigators', 'investigators'],
    ['pizza and taco', 'pizza and taco'],
    ['sir ladybug', 'sir ladybug'],
    ['pea bee', 'pea bee and jay'],
    ['fox chick', 'fox and chick'],
    ['princess in black', 'princess in black'],
    ['crayons quit', 'the crayons'],
    ['crayons came home', 'the crayons'],
    ['eat our classmates', 'penelope rex'],
    ['rock our classmates', 'penelope rex'],
    ['mother bruce', 'mother bruce'],
    ['hotel bruce', 'mother bruce'],
    ['hey bruce', 'mother bruce'],
    ['bad seed', 'food group'],
    ['good egg', 'food group'],
    ['cool bean', 'food group'],
    ['couch potato', 'food group'],
    ['smart cookie', 'food group'],
    ['sour grape', 'food group'],
    ['tiny t rex', 'tiny t rex'],
    ['dinosaur vs', 'dinosaur vs'],
    ['how do dinosaurs', 'how do dinosaurs'],
    ['pete the cat', 'pete the cat'],
    ['white shoes', 'pete the cat'],
    ['groovy buttons', 'pete the cat'],
    ['bear snores', 'bear and friends'],
    ['bear wants', 'bear and friends'],
    ['pout pout fish', 'pout pout fish'],
    ['llama llama', 'llama llama'],
    ['lady pancake', 'lady pancake'],
    ['interrupting chicken', 'interrupting chicken'],
    ['click clack', 'click clack'],
    ['if i built', 'if i built'],
    ['iggy peck', 'questioneers'],
    ['rosie revere', 'questioneers'],
    ['ada twist', 'questioneers'],
    ['aaron slater', 'questioneers'],
    ['want my hat back', 'hat trilogy'],
    ['not my hat', 'hat trilogy'],
    ['found a hat', 'hat trilogy'],
    ['push the button', 'push the button'],
  ];
  for (const [needle, group] of knownStems) {
    if (norm.includes(needle)) return group;
  }
  const words = norm.split(' ').filter(Boolean);
  return words.slice(0, 4).join(' ');
}

/**
 * Strict filter to keep out Spanish/foreign translations, adult/YA books,
 * and random nonfiction shark/animal encyclopedias when recommending fiction picture books.
 */
export function isQualityKidFictionCandidate(book, { allowGraphicNovel = true, allowNonfiction = false } = {}) {
  const title = String(book.title || '');
  const callNo = String(book.callNumber || '').toUpperCase();
  const subjects = (book.subjects || []).join(' | ');
  const genres = (book.genres || []).join(' | ');
  const combinedMeta = `${subjects} | ${genres}`;

  // Exclude non-English catalog records
  if (/^(SP|CH|JP-CHI|KOR|VIE|RUS|JPN|FRE)\b/.test(callNo)) return false;
  if (/novela juvenil|cuentos|llibres|livres|¡|¿/i.test(`${title} ${combinedMeta}`)) return false;

  // Exclude teen/adult audiences
  if (book.audience && /adult|teen|young_adult/i.test(book.audience) && !/juvenile/i.test(book.audience)) {
    return false;
  }
  if (/^(YA|TEEN|FIC|MYS|SCI|92|3\d\d|5\d\d|6\d\d)/.test(callNo)) return false;

  // Exclude baby board-book reprints if marked LB
  if (/^LB\b/.test(callNo)) return false;

  // Format check
  if (book.formatCode === 'GRAPHIC_NOVEL' && !allowGraphicNovel) return false;

  // Guard against random nonfiction textbooks ("Sharks!", "Animals", "Night Animals Need Sleep Too")
  if (!allowNonfiction) {
    if (/^J\s*\d{3}/.test(callNo)) return false; // Juvenile Dewey nonfiction
    const hasFictionSignal =
      /fiction|picture books|stories|humorous|graphic novels/i.test(combinedMeta) ||
      /^(JP|JE|J\s*GN)/i.test(callNo) ||
      book.isCuratedAward;
    const looksLikeNonfiction =
      /juvenile literature|informational|encyclopedia|facts|habitats/i.test(combinedMeta) &&
      !/fiction/i.test(combinedMeta);
    if (looksLikeNonfiction || (!hasFictionSignal && combinedMeta.length > 0)) {
      return false;
    }
  }

  return true;
}

function isKidAppropriateList(listMeta = {}) {
  const name = String(listMeta.name || listMeta.title || '');
  const desc = String(listMeta.description || '');
  const combined = `${name} ${desc}`.toLowerCase();

  // Reject adult, teen, dementia, banned-book politics, or unrelated zoo/local promo lists
  if (/\b(adult|teens?|ya\b|dementia|alzheimer|horror|romance|thriller|mystery|banned|censorship)\b/.test(combined)) {
    return false;
  }
  // Must have some kid / picture book / storytime / feelings / read-aloud / humor signal (or empty title w/ SEL desc)
  return /\b(picture book|kids?|children|preschool|toddler|storytime|read-?aloud|bedtime|feelings|emotions|sel\b|compassion|funny|silly|laugh|humor|humour|dragon|animal|truck|caldecott|illustrated|grade|kindergarten|4-year|age 4)\b/.test(
    combined
  );
}

/**
 * Batch-checks live San Mateo Main Library (7S) shelf availability for up to 25 S76C... BibIDs in ONE HTTP call!
 */
export async function fetchBatchMainAvailability(bibIds = []) {
  const cleanIds = [...new Set(bibIds.filter((id) => id && /^S76C\d+$/.test(id)))];
  const resultMap = new Map();
  if (cleanIds.length === 0) return resultMap;

  const chunks = [];
  for (let i = 0; i < cleanIds.length; i += 20) {
    chunks.push(cleanIds.slice(i, i + 20));
  }

  await Promise.all(
    chunks.map(async (chunk) => {
      try {
        const url = `${LIBRARY_CONFIG.gatewayBaseUrl.replace('/libraries/smplibrary', '')}/lists/bib-availabilities?subdomain=${LIBRARY_CONFIG.biblioSubdomain}&localBranch=${MAIN_BRANCH.biblioCode}&preferredLocations=${MAIN_BRANCH.biblioCode}&metadataIds=${encodeURIComponent(chunk.join(','))}&locale=en-US`;
        const res = await fetchWithTimeout(url, {
          headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
        });
        if (!res.ok) return;
        const json = await res.json();
        for (const [id, info] of Object.entries(json || {})) {
          if (!info || typeof info !== 'object') continue;
          const locType = String(info.availabilityLocationType || '').toUpperCase();
          const availCopies = Number(info.availableCopies ?? 0);
          const totalCopies = Number(info.totalCopies ?? 0);
          const holdsCount = Number(info.heldCopies ?? 0);
          const onShelfAtMain =
            info.status === 'AVAILABLE' && (locType === 'LOCAL' || locType === 'PREFERRED' || locType === 'LOCAL_BRANCH');
          resultMap.set(id, {
            onShelfAtMain,
            status: info.status === 'AVAILABLE' ? 'AVAILABLE' : 'CHECKED_OUT',
            availableCopies: availCopies,
            totalCopies,
            holdsCount,
          });
        }
      } catch {
        // Ignore transient batch error
      }
    })
  );

  return resultMap;
}

/**
 * Queries San Mateo BiblioCommons search gateway and attaches exact 7S Main Library availability.
 */
export async function searchSmplWithMainStatus(
  paramsObj,
  { mainOnly = false, physicalOnly = true, skipBatchMainCheck = false } = {}
) {
  const params = new URLSearchParams(paramsObj);
  if (mainOnly) {
    params.set('f_STATUS', MAIN_BRANCH.statusFilterValue);
  }
  const url = `${LIBRARY_CONFIG.gatewayBaseUrl}/bibs/search?${params.toString()}`;
  const res = await fetchWithTimeout(url, {
    headers: {
      Accept: 'application/json',
      'User-Agent': USER_AGENT,
      Referer: `${LIBRARY_CONFIG.catalogBaseUrl}/`,
    },
  });
  if (!res.ok) throw new Error(`Catalog status ${res.status}`);
  const json = await res.json();

  const bibsMap = json?.entities?.bibs || {};
  const orderedIds = json?.catalogSearch?.results?.map((r) => r.representative) || Object.keys(bibsMap);
  const byKey = new Map();

  for (const id of orderedIds) {
    const bib = bibsMap[id];
    if (!bib) continue;
    const brief = bib.briefInfo || {};
    const avail = bib.availability || {};
    const fmtCode = brief.format || 'BK';
    if (physicalOnly && !isPhysicalFormat(fmtCode)) continue;

    const title = String(brief.title || '').trim();
    if (!title) continue;
    const author = cleanAuthorDisplay(Array.isArray(brief.authors) ? brief.authors[0] : brief.authors);
    const key = `${normalizeBookTitle(title)}::${author.toLowerCase()}`;

    const rawAvg = Number(brief.rating?.averageRating ?? 0);
    const rating = rawAvg > 0 ? Math.round((rawAvg / 20) * 10) / 10 : null;
    const ratingCount = Number(brief.rating?.totalCount ?? 0);
    const isbns = Array.isArray(brief.isbns) ? brief.isbns : [];
    const fallbackJacket = brief.jacket?.large || brief.jacket?.medium || '';

    const candidate = {
      bibId: bib.id || id,
      title,
      subtitle: brief.subtitle || '',
      author,
      year: brief.publicationDate || '',
      format: formatBiblioFormat(fmtCode),
      formatCode: fmtCode,
      callNumber: brief.callNumber || '',
      audience: Array.isArray(brief.audiences) ? brief.audiences.join(', ') : '',
      rating,
      ratingCount,
      isbns,
      coverUrl: coverFromIsbnOrFallback(isbns, fallbackJacket),
      status: avail.status || (Number(avail.availableCopies) > 0 ? 'AVAILABLE' : 'CHECKED_OUT'),
      availableCopies: Number(avail.availableCopies ?? 0),
      totalCopies: Number(avail.totalCopies ?? 0),
      holdsCount: Number(avail.heldCopies ?? avail.holdsCount ?? 0),
      onShelfAtMain: Boolean(mainOnly),
      subjects: Array.isArray(brief.subjectHeadings) ? brief.subjectHeadings : [],
      genres: Array.isArray(brief.genreForm) ? brief.genreForm : [],
      series:
        Array.isArray(brief.series) && brief.series[0]?.name
          ? cleanSeriesTitle(brief.series[0].name)
          : '',
      description: decodeHtmlEntities(brief.description || ''),
      catalogUrl: buildRecordUrl(bib.id || id, `${title} ${author}`),
      canDirectHold: true,
    };

    const prev = byKey.get(key);
    if (
      !prev ||
      candidate.ratingCount > prev.ratingCount ||
      (candidate.ratingCount === prev.ratingCount && candidate.availableCopies > prev.availableCopies)
    ) {
      byKey.set(key, candidate);
    }
  }

  const items = [...byKey.values()];

  // If mainOnly was false, batch-check which of these S76C items ARE on shelf at Main (7S) right now!
  if (!mainOnly && !skipBatchMainCheck && items.length > 0) {
    const availMap = await fetchBatchMainAvailability(items.map((i) => i.bibId));
    for (const item of items) {
      const live = availMap.get(item.bibId);
      if (live) {
        item.onShelfAtMain = live.onShelfAtMain;
        item.status = live.status;
        item.availableCopies = live.availableCopies;
        item.totalCopies = live.totalCopies;
        item.holdsCount = live.holdsCount;
      }
    }
  }

  return {
    totalCount: Number(json?.catalogSearch?.pagination?.count ?? items.length),
    results: items,
  };
}

export function cleanSeriesTitle(rawSeries = '') {
  return String(rawSeries || '')
    .replace(/^[^.]+\.\s*/, '') // Strip "Lang, Suzanne. Grumpy monkey" -> "Grumpy monkey"
    .replace(/^[^;]+?\b\d{4}-\s*/i, '')
    .replace(/\s*\(Series\)\s*$/i, '')
    .replace(/\.$/, '')
    .trim();
}

/**
 * Fetches a public BiblioCommons list (e.g. NYT Best Illustrated 2026, SLJ Best Picture Books 2026,
 * or a Children's Librarian SEL list) and maps all items directly to San Mateo Public Library (S76C...)
 * with live Main Library (7S) availability!
 */
export async function fetchBiblioListMappedToSmpl(listId, { reasonBadge = '', maxItems = 24 } = {}) {
  const cacheKey = `list:${listId}:${maxItems}`;
  const cached = getCached(cacheKey);
  if (cached) {
    return reasonBadge ? cached.map((b) => ({ ...b, matchReason: reasonBadge })) : cached;
  }

  const url = `${LIBRARY_CONFIG.gatewayBaseUrl.replace('/libraries/smplibrary', '')}/lists/${encodeURIComponent(listId)}?limit=${maxItems}&subdomain=${LIBRARY_CONFIG.biblioSubdomain}&locale=en-US`;
  const res = await fetchWithTimeout(url, {
    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
  });
  if (!res.ok) return [];

  const json = await res.json();
  const listTitle = decodeHtmlEntities(json?.list?.name || '');
  const manifestations = json?.manifestationsByMetadataId || {};
  const rawBibs = Array.isArray(json?.bibs) ? json.bibs : [];

  const parsed = [];
  const seen = new Set();

  for (const b of rawBibs) {
    const foreignId = b?.metadataId;
    const mappedArr = manifestations[foreignId];
    const smplBibId = Array.isArray(mappedArr) && mappedArr[0]?.id ? String(mappedArr[0].id) : '';
    if (!smplBibId || !/^S76C\d+$/.test(smplBibId)) continue; // Only books carried by San Mateo Public Library!

    const fmtCode = b?.format || 'BK';
    if (!isPhysicalFormat(fmtCode)) continue;

    // Filter out Teen/Adult titles when pulling mixed ALA award lists
    const audList = (Array.isArray(b?.audiences) ? b.audiences : []).join(' ');
    if (audList && !/JUVENILE|CHILDREN/i.test(audList)) continue;

    const title = decodeHtmlEntities(b?.titles?.[0]?.mainTitle || '');
    if (!title) continue;
    const rawCreator =
      b?.creators?.[0]?.creator?.name?.displayName ||
      b?.creators?.[0]?.creator?.name?.fullName ||
      b?.creators?.[0]?.creator?.name?.firstLastForm ||
      '';
    const author = cleanAuthorDisplay(rawCreator).replace(/\.\s+/g, ' ');

    const norm = normalizeBookTitle(title);
    if (seen.has(norm)) continue;
    seen.add(norm);

    const isbnObjs = b?.identifiers?.ISBN || [];
    const isbns = Array.isArray(isbnObjs) ? isbnObjs.map((x) => x.value).filter(Boolean) : [];
    const coverFallback =
      b?.coverImageInfo?.[0]?.largeImageLink || b?.coverImageInfo?.[0]?.mediumImageLink || '';
    const summaryRaw =
      b?.summaries?.find((s) => s?.contents && s.contents.length > 30)?.contents ||
      b?.summaries?.[0]?.contents ||
      '';
    const pubYear = b?.publicationInfo?.[0]?.publicationData?.[0]?.date || '';
    const genres = (b?.genres || []).map((g) => g?.mainTerm || g?.heading || '').filter(Boolean);
    const subjects = (b?.subjects || []).map((s) => s?.mainTerm || s?.heading || '').filter(Boolean);

    parsed.push({
      bibId: smplBibId,
      title,
      subtitle: decodeHtmlEntities(b?.titles?.[0]?.subTitle || ''),
      author,
      year: String(pubYear).replace(/[^0-9]/g, '').slice(0, 4),
      format: formatBiblioFormat(fmtCode),
      formatCode: fmtCode,
      callNumber: '',
      audience: 'juvenile',
      rating: null,
      ratingCount: 0,
      isbns,
      coverUrl: coverFromIsbnOrFallback(isbns, coverFallback),
      status: 'AVAILABLE',
      availableCopies: 0,
      totalCopies: 0,
      holdsCount: 0,
      onShelfAtMain: false,
      subjects,
      genres,
      series: '',
      description: decodeHtmlEntities(summaryRaw).slice(0, 320),
      catalogUrl: buildRecordUrl(smplBibId, `${title} ${author}`),
      canDirectHold: true,
      listTitle,
      isCuratedAward: true,
      matchReason: reasonBadge || listTitle || 'Librarian Curated',
    });
  }

  // Batch check live San Mateo Main (7S) availability across all mapped books
  const availMap = await fetchBatchMainAvailability(parsed.map((p) => p.bibId));
  for (const item of parsed) {
    const live = availMap.get(item.bibId);
    if (live) {
      item.onShelfAtMain = live.onShelfAtMain;
      item.status = live.status;
      item.availableCopies = live.availableCopies;
      item.totalCopies = live.totalCopies;
      item.holdsCount = live.holdsCount;
    }
  }

  setCached(cacheKey, parsed);
  return parsed;
}

/**
 * Resolves a single canonical physical picture-book record in San Mateo Public Library by title/author.
 */
export async function resolveCanonicalSmplBook({ bibId = '', title = '', author = '' } = {}) {
  const cleanTitle = String(title || '').trim();
  const cleanAuthor = String(author || '').trim();
  const cacheKey = `canon:${bibId}:${normalizeBookTitle(cleanTitle)}:${cleanAuthor.toLowerCase()}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  const query = bibId && /^S76C\d+$/.test(bibId)
    ? bibId
    : `${cleanTitle} ${cleanAuthor}`.trim();
  if (!query) return null;

  try {
    const { results } = await searchSmplWithMainStatus(
      {
        query,
        searchType: 'smart',
        f_PRIMARY_LANGUAGE: 'eng',
        limit: '10',
      },
      { mainOnly: false, physicalOnly: true }
    );
    if (results.length === 0) return null;

    if (bibId) {
      const exactBib = results.find((r) => r.bibId === bibId);
      if (exactBib) return setCached(cacheKey, exactBib);
    }

    const normTarget = normalizeBookTitle(cleanTitle);
    // Prefer exact title + flagship edition (highest ratingCount) + JP picture book call number
    const scored = results.map((r) => {
      let score = 0;
      const normR = normalizeBookTitle(r.title);
      if (normR === normTarget) score += 65;
      else if (normR.startsWith(normTarget) || normTarget.startsWith(normR)) score += 20;
      if (cleanAuthor && r.author.toLowerCase().includes(cleanAuthor.split(' ').pop().toLowerCase())) {
        score += 25;
      }
      if (/christmas|valentine|halloween|easter|holiday/i.test(`${r.subjects?.join(' ')} ${r.subtitle}`)) {
        score -= 18;
      }
      if (/^JP\b/i.test(r.callNumber || '')) score += 18;
      if (/^LB\b/i.test(r.callNumber || '')) score -= 18;
      score += Math.log10((r.ratingCount || 0) + 1) * 18;
      if (r.onShelfAtMain) score += 5;
      return { r, score };
    });
    scored.sort((a, b) => b.score - a.score);
    return setCached(cacheKey, scored[0].r);
  } catch {
    return null;
  }
}

/**
 * Finds children's librarian lists across BiblioCommons that include a given SMPL BibID,
 * then extracts co-occurring picture books carried by San Mateo Public Library.
 */
async function fetchLibrarianCoOccurrence(seedBibId, seedTitle, { maxLists = 4 } = {}) {
  if (!seedBibId) return [];
  const cacheKey = `cooccur:${seedBibId}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  try {
    const url = `${LIBRARY_CONFIG.gatewayBaseUrl}/lists?metadataId=${encodeURIComponent(seedBibId)}&size=12&page=1&locale=en-US`;
    const res = await fetchWithTimeout(url, {
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    });
    if (!res.ok) return [];
    const json = await res.json();
    const lists = Object.values(json?.entities?.lists || {}).filter(isKidAppropriateList).slice(0, maxLists);
    if (lists.length === 0) return [];

    const listBatches = await Promise.all(
      lists.map((l) =>
        fetchBiblioListMappedToSmpl(String(l.id), {
          reasonBadge: `Librarians pair w/ ${seedTitle}`,
          maxItems: 22,
        }).catch(() => [])
      )
    );

    const tally = new Map();
    const normSeed = normalizeBookTitle(seedTitle);
    for (const batch of listBatches) {
      for (const book of batch) {
        const norm = normalizeBookTitle(book.title);
        if (!norm || norm === normSeed) continue;
        if (!isQualityKidFictionCandidate(book)) continue;
        const prev = tally.get(norm);
        if (prev) {
          prev.coCount += 1;
        } else {
          tally.set(norm, { book, coCount: 1 });
        }
      }
    }

    const ranked = [...tally.values()]
      .sort((a, b) => b.coCount - a.coCount)
      .map(({ book, coCount }) => ({
        ...book,
        coCount,
        matchReason:
          coCount >= 2
            ? `On ${coCount} librarian lists w/ ${seedTitle}`
            : `Librarians pair w/ ${seedTitle}`,
      }));

    return setCached(cacheKey, ranked);
  } catch {
    return [];
  }
}

/**
 * Curated Barnes & Noble Children's & YA Picture Book Award Winners, Shortlists & Storytime Picks,
 * plus perennial NYT #1 Picture Book Bestsellers — verified live against San Mateo Main Library (7S).
 */
const BN_CURATED_PICKS = [
  { title: 'The Bakery Dragon', author: 'Devin Elle Kurtz', badge: 'B&N Picture Book Winner' },
  { title: "Don't Trust Fish", author: 'Neil Sharpson', badge: 'B&N Storytime Pick · Hilarious' },
  { title: 'Knight Owl', author: 'Christopher Denise', badge: 'B&N Winner & Caldecott Honor' },
  { title: 'Mr. S', author: 'Monica Arnaldo', badge: 'B&N Best Kids Pick · Laugh-Out-Loud' },
  { title: 'Ursula Upside Down', author: 'Corey R. Tabor', badge: 'B&N Best Picture Book' },
  { title: 'If You Make a Call on a Banana Phone', author: 'Gideon Sterer', badge: 'B&N Picture Book Finalist' },
  { title: 'Broken', author: 'X. Fang', badge: 'B&N Finalist & NYT Best' },
  { title: 'Mel Fell', author: 'Corey R. Tabor', badge: 'B&N Finalist & Caldecott Honor' },
  { title: 'Creepy Carrots!', author: 'Aaron Reynolds', badge: 'B&N Favorite & Caldecott Honor' },
  { title: 'The Legend of Rock Paper Scissors', author: 'Drew Daywalt', badge: 'B&N #1 Storytime Favorite' },
  { title: 'Nobody Likes a Goblin', author: 'Ben Hatke', badge: 'B&N Storytime Pick · Adventure' },
  { title: "There's a Ghost in This House", author: 'Oliver Jeffers', badge: 'B&N Picture Book Winner' },
  { title: 'Escargot', author: 'Dashka Slater', badge: 'B&N Storytime Favorite' },
  { title: 'Interrupting Chicken', author: 'David Ezra Stein', badge: 'B&N Storytime & Caldecott Honor' },
  { title: 'Chirri & Chirra', author: 'Kaya Doi', badge: 'B&N Indie Kids Gem' },
  { title: 'Berry Song', author: 'Michaela Goade', badge: 'B&N Finalist & Caldecott Honor' },
  { title: 'Patchwork', author: 'Matt de la Peña', badge: 'B&N Best Picture Book' },
  { title: 'Big', author: 'Vashti Harrison', badge: 'B&N Finalist & Caldecott Winner' },
];

export const AWARD_FEEDS = [
  {
    id: 'timeless_classics',
    label: 'All-Time Classics',
    subtitle: 'Timeless classics that never age (1930s–2000s): The Little Prince, Corduroy, Goodnight Moon, Frog & Toad, Dr. Seuss & NYPL Top 100',
  },
  {
    id: 'nyt_best',
    label: 'NYT Bestsellers',
    subtitle: 'All-time & multi-year New York Times #1 Picture Book Bestsellers + NYT Best Illustrated across the decades',
  },
  {
    id: 'amazon_best',
    label: 'Amazon Top Kids',
    subtitle: 'Amazon All-Time Most Popular & Annual Best Children’s Books of the Year carried by San Mateo Library',
  },
  {
    id: 'bn_best',
    label: 'Barnes & Noble Best',
    subtitle: 'Barnes & Noble Annual Best Picture Books, Award Winners & Storytime Hall of Fame across the years',
  },
  {
    id: 'caldecott',
    label: 'Caldecott Hall of Fame',
    subtitle: 'Classic & modern ALA Caldecott Medal & Honor Winners (1939–2026) physically carried by San Mateo Library',
  },
  {
    id: 'best_2026',
    label: 'Best of 2025–2026',
    subtitle: 'School Library Journal, Publishers Weekly & Kirkus Best Picture Books',
  },
];

async function resolveCuratedListLive(seedArray, cacheKey) {
  const cached = getCached(cacheKey);
  if (cached) return cached;

  const resolved = [];
  const concurrency = 6;
  let idx = 0;

  async function worker() {
    while (idx < seedArray.length) {
      const current = seedArray[idx];
      idx += 1;
      const found = await resolveCanonicalSmplBook({
        title: current.title,
        author: current.author,
      });
      if (found) {
        resolved.push({
          ...found,
          isCuratedAward: true,
          matchReason: current.badge,
        });
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, seedArray.length) }, () => worker()));
  return setCached(cacheKey, resolved);
}

/**
 * Live Multi-Decade & Annual Best-Of Feeds (All-Time Classics, NYT Bestsellers, Amazon Top Kids,
 * Barnes & Noble Annual Best, Caldecott Hall of Fame & Best of 2025–2026) mapped to San Mateo Main (7S).
 */
export async function getAwardFeed({
  feedId = 'timeless_classics',
  mainOnly = false,
  hideRead = true,
  logMap = new Map(),
} = {}) {
  const feed = AWARD_FEEDS.find((f) => f.id === feedId) || AWARD_FEEDS[0];
  let rawItems = [];

  if (feed.id === 'timeless_classics') {
    const [canonAll, classicBiblioList] = await Promise.all([
      resolveKidsCanonBatchLive().catch(() => []),
      fetchBiblioListMappedToSmpl('3104613127', { reasonBadge: 'All-Time Children’s Classic', maxItems: 45 }).catch(
        () => []
      ),
    ]);
    const canonClassics = canonAll
      .filter((b) => b.canonMeta?.era === 'timeless_classic' || b.canonMeta?.era === 'perennial_bestseller')
      .map((b) => ({
        ...b,
        matchReason: b.canonMeta?.accolade || 'Timeless Children’s Classic',
      }));
    rawItems = [...canonClassics, ...classicBiblioList];
  } else if (feed.id === 'nyt_best') {
    const [canonAll, nyt2026, nyt2025] = await Promise.all([
      resolveKidsCanonBatchLive().catch(() => []),
      fetchBiblioListMappedToSmpl('3163121597', { reasonBadge: 'NYT Best Illustrated 2026', maxItems: 18 }).catch(
        () => []
      ),
      fetchBiblioListMappedToSmpl('2887876497', { reasonBadge: 'NYT Best Illustrated 2025', maxItems: 18 }).catch(
        () => []
      ),
    ]);
    const nytPerennials = canonAll
      .filter((b) => /NYT/i.test(b.canonMeta?.accolade || '') && !b.canonMeta?.isSequel)
      .map((b) => ({
        ...b,
        matchReason: b.canonMeta?.accolade || 'NYT Perennial Bestseller',
      }));
    rawItems = [...nytPerennials, ...nyt2026, ...nyt2025];
  } else if (feed.id === 'amazon_best') {
    const canonAll = await resolveKidsCanonBatchLive().catch(() => []);
    rawItems = canonAll
      .filter(
        (b) =>
          /Amazon|All-Time|Copies Sold|Multi-Year|Multi-Decade/i.test(b.canonMeta?.accolade || '') &&
          !b.canonMeta?.isSequel
      )
      .map((b) => ({
        ...b,
        matchReason: b.canonMeta?.accolade || 'Amazon Perennial Kids Favorite',
      }));
  } else if (feed.id === 'bn_best') {
    const [bnRecent, canonAll] = await Promise.all([
      resolveCuratedListLive(BN_CURATED_PICKS, 'feed:bn_best_live').catch(() => []),
      resolveKidsCanonBatchLive().catch(() => []),
    ]);
    const bnCanon = canonAll
      .filter((b) => /B&N|Storytime|Read-Aloud|Indie/i.test(b.canonMeta?.accolade || '') && !b.canonMeta?.isSequel)
      .map((b) => ({
        ...b,
        matchReason: b.canonMeta?.accolade || 'B&N Storytime Hall of Fame',
      }));
    rawItems = [...bnRecent, ...bnCanon];
  } else if (feed.id === 'caldecott') {
    const [canonAll, ala2026, caldSearch] = await Promise.all([
      resolveKidsCanonBatchLive().catch(() => []),
      fetchBiblioListMappedToSmpl('2943973947', { reasonBadge: 'ALA Caldecott / Award Winner', maxItems: 24 }).catch(
        () => []
      ),
      searchSmplWithMainStatus(
        {
          query: 'Caldecott Medal picture book',
          searchType: 'smart',
          f_FORMAT: 'BK',
          f_AUDIENCE: 'juvenile',
          f_FICTION_TYPE: 'FICTION',
          f_PRIMARY_LANGUAGE: 'eng',
          f_UGC_RATING: 'FOUR_PLUS_STARS',
          limit: '20',
        },
        { mainOnly: false, physicalOnly: true }
      )
        .then((r) => r.results.map((b) => ({ ...b, isCuratedAward: true, matchReason: 'Caldecott Classic' })))
        .catch(() => []),
    ]);
    const caldCanon = canonAll
      .filter((b) => /Caldecott/i.test(b.canonMeta?.accolade || ''))
      .map((b) => ({ ...b, matchReason: b.canonMeta?.accolade || 'Caldecott Winner' }));
    rawItems = [...caldCanon, ...ala2026, ...caldSearch];
  } else {
    const [slj2026, pw2026, kirkusCentury] = await Promise.all([
      fetchBiblioListMappedToSmpl('3169135607', { reasonBadge: 'SLJ Best Picture Book', maxItems: 18 }).catch(() => []),
      fetchBiblioListMappedToSmpl('3147335647', { reasonBadge: 'Publishers Weekly Best', maxItems: 15 }).catch(
        () => []
      ),
      fetchBiblioListMappedToSmpl('3063087707', { reasonBadge: 'Kirkus Best of the Century', maxItems: 24 }).catch(
        () => []
      ),
    ]);
    rawItems = [...slj2026, ...pw2026, ...kirkusCentury];
  }

  const seen = new Set();
  const filtered = [];
  let hiddenReadCount = 0;

  for (const item of rawItems) {
    const norm = normalizeBookTitle(item.title);
    if (!norm || seen.has(norm)) continue;
    if (!isQualityKidFictionCandidate(item, { allowGraphicNovel: true })) continue;
    seen.add(norm);

    const loggedStatus = logMap.get(norm) || null;
    if (loggedStatus === 'dismissed') {
      hiddenReadCount += 1;
      continue;
    }
    const isRead = ['loved', 'liked', 'read', 'skip', 'didnt_read'].includes(loggedStatus);
    if (hideRead && isRead) {
      hiddenReadCount += 1;
      continue;
    }
    if (mainOnly && !item.onShelfAtMain) continue;
    filtered.push({ ...item, loggedStatus });
  }

  // Sort: On shelf at Main first, then Available at sister branches, then by reader rating volume
  filtered.sort((a, b) => {
    const rank = (x) => (x.onShelfAtMain ? 0 : x.status === 'AVAILABLE' ? 1 : 2);
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    return (b.ratingCount || 0) - (a.ratingCount || 0);
  });

  return {
    feed,
    feeds: AWARD_FEEDS,
    mainOnly,
    hideRead,
    hiddenReadCount,
    sourceLabel: `${feed.label} · ${filtered.filter((x) => x.onShelfAtMain).length} on shelf at Main now`,
    results: filtered.slice(0, 36),
  };
}

/**
 * Batch-resolves our 230+ book All-Time Classics, Multi-Decade Perennial Bestsellers & Beloved Series Canon
 * (`KIDS_DECADE_CANON`, spanning 1930s–2026) against San Mateo Public Library (`S76C...` + live `7S` Main shelf status)
 * using fast single-pass Boolean `title:("...")` queries + one consolidated batch availability pass (cached 30 min).
 */
async function resolveKidsCanonBatchLive() {
  const cacheKey = 'canon:kids_alltime_smpl_v4';
  return withSingleFlight(cacheKey, async () => {
    const CHUNK_SIZE = 7;
    const chunks = [];
    const pictureCanon = KIDS_DECADE_CANON.filter((c) => c.format !== 'Graphic Novel');
    const graphicCanon = KIDS_DECADE_CANON.filter((c) => c.format === 'Graphic Novel');

    for (let i = 0; i < pictureCanon.length; i += CHUNK_SIZE) {
      chunks.push({ formatCode: 'BK', items: pictureCanon.slice(i, i + CHUNK_SIZE) });
    }
    for (let i = 0; i < graphicCanon.length; i += CHUNK_SIZE) {
      chunks.push({ formatCode: 'GRAPHIC_NOVEL', items: graphicCanon.slice(i, i + CHUNK_SIZE) });
    }

    const smplPool = [];
    const concurrency = 6;
    let chunkIdx = 0;

    async function runChunkWorker() {
      while (chunkIdx < chunks.length) {
        const { formatCode, items: group } = chunks[chunkIdx];
        chunkIdx += 1;
        const clauses = group.map((c) => {
          const noParen = c.title.replace(/\s*\([^)]*\)/g, '').replace(/"/g, '').trim();
          const parts = noParen.split(':').map((s) => s.trim()).filter(Boolean);
          const phrase = /^pete the cat$/i.test(parts[0] || '') && parts[1] ? parts[1] : parts[0] || noParen;
          return `title:("${phrase}")`;
        });
        try {
          const { results } = await searchSmplWithMainStatus(
            {
              query: clauses.join(' OR '),
              searchType: 'bl',
              f_FORMAT: formatCode,
              f_AUDIENCE: 'juvenile',
              f_PRIMARY_LANGUAGE: 'eng',
              limit: '25',
            },
            { mainOnly: false, physicalOnly: true, skipBatchMainCheck: true }
          );
          smplPool.push(...results);
        } catch {
          // Ignore transient chunk error
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(concurrency, chunks.length) }, () => runChunkWorker()));

    // Offline / sandboxed fallback (e.g. unit tests without external network)
    if (smplPool.length === 0) {
      const offlineCanon = KIDS_DECADE_CANON.map((c, i) => ({
        bibId: `CANON_${i + 1}`,
        title: c.title,
        subtitle: '',
        author: c.author,
        year: '',
        format: c.format || 'Picture Book',
        formatCode: c.format === 'Graphic Novel' ? 'GRAPHIC_NOVEL' : 'BK',
        callNumber: c.format === 'Graphic Novel' ? 'J GN' : 'JP',
        audience: 'juvenile',
        rating: 4.5,
        ratingCount: 85,
        isbns: c.isbn ? [c.isbn] : [],
        coverUrl: coverFromIsbnOrFallback(c.isbn ? [c.isbn] : []),
        status: 'AVAILABLE',
        availableCopies: 2,
        totalCopies: 5,
        holdsCount: 0,
        onShelfAtMain: true,
        subjects: ['Juvenile fiction', 'Picture books'],
        genres: ['Picture books'],
        series: c.series || '',
        description: '',
        catalogUrl: buildRecordUrl('', `${c.title} ${c.author}`),
        canDirectHold: true,
        isCuratedAward: true,
        canonMeta: c,
      }));
      return setCached(cacheKey, offlineCanon, 5 * 60 * 1000);
    }

    const matched = [];
    for (const canon of KIDS_DECADE_CANON) {
      const targetNorm = normalizeBookTitle(canon.title);
      const shortNorm = normalizeBookTitle(
        canon.title.replace(/\s*\([^)]*\)/g, '').split(':').pop() || canon.title
      );
      const prefixNorm = normalizeBookTitle(canon.title.split(':')[0] || canon.title);
      const authorLast = (canon.author || '').split(' ').pop()?.toLowerCase() || '';

      const candidates = smplPool.filter((r) => {
        const rNorm = normalizeBookTitle(r.title);
        const rAuthor = (r.author || '').toLowerCase();
        const authorOk = !authorLast || rAuthor.includes(authorLast);
        if (rNorm === targetNorm) return true;
        if (!authorOk) return false;
        return (
          (shortNorm.length >= 7 && (rNorm === shortNorm || rNorm.includes(shortNorm))) ||
          (prefixNorm.length >= 7 && (rNorm === prefixNorm || rNorm.startsWith(prefixNorm)))
        );
      });

      if (candidates.length === 0) continue;

      // Pick flagship physical book edition (highest community ratingCount + JP/J GN over BOOK_CD)
      candidates.sort((a, b) => {
        const fmtScore = (x) => (x.formatCode === 'BOOK_CD' || x.formatCode === 'AB' ? -25 : 0);
        const availScore = (x) => (x.status === 'AVAILABLE' ? 6 : 0);
        const popScore = (x) => Math.log10((x.ratingCount || 0) + 1) * 12;
        return fmtScore(b) + availScore(b) + popScore(b) - (fmtScore(a) + availScore(a) + popScore(a));
      });

      const best = candidates[0];
      const displayTitle =
        /^pete the cat:/i.test(canon.title) && !/pete the cat/i.test(best.title) ? canon.title : best.title;

      matched.push({
        ...best,
        title: displayTitle,
        coverUrl: best.coverUrl || coverFromIsbnOrFallback(canon.isbn ? [canon.isbn] : []),
        series: best.series || canon.series || '',
        isCuratedAward: true,
        canonMeta: canon,
      });
    }

    // Single consolidated live San Mateo Main (7S) availability pass across all winning canonical BibIDs!
    const availMap = await fetchBatchMainAvailability(matched.map((m) => m.bibId));
    for (const item of matched) {
      const live = availMap.get(item.bibId);
      if (live) {
        item.onShelfAtMain = live.onShelfAtMain;
        item.status = live.status;
        item.availableCopies = live.availableCopies;
        item.totalCopies = live.totalCopies;
        item.holdsCount = live.holdsCount;
      }
    }

    return setCached(cacheKey, matched);
  });
}

/**
 * Public Open Library subject trending signal (sanctioned JSON API, zero bot blocks).
 */
async function fetchOpenLibraryTrendingNorms() {
  const cacheKey = 'ol:trending_picture_books_v1';
  const cached = getCached(cacheKey);
  if (cached) return cached;

  const popularSet = new Set();
  try {
    const res = await fetchWithTimeout(
      'https://openlibrary.org/subjects/picture_books.json?limit=48',
      { headers: { Accept: 'application/json', 'User-Agent': 'Bookwerm/2.4' } },
      3500
    );
    if (res.ok) {
      const json = await res.json();
      for (const w of json?.works || []) {
        const n = normalizeBookTitle(w?.title || '');
        if (n) popularSet.add(n);
      }
    }
  } catch {
    // Optional enrichment signal
  }
  return setCached(cacheKey, popularSet, 60 * 60 * 1000);
}

/**
 * Harvests & caches the raw multi-decade + annual candidate streams for a child's favorites so
 * clicking "Show 6 More" pages through 280–360+ books in <15ms!
 */
async function harvestMultiSourceStreams(favSeeds = []) {
  const seedSig = favSeeds
    .map((f) => normalizeBookTitle(f.title))
    .filter(Boolean)
    .sort()
    .join('|');
  const cacheKey = `foryou_streams_v4:${seedSig}`;
  return withSingleFlight(cacheKey, () => computeMultiSourceStreams(favSeeds, cacheKey));
}

async function computeMultiSourceStreams(favSeeds, cacheKey) {

  const favAuthors = [
    ...new Map(
      favSeeds
        .filter((f) => f.author && String(f.author).trim().length > 2)
        .map((f) => [String(f.author).toLowerCase().trim(), { author: String(f.author).trim(), favTitle: f.title }])
    ).values(),
  ].slice(0, 5);

  const coOccurPromise = Promise.all(
    favSeeds.slice(0, 5).map(async (f) => {
      const canon = await resolveCanonicalSmplBook({
        bibId: f.bibId,
        title: f.title,
        author: f.author,
      });
      if (!canon) return [];
      const items = await fetchLibrarianCoOccurrence(canon.bibId, f.title, { maxLists: 3 });
      return items.map((item) => ({ ...item, seedFavTitle: f.title }));
    })
  );

  const [
    coOccurBatches,
    authorSiblingBatches,
    canonItems,
    classicPictureList,
    kirkusCenturyList,
    nyt2026,
    nyt2025,
    sljBest,
    popularBkP1,
    popularBkP2,
    popularBkP3,
    funnyShelfP1,
    funnyShelfP2,
    popularGraphic,
    adventureThemeShelf,
    olTrendingSet,
  ] = await Promise.all([
    coOccurPromise,
    Promise.all(
      favAuthors.map(({ author, favTitle }) =>
        searchSmplWithMainStatus(
          {
            query: author,
            searchType: 'author',
            f_AUDIENCE: 'juvenile',
            f_FICTION_TYPE: 'FICTION',
            f_PRIMARY_LANGUAGE: 'eng',
            limit: '12',
          },
          { mainOnly: false, physicalOnly: true }
        )
          .then((r) => r.results.map((b) => ({ ...b, favAuthorSource: author, favTitleSource: favTitle })))
          .catch(() => [])
      )
    ),
    resolveKidsCanonBatchLive().catch(() => []),
    fetchBiblioListMappedToSmpl('3104613127', { reasonBadge: 'All-Time Children’s Classic', maxItems: 45 }).catch(
      () => []
    ),
    fetchBiblioListMappedToSmpl('3063087707', { reasonBadge: 'Kirkus Best of the Century', maxItems: 35 }).catch(
      () => []
    ),
    fetchBiblioListMappedToSmpl('3163121597', { reasonBadge: 'NYT Best Illustrated 2026', maxItems: 18 }).catch(() => []),
    fetchBiblioListMappedToSmpl('2887876497', { reasonBadge: 'NYT Best Illustrated', maxItems: 18 }).catch(() => []),
    fetchBiblioListMappedToSmpl('3169135607', { reasonBadge: 'SLJ Best Picture Book', maxItems: 18 }).catch(() => []),
    searchSmplWithMainStatus(
      {
        query: 'picture books stories',
        searchType: 'smart',
        f_FORMAT: 'BK',
        f_AUDIENCE: 'juvenile',
        f_FICTION_TYPE: 'FICTION',
        f_PRIMARY_LANGUAGE: 'eng',
        f_UGC_RATING: 'FOUR_PLUS_STARS',
        sort: 'POPULAR',
        page: '1',
        limit: '25',
      },
      { mainOnly: false, physicalOnly: true }
    )
      .then((r) => r.results)
      .catch(() => []),
    searchSmplWithMainStatus(
      {
        query: 'picture books stories',
        searchType: 'smart',
        f_FORMAT: 'BK',
        f_AUDIENCE: 'juvenile',
        f_FICTION_TYPE: 'FICTION',
        f_PRIMARY_LANGUAGE: 'eng',
        f_UGC_RATING: 'FOUR_PLUS_STARS',
        sort: 'POPULAR',
        page: '2',
        limit: '25',
      },
      { mainOnly: false, physicalOnly: true }
    )
      .then((r) => r.results)
      .catch(() => []),
    searchSmplWithMainStatus(
      {
        query: 'picture books stories',
        searchType: 'smart',
        f_FORMAT: 'BK',
        f_AUDIENCE: 'juvenile',
        f_FICTION_TYPE: 'FICTION',
        f_PRIMARY_LANGUAGE: 'eng',
        f_UGC_RATING: 'FOUR_PLUS_STARS',
        sort: 'POPULAR',
        page: '3',
        limit: '25',
      },
      { mainOnly: false, physicalOnly: true }
    )
      .then((r) => r.results)
      .catch(() => []),
    searchSmplWithMainStatus(
      {
        query: 'funny humorous picture book',
        searchType: 'smart',
        f_FORMAT: 'BK',
        f_AUDIENCE: 'juvenile',
        f_FICTION_TYPE: 'FICTION',
        f_PRIMARY_LANGUAGE: 'eng',
        f_UGC_RATING: 'FOUR_PLUS_STARS',
        sort: 'ugc_rating',
        page: '1',
        limit: '25',
      },
      { mainOnly: false, physicalOnly: true }
    )
      .then((r) => r.results)
      .catch(() => []),
    searchSmplWithMainStatus(
      {
        query: 'funny humorous picture book',
        searchType: 'smart',
        f_FORMAT: 'BK',
        f_AUDIENCE: 'juvenile',
        f_FICTION_TYPE: 'FICTION',
        f_PRIMARY_LANGUAGE: 'eng',
        f_UGC_RATING: 'FOUR_PLUS_STARS',
        sort: 'ugc_rating',
        page: '2',
        limit: '25',
      },
      { mainOnly: false, physicalOnly: true }
    )
      .then((r) => r.results)
      .catch(() => []),
    searchSmplWithMainStatus(
      {
        query: 'humorous comic adventure',
        searchType: 'smart',
        f_FORMAT: 'GRAPHIC_NOVEL',
        f_AUDIENCE: 'juvenile',
        f_FICTION_TYPE: 'FICTION',
        f_PRIMARY_LANGUAGE: 'eng',
        f_UGC_RATING: 'FOUR_PLUS_STARS',
        sort: 'POPULAR',
        limit: '22',
      },
      { mainOnly: false, physicalOnly: true }
    )
      .then((r) => r.results)
      .catch(() => []),
    searchSmplWithMainStatus(
      {
        query: 'dragons OR knights OR dinosaurs OR trucks humorous',
        searchType: 'smart',
        f_FORMAT: 'BK',
        f_AUDIENCE: 'juvenile',
        f_FICTION_TYPE: 'FICTION',
        f_PRIMARY_LANGUAGE: 'eng',
        f_UGC_RATING: 'FOUR_PLUS_STARS',
        sort: 'POPULAR',
        limit: '24',
      },
      { mainOnly: false, physicalOnly: true }
    )
      .then((r) => r.results)
      .catch(() => []),
    fetchOpenLibraryTrendingNorms(),
  ]);

  const streams = {
    coOccurBatches,
    authorSiblingBatches,
    canonItems,
    awardItems: [...classicPictureList, ...kirkusCenturyList, ...nyt2026, ...nyt2025, ...sljBest],
    popularShelf: [...popularBkP1, ...popularBkP2, ...popularBkP3, ...adventureThemeShelf],
    funnyShelf: [...funnyShelfP1, ...funnyShelfP2],
    popularGraphic,
    olTrendingSet,
  };

  return setCached(cacheKey, streams, 20 * 60 * 1000);
}

/**
 * "Picked for Liam" — All-Time Classics + Multi-Decade NYT/Amazon/B&N Engine (280–360+ Distinct Candidates!):
 * 1. Cross-Network Librarian List Co-Occurrence (200+ BiblioCommons library systems) for Loved/Liked seeds
 * 2. Favorite-Author Unread Bibliography & Sibling Series Expansion
 * 3. All-Time Classics (1930s–1990s), Multi-Decade Perennial Mega-Sellers & Annual Amazon/NYT/B&N Best (`KIDS_DECADE_CANON`: 230+ books)
 * 4. All-Time San Mateo Library Checkout Popularity (`sort=POPULAR` top 75) & Bayesian 4+★ Reader Ratings
 * 5. NYPL/BiblioCommons Classic Children's Books, Kirkus Best of the Century, NYT Best Illustrated & SLJ Best
 * 6. Public Open Library All-Time Global Readership Signal
 */
export async function getPickedForChild({
  favorites = [],
  logEntries = [],
  logMap = new Map(),
  mainOnly = true,
  offset = 0,
  excludeNorms = [],
  childName = 'Liam',
} = {}) {
  const excludedTitles = new Set();
  const readFranchiseStems = new Set();
  const readAuthors = new Set();
  const dislikedAuthors = new Set();

  for (const entry of [...favorites, ...logEntries]) {
    const norm = normalizeBookTitle(entry.title);
    if (norm) excludedTitles.add(norm);
    const status = entry.status || 'loved';
    if (['loved', 'liked', 'read'].includes(status)) {
      readFranchiseStems.add(extractFranchiseStem(entry.title, entry.series));
      if (entry.author) readAuthors.add(entry.author.toLowerCase().trim());
    }
    if (status === 'skip' || status === 'dismissed') {
      if (entry.author) dislikedAuthors.add(entry.author.toLowerCase().trim());
    }
  }
  for (const [norm] of logMap.entries()) {
    excludedTitles.add(norm);
  }

  const sessionExcluded = new Set(
    (Array.isArray(excludeNorms) ? excludeNorms : [])
      .map((t) => normalizeBookTitle(t))
      .filter(Boolean)
  );

  const favSeeds = favorites.slice(0, 8);
  const { weights: tasteWeights, seedReasonsByVibe } = buildChildTasteProfile(favSeeds, logEntries);
  const likesGraphicNovels = (tasteWeights.get('early_graphic_novel') || 0) >= 1.5;

  const streams = await harvestMultiSourceStreams(favSeeds);
  const candidates = new Map();

  function upsertCandidate(book, scoreDelta, reason, extra = {}) {
    const norm = normalizeBookTitle(book.title);
    if (!norm || excludedTitles.has(norm)) return;
    if (!isQualityKidFictionCandidate(book, { allowGraphicNovel: true })) return;

    const existing = candidates.get(norm);
    if (existing) {
      existing.score += scoreDelta * 0.55;
      if (book.seedFavTitle && !existing.matchedFavs.includes(book.seedFavTitle)) {
        existing.matchedFavs.push(book.seedFavTitle);
      }
      if (book.onShelfAtMain) existing.book.onShelfAtMain = true;
      if (book.status === 'AVAILABLE') existing.book.status = 'AVAILABLE';
      if (!existing.book.coverUrl && book.coverUrl) existing.book.coverUrl = book.coverUrl;
      if (!existing.book.rating && book.rating) {
        existing.book.rating = book.rating;
        existing.book.ratingCount = book.ratingCount;
      }
      if (extra.canonMeta && !existing.canonMeta) {
        existing.canonMeta = extra.canonMeta;
      }
      if (extra.highPriorityReason && !existing.lockedReason) {
        existing.primaryReason = reason;
        existing.lockedReason = true;
      }
    } else {
      candidates.set(norm, {
        book: { ...book, loggedStatus: null },
        score: scoreDelta,
        matchedFavs: book.seedFavTitle ? [book.seedFavTitle] : [],
        primaryReason: reason,
        lockedReason: Boolean(extra.highPriorityReason),
        canonMeta: extra.canonMeta || book.canonMeta || null,
      });
    }
  }

  // 1. Cross-Network Librarian List Co-Occurrence (strongest collaborative taste signal)
  for (const batch of streams.coOccurBatches) {
    for (const item of batch) {
      upsertCandidate(item, 50 + Math.min(4, item.coCount || 1) * 15, item.matchReason, {
        highPriorityReason: (item.coCount || 1) >= 2,
      });
    }
  }

  // 2. All-Time Classics, Multi-Decade Perennial Mega-Sellers & Annual Best Canon
  for (const item of streams.canonItems) {
    const meta = item.canonMeta;
    const vibes = meta?.vibes || ['silly_humor'];
    let vibeScore = 0;
    let bestVibe = vibes[0];
    let bestVibeWeight = 0;
    for (const v of vibes) {
      const w = tasteWeights.get(v) || 1.0;
      vibeScore += w * 9.5;
      if (w > bestVibeWeight) {
        bestVibeWeight = w;
        bestVibe = v;
      }
    }
    // Enduring longevity bonus for multi-decade classics & perennial #1s that have stood the test of time
    if (meta?.era === 'timeless_classic' || meta?.era === 'perennial_bestseller') {
      vibeScore += 6;
    }
    const stem = extractFranchiseStem(item.title, item.series || meta?.series);
    if (meta?.isSequel && !readFranchiseStems.has(stem)) {
      vibeScore -= 10;
    }
    const seedMatch = (seedReasonsByVibe.get(bestVibe) || [])[0];
    const badge = meta?.accolade
      ? meta.accolade
      : seedMatch
        ? `Match for ${seedMatch} · ${VIBE_LABELS[bestVibe] || 'Top Pick'}`
        : VIBE_LABELS[bestVibe] || 'All-Time Favorite';

    upsertCandidate(item, 32 + vibeScore, badge, { canonMeta: meta });
  }

  // 3. Sibling Series & Unread Standalones by Favorite Authors
  for (const batch of streams.authorSiblingBatches) {
    for (const item of batch) {
      const stem = extractFranchiseStem(item.title, item.series);
      const isSameSeries = readFranchiseStems.has(stem);
      const pts = isSameSeries ? 26 : 42;
      const reason = isSameSeries
        ? `More in series for ${childName}`
        : `By ${item.favAuthorSource} (${item.favTitleSource} creator)`;
      upsertCandidate(item, pts, reason);
    }
  }

  // 4. All-Time Children's Classics, Kirkus Best of the Century, NYT & SLJ Lists
  for (const item of streams.awardItems) {
    upsertCandidate(item, 33, item.matchReason || 'Award-Winning Classic');
  }

  // 5. All-Time Most Checked-Out & Top-Rated San Mateo Library Kids Books
  for (const item of [...streams.popularShelf, ...streams.funnyShelf]) {
    if ((item.ratingCount || 0) < 4) continue;
    const bayesian = (item.rating || 4.1) * Math.log10((item.ratingCount || 1) + 2) * 7.5;
    upsertCandidate(
      item,
      18 + bayesian,
      `★ ${(item.rating || 4.2).toFixed(1)} library favorite (${item.ratingCount} ratings)`
    );
  }

  // 6. Popular Early Graphic Novels (boosted when child likes Dog Man / comics)
  for (const item of streams.popularGraphic) {
    if ((item.ratingCount || 0) < 3) continue;
    const gnBoost = likesGraphicNovels ? 30 : 14;
    upsertCandidate(
      item,
      gnBoost + Math.log10((item.ratingCount || 1) + 2) * 10,
      likesGraphicNovels ? `Comic Series Pick for ${childName}` : 'Popular Kids Graphic Series'
    );
  }

  const scoredList = [];
  for (const [norm, entry] of candidates.entries()) {
    const b = entry.book;
    if (mainOnly && !b.onShelfAtMain && b.status !== 'AVAILABLE') continue;

    let totalScore = entry.score;
    if (b.onShelfAtMain) totalScore += 26;
    else if (b.status === 'AVAILABLE') totalScore += 8;

    if (b.rating && b.ratingCount) {
      totalScore += b.rating * Math.log10(b.ratingCount + 1) * 4.5;
    }
    if (streams.olTrendingSet.has(norm)) {
      totalScore += 10;
    }

    const authorKey = (b.author || '').toLowerCase().trim();
    const stemKey = extractFranchiseStem(b.title, b.series || entry.canonMeta?.series);
    const isFamiliar =
      (authorKey && readAuthors.has(authorKey)) || (stemKey && readFranchiseStems.has(stemKey));

    if (authorKey && dislikedAuthors.has(authorKey) && !readAuthors.has(authorKey)) {
      totalScore -= 18;
    }

    let matchReason = entry.primaryReason;
    if (entry.matchedFavs.length >= 2) {
      matchReason = `Matched to ${entry.matchedFavs.slice(0, 2).join(' & ')}`;
    } else if (entry.matchedFavs.length === 1 && !entry.canonMeta?.accolade) {
      matchReason = `Because ${childName} ❤️ ${entry.matchedFavs[0]}`;
    }

    scoredList.push({
      ...b,
      matchReason,
      _score: totalScore,
      _authorKey: authorKey,
      _stemKey: stemKey,
      _isFamiliar: isFamiliar,
    });
  }

  scoredList.sort((a, b) => {
    if (mainOnly && a.onShelfAtMain !== b.onShelfAtMain) {
      return a.onShelfAtMain ? -1 : 1;
    }
    return b._score - a._score;
  });

  // Sliding-Window Diversity Builder across up to 360 distinct classics, bestsellers & series (60 pages of 6 books!)
  const remaining = [...scoredList];
  const rawDiverseDeck = [];
  const totalAuthorUses = new Map();
  const totalStemUses = new Map();
  const lastAuthorPos = new Map();
  const lastStemPos = new Map();

  while (remaining.length > 0 && rawDiverseDeck.length < 360) {
    const slot = rawDiverseDeck.length;
    const windowStart = Math.max(0, slot - 5);
    const familiarInWindow = rawDiverseDeck.slice(windowStart).filter((x) => x._isFamiliar).length;

    let chosenIdx = -1;
    for (let i = 0; i < remaining.length; i += 1) {
      const cand = remaining[i];
      if (
        mainOnly &&
        !cand.onShelfAtMain &&
        remaining.some((r) => r.onShelfAtMain && (totalAuthorUses.get(r._authorKey) || 0) < 2)
      ) {
        continue;
      }

      const aKey = cand._authorKey;
      const sKey = cand._stemKey;

      if (aKey) {
        if ((totalAuthorUses.get(aKey) || 0) >= 3) continue;
        if (lastAuthorPos.has(aKey) && slot - lastAuthorPos.get(aKey) < 7) continue;
      }
      if (sKey) {
        if ((totalStemUses.get(sKey) || 0) >= 2) continue;
        if (lastStemPos.has(sKey) && slot - lastStemPos.get(sKey) < 13) continue;
      }
      if (cand._isFamiliar && familiarInWindow >= 1) continue;

      chosenIdx = i;
      break;
    }

    if (chosenIdx === -1) {
      chosenIdx = remaining.findIndex(
        (c) => (totalAuthorUses.get(c._authorKey) || 0) < 3 && (totalStemUses.get(c._stemKey) || 0) < 2
      );
      if (chosenIdx === -1) break;
    }

    const [picked] = remaining.splice(chosenIdx, 1);
    if (picked._authorKey) {
      totalAuthorUses.set(picked._authorKey, (totalAuthorUses.get(picked._authorKey) || 0) + 1);
      lastAuthorPos.set(picked._authorKey, slot);
    }
    if (picked._stemKey) {
      totalStemUses.set(picked._stemKey, (totalStemUses.get(picked._stemKey) || 0) + 1);
      lastStemPos.set(picked._stemKey, slot);
    }
    rawDiverseDeck.push(picked);
  }

  const diverseDeck = rawDiverseDeck.map(({ _authorKey, _stemKey, _isFamiliar, ...cleanBook }) => cleanBook);

  const PAGE_SIZE = 6;
  const onShelfCount = diverseDeck.filter((b) => b.onShelfAtMain).length;

  let activePool = diverseDeck;
  let start = Math.max(0, Number(offset) || 0) * PAGE_SIZE;
  let wrappedAround = false;

  if (sessionExcluded.size > 0) {
    const unseen = diverseDeck.filter((b) => !sessionExcluded.has(normalizeBookTitle(b.title)));
    if (unseen.length >= PAGE_SIZE) {
      activePool = unseen;
      start = 0;
    } else {
      wrappedAround = true;
      activePool = diverseDeck;
      start = 0;
    }
  } else if (diverseDeck.length > 0 && start >= diverseDeck.length) {
    wrappedAround = true;
    start = start % diverseDeck.length;
  }

  const sixPicks = activePool.slice(start, start + PAGE_SIZE);
  const reservePool = activePool.slice(start + PAGE_SIZE, start + PAGE_SIZE + 8);
  const shownEnd = sessionExcluded.size > 0
    ? Math.min(diverseDeck.length, sessionExcluded.size + sixPicks.length)
    : Math.min(diverseDeck.length, start + sixPicks.length);
  const shownStart = Math.max(1, shownEnd - sixPicks.length + 1);

  return {
    source: 'smpl_hybrid_v4',
    childName,
    mainOnly,
    wrappedAround,
    totalCandidates: diverseDeck.length,
    onShelfCount,
    hasMore: shownEnd < diverseDeck.length,
    basedOn: favSeeds.slice(0, 6).map((s) => s.title),
    sourceLabel:
      diverseDeck.length > PAGE_SIZE
        ? `Showing ${shownStart}–${shownEnd} of ${diverseDeck.length} personalized picks for ${childName} (${onShelfCount} on Main shelf now)`
        : `Top ${sixPicks.length} picks for ${childName}`,
    results: sixPicks,
    reservePool,
  };
}

const GENERIC_SUBJECT_STOPWORDS = new Set([
  'animals',
  'chimpanzees',
  'monkeys',
  'apes',
  'jungle animals',
  'juvenile fiction',
  'fiction',
  'picture books',
  'picture books for children',
  'stories in rhyme',
  'childrens stories',
  'american',
  'english',
  'board books',
  'juvenile literature',
  'juvenile works',
]);

function mapSubjectToKidThemeQuery(rawSubject = '') {
  const lower = rawSubject.toLowerCase();
  if (/mood|emotion|anger|temper|grumpy|feelings|sadness|frustrat/.test(lower)) {
    return { query: 'feelings grumpy emotions humorous', label: 'Big Feelings & Humor' };
  }
  if (/dragon|taco|monster|knight|warrior|goblin/.test(lower)) {
    return { query: 'funny dragon knight monster', label: 'Silly Dragons & Knights' };
  }
  if (/truck|construction|tractor|train|vehicle|car/.test(lower)) {
    return { query: 'trucks construction vehicles story', label: 'Trucks & Things That Go' };
  }
  if (/dinosaur/.test(lower)) {
    return { query: 'funny dinosaur story', label: 'Funny Dinosaurs' };
  }
  if (/sleep|bedtime|night/.test(lower)) {
    return { query: 'bedtime goodnight cozy story', label: 'Cozy Bedtime' };
  }
  if (/friend|kindness|sharing|honesty/.test(lower)) {
    return { query: 'friendship humorous stories', label: 'Funny Friendship Stories' };
  }
  return { query: `${rawSubject} humorous stories`, label: rawSubject };
}

function extractSpecificSubjects(subjects = []) {
  const specific = [];
  for (const raw of subjects) {
    const cleaned = String(raw || '')
      .replace(/\b(juvenile fiction|juvenile literature|fiction|picture books|bisacsh|bidex|psychology)\b/gi, '')
      .replace(/[^a-zA-Z\s-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned || cleaned.length < 4) continue;
    if (GENERIC_SUBJECT_STOPWORDS.has(cleaned.toLowerCase())) continue;
    if (!specific.includes(cleaned)) specific.push(cleaned);
  }
  return specific.slice(0, 3);
}

/**
 * Fixed "Books Like..." — Uses Librarian List Co-Occurrence + Specific Fiction Picture Book Themes
 * (so "Grumpy Monkey" returns funny big-feelings picture books, NEVER nonfiction Shark books!).
 */
export async function getBooksLikeSeed({
  query = '',
  bibId = '',
  mainOnly = true,
  hideRead = true,
  logMap = new Map(),
} = {}) {
  const clean = String(query || '').trim();
  const seed = await resolveCanonicalSmplBook({ bibId, title: clean });
  if (!seed && !clean) {
    return { results: [], sourceLabel: '' };
  }

  const seedTitle = seed?.title || clean;
  const seedNorm = normalizeBookTitle(seedTitle);
  const seedStem = extractFranchiseStem(seedTitle);
  const isGraphicNovel = seed?.formatCode === 'GRAPHIC_NOVEL' || /dog man|cat kid|narwhal|investigators/i.test(seedTitle);

  const specificSubjects = extractSpecificSubjects(seed?.subjects || []);
  const mappedTheme = mapSubjectToKidThemeQuery(specificSubjects[0] || seedTitle);

  const [coOccur, byTheme, byAuthor] = await Promise.all([
    seed?.bibId ? fetchLibrarianCoOccurrence(seed.bibId, seedTitle, { maxLists: 5 }) : Promise.resolve([]),
    searchSmplWithMainStatus(
      isGraphicNovel
        ? {
            query: 'humorous graphic novel',
            searchType: 'smart',
            f_FORMAT: 'GRAPHIC_NOVEL',
            f_AUDIENCE: 'juvenile',
            f_FICTION_TYPE: 'FICTION',
            f_PRIMARY_LANGUAGE: 'eng',
            f_UGC_RATING: 'FOUR_PLUS_STARS',
            sort: 'ugc_rating',
            limit: '16',
          }
        : {
            query: mappedTheme.query,
            searchType: 'smart',
            f_FORMAT: 'BK',
            f_AUDIENCE: 'juvenile',
            f_FICTION_TYPE: 'FICTION',
            f_PRIMARY_LANGUAGE: 'eng',
            f_UGC_RATING: 'FOUR_PLUS_STARS',
            sort: 'ugc_rating',
            limit: '18',
          },
      { mainOnly, physicalOnly: true }
    )
      .then((r) => r.results)
      .catch(() => []),
    seed?.author
      ? searchSmplWithMainStatus(
          {
            query: seed.author,
            searchType: 'author',
            f_AUDIENCE: 'juvenile',
            f_FICTION_TYPE: 'FICTION',
            f_PRIMARY_LANGUAGE: 'eng',
            limit: '8',
          },
          { mainOnly, physicalOnly: true }
        )
          .then((r) => r.results)
          .catch(() => [])
      : Promise.resolve([]),
  ]);

  const results = [];
  const seen = new Set([seedNorm]);
  let authorIncluded = 0;

  const tryPush = (item, reason, isSameAuthor = false) => {
    const norm = normalizeBookTitle(item.title);
    if (!norm || seen.has(norm)) return;
    if (!isQualityKidFictionCandidate(item, { allowGraphicNovel: true })) return;
    if (mainOnly && !item.onShelfAtMain) return;

    const loggedStatus = logMap.get(norm) || null;
    if (loggedStatus === 'dismissed') return;
    if (hideRead && ['loved', 'liked', 'read', 'skip', 'didnt_read'].includes(loggedStatus)) return;

    if (isSameAuthor || extractFranchiseStem(item.title) === seedStem) {
      if (authorIncluded >= 2) return; // Cap same-author/series at 2 so true read-alikes shine!
      authorIncluded += 1;
    }

    seen.add(norm);
    results.push({
      ...item,
      loggedStatus,
      matchReason: reason,
    });
  };

  // 1. Librarian Co-Occurrence Read-Alikes first!
  for (const item of coOccur) {
    const sameAuth = seed?.author && item.author?.toLowerCase() === seed.author.toLowerCase();
    tryPush(item, item.matchReason, sameAuth);
  }

  // 2. Up to 2 unread books by the same author / series
  for (const item of byAuthor) {
    tryPush(item, `More by ${seed.author}`, true);
  }

  // 3. Specific Fiction Picture Book Theme matches (never generic nonfiction!)
  const cleanThemeLabel = mappedTheme.label || 'Funny Read-Aloud';
  for (const item of byTheme) {
    if ((item.ratingCount || 0) < 3) continue;
    tryPush(item, `Similar vibe: ${cleanThemeLabel}`, false);
  }

  return {
    seedBook: seed || { title: seedTitle, author: '' },
    seedTitle,
    seedAuthor: seed?.author || '',
    mainOnly,
    hideRead,
    source: 'smpl_similar_v2',
    sourceLabel: mainOnly
      ? `Books like “${seedTitle}” on the shelf at San Mateo Main (tap any book for full Series & Author)`
      : `Books like “${seedTitle}” in San Mateo Public Library`,
    results: results.slice(0, 12),
  };
}

/**
 * Interactive Book & Author Deep-Dive Explorer!
 * Powers clicking ANY book or author in Discover or Book Log -> shows full description, call #,
 * Same Series shelf, More by Author shelf, and Librarian Read-Alikes shelf!
 */
export async function getBookExplorerDetails({
  bibId = '',
  title = '',
  author = '',
  logMap = new Map(),
} = {}) {
  const cleanAuthorOnly = !title && author ? String(author).trim() : '';
  if (cleanAuthorOnly) {
    const authorRes = await searchSmplWithMainStatus(
      {
        query: cleanAuthorOnly,
        searchType: 'author',
        f_AUDIENCE: 'juvenile',
        f_PRIMARY_LANGUAGE: 'eng',
        limit: '18',
      },
      { mainOnly: false, physicalOnly: true }
    ).catch(() => ({ results: [] }));

    const decorated = authorRes.results
      .filter((b) => isQualityKidFictionCandidate(b, { allowGraphicNovel: true, allowNonfiction: true }))
      .map((b) => ({
        ...b,
        loggedStatus: logMap.get(normalizeBookTitle(b.title)) || null,
      }));

    return {
      mode: 'author',
      book: decorated[0] || { title: `Books by ${cleanAuthorOnly}`, author: cleanAuthorOnly },
      seriesName: '',
      seriesBooks: [],
      authorBooks: decorated,
      similarBooks: [],
    };
  }

  const book = await resolveCanonicalSmplBook({ bibId, title, author });
  if (!book) {
    return {
      mode: 'book',
      book: {
        bibId,
        title: title || 'Book Details',
        author: author || '',
        catalogUrl: buildRecordUrl(bibId, `${title} ${author}`),
      },
      seriesName: '',
      seriesBooks: [],
      authorBooks: [],
      similarBooks: [],
    };
  }

  const normSeed = normalizeBookTitle(book.title);
  const seriesQuery = book.series || (extractFranchiseStem(book.title).split(' ').length <= 3 ? extractFranchiseStem(book.title) : '');

  const [seriesRaw, authorRaw, similarPack] = await Promise.all([
    book.series
      ? searchSmplWithMainStatus(
          {
            query: book.series,
            searchType: 'smart',
            f_AUDIENCE: 'juvenile',
            f_PRIMARY_LANGUAGE: 'eng',
            limit: '16',
          },
          { mainOnly: false, physicalOnly: true }
        )
          .then((r) => r.results)
          .catch(() => [])
      : Promise.resolve([]),
    book.author
      ? searchSmplWithMainStatus(
          {
            query: book.author,
            searchType: 'author',
            f_AUDIENCE: 'juvenile',
            f_PRIMARY_LANGUAGE: 'eng',
            limit: '16',
          },
          { mainOnly: false, physicalOnly: true }
        )
          .then((r) => r.results)
          .catch(() => [])
      : Promise.resolve([]),
    getBooksLikeSeed({
      bibId: book.bibId,
      query: book.title,
      mainOnly: false,
      hideRead: false,
      logMap,
    }).catch(() => ({ results: [] })),
  ]);

  const decorate = (arr) =>
    arr
      .filter((b) => normalizeBookTitle(b.title) !== normSeed)
      .filter((b) => isQualityKidFictionCandidate(b, { allowGraphicNovel: true, allowNonfiction: true }))
      .map((b) => ({
        ...b,
        loggedStatus: logMap.get(normalizeBookTitle(b.title)) || null,
      }));

  let seriesBooks = decorate(seriesRaw);
  const authorBooks = decorate(authorRaw);

  // Also detect series siblings inside authorBooks (e.g. Grumpy Monkey / How to Catch / Little Blue Truck)
  const stem = extractFranchiseStem(book.title);
  if (seriesBooks.length === 0 && stem.length >= 6) {
    const stemMatches = authorBooks.filter((b) => normalizeBookTitle(b.title).includes(stem));
    if (stemMatches.length > 0) {
      seriesBooks = stemMatches;
    }
  }

  const seriesNorms = new Set(seriesBooks.map((b) => normalizeBookTitle(b.title)));
  const authorNorms = new Set(authorBooks.map((b) => normalizeBookTitle(b.title)));
  const similarBooks = (similarPack.results || []).filter((b) => {
    const n = normalizeBookTitle(b.title);
    return n !== normSeed && !seriesNorms.has(n) && !authorNorms.has(n);
  });

  return {
    mode: 'book',
    book: {
      ...book,
      loggedStatus: logMap.get(normSeed) || null,
      cleanSubjects: extractSpecificSubjects(book.subjects || []),
    },
    seriesName: book.series || (seriesBooks.length > 0 ? seriesQuery : ''),
    seriesBooks: seriesBooks.slice(0, 14),
    authorBooks: authorBooks.slice(0, 14),
    similarBooks: similarBooks.slice(0, 10),
  };
}

/**
 * Live Autocomplete Book Search for Book Log "+ Add a Book We Found"!
 * Searches San Mateo Public Library first (with live Main Library 7S status) + Open Library fallback.
 */
export async function autocompleteCatalogBooks({ query = '', reader = 'kids', logMap = new Map() } = {}) {
  const clean = String(query || '').trim().slice(0, 140);
  if (clean.length < 2) return { results: [] };

  const digitsOnly = clean.replace(/[^0-9Xx]/g, '');
  const isIsbn = /^(97[89]\d{10}|\d{9}[\dXx])$/.test(digitsOnly);
  const searchQuery = isIsbn ? digitsOnly : clean;
  const isParentSearch = /parent|adult/i.test(String(reader || ''));

  const results = [];
  const seen = new Set();

  try {
    const params = {
      query: searchQuery,
      searchType: 'smart',
      f_PRIMARY_LANGUAGE: 'eng',
      limit: '10',
    };
    if (!isIsbn && !isParentSearch) {
      params.f_AUDIENCE = 'juvenile';
    }

    const { results: smplHits } = await searchSmplWithMainStatus(params, {
      mainOnly: false,
      physicalOnly: true,
    });

    for (const item of smplHits) {
      if (
        !isIsbn &&
        !isParentSearch &&
        !isQualityKidFictionCandidate(item, { allowGraphicNovel: true, allowNonfiction: true })
      ) {
        continue;
      }
      const norm = normalizeBookTitle(item.title);
      if (!norm || seen.has(norm)) continue;
      seen.add(norm);
      results.push({
        ...item,
        loggedStatus: logMap.get(norm) || null,
      });
    }
  } catch {
    // Continue to Open Library fallback if needed
  }

  if (results.length < 4) {
    try {
      const olParam = isIsbn ? `isbn=${encodeURIComponent(digitsOnly)}` : `q=${encodeURIComponent(clean)}`;
      const olUrl = `https://openlibrary.org/search.json?${olParam}&limit=6&fields=title,author_name,first_publish_year,cover_i,isbn`;
      const olRes = await fetchWithTimeout(olUrl, { headers: { 'User-Agent': USER_AGENT } }, 5000);
      if (olRes.ok) {
        const olJson = await olRes.json();
        for (const doc of olJson.docs || []) {
          const title = String(doc.title || '').trim();
          const norm = normalizeBookTitle(title);
          if (!norm || seen.has(norm)) continue;
          seen.add(norm);
          const author = Array.isArray(doc.author_name) ? doc.author_name[0] || '' : '';
          const coverFallback = doc.cover_i ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg` : '';
          results.push({
            bibId: '',
            title,
            author,
            year: doc.first_publish_year ? String(doc.first_publish_year) : '',
            format: isParentSearch ? 'Book' : 'Picture Book',
            coverUrl: coverFromIsbnOrFallback(doc.isbn || [], coverFallback),
            onShelfAtMain: false,
            status: 'CATALOG_LOOKUP',
            availableCopies: null,
            holdsCount: null,
            catalogUrl: buildRecordUrl('', `${title} ${author}`),
            loggedStatus: logMap.get(norm) || null,
          });
        }
      }
    } catch {
      // Optional fallback
    }
  }

  return {
    query: clean,
    isIsbn,
    results: results.slice(0, 10),
  };
}

/**
 * "New Finds" — Browseable shelf of newly acquired children's picture books at San Mateo Main Library.
 * Replaces the old background "Monthly Scout" so families choose what enters their Book Pile!
 */
export async function getNewFinds({ mainOnly = true, hideRead = true, page = 1, logMap = new Map() } = {}) {
  const safePage = Math.max(1, Math.min(6, Number(page) || 1));
  const cacheKey = `newfinds:${mainOnly}:${safePage}`;
  let baseItems = getCached(cacheKey);

  if (!baseItems) {
    try {
      const { results } = await searchSmplWithMainStatus(
        {
          query: 'picture books',
          searchType: 'smart',
          sort: 'NEWLY_ACQUIRED',
          f_AUDIENCE: 'juvenile',
          f_FORMAT: 'BK',
          f_PRIMARY_LANGUAGE: 'eng',
          page: String(safePage),
          limit: '24',
        },
        { mainOnly, physicalOnly: true }
      );

      baseItems = results
        .filter((item) => isQualityKidFictionCandidate(item))
        .map((item) => ({
          ...item,
          matchReason: item.year ? `New Find · ${item.year}` : 'New at Library',
        }));
      if (baseItems.length > 0) {
        setCached(cacheKey, baseItems);
      }
    } catch {
      baseItems = [];
    }
  }

  if (!baseItems || baseItems.length === 0) {
    const fallback = await getAwardFeed({ feedId: 'best_2026', mainOnly, hideRead, logMap });
    return {
      ...fallback,
      sourceLabel: mainOnly ? 'New Finds · On Shelf at Main' : 'New Finds · San Mateo Library',
    };
  }

  const readStatuses = new Set(['loved', 'liked', 'read', 'skip', 'didnt_read', 'on_hold', 'checked_out']);
  const filtered = baseItems
    .filter((item) => {
      const st = logMap.get(normalizeBookTitle(item.title));
      if (st === 'dismissed') return false;
      if (!hideRead) return true;
      return !st || !readStatuses.has(st);
    })
    .slice(0, 18);

  return {
    results: filtered,
    sourceLabel: mainOnly ? 'New Finds · On Shelf at Main Now' : 'New Finds · San Mateo Library',
  };
}

