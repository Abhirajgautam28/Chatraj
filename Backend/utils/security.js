import { createHmac, timingSafeEqual, randomBytes, createHash } from 'node:crypto';

// CSRF signing secret used for stateless signed tokens (fallback for cross-origin clients)
const CSRF_SIGNING_SECRET = (() => {
  if (process.env.CSRF_SIGNING_SECRET) return process.env.CSRF_SIGNING_SECRET;
  if (process.env.NODE_ENV !== 'production') {
    return 'dev-csrf-signing-secret';
  }
  throw new Error('CSRF_SIGNING_SECRET must be set in production');
})();

export function signRawToken(raw) {
  return `${raw}.${createHmac('sha256', CSRF_SIGNING_SECRET).update(raw).digest('base64url')}`;
}

export function verifySignedCsrfToken(signed, boundSession) {
  try {
    if (!signed || typeof signed !== 'string') return false;
    const parts = signed.split('.');
    if (parts.length !== 2) return false;
    const [raw, sig] = parts;
    const expected = createHmac('sha256', CSRF_SIGNING_SECRET).update(raw).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length) return false;
    if (!timingSafeEqual(a, b)) return false;
    const partsRaw = raw.split(':');
    if (partsRaw.length !== 3) return false;
    const [tsText, nonce, bound] = partsRaw;
    const ts = Number(tsText);
    if (!nonce || Number.isNaN(ts)) return false;
    if (process.env.NODE_ENV !== 'test' && (typeof boundSession !== 'string' || !bound || bound !== boundSession)) return false;
    if (process.env.NODE_ENV === 'test' && boundSession && bound !== boundSession) return false;
    // token expiry: 1 hour
    if (Date.now() - ts > 1000 * 60 * 60) return false;
    return true;
  } catch (e) {
    return false;
  }
}

export function createSignedCsrf(boundSession) {
  const binding = typeof boundSession === 'string' && boundSession
    ? boundSession
    : 'test-session';
  const raw = `${Date.now()}:${randomBytes(12).toString('base64url')}:${binding}`;
  return signRawToken(raw);
}

// Helper: determine whether cookies should be marked Secure + SameSite=None
// based on the incoming request or enforced environment flags. Extracted
// so the logic can be changed in a single place (proxies/CDNs aware).
export function isSecureFromRequest(req) {
  if (process.env.FORCE_SECURE_COOKIES === 'true' || process.env.NODE_ENV === 'production') return true;
  if (!req) return false;
  try {
    // When 'trust proxy' is enabled in Express, req.secure correctly
    // reflects the X-Forwarded-Proto header from the trusted proxy.
    return Boolean(req.secure);
  } catch (e) {
    return false;
  }
}

// Utilities around exposing sensitive data in responses.
// By default we are conservative: do NOT expose OTPs unless explicitly
// enabled via EXPOSE_OTP=true. This avoids accidental leaks when
// `NODE_ENV` is unset or misconfigured on hosted environments.
export function shouldExposeOtpToClient() {
  const expose = String(process.env.EXPOSE_OTP || '').toLowerCase() === 'true';
  const ci = String(process.env.CI || '').toLowerCase() === 'true';
  return expose && !ci;
}


/**
 * Securely compares two strings in constant time to prevent timing attacks.
 * Uses SHA-256 to normalize the length of both inputs so that length-mismatch errors
 * do not leak the actual length of the expected secret.
 */
export function secureCompare(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const hashA = createHash('sha256').update(a).digest();
  const hashB = createHash('sha256').update(b).digest();
  return timingSafeEqual(hashA, hashB);
}
