import { db } from './db.js';

// ---------- Response headers ----------
/** Standard hardening headers; API responses carry student data, so they must never be cached. */
export function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  if (req.path.startsWith('/api')) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
  } else {
    // Web app pages: only load code and data from this server (React Native Web uses inline styles).
    res.setHeader('Content-Security-Policy', [
      "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
      "font-src 'self' data:", "connect-src 'self'", "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'",
    ].join('; '));
  }
  res.removeHeader('X-Powered-By');
  next();
}

/**
 * CORS: with CORS_ORIGINS set (comma-separated), only those web origins may call the API.
 * Native apps send no Origin header and are unaffected.
 */
export function corsOptions() {
  const list = (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!list.length) return { origin: true };
  return { origin: (origin, cb) => cb(null, !origin || list.includes(origin)) };
}

// ---------- Rate limiting ----------
const buckets = new Map();
/** Fixed-window limiter per client IP; in memory, which is enough for a single server. */
export function rateLimit({ windowMs, max, message }) {
  return (req, res, next) => {
    const key = `${max}:${req.ip}`;
    const now = Date.now();
    let b = buckets.get(key);
    if (!b || now > b.reset) {
      b = { count: 0, reset: now + windowMs };
      buckets.set(key, b);
    }
    b.count++;
    if (b.count > max) {
      res.setHeader('Retry-After', String(Math.ceil((b.reset - now) / 1000)));
      return res.status(429).json({ error: message });
    }
    next();
  };
}
setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) if (now > b.reset) buckets.delete(k);
}, 60_000).unref();

// ---------- Login lockout ----------
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;
const fails = new Map(); // email -> { count, lockedUntil }

export function loginLockedFor(email) {
  const f = fails.get(email.toLowerCase());
  if (f?.lockedUntil && f.lockedUntil > Date.now()) return Math.ceil((f.lockedUntil - Date.now()) / 60000);
  return 0;
}
export function recordLoginFailure(email) {
  const key = email.toLowerCase();
  const f = fails.get(key) || { count: 0, lockedUntil: 0 };
  if (f.lockedUntil && f.lockedUntil <= Date.now()) { f.count = 0; f.lockedUntil = 0; }
  f.count++;
  if (f.count >= MAX_FAILS) f.lockedUntil = Date.now() + LOCK_MS;
  fails.set(key, f);
  return f.lockedUntil > Date.now();
}
export function clearLoginFailures(email) {
  fails.delete(email.toLowerCase());
}

// ---------- Password rules ----------
const COMMON = ['password', '12345678', '123456789', 'qwerty123', 'changeme123!', 'admin123', 'welcome1', 'university1'];

/** Returns an error message, or null when the password is acceptable. */
export function passwordProblem(pw, email = '') {
  const p = String(pw || '');
  if (p.length < 8) return 'Password must be at least 8 characters';
  if (p.length > 128) return 'Password is too long';
  if (!/[A-Za-z]/.test(p) || !/\d/.test(p)) return 'Password must contain both letters and numbers';
  if (COMMON.includes(p.toLowerCase())) return 'That password is too common';
  const local = email.split('@')[0].toLowerCase();
  if (local.length >= 4 && p.toLowerCase().includes(local)) return 'Password must not contain your email name';
  return null;
}

// ---------- Activity (audit) log ----------
const insertAudit = db.prepare(`INSERT INTO audit_log (user_id, user_name, role, action, entity, entity_id, detail, ip)
                                VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);

/** Record who did what to which record. Never throws: auditing must not break the request. */
export function audit(req, action, entity = null, entityId = null, detail = null, actor = req.user) {
  try {
    insertAudit.run(actor?.id ?? null, actor?.name ?? null, actor?.role ?? null, action, entity,
      entityId == null ? null : String(entityId), detail == null ? null : String(detail).slice(0, 500), req.ip || null);
  } catch (e) {
    console.error('audit failed', e.message);
  }
}
