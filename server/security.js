import crypto from 'node:crypto';
import net from 'node:net';

/**
 * Memory-safe bounded Map (FIFO/LRU eviction) so long-running server processes never leak RAM.
 */
export class BoundedMap extends Map {
  constructor(maxSize = 500) {
    super();
    this.maxSize = maxSize;
  }

  get(key) {
    if (!super.has(key)) return undefined;
    const val = super.get(key);
    // Refresh recency
    super.delete(key);
    super.set(key, val);
    return val;
  }

  set(key, value) {
    if (super.has(key)) super.delete(key);
    super.set(key, value);
    if (this.size > this.maxSize) {
      const oldestKey = this.keys().next().value;
      super.delete(oldestKey);
    }
    return this;
  }
}

/**
 * Constant-time string equality check (hashes both sides to 32 bytes so length never leaks).
 */
export function safeEqualString(a, b) {
  if (!a || !b) return false;
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

/**
 * Sanitizes HTTP/HTTPS URLs; strips javascript:, data:, vbscript:, file:, etc.
 */
export function sanitizeHttpUrl(rawUrl, fallback = '') {
  if (!rawUrl || typeof rawUrl !== 'string') return fallback;
  const trimmed = rawUrl.trim();
  if (!trimmed) return fallback;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // Invalid URL
  }
  return fallback;
}

/**
 * Prevents SSRF via Google Sheet Webhook configuration by strictly allowlisting Google Apps Script hosts.
 */
export function isAllowedGoogleWebhookUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (host === 'script.google.com' && parsed.pathname.startsWith('/macros/')) {
      return true;
    }
    if (host === 'script.googleusercontent.com') {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function isPrivateOrReservedIp(ip) {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // Cloud metadata (169.254.169.254)
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    return false;
  }
  if (net.isIPv6(ip)) {
    const norm = ip.toLowerCase();
    if (norm === '::1' || norm === '::') return true;
    if (norm.startsWith('fc') || norm.startsWith('fd')) return true; // ULA
    if (norm.startsWith('fe80')) return true; // Link-local
    if (norm.startsWith('::ffff:')) {
      return isPrivateOrReservedIp(norm.slice(7));
    }
  }
  return false;
}

/**
 * Prevents SSRF when server-side cover resolver validates external image URLs.
 */
export function isSafePublicImageUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === 'metadata.google.internal'
    ) {
      return false;
    }
    if (net.isIP(host) && isPrivateOrReservedIp(host)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Defends against CSV / Google Sheets Formula Injection (=, +, -, @, tab, CR).
 */
export function sanitizeSheetCell(val) {
  const s = String(val ?? '');
  if (!s) return '';
  if (/^[=+\-@\t\r]/.test(s)) {
    return `'${s}`;
  }
  return s;
}

/**
 * Truncates and trims string inputs safely to prevent oversized payload abuse.
 */
export function cleanBoundedString(val, maxLen = 250, fallback = '') {
  if (val === undefined || val === null) return fallback;
  const cleaned = String(val).replace(/\0/g, '').trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLen);
}

/**
 * Sliding-window brute-force rate limiter for /api/auth/login (5 failed attempts / 15 min).
 */
const loginAttempts = new BoundedMap(1000);
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;

export function getClientIp(req) {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

export function checkLoginRateLimit(key) {
  const now = Date.now();
  const record = loginAttempts.get(key);
  if (!record) return { allowed: true, remaining: MAX_FAILED_ATTEMPTS };

  const recent = record.filter((ts) => now - ts < WINDOW_MS);
  if (recent.length !== record.length) {
    if (recent.length === 0) loginAttempts.delete(key);
    else loginAttempts.set(key, recent);
  }

  if (recent.length >= MAX_FAILED_ATTEMPTS) {
    const oldest = recent[0];
    const retryAfterSec = Math.max(1, Math.ceil((WINDOW_MS - (now - oldest)) / 1000));
    return { allowed: false, retryAfterSec, remaining: 0 };
  }

  return { allowed: true, remaining: MAX_FAILED_ATTEMPTS - recent.length };
}

export function recordFailedLogin(key) {
  const now = Date.now();
  const prev = (loginAttempts.get(key) || []).filter((ts) => now - ts < WINDOW_MS);
  prev.push(now);
  loginAttempts.set(key, prev);
}

export function clearFailedLogins(key) {
  loginAttempts.delete(key);
}

export function resetRateLimitsForTests() {
  loginAttempts.clear();
}

/**
 * Strict HTTP Security Headers (CSP with script-src 'self', frame-ancestors 'none', nosniff).
 */
export function securityHeadersMiddleware(_req, res, next) {
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' https: http: data: blob:",
      "connect-src 'self' https:",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; ')
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
  next();
}

/**
 * Blocks cross-site state-mutating requests (CSRF defense-in-depth alongside SameSite=Lax cookies).
 */
export function csrfOriginGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();

  const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (secFetchSite === 'cross-site') {
    return res.status(403).json({ error: 'Cross-site request blocked.' });
  }

  const origin = req.headers.origin;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      const targetHost = String(host).split(',')[0].trim().toLowerCase();
      if (originHost !== targetHost) {
        return res.status(403).json({ error: 'Cross-origin mutation blocked.' });
      }
    } catch {
      return res.status(403).json({ error: 'Invalid Origin header.' });
    }
  }

  return next();
}
