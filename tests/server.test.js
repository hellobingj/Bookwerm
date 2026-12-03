import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { encryptSecret, decryptSecret, maskCardNumber, createSessionToken, verifySessionToken } from '../server/crypto.js';
import { getBranchLiveStatus, MAIN_BRANCH } from '../server/config.js';
import { createApp } from '../server/index.js';
import {
  deterministicLogId,
  getLovedBooks,
  replaceBookLogFromSheet,
  resetStoreForTests,
  upsertBookLogEntry,
} from '../server/store.js';
import { BiblioCommonsClient } from '../server/bibliocommons.js';
import { extractFranchiseStem, isQualityKidFictionCandidate } from '../server/discoveryEngine.js';
import { isValidCoverImage } from '../server/covers.js';
import { resetRateLimitsForTests } from '../server/security.js';
import { formatStatusForSheet, normalizeBookTitle, normalizeStatus } from '../server/sheets.js';
import { KIDS_DECADE_CANON, buildChildTasteProfile } from '../server/kidsCanon.js';

function startTestServer() {
  const app = createApp();
  const server = http.createServer(app);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

test('AES-256-GCM encryption round-trips secrets and masks card numbers', () => {
  const original = '29041000123456';
  const encrypted = encryptSecret(original);
  assert.ok(encrypted.startsWith('v1:'));
  assert.notEqual(encrypted, original);
  assert.equal(decryptSecret(encrypted), original);
  assert.equal(maskCardNumber(original), '2904••••••3456');
});

test('Session token signing and verification works', () => {
  const token = createSessionToken();
  assert.equal(verifySessionToken(token), true);
  assert.equal(verifySessionToken(`${token}tampered`), false);
  assert.equal(verifySessionToken('invalid'), false);
});

test('San Mateo Main Library hours compute live open/closed states accurately in Pacific Time', () => {
  // Wednesday 2:00 PM PST (UTC-8 -> 22:00 UTC)
  const wedAfternoon = new Date('2026-11-25T22:00:00Z');
  const openStatus = getBranchLiveStatus(MAIN_BRANCH, wedAfternoon);
  assert.equal(openStatus.isOpen, true);
  assert.equal(openStatus.statusLabel, 'Open now');

  // Wednesday 9:30 PM PST (Thursday 05:30 UTC)
  const wedNight = new Date('2026-11-26T05:30:00Z');
  const closedStatus = getBranchLiveStatus(MAIN_BRANCH, wedNight);
  assert.equal(closedStatus.isOpen, false);
  assert.equal(closedStatus.statusLabel, 'Closed');
  assert.equal(MAIN_BRANCH.biblioCode, '7S');
});

test('API dashboard, Grab & Go checkoff, family queue, and Main Library reserve flow', async () => {
  delete process.env.APP_PASSCODE;
  resetStoreForTests();
  const srv = await startTestServer();
  try {
    const dashRes = await fetch(`${srv.baseUrl}/api/dashboard`);
    assert.equal(dashRes.status, 200);
    const dash = await dashRes.json();
    assert.equal(dash.mode, 'demo');
    assert.equal(dash.branch.id, 'main');
    assert.ok(dash.aisles.length >= 6);
    assert.ok(dash.holds.length >= 3);

    const readyHold = dash.holds.find((h) => h.status === 'ready');
    const grabRes = await fetch(`${srv.baseUrl}/api/holds/${readyHold.id}/grab`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ grabbed: true }),
    });
    assert.equal(grabRes.status, 200);
    const grabData = await grabRes.json();
    assert.equal(grabData.hold.grabbed, true);

    const qRes = await fetch(`${srv.baseUrl}/api/queue`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Frog and Toad Are Friends', author: 'Arnold Lobel' }),
    });
    assert.equal(qRes.status, 201);
    const qData = await qRes.json();

    const reserveRes = await fetch(`${srv.baseUrl}/api/holds/place`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: qData.item.title,
        author: qData.item.author,
        queueItemId: qData.item.id,
      }),
    });
    assert.equal(reserveRes.status, 200);
    const reserveData = await reserveRes.json();
    assert.equal(reserveData.ok, true);
    assert.equal(reserveData.hold.pickupBranch, 'main');
  } finally {
    await srv.close();
  }
});

test('Family Passcode Gate blocks unauthenticated API requests when APP_PASSCODE is set', async () => {
  process.env.APP_PASSCODE = 'sanmateo-family-2026';
  const srv = await startTestServer();
  try {
    const blocked = await fetch(`${srv.baseUrl}/api/dashboard`);
    assert.equal(blocked.status, 401);

    const wrong = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'wrong' }),
    });
    assert.equal(wrong.status, 401);

    const right = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'sanmateo-family-2026' }),
    });
    assert.equal(right.status, 200);
    const cookie = right.headers.get('set-cookie').split(';')[0];

    const allowed = await fetch(`${srv.baseUrl}/api/dashboard`, {
      headers: { Cookie: cookie },
    });
    assert.equal(allowed.status, 200);
  } finally {
    delete process.env.APP_PASSCODE;
    await srv.close();
  }
});

test('Book Pile starts empty (no pre-stuffed clutter) and supports adding entries, CSV import, CSV export, and batch holds', async () => {
  delete process.env.APP_PASSCODE;
  resetStoreForTests();
  const srv = await startTestServer();
  try {
    // Fresh Book Pile has 0 pre-stuffed to_borrow books, while starter loved/liked books power Milestones & Picked for Liam
    const initialDash = await (await fetch(`${srv.baseUrl}/api/dashboard`)).json();
    assert.equal(initialDash.summary.pileCount, 0);
    assert.equal(initialDash.summary.finishedCount, 7);

    const addRes = await fetch(`${srv.baseUrl}/api/log`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Room on the Broom',
        author: 'Julia Donaldson',
        reader: '4-Year-Old',
        status: 'loved',
        theme: 'Bedtime & Cozy',
        coverUrl: 'https://covers.openlibrary.org/b/isbn/9780142501122-M.jpg',
      }),
    });
    assert.equal(addRes.status, 201);

    const impRes = await fetch(`${srv.baseUrl}/api/log/import-csv`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        csv: 'Where the Wild Things Are, Maurice Sendak\nChicka Chicka Boom Boom, Bill Martin Jr.',
      }),
    });
    assert.equal(impRes.status, 200);
    const imp = await impRes.json();
    assert.equal(imp.added, 2);

    const expRes = await fetch(`${srv.baseUrl}/api/log/export.csv`);
    assert.equal(expRes.status, 200);
    const csv = await expRes.text();
    assert.ok(csv.includes('Room on the Broom'));
    assert.ok(csv.includes('Where the Wild Things Are'));

    // Only the 2 user-imported books appear in Book Pile
    const dash = await (await fetch(`${srv.baseUrl}/api/dashboard`)).json();
    const toBorrow = dash.bookLog.filter((b) => b.status === 'to_borrow');
    assert.equal(toBorrow.length, 2);

    const batchRes = await fetch(`${srv.baseUrl}/api/holds/place-batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ logIds: toBorrow.map((b) => b.id) }),
    });
    assert.equal(batchRes.status, 200);
    const batch = await batchRes.json();
    assert.equal(batch.succeeded, 2);
  } finally {
    await srv.close();
  }
});

test('BiblioCommonsClient extracts accountId, auth headers, and gateway error messages cleanly', () => {
  const client = new BiblioCommonsClient();
  client.ingestSessionPayload({
    auth: { sessionId: 'sess-abc', authToken: 'tok-xyz', currentUserId: 999 },
    entities: {
      accounts: {
        111111: { id: 111111, libId: 12 },
        222222: { id: 222222, libId: 76 },
      },
      libraries: {
        76: {
          branches: [
            { code: '7H', name: 'San Mateo-Hillsdale' },
            { code: '7S', name: 'San Mateo-Main' },
          ],
        },
      },
    },
  });

  assert.equal(client.accountId, '222222');
  assert.equal(client.mainBranchCode, '7S');
  const headers = client.gatewayHeaders();
  assert.equal(headers['X-Session-Id'], 'sess-abc');
  assert.equal(headers['X-Access-Token'], 'tok-xyz');
  assert.equal(
    client.parseGatewayError(
      JSON.stringify({ error: { message: 'Required parameters: accountId' } })
    ),
    'Required parameters: accountId'
  );
});

test('Discovery V2 filters out nonfiction shark textbooks, foreign editions, and franchise spin-offs', () => {
  assert.equal(extractFranchiseStem('Grumpy Monkey Party Time!'), 'grumpy monkey');
  assert.equal(extractFranchiseStem('How to Catch a Unicorn'), 'how to catch');

  // Rejects juvenile Dewey nonfiction ("Sharks!")
  assert.equal(
    isQualityKidFictionCandidate({
      title: 'Sharks!',
      callNumber: 'J 597.3 SHA',
      subjects: ['Sharks Juvenile literature'],
      genres: ['Informational works'],
    }),
    false
  );

  // Rejects Spanish edition
  assert.equal(
    isQualityKidFictionCandidate({
      title: 'Grumpy Monkey ¡Aqui no duerme Nadie!',
      callNumber: 'SP JP CUENTOS',
      subjects: ['Chimpancés Novela juvenil'],
      genres: ['Picture books'],
    }),
    false
  );

  // Accepts English fiction picture book
  assert.equal(
    isQualityKidFictionCandidate({
      title: 'The Rabbit Listened',
      callNumber: 'JP DOERRFELD',
      subjects: ['Emotions Juvenile fiction'],
      genres: ['Picture books'],
    }),
    true
  );
});

test('Dashboard exposes childName (Liam), awardFeeds, and V2 autocomplete endpoint', async () => {
  resetStoreForTests();
  const srv = await startTestServer();
  try {
    const dash = await (await fetch(`${srv.baseUrl}/api/dashboard`)).json();
    assert.equal(dash.settings.childName, 'Liam');
    assert.ok(Array.isArray(dash.awardFeeds));
    assert.ok(dash.awardFeeds.some((f) => f.id === 'nyt_best'));
    assert.ok(dash.awardFeeds.some((f) => f.id === 'bn_best'));

    const acShort = await (await fetch(`${srv.baseUrl}/api/catalog/autocomplete?q=a`)).json();
    assert.deepEqual(acShort.results, []);
  } finally {
    await srv.close();
  }
});

test('Security hardening: CSP headers, CSRF Origin guard, SSRF webhook/cover guard, login rate limit, and cron auth', async () => {
  process.env.APP_PASSCODE = 'bookwerm-family-secret';
  process.env.CRON_SECRET = 'cron-secret-token-99';
  resetRateLimitsForTests();
  resetStoreForTests();
  const srv = await startTestServer();

  try {
    // 1. Strict HTTP security headers present
    const healthRes = await fetch(`${srv.baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const csp = healthRes.headers.get('content-security-policy') || '';
    assert.ok(csp.includes("script-src 'self'"));
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRes.headers.get('x-frame-options'), 'DENY');

    // 2. Cron endpoint blocks unauthenticated & wrong-token requests (401)
    const cronNoAuth = await fetch(`${srv.baseUrl}/api/cron/monthly-scout`);
    assert.equal(cronNoAuth.status, 401);
    const cronBadAuth = await fetch(`${srv.baseUrl}/api/cron/monthly-scout`, {
      headers: { Authorization: 'Bearer wrong-token' },
    });
    assert.equal(cronBadAuth.status, 401);

    // 3. Cross-origin mutation blocked by CSRF Origin guard (403)
    const csrfRes = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://evil-attacker.example',
      },
      body: JSON.stringify({ passcode: 'bookwerm-family-secret' }),
    });
    assert.equal(csrfRes.status, 403);

    // 4. Brute-force login rate limiter locks after 5 failed attempts (429 + Retry-After)
    for (let i = 0; i < 5; i += 1) {
      const bad = await fetch(`${srv.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: `wrong-${i}` }),
      });
      assert.equal(bad.status, 401);
    }
    const sixth = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'bookwerm-family-secret' }),
    });
    assert.equal(sixth.status, 429);
    assert.ok(Number(sixth.headers.get('retry-after')) >= 1);

    // Reset rate limit, sign in cleanly, and test SSRF webhook blocking
    resetRateLimitsForTests();
    const loginRes = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'bookwerm-family-secret' }),
    });
    assert.equal(loginRes.status, 200);
    const cookie = loginRes.headers.get('set-cookie').split(';')[0];

    const ssrfMeta = await fetch(`${srv.baseUrl}/api/sheets/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ webhookUrl: 'http://169.254.169.254/latest/meta-data/' }),
    });
    assert.equal(ssrfMeta.status, 400);

    const ssrfArbitrary = await fetch(`${srv.baseUrl}/api/sheets/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ webhookUrl: 'https://evil.example/macros/s/abc/exec' }),
    });
    assert.equal(ssrfArbitrary.status, 400);

    const validAppsScript = await fetch(`${srv.baseUrl}/api/sheets/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ webhookUrl: 'https://script.google.com/macros/s/AKfycbTest123/exec' }),
    });
    assert.equal(validAppsScript.status, 200);

    // 5. Cover image SSRF guard blocks loopback and cloud metadata IPs before network I/O
    assert.equal(await isValidCoverImage('http://127.0.0.1:8080/secret.jpg'), false);
    assert.equal(await isValidCoverImage('http://169.254.169.254/latest/meta-data'), false);
  } finally {
    delete process.env.APP_PASSCODE;
    delete process.env.CRON_SECRET;
    resetRateLimitsForTests();
    await srv.close();
  }
});

test('Deterministic cold-start IDs, optimistic tmp_ title fallback, CSV formula sanitization, and Multi-Reader isolation', async () => {
  delete process.env.APP_PASSCODE;
  resetStoreForTests();
  const srv = await startTestServer();

  try {
    // 1. Deterministic ID remains identical across Google Sheet cold-start re-hydrations for newly added books
    const freshTitle = 'The Snail and the Whale';
    const expectedId = deterministicLogId(freshTitle);
    const created = upsertBookLogEntry({ title: freshTitle, author: 'Julia Donaldson', status: 'to_borrow' });
    assert.equal(created.id, expectedId);

    replaceBookLogFromSheet([
      {
        date: 'Thu Nov 26 2026 00:00:00 GMT-0800 (Pacific Standard Time)',
        title: freshTitle,
        author: 'Julia Donaldson',
        status: 'to_borrow',
      },
    ]);
    const afterHydrate = await (await fetch(`${srv.baseUrl}/api/dashboard`)).json();
    const snailBook = afterHydrate.bookLog.find((b) => b.title === freshTitle);
    assert.equal(snailBook.id, expectedId);
    assert.equal(snailBook.date, '2026-11-26');

    // 2. Optimistic tmp_ ID race condition resolves cleanly via title fallback on PATCH
    const patchRes = await fetch(`${srv.baseUrl}/api/log/tmp_optimistic_999`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'loved', title: freshTitle }),
    });
    assert.equal(patchRes.status, 200);
    const patchData = await patchRes.json();
    assert.equal(patchData.entry.status, 'loved');

    // 3. Multi-Reader isolation: Parent loved books do not pollute getLovedBooks('kid')
    upsertBookLogEntry({
      title: 'Tomorrow, and Tomorrow, and Tomorrow',
      author: 'Gabrielle Zevin',
      reader: 'Parents',
      status: 'loved',
    });
    const kidFavs = getLovedBooks('kid');
    assert.ok(kidFavs.some((b) => b.title === freshTitle));
    assert.equal(kidFavs.some((b) => b.title.includes('Tomorrow')), false);

    // 4. CSV / Sheets Formula Injection (=CMD) is neutralized with leading apostrophe + javascript: URL stripped
    await fetch(`${srv.baseUrl}/api/log`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Safe Book Title',
        author: 'Safe Author',
        coverUrl: 'https://covers.openlibrary.org/b/isbn/9780316310628-M.jpg',
        notes: '=HYPERLINK("https://evil.example","Click")',
        catalogUrl: 'javascript:alert(1)',
      }),
    });
    const csvText = await (await fetch(`${srv.baseUrl}/api/log/export.csv`)).text();
    assert.ok(csvText.includes("'=HYPERLINK"));
    assert.equal(csvText.includes('javascript:alert'), false);
  } finally {
    resetStoreForTests();
    await srv.close();
  }
});


test('5-Tab Lifecycle: Hold pickup -> Checked Out -> Loved/Liked/Disliked/Didnt-Read Milestones + Legacy auto-seed cleanup', async () => {
  delete process.env.APP_PASSCODE;
  resetStoreForTests();
  const srv = await startTestServer();

  try {
    // 1. Status normalization handles substring edge cases cleanly
    assert.equal(normalizeStatus('Loved ❤️'), 'loved');
    assert.equal(normalizeStatus('Liked 👍'), 'liked');
    assert.equal(normalizeStatus('Disliked 👎'), 'skip');
    assert.equal(normalizeStatus("Didn't Love 👎"), 'skip');
    assert.equal(normalizeStatus("Didn't Read ⏭️"), 'didnt_read');
    assert.equal(normalizeStatus('Checked Out 📖'), 'checked_out');
    assert.equal(normalizeStatus('Book Pile'), 'to_borrow');

    // 2. CSP allows https: in connect-src so Service Worker & browser image fetches never fail
    const health = await fetch(`${srv.baseUrl}/api/health`);
    assert.ok((health.headers.get('content-security-policy') || '').includes("connect-src 'self' https:"));

    // 3. Hydrating legacy Sheet strips V1 auto-seeded To Borrow clutter while keeping real user items & holds
    replaceBookLogFromSheet([
      { date: '2026-11-26', title: 'Dragons Love Tacos', author: 'Adam Rubin', status: 'Loved ❤️', source: 'Your Favorite' },
      { date: '2026-11-26', title: 'Broken', author: 'X. Fang', status: 'To Borrow', source: 'NYT & B&N Best' },
      { date: '2026-11-28', title: 'Boys Adrift', author: 'Leonard Sax', status: 'To Borrow', source: 'Monthly Scout · Nov 2026' },
      { date: '2026-11-28', title: 'Legion', author: '', status: 'To Borrow', source: 'Added by Us' },
      { date: '2026-11-26', title: 'Knight Owl', author: 'Christopher Denise', status: 'On Hold', source: 'Caldecott & B&N' },
    ]);

    let dash = await (await fetch(`${srv.baseUrl}/api/dashboard`)).json();
    const titles = dash.bookLog.map((b) => b.title);
    assert.ok(titles.includes('Dragons Love Tacos'));
    assert.ok(titles.includes('Legion'));
    assert.ok(titles.includes('Knight Owl'));
    assert.equal(titles.includes('Broken'), false);
    assert.equal(titles.includes('Boys Adrift'), false);
    assert.equal(dash.summary.pileCount, 1); // Only 'Legion'!

    // 4. Marking a hold Picked Up moves it to checked_out for post-rental Milestones rating
    const readyHold = dash.holds.find((h) => h.status === 'ready');
    await fetch(`${srv.baseUrl}/api/holds/${readyHold.id}/grab`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ grabbed: true }),
    });

    dash = await (await fetch(`${srv.baseUrl}/api/dashboard`)).json();
    const rental = dash.bookLog.find((b) => b.title === readyHold.title);
    assert.equal(rental.status, 'checked_out');
    assert.equal(dash.summary.checkedOutCount, 1);

    // 5. Marking rental as "Didn't Read" does NOT inflate finishedCount, whereas "Loved" increments finishedCount!
    await fetch(`${srv.baseUrl}/api/log/${rental.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'didnt_read', title: rental.title }),
    });
    dash = await (await fetch(`${srv.baseUrl}/api/dashboard`)).json();
    assert.equal(dash.summary.finishedCount, 1); // Still only Dragons Love Tacos

    await fetch(`${srv.baseUrl}/api/log/${rental.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'loved', title: rental.title }),
    });
    dash = await (await fetch(`${srv.baseUrl}/api/dashboard`)).json();
    assert.equal(dash.summary.finishedCount, 2);
  } finally {
    resetStoreForTests();
    await srv.close();
  }
});

test('V2.3 Discover Engine: 100+ non-repeating Picked for Liam pool, permanent ✕ Hide dismissal, and Discover header cleanup', async () => {
  delete process.env.APP_PASSCODE;
  resetStoreForTests();
  const srv = await startTestServer();

  try {
    // 1. Verify Discover HTML no longer renders #reserve-card-select (card management stays in Card tab)
    const indexHtml = await (await fetch(`${srv.baseUrl}/`)).text();
    assert.equal(indexHtml.includes('id="reserve-card-select"'), false);

    // 2. Kids Canon (All-Time Classics + Multi-Decade NYT/Amazon/B&N) & Taste Profile sanity checks
    assert.ok(KIDS_DECADE_CANON.length >= 200, `Expected >= 200 canon books, got ${KIDS_DECADE_CANON.length}`);
    const canonNorms = KIDS_DECADE_CANON.map((c) => normalizeBookTitle(c.title));
    assert.equal(new Set(canonNorms).size, canonNorms.length, 'KIDS_DECADE_CANON must not contain duplicate titles');
    assert.ok(canonNorms.includes('the little prince'));
    assert.ok(canonNorms.includes('corduroy'));
    assert.ok(canonNorms.includes('mike mulligan and his steam shovel'));
    assert.ok(canonNorms.includes('if you give a mouse a cookie'));

    const dashFeeds = (await (await fetch(`${srv.baseUrl}/api/dashboard`)).json()).awardFeeds.map((f) => f.id);
    assert.ok(dashFeeds.includes('timeless_classics'));
    assert.ok(dashFeeds.includes('amazon_best'));
    assert.ok(dashFeeds.includes('nyt_best'));
    assert.ok(dashFeeds.includes('bn_best'));

    const { weights } = buildChildTasteProfile([
      { title: 'Dragons Love Tacos', status: 'loved' },
      { title: 'Dog Man', status: 'liked' },
    ]);
    assert.ok(weights.get('dragon_warrior_monster') > 2.0);
    assert.ok(weights.get('early_graphic_novel') > 2.0);

    // 3. Dismissed status round-trips cleanly in Google Sheets serialization
    assert.equal(formatStatusForSheet('dismissed'), 'Hidden ✕');
    assert.equal(normalizeStatus('Hidden ✕'), 'dismissed');
    assert.equal(normalizeStatus('Not Interested'), 'dismissed');

    // 4. Picked for Liam delivers >= 60 candidates and 5 consecutive pages (30 books) with ZERO repeats!
    const seenAcrossPages = new Set();
    let firstPagePick = null;

    for (let page = 0; page < 5; page += 1) {
      const excludeParam = [...seenAcrossPages].join('|');
      const res = await fetch(
        `${srv.baseUrl}/api/catalog/for-you?mainOnly=true&offset=${page}&exclude=${encodeURIComponent(excludeParam)}`
      );
      assert.equal(res.status, 200);
      const payload = await res.json();
      if (page === 0) {
        assert.ok(
          payload.totalCandidates >= 60,
          `Expected >= 60 candidates, got ${payload.totalCandidates}`
        );
        firstPagePick = payload.results[0];
      }
      assert.equal(payload.results.length, 6, `Page ${page + 1} should return 6 books`);
      for (const b of payload.results) {
        const norm = normalizeBookTitle(b.title);
        assert.equal(
          seenAcrossPages.has(norm),
          false,
          `Duplicate book "${b.title}" appeared on page ${page + 1}`
        );
        seenAcrossPages.add(norm);
      }
    }
    assert.equal(seenAcrossPages.size, 30);

    // 5. Permanently hiding (dismissing) a suggested book excludes it from Picked for Liam
    //    WITHOUT inflating Book Pile (`pileCount`) or Milestones (`finishedCount`)!
    const dashBefore = await (await fetch(`${srv.baseUrl}/api/dashboard`)).json();
    const dismissRes = await fetch(`${srv.baseUrl}/api/log`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: firstPagePick.title,
        author: firstPagePick.author,
        status: 'dismissed',
        source: 'Hidden Suggestion',
      }),
    });
    assert.equal(dismissRes.status, 201);

    const dashAfter = await (await fetch(`${srv.baseUrl}/api/dashboard`)).json();
    assert.equal(dashAfter.summary.pileCount, dashBefore.summary.pileCount);
    assert.equal(dashAfter.summary.finishedCount, dashBefore.summary.finishedCount);
    assert.equal(dashAfter.summary.dismissedCount, 1);

    const refreshedForYou = await (await fetch(`${srv.baseUrl}/api/catalog/for-you?mainOnly=true&offset=0`)).json();
    assert.equal(
      refreshedForYou.results.some((b) => normalizeBookTitle(b.title) === normalizeBookTitle(firstPagePick.title)),
      false,
      'Dismissed book must never reappear in Picked for Liam'
    );
  } finally {
    resetStoreForTests();
    await srv.close();
  }
});

