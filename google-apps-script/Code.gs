/**
 * Bookwerm <-> Google Sheets 2-Way Cloud Database Bridge (10-Column BookLog)
 *
 * 1-Minute Setup inside your "Bookwerm — Family Book Log" Google Sheet:
 * 1. Click Extensions -> Apps Script
 * 2. Paste this entire file and click Save
 * 3. Click Deploy -> New deployment -> Web app
 *    - Execute as: Me
 *    - Who has access: Anyone (keeps your sheet private; only your random Web App URL can talk to it)
 * 4. Copy the Web App URL and add it as GOOGLE_SHEET_WEBHOOK_URL in Vercel Environment Variables!
 *    (Optional defense-in-depth: set Script Property WEBHOOK_SECRET and matching GOOGLE_SHEET_WEBHOOK_SECRET in Vercel)
 */

const SHEET_NAME = 'BookLog';

function getBookLogSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return ss.getSheetByName(SHEET_NAME) || ss.getSheets()[0];
}

function isAuthorized(e, body) {
  const configured = PropertiesService.getScriptProperties().getProperty('WEBHOOK_SECRET');
  if (!configured) return true;
  const provided = (e && e.parameter && e.parameter.token) || (body && body.token) || '';
  return provided === configured;
}

function safeCell(val) {
  const s = String(val || '');
  return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
}

function formatIsoDate(val) {
  if (val instanceof Date) {
    return Utilities.formatDate(val, 'America/Los_Angeles', 'yyyy-MM-dd');
  }
  const s = String(val || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const parsed = new Date(s);
  if (!isNaN(parsed.getTime())) {
    return Utilities.formatDate(parsed, 'America/Los_Angeles', 'yyyy-MM-dd');
  }
  return Utilities.formatDate(new Date(), 'America/Los_Angeles', 'yyyy-MM-dd');
}

function doGet(e) {
  if (!isAuthorized(e, null)) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Unauthorized' })).setMimeType(
      ContentService.MimeType.JSON
    );
  }

  const sheet = getBookLogSheet();
  const values = sheet.getDataRange().getValues();
  const rows = [];

  for (let i = 1; i < values.length; i++) {
    const r = values[i];
    if (!r[1]) continue;
    rows.push({
      date: formatIsoDate(r[0]),
      title: String(r[1] || ''),
      author: String(r[2] || ''),
      reader: String(r[3] || '4-Year-Old'),
      status: String(r[4] || 'To Borrow'),
      source: String(r[5] || 'Added by Us'),
      theme: String(r[6] || 'Picture Book'),
      notes: String(r[7] || ''),
      catalogUrl: String(r[8] || ''),
      bibId: String(r[9] || ''),
    });
  }

  return ContentService.createTextOutput(JSON.stringify({ ok: true, rows })).setMimeType(
    ContentService.MimeType.JSON
  );
}

function doPost(e) {
  const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  if (!isAuthorized(e, body)) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Unauthorized' })).setMimeType(
      ContentService.MimeType.JSON
    );
  }

  const sheet = getBookLogSheet();
  if (!body.title) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Missing title' })).setMimeType(
      ContentService.MimeType.JSON
    );
  }

  const values = sheet.getDataRange().getValues();
  const cleanTitle = String(body.title).replace(/^'+/, '');
  const norm = cleanTitle.toLowerCase().trim();
  let existingRow = -1;

  for (let i = 1; i < values.length; i++) {
    if (String(values[i][1] || '').replace(/^'+/, '').toLowerCase().trim() === norm) {
      existingRow = i + 1;
      break;
    }
  }

  if (body.action === 'delete') {
    if (existingRow > 0) {
      sheet.deleteRow(existingRow);
    }
    return ContentService.createTextOutput(JSON.stringify({ ok: true, deleted: existingRow > 0 })).setMimeType(
      ContentService.MimeType.JSON
    );
  }

  const rowValues = [
    formatIsoDate(body.date),
    safeCell(cleanTitle),
    safeCell(body.author || ''),
    safeCell(body.reader || '4-Year-Old'),
    safeCell(body.status || 'To Borrow'),
    safeCell(body.source || 'Added by Us'),
    safeCell(body.theme || 'Picture Book'),
    safeCell(body.notes || ''),
    safeCell(body.catalogUrl || ''),
    safeCell(body.bibId || ''),
  ];

  if (existingRow > 0) {
    sheet.getRange(existingRow, 1, 1, rowValues.length).setValues([rowValues]);
  } else {
    sheet.appendRow(rowValues);
  }

  return ContentService.createTextOutput(JSON.stringify({ ok: true, updated: existingRow > 0 })).setMimeType(
    ContentService.MimeType.JSON
  );
}
