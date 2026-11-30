import { createSessionToken, safeEqualPasscode, verifySessionToken } from './crypto.js';
import {
  checkLoginRateLimit,
  clearFailedLogins,
  getClientIp,
  recordFailedLogin,
} from './security.js';

const COOKIE_NAME = 'pageturner_family_session';

function isSecureRequest(req) {
  return Boolean(
    process.env.VERCEL ||
      req.secure ||
      String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https'
  );
}

export function isPasscodeEnabled() {
  return Boolean(process.env.APP_PASSCODE && process.env.APP_PASSCODE.trim().length > 0);
}

export function isAuthenticated(req) {
  if (!isPasscodeEnabled()) return true;
  const token = req.cookies?.[COOKIE_NAME];
  return verifySessionToken(token);
}

export function requireFamilyAuth(req, res, next) {
  if (isAuthenticated(req)) return next();
  return res.status(401).json({
    error: 'Family passcode required',
    locked: true,
  });
}

export function handlePasscodeLogin(req, res) {
  if (!isPasscodeEnabled()) {
    return res.json({ authenticated: true, passcodeEnabled: false });
  }

  const clientKey = getClientIp(req);
  const rate = checkLoginRateLimit(clientKey);
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfterSec));
    return res.status(429).json({
      error: `Too many incorrect attempts. Please wait ${Math.ceil(rate.retryAfterSec / 60)} min and try again.`,
      retryAfterSec: rate.retryAfterSec,
    });
  }

  const { passcode } = req.body || {};
  if (typeof passcode !== 'string' || passcode.length > 256) {
    recordFailedLogin(clientKey);
    return res.status(401).json({ error: 'Incorrect family passcode. Please try again.' });
  }

  if (!safeEqualPasscode(passcode, process.env.APP_PASSCODE.trim())) {
    recordFailedLogin(clientKey);
    return res.status(401).json({ error: 'Incorrect family passcode. Please try again.' });
  }

  clearFailedLogins(clientKey);
  const token = createSessionToken();
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(req),
    path: '/',
    maxAge: 30 * 24 * 60 * 60 * 1000,
  });
  return res.json({ authenticated: true, passcodeEnabled: true });
}

export function handlePasscodeLogout(req, res) {
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(req),
    path: '/',
  });
  return res.json({ authenticated: !isPasscodeEnabled(), passcodeEnabled: isPasscodeEnabled() });
}
