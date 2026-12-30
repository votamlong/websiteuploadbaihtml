import crypto from 'crypto';
import { CONFIG } from './config.js';

const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 ngày

export function verifyPassword(inputPassword) {
  const a = Buffer.from(String(inputPassword ?? ''), 'utf8');
  const b = Buffer.from(String(CONFIG.teacherPassword), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function signPayload(payloadB64) {
  return crypto
    .createHmac('sha256', CONFIG.authSecret)
    .update(payloadB64)
    .digest('base64url');
}

export function createAuthToken() {
  const payload = {
    role: 'teacher',
    iat: Date.now(),
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = signPayload(payloadB64);
  return `${payloadB64}.${sig}`;
}

export function verifyAuthToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  const expectedSig = signPayload(payloadB64);

  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (payload.role !== 'teacher') return null;
    if (typeof payload.exp !== 'number' || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

export function requireTeacherAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const bearerToken = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : '';
  const queryToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  const token = bearerToken || queryToken;

  const session = verifyAuthToken(token);
  if (!session) {
    return res.status(401).json({
      error: 'Phiên đăng nhập giáo viên không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.',
    });
  }

  req.teacher = session;
  next();
}
