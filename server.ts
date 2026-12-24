import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { Request, Response } from 'express';
import { generateVAPIDKeys, sendNotification, setVapidDetails } from 'web-push';
import { createServer as createViteServer } from 'vite';

type CategoryId = 'bags' | 'apparel' | 'home' | 'amigurumi' | 'yarn';
type Availability = 'ready' | 'made_to_order';
type OrderStatus = 'pending' | 'confirmed' | 'shipping' | 'delivered' | 'cancelled';
type PaymentMethod = 'cod' | 'vodafone_cash' | 'etisalat_cash' | 'whatsapp_cash';
type CraftKind = 'custom_order' | 'sell_piece';
type CraftStatus = 'pending' | 'quoted' | 'accepted' | 'completed' | 'declined';

interface ProductRecord {
  id: string;
  name: string;
  category: CategoryId;
  availability: Availability;
  price: number;
  originalPrice?: number;
  stock: number;
  material: string;
  size: string;
  color: string;
  prepTime: string;
  careInstructions: string;
  description: string;
  imageUrl: string;
  galleryImages: string[];
  featured: boolean;
  createdAt: string;
  updatedAt: string;
}

interface MediaRecord {
  id: string;
  filename: string;
  url: string;
  label: string;
  sizeBytes: number;
  mimeType: string;
  createdAt: string;
}

interface UserRecord {
  id: string;
  name: string;
  email: string;
  phone: string;
  city: string;
  address: string;
  role: 'customer' | 'admin';
  passwordHash: string;
  passwordSalt: string;
  createdAt: string;
  lastLoginAt?: string;
  loginCount?: number;
}

interface SessionRecord {
  token: string;
  userId: string;
  deviceId: string;
  createdAt: string;
  lastActiveAt?: string;
}

interface OrderItemRecord {
  productId: string;
  name: string;
  price: number;
  quantity: number;
  imageUrl: string;
}

interface OrderRecord {
  id: string;
  orderNumber: string;
  userId?: string;
  customerName: string;
  customerPhone: string;
  city: string;
  address: string;
  notes: string;
  items: OrderItemRecord[];
  subtotal: number;
  shippingFee: number;
  total: number;
  paymentMethod: PaymentMethod;
  transferReference?: string;
  status: OrderStatus;
  createdAt: string;
  updatedAt: string;
}

interface CraftRequestRecord {
  id: string;
  requestNumber: string;
  userId?: string;
  kind: CraftKind;
  customerName: string;
  customerPhone: string;
  city: string;
  itemType: string;
  category: CategoryId;
  yarnType: string;
  color: string;
  size: string;
  budgetPrice: number;
  notes: string;
  referenceImageUrl?: string;
  status: CraftStatus;
  quotePrice: number | null;
  adminReply: string;
  createdAt: string;
  updatedAt: string;
}

interface SettingsRecord {
  whatsappNumber: string;
  vodafoneCashNumber: string;
  etisalatCashNumber: string;
  shippingFee: number;
  freeShippingThreshold: number;
}

interface AuthorizedAdminDevice {
  deviceId: string;
  deviceLabel: string;
  addedAt: string;
  lastSeenAt: string;
}

interface AdminDeviceLock {
  userId: string;
  deviceId: string;
  deviceLabel: string;
  authorizedDevices?: AuthorizedAdminDevice[];
  transferCodeHash: string;
  transferCodeSalt: string;
  updatedAt: string;
}

interface StoreDatabase {
  products: ProductRecord[];
  media: MediaRecord[];
  users: UserRecord[];
  sessions: SessionRecord[];
  orders: OrderRecord[];
  craftRequests: CraftRequestRecord[];
  settings: SettingsRecord;
  adminLock: AdminDeviceLock | null;
  orderCounter: number;
  requestCounter: number;
}

const PORT = Number(process.env.PORT) || 3000;
const ROOT_DIR = process.cwd();
const DATA_DIR = path.join(ROOT_DIR, 'data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const STORE_FILE = path.join(DATA_DIR, 'store.json');

const SESSION_COOKIE = 'ayse_session';
const DEVICE_COOKIE = 'ayse_device';
const MAX_ADMIN_DEVICES = 2;
const VALID_CATEGORIES = new Set<CategoryId>(['bags', 'apparel', 'home', 'amigurumi', 'yarn']);
const VALID_ORDER_STATUSES = new Set<OrderStatus>(['pending', 'confirmed', 'shipping', 'delivered', 'cancelled']);
const VALID_CRAFT_STATUSES = new Set<CraftStatus>(['pending', 'quoted', 'accepted', 'completed', 'declined']);
const VALID_PAYMENTS = new Set<PaymentMethod>(['cod', 'vodafone_cash', 'etisalat_cash', 'whatsapp_cash']);

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

function hashSecret(secret: string, salt?: string): { hash: string; salt: string } {
  const usedSalt = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(secret, usedSalt, 64).toString('hex');
  return { hash, salt: usedSalt };
}

function verifySecret(secret: string, expectedHash: string, salt: string): boolean {
  const { hash } = hashSecret(secret, salt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function generateTransferCode(): string {
  const part = () => crypto.randomBytes(2).toString('hex').toUpperCase();
  return `AYSE-${part()}-${part()}-${part()}`;
}

function createEmptyDb(): StoreDatabase {
  return {
    products: [],
    media: [],
    users: [],
    sessions: [],
    orders: [],
    craftRequests: [],
    settings: {
      whatsappNumber: '',
      vodafoneCashNumber: '',
      etisalatCashNumber: '',
      shippingFee: 55,
      freeShippingThreshold: 1200,
    },
    adminLock: null,
    orderCounter: 1001,
    requestCounter: 201,
  };
}

function loadDb(): StoreDatabase {
  try {
    if (!fs.existsSync(STORE_FILE)) {
      const initial = createEmptyDb();
      saveDb(initial);
      return initial;
    }
    const raw = fs.readFileSync(STORE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreDatabase>;
    const defaults = createEmptyDb();
    return {
      products: Array.isArray(parsed.products)
        ? parsed.products.map((p) => ({
            ...p,
            galleryImages: Array.isArray(p.galleryImages)
              ? p.galleryImages
              : p.imageUrl
                ? [p.imageUrl]
                : [],
          }))
        : defaults.products,
      media: Array.isArray(parsed.media) ? parsed.media : [],
      users: Array.isArray(parsed.users) ? parsed.users : [],
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      orders: Array.isArray(parsed.orders) ? parsed.orders : [],
      craftRequests: Array.isArray(parsed.craftRequests) ? parsed.craftRequests : [],
      settings: { ...defaults.settings, ...(parsed.settings || {}) },
      adminLock: parsed.adminLock
        ? {
            ...parsed.adminLock,
            authorizedDevices:
              Array.isArray(parsed.adminLock.authorizedDevices) &&
              parsed.adminLock.authorizedDevices.length > 0
                ? parsed.adminLock.authorizedDevices.slice(0, MAX_ADMIN_DEVICES)
                : parsed.adminLock.deviceId
                  ? [
                      {
                        deviceId: parsed.adminLock.deviceId,
                        deviceLabel: parsed.adminLock.deviceLabel || 'جهاز الإدارة الرئيسي',
                        addedAt: parsed.adminLock.updatedAt || new Date().toISOString(),
                        lastSeenAt: parsed.adminLock.updatedAt || new Date().toISOString(),
                      },
                    ]
                  : [],
          }
        : null,
      orderCounter: typeof parsed.orderCounter === 'number' ? parsed.orderCounter : defaults.orderCounter,
      requestCounter: typeof parsed.requestCounter === 'number' ? parsed.requestCounter : defaults.requestCounter,
    };
  } catch {
    const fallback = createEmptyDb();
    saveDb(fallback);
    return fallback;
  }
}

function saveDb(db: StoreDatabase): void {
  const tempFile = `${STORE_FILE}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tempFile, STORE_FILE);
}

const db = loadDb();

// SSE clients
const sseClients = new Set<Response>();

function broadcastEvent(eventName: string, data: Record<string, unknown> = {}): void {
  const payload = `event: ${eventName}\ndata: ${JSON.stringify({ ts: Date.now(), ...data })}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const value = decodeURIComponent(part.slice(idx + 1).trim());
    out[key] = value;
  }
  return out;
}

const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 365 * 10; // 10 years persistent session (manual logout only)
const DEVICE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365 * 10; // 10 years

function isHttpsRequest(req: Request): boolean {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (forwardedProto === 'https') return true;
  if (forwardedProto === 'http') return false;
  return Boolean(req.secure);
}

function setCookie(
  req: Request,
  res: Response,
  name: string,
  value: string,
  maxAgeSeconds: number
): void {
  const existing = res.getHeader('Set-Cookie');
  const secure = isHttpsRequest(req);
  const attrs = secure
    ? `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAgeSeconds}`
    : `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
  if (!existing) {
    res.setHeader('Set-Cookie', attrs);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, attrs]);
  } else {
    res.setHeader('Set-Cookie', [String(existing), attrs]);
  }
}

function getOrCreateDeviceId(req: Request, res: Response): string {
  const cookies = parseCookies(req);
  if (cookies[DEVICE_COOKIE] && /^[a-zA-Z0-9_-]{12,128}$/.test(cookies[DEVICE_COOKIE])) {
    return cookies[DEVICE_COOKIE];
  }
  const headerDeviceId = String(req.headers['x-device-id'] || '').trim();
  if (headerDeviceId && /^[a-zA-Z0-9_-]{12,128}$/.test(headerDeviceId)) {
    setCookie(req, res, DEVICE_COOKIE, headerDeviceId, DEVICE_MAX_AGE_SECONDS);
    return headerDeviceId;
  }
  const deviceId = crypto.randomUUID();
  setCookie(req, res, DEVICE_COOKIE, deviceId, DEVICE_MAX_AGE_SECONDS);
  return deviceId;
}

function extractSessionToken(req: Request): string {
  const authHeader = String(req.headers.authorization || '').trim();
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer && /^[a-f0-9]{32,128}$/i.test(bearer)) {
      return bearer;
    }
  }
  const cookies = parseCookies(req);
  return cookies[SESSION_COOKIE] || '';
}

function createSession(userId: string, deviceId: string): string {
  const nowIso = new Date().toISOString();
  // Sessions never expire automatically — logout only happens by user or admin action
  const token = crypto.randomBytes(32).toString('hex');
  db.sessions.push({ token, userId, deviceId, createdAt: nowIso, lastActiveAt: nowIso });
  if (db.sessions.length > 1000) {
    db.sessions = db.sessions.slice(-1000);
  }
  return token;
}

function getCurrentUser(req: Request): UserRecord | null {
  const token = extractSessionToken(req);
  if (!token) return null;
  const session = db.sessions.find((s) => s.token === token);
  if (!session) return null;
  return db.users.find((u) => u.id === session.userId) || null;
}

function sanitizeUser(user: UserRecord) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    city: user.city,
    address: user.address,
    role: user.role,
    createdAt: user.createdAt,
  };
}

function buildAdminUsersSummary() {
  return db.users
    .map((user) => {
      const userSessions = db.sessions.filter((s) => s.userId === user.id);
      const lastActive = userSessions
        .map((s) => s.lastActiveAt || s.createdAt)
        .sort()
        .pop();
      return {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        city: user.city,
        address: user.address,
        role: user.role,
        createdAt: user.createdAt,
        lastLoginAt: user.lastLoginAt || lastActive || user.createdAt,
        lastActiveAt: lastActive || user.lastLoginAt || user.createdAt,
        loginCount: typeof user.loginCount === 'number' ? user.loginCount : userSessions.length > 0 ? 1 : 0,
        activeSessionsCount: userSessions.length,
        isOnline: userSessions.length > 0,
      };
    })
    .sort((a, b) => {
      if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
      return b.lastActiveAt.localeCompare(a.lastActiveAt);
    });
}

function getDeviceKey(deviceId: string): string {
  return `dev-${crypto.createHash('sha256').update(deviceId).digest('hex').slice(0, 12)}`;
}

function getAuthorizedDevices(lock: AdminDeviceLock | null): AuthorizedAdminDevice[] {
  if (!lock) return [];
  if (Array.isArray(lock.authorizedDevices) && lock.authorizedDevices.length > 0) {
    return lock.authorizedDevices.slice(0, MAX_ADMIN_DEVICES);
  }
  if (!lock.deviceId) return [];
  return [
    {
      deviceId: lock.deviceId,
      deviceLabel: lock.deviceLabel || 'جهاز الإدارة الرئيسي',
      addedAt: lock.updatedAt || new Date().toISOString(),
      lastSeenAt: lock.updatedAt || new Date().toISOString(),
    },
  ];
}

function buildAdminDevicesSummary(currentDeviceId?: string) {
  const devices = getAuthorizedDevices(db.adminLock);
  const adminUserId = db.adminLock?.userId;
  return devices.map((d) => {
    const activeSessionsCount = db.sessions.filter(
      (s) => s.userId === adminUserId && s.deviceId === d.deviceId
    ).length;
    return {
      id: getDeviceKey(d.deviceId),
      label: d.deviceLabel || 'جهاز إدارة مصرح',
      addedAt: d.addedAt,
      lastSeenAt: d.lastSeenAt,
      isCurrentDevice: Boolean(currentDeviceId && d.deviceId === currentDeviceId),
      activeSessionsCount,
      isOnline: activeSessionsCount > 0,
    };
  });
}

function isAuthorizedAdminDevice(deviceId: string, _user?: UserRecord | null): boolean {
  if (!db.adminLock) return false;
  return getAuthorizedDevices(db.adminLock).some((d) => d.deviceId === deviceId);
}

function requireAdmin(req: Request, res: Response): UserRecord | null {
  const token = extractSessionToken(req);
  if (!token) {
    res.status(401).json({ error: 'يلزم تسجيل الدخول بحساب الأدمن.' });
    return null;
  }
  const session = db.sessions.find((s) => s.token === token);
  if (!session) {
    res.status(401).json({ error: 'يلزم تسجيل الدخول بحساب الأدمن.' });
    return null;
  }
  const user = db.users.find((u) => u.id === session.userId);
  if (!user || user.role !== 'admin') {
    res.status(401).json({ error: 'يلزم تسجيل الدخول بحساب الأدمن.' });
    return null;
  }
  if (db.adminLock && db.adminLock.userId === user.id) {
    const allowed = getAuthorizedDevices(db.adminLock);
    if (allowed.length > 0 && !allowed.some((d) => d.deviceId === session.deviceId)) {
      res.status(403).json({
        error: 'تم إلغاء تصريح هذا الجهاز للإدارة. مسموح بجهازين أدمن فقط.',
      });
      return null;
    }
  }
  return user;
}

function sanitizeImageUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/src/assets/images/') || trimmed.startsWith('/uploads/')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

function saveBase64ImageToDisk(dataUrl: string, rawLabel?: string): MediaRecord {
  const match = dataUrl.match(/^data:(image\/(jpeg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    throw new Error('صيغة الصورة غير مدعومة. المسموح: JPG, PNG, WEBP, GIF.');
  }
  const mimeType = match[1];
  const extMap: Record<string, string> = {
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/gif': '.gif',
  };
  const ext = extMap[mimeType] || '.jpg';
  const buffer = Buffer.from(match[3].replace(/\s+/g, ''), 'base64');

  if (buffer.length === 0) {
    throw new Error('ملف الصورة فارغ.');
  }
  if (buffer.length > 6 * 1024 * 1024) {
    throw new Error('حجم الصورة يتجاوز الحد المسموح (6 ميجابايت).');
  }

  // Basic magic byte verification
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng = buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  const isGif = buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46;
  const isWebp =
    buffer.length > 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';

  if (
    (mimeType === 'image/jpeg' && !isJpeg) ||
    (mimeType === 'image/png' && !isPng) ||
    (mimeType === 'image/gif' && !isGif) ||
    (mimeType === 'image/webp' && !isWebp)
  ) {
    throw new Error('محتوى الملف لا يطابق صيغة صورة صالحة.');
  }

  const id = `img-${crypto.randomUUID()}`;
  const filename = `${id}${ext}`;
  const fullPath = path.join(UPLOADS_DIR, filename);
  fs.writeFileSync(fullPath, buffer);

  const cleanLabel =
    typeof rawLabel === 'string' && rawLabel.trim()
      ? rawLabel.trim().slice(0, 60)
      : 'صورة من المعرض';

  return {
    id,
    filename,
    url: `/uploads/${filename}`,
    label: cleanLabel,
    sizeBytes: buffer.length,
    mimeType,
    createdAt: new Date().toISOString(),
  };
}

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '12mb' }));

// CSRF protection for cookie-authenticated mutations
app.use('/api', (req: Request, res: Response, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const authHeader = String(req.headers.authorization || '').trim();
    const xReqWith = String(req.headers['x-requested-with'] || '').trim();
    const origin = String(req.headers.origin || '').trim();
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim()
      .toLowerCase();

    let sameOrigin = false;
    if (origin && host) {
      try {
        sameOrigin = new URL(origin).host.toLowerCase() === host;
      } catch {
        sameOrigin = false;
      }
    }

    const cookies = parseCookies(req);
    const hasSessionCookie = Boolean(cookies[SESSION_COOKIE]);
    if (hasSessionCookie && !authHeader && !xReqWith && origin && !sameOrigin) {
      res.status(403).json({ error: 'طلب غير مصرح به.' });
      return;
    }
  }
  next();
});

const RESOLVED_UPLOADS_DIR = path.resolve(UPLOADS_DIR);

// Serve uploaded gallery images safely
app.get('/uploads/:filename', (req: Request, res: Response) => {
  const safeName = path.basename(String(req.params.filename || ''));
  if (!/^img-[a-f0-9-]+\.(jpg|png|webp|gif)$/i.test(safeName)) {
    res.status(404).end();
    return;
  }
  const fullPath = path.resolve(RESOLVED_UPLOADS_DIR, safeName);
  if (!fullPath.startsWith(RESOLVED_UPLOADS_DIR + path.sep) || !fs.existsSync(fullPath)) {
    res.status(404).end();
    return;
  }
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.sendFile(fullPath);
});

// Real-time SSE events
app.get('/api/events', (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
  sseClients.add(res);
  const keepAlive = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(keepAlive);
      sseClients.delete(res);
    }
  }, 25000);
  req.on('close', () => {
    clearInterval(keepAlive);
    sseClients.delete(res);
  });
});

// Public store routes
app.get('/api/products', (_req: Request, res: Response) => {
  res.json({ products: db.products });
});

app.get('/api/settings', (_req: Request, res: Response) => {
  res.json({ settings: db.settings });
});

// Gallery media routes
app.get('/api/uploads', (_req: Request, res: Response) => {
  const sorted = [...db.media].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({ media: sorted });
});

app.post('/api/uploads', (req: Request, res: Response) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  try {
    const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
    const label = typeof req.body?.label === 'string' ? req.body.label : undefined;
    const media = saveBase64ImageToDisk(dataUrl, label);
    db.media.unshift(media);
    saveDb(db);
    broadcastEvent('media_updated', { id: media.id });
    res.status(201).json({ media });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'تعذر حفظ الصورة.' });
  }
});

app.post('/api/uploads/customer', (req: Request, res: Response) => {
  try {
    const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
    const label = typeof req.body?.label === 'string' ? req.body.label : 'صورة مرجعية للطلب';
    const media = saveBase64ImageToDisk(dataUrl, label);
    res.status(201).json({ media });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'تعذر رفع الصورة.' });
  }
});

app.delete('/api/uploads/:id', (req: Request, res: Response) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  const id = String(req.params.id || '');
  const idx = db.media.findIndex((m) => m.id === id);
  if (idx === -1) {
    res.status(404).json({ error: 'الصورة غير موجودة.' });
    return;
  }
  const [removed] = db.media.splice(idx, 1);
  const fullPath = path.resolve(RESOLVED_UPLOADS_DIR, path.basename(removed.filename));
  if (fullPath.startsWith(RESOLVED_UPLOADS_DIR + path.sep) && fs.existsSync(fullPath)) {
    try {
      fs.unlinkSync(fullPath);
    } catch {
      // ignore fs unlink failure
    }
  }
  saveDb(db);
  broadcastEvent('media_updated', { id });
  res.json({ ok: true });
});

// Auth routes
app.get('/api/auth/me', (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  const deviceId = getOrCreateDeviceId(req, res);
  const token = extractSessionToken(req);
  const session = token ? db.sessions.find((s) => s.token === token) : undefined;
  let user = getCurrentUser(req);
  let effectiveDeviceId = session?.deviceId || deviceId;

  // Enforce 2-device limit: invalidate admin sessions belonging to revoked devices
  if (user && user.role === 'admin' && session && db.adminLock && db.adminLock.userId === user.id) {
    const allowed = getAuthorizedDevices(db.adminLock);
    const matchedDevice = allowed.find((d) => d.deviceId === session.deviceId);
    if (allowed.length > 0 && !matchedDevice) {
      db.sessions = db.sessions.filter((s) => s.token !== token);
      saveDb(db);
      setCookie(req, res, SESSION_COOKIE, '', 0);
      user = null;
    } else if (matchedDevice) {
      const nowMs = Date.now();
      const prevDevMs = Date.parse(matchedDevice.lastSeenAt);
      if (!Number.isFinite(prevDevMs) || nowMs - prevDevMs > 60_000) {
        matchedDevice.lastSeenAt = new Date(nowMs).toISOString();
        db.adminLock.authorizedDevices = allowed;
        saveDb(db);
      }
      effectiveDeviceId = matchedDevice.deviceId;
    }
  }

  if (user && token && session) {
    // Keep active session cookies alive with sliding 1-year renewal
    setCookie(req, res, SESSION_COOKIE, token, SESSION_MAX_AGE_SECONDS);
    const nowMs = Date.now();
    const prevMs = Date.parse(session.lastActiveAt || session.createdAt);
    if (!Number.isFinite(prevMs) || nowMs - prevMs > 60_000) {
      session.lastActiveAt = new Date(nowMs).toISOString();
      saveDb(db);
    }
  }
  res.json({
    user: user ? sanitizeUser(user) : null,
    sessionToken: user && token ? token : undefined,
    deviceId: effectiveDeviceId,
    adminClaimed: Boolean(db.adminLock),
    isAuthorizedAdminDevice: isAuthorizedAdminDevice(effectiveDeviceId, user),
    adminDeviceLabel: db.adminLock?.deviceLabel || '',
  });
});

app.post('/api/auth/register', (req: Request, res: Response) => {
  const deviceId = getOrCreateDeviceId(req, res);
  const name = String(req.body?.name || '').trim().slice(0, 80);
  const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 120);
  const password = String(req.body?.password || '');
  const phone = String(req.body?.phone || '').trim().slice(0, 30);
  const city = String(req.body?.city || 'القاهرة').trim().slice(0, 40);
  const address = String(req.body?.address || '').trim().slice(0, 200);

  if (name.length < 2) {
    res.status(400).json({ error: 'يرجى إدخال الاسم بالكامل.' });
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    res.status(400).json({ error: 'يرجى إدخال بريد إلكتروني صحيح.' });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ error: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.' });
    return;
  }
  if (db.users.some((u) => u.email === email)) {
    res.status(409).json({ error: 'هذا البريد الإلكتروني مسجل بالفعل.' });
    return;
  }

  const { hash, salt } = hashSecret(password);
  const nowIso = new Date().toISOString();
  const user: UserRecord = {
    id: `usr-${crypto.randomUUID()}`,
    name,
    email,
    phone,
    city,
    address,
    role: 'customer',
    passwordHash: hash,
    passwordSalt: salt,
    createdAt: nowIso,
    lastLoginAt: nowIso,
    loginCount: 1,
  };
  db.users.push(user);
  const token = createSession(user.id, deviceId);
  saveDb(db);
  broadcastEvent('users_updated', { userId: user.id });
  setCookie(req, res, SESSION_COOKIE, token, SESSION_MAX_AGE_SECONDS);
  res.status(201).json({
    user: sanitizeUser(user),
    sessionToken: token,
    deviceId,
    adminClaimed: Boolean(db.adminLock),
    isAuthorizedAdminDevice: isAuthorizedAdminDevice(deviceId, user),
    adminDeviceLabel: db.adminLock?.deviceLabel || '',
  });
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  const deviceId = getOrCreateDeviceId(req, res);
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  const user = db.users.find((u) => u.email === email);
  if (!user || !verifySecret(password, user.passwordHash, user.passwordSalt)) {
    res.status(401).json({ error: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' });
    return;
  }

  const nowIso = new Date().toISOString();

  // Enforce maximum of 2 authorized admin devices
  if (user.role === 'admin' && db.adminLock && db.adminLock.userId === user.id) {
    const devices = getAuthorizedDevices(db.adminLock);
    const existingDevice = devices.find((d) => d.deviceId === deviceId);
    if (existingDevice) {
      existingDevice.lastSeenAt = nowIso;
    } else if (devices.length < MAX_ADMIN_DEVICES) {
      const labelFromBody = String(req.body?.deviceLabel || '').trim().slice(0, 60);
      devices.push({
        deviceId,
        deviceLabel:
          labelFromBody || (devices.length === 0 ? 'جهاز الإدارة الأول' : 'جهاز الإدارة الثاني'),
        addedAt: nowIso,
        lastSeenAt: nowIso,
      });
    } else {
      res.status(403).json({
        error:
          'تم الوصول للحد الأقصى لأجهزة الإدارة (جهازين أدمن فقط). احذفي أحد الأجهزة من لوحة الأمان أو استخدمي تبويب "نقل الإدارة" برمز الاسترداد.',
      });
      return;
    }
    db.adminLock.authorizedDevices = devices;
    db.adminLock.deviceId = deviceId;
    db.adminLock.deviceLabel =
      devices.find((d) => d.deviceId === deviceId)?.deviceLabel || db.adminLock.deviceLabel;
    db.adminLock.updatedAt = nowIso;
  }

  user.lastLoginAt = nowIso;
  user.loginCount = (typeof user.loginCount === 'number' ? user.loginCount : 0) + 1;
  const token = createSession(user.id, deviceId);
  saveDb(db);
  broadcastEvent('users_updated', { userId: user.id });
  setCookie(req, res, SESSION_COOKIE, token, SESSION_MAX_AGE_SECONDS);
  res.json({
    user: sanitizeUser(user),
    sessionToken: token,
    deviceId,
    adminClaimed: Boolean(db.adminLock),
    isAuthorizedAdminDevice: isAuthorizedAdminDevice(deviceId, user),
    adminDeviceLabel: db.adminLock?.deviceLabel || '',
  });
});

app.post('/api/auth/profile', (req: Request, res: Response) => {
  const user = getCurrentUser(req);
  if (!user) {
    res.status(401).json({ error: 'يرجى تسجيل الدخول أولاً.' });
    return;
  }
  const name = String(req.body?.name ?? user.name).trim().slice(0, 80);
  const phone = String(req.body?.phone ?? user.phone).trim().slice(0, 30);
  const city = String(req.body?.city ?? user.city).trim().slice(0, 40);
  const address = String(req.body?.address ?? user.address).trim().slice(0, 200);
  if (name.length < 2) {
    res.status(400).json({ error: 'الاسم مطلوب.' });
    return;
  }
  user.name = name;
  user.phone = phone;
  user.city = city;
  user.address = address;
  saveDb(db);
  broadcastEvent('users_updated', { userId: user.id });
  res.json({ user: sanitizeUser(user) });
});

app.post('/api/auth/logout', (req: Request, res: Response) => {
  const token = extractSessionToken(req);
  if (token) {
    db.sessions = db.sessions.filter((s) => s.token !== token);
    saveDb(db);
    broadcastEvent('users_updated');
  }
  setCookie(req, res, SESSION_COOKIE, '', 0);
  res.json({ ok: true });
});

// Device-locked Admin claim & transfer
app.post('/api/admin/claim', (req: Request, res: Response) => {
  const deviceId = getOrCreateDeviceId(req, res);
  if (db.adminLock) {
    res.status(409).json({ error: 'تم تفعيل حساب الإدارة مسبقاً على جهاز آخر.' });
    return;
  }
  const name = String(req.body?.name || '').trim().slice(0, 80);
  const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 120);
  const password = String(req.body?.password || '');
  const deviceLabel = String(req.body?.deviceLabel || 'جهاز الإدارة الرئيسي').trim().slice(0, 60);

  if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8) {
    res.status(400).json({ error: 'أدخلي اسماً وبريداً صحيحاً وكلمة مرور من 8 أحرف على الأقل.' });
    return;
  }
  if (db.users.some((u) => u.email === email)) {
    res.status(409).json({ error: 'هذا البريد مسجل بالفعل. استخدمي بريداً آخر لحساب الإدارة.' });
    return;
  }

  const { hash, salt } = hashSecret(password);
  const nowIso = new Date().toISOString();
  const adminUser: UserRecord = {
    id: `adm-${crypto.randomUUID()}`,
    name,
    email,
    phone: '',
    city: 'القاهرة',
    address: '',
    role: 'admin',
    passwordHash: hash,
    passwordSalt: salt,
    createdAt: nowIso,
    lastLoginAt: nowIso,
    loginCount: 1,
  };

  const transferCode = generateTransferCode();
  const codeHashed = hashSecret(transferCode);
  db.users.push(adminUser);
  db.adminLock = {
    userId: adminUser.id,
    deviceId,
    deviceLabel,
    authorizedDevices: [
      {
        deviceId,
        deviceLabel,
        addedAt: nowIso,
        lastSeenAt: nowIso,
      },
    ],
    transferCodeHash: codeHashed.hash,
    transferCodeSalt: codeHashed.salt,
    updatedAt: nowIso,
  };
  const token = createSession(adminUser.id, deviceId);
  saveDb(db);
  broadcastEvent('users_updated', { userId: adminUser.id });
  setCookie(req, res, SESSION_COOKIE, token, SESSION_MAX_AGE_SECONDS);

  res.status(201).json({
    user: sanitizeUser(adminUser),
    sessionToken: token,
    deviceId,
    transferCode,
    adminClaimed: true,
    isAuthorizedAdminDevice: true,
    adminDeviceLabel: deviceLabel,
  });
});

app.post('/api/admin/transfer-device', (req: Request, res: Response) => {
  const deviceId = getOrCreateDeviceId(req, res);
  if (!db.adminLock) {
    res.status(404).json({ error: 'لم يتم تفعيل حساب الإدارة بعد.' });
    return;
  }
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const transferCode = String(req.body?.transferCode || '').trim().toUpperCase();
  const deviceLabel = String(req.body?.deviceLabel || 'جهاز الإدارة الجديد').trim().slice(0, 60);

  const adminUser = db.users.find((u) => u.id === db.adminLock?.userId && u.role === 'admin');
  if (
    !adminUser ||
    adminUser.email !== email ||
    !verifySecret(password, adminUser.passwordHash, adminUser.passwordSalt) ||
    !verifySecret(transferCode, db.adminLock.transferCodeHash, db.adminLock.transferCodeSalt)
  ) {
    res.status(403).json({ error: 'بيانات الأدمن أو رمز النقل السري غير صحيح.' });
    return;
  }

  const nowIso = new Date().toISOString();
  const devices = getAuthorizedDevices(db.adminLock);
  const existing = devices.find((d) => d.deviceId === deviceId);
  if (existing) {
    existing.deviceLabel = deviceLabel;
    existing.lastSeenAt = nowIso;
  } else if (devices.length < MAX_ADMIN_DEVICES) {
    devices.push({
      deviceId,
      deviceLabel,
      addedAt: nowIso,
      lastSeenAt: nowIso,
    });
  } else {
    // Replace the least-recently-seen device and revoke its sessions
    devices.sort((a, b) => a.lastSeenAt.localeCompare(b.lastSeenAt));
    const replaced = devices.shift();
    if (replaced) {
      db.sessions = db.sessions.filter(
        (s) => !(s.userId === adminUser.id && s.deviceId === replaced.deviceId)
      );
      broadcastEvent('admin_device_revoked', { deviceKey: getDeviceKey(replaced.deviceId) });
    }
    devices.push({
      deviceId,
      deviceLabel,
      addedAt: nowIso,
      lastSeenAt: nowIso,
    });
  }

  db.adminLock.authorizedDevices = devices;
  db.adminLock.deviceId = deviceId;
  db.adminLock.deviceLabel = deviceLabel;
  db.adminLock.updatedAt = nowIso;
  adminUser.lastLoginAt = nowIso;
  adminUser.loginCount = (typeof adminUser.loginCount === 'number' ? adminUser.loginCount : 0) + 1;
  const token = createSession(adminUser.id, deviceId);
  saveDb(db);
  broadcastEvent('users_updated', { userId: adminUser.id });
  setCookie(req, res, SESSION_COOKIE, token, SESSION_MAX_AGE_SECONDS);

  res.json({
    user: sanitizeUser(adminUser),
    sessionToken: token,
    deviceId,
    adminClaimed: true,
    isAuthorizedAdminDevice: true,
    adminDeviceLabel: deviceLabel,
  });
});

app.post('/api/admin/regenerate-transfer-code', (req: Request, res: Response) => {
  const admin = requireAdmin(req, res);
  if (!admin || !db.adminLock) return;
  const transferCode = generateTransferCode();
  const hashed = hashSecret(transferCode);
  db.adminLock.transferCodeHash = hashed.hash;
  db.adminLock.transferCodeSalt = hashed.salt;
  db.adminLock.updatedAt = new Date().toISOString();
  saveDb(db);
  res.json({ transferCode });
});

// Orders
app.post('/api/orders', (req: Request, res: Response) => {
  const user = getCurrentUser(req);
  const customerName = String(req.body?.customerName || '').trim().slice(0, 80);
  const customerPhone = String(req.body?.customerPhone || '').trim().slice(0, 30);
  const city = String(req.body?.city || 'القاهرة').trim().slice(0, 40);
  const address = String(req.body?.address || '').trim().slice(0, 240);
  const notes = String(req.body?.notes || '').trim().slice(0, 400);
  const paymentMethod = req.body?.paymentMethod as PaymentMethod;
  const transferReference = String(req.body?.transferReference || '').trim().slice(0, 120);
  const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];

  if (customerName.length < 2 || customerPhone.length < 8 || address.length < 4) {
    res.status(400).json({ error: 'يرجى استكمال الاسم ورقم الهاتف والعنوان بشكل صحيح.' });
    return;
  }
  if (!VALID_PAYMENTS.has(paymentMethod)) {
    res.status(400).json({ error: 'طريقة الدفع غير صالحة.' });
    return;
  }
  if (rawItems.length === 0) {
    res.status(400).json({ error: 'سلة المشتريات فارغة.' });
    return;
  }

  const orderItems: OrderItemRecord[] = [];
  let subtotal = 0;

  for (const item of rawItems) {
    const product = db.products.find((p) => p.id === String(item?.productId || ''));
    const quantity = Math.max(1, Math.min(20, Math.floor(Number(item?.quantity) || 1)));
    if (!product) {
      res.status(400).json({ error: 'أحد المنتجات في السلة لم يعد متاحاً.' });
      return;
    }
    orderItems.push({
      productId: product.id,
      name: product.name,
      price: product.price,
      quantity,
      imageUrl: product.imageUrl,
    });
    subtotal += product.price * quantity;
  }

  const shippingFee = subtotal >= db.settings.freeShippingThreshold ? 0 : db.settings.shippingFee;
  const total = subtotal + shippingFee;
  const now = new Date().toISOString();
  const orderNumber = `AY-${db.orderCounter++}`;

  const order: OrderRecord = {
    id: `ord-${crypto.randomUUID()}`,
    orderNumber,
    userId: user?.id,
    customerName,
    customerPhone,
    city,
    address,
    notes,
    items: orderItems,
    subtotal,
    shippingFee,
    total,
    paymentMethod,
    transferReference: transferReference || undefined,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };

  db.orders.unshift(order);
  saveDb(db);
  broadcastEvent('order_created', { orderId: order.id });
  res.status(201).json({ order });
});

app.get('/api/orders/mine', (req: Request, res: Response) => {
  const user = getCurrentUser(req);
  if (!user) {
    res.json({ orders: [] });
    return;
  }
  res.json({ orders: db.orders.filter((o) => o.userId === user.id) });
});

// Craft / Sell requests
app.post('/api/craft-requests', (req: Request, res: Response) => {
  const user = getCurrentUser(req);
  const kind: CraftKind = req.body?.kind === 'sell_piece' ? 'sell_piece' : 'custom_order';
  const customerName = String(req.body?.customerName || '').trim().slice(0, 80);
  const customerPhone = String(req.body?.customerPhone || '').trim().slice(0, 30);
  const city = String(req.body?.city || 'القاهرة').trim().slice(0, 40);
  const itemType = String(req.body?.itemType || '').trim().slice(0, 120);
  const category = VALID_CATEGORIES.has(req.body?.category) ? (req.body.category as CategoryId) : 'bags';
  const yarnType = String(req.body?.yarnType || '').trim().slice(0, 80);
  const color = String(req.body?.color || '').trim().slice(0, 60);
  const size = String(req.body?.size || '').trim().slice(0, 60);
  const budgetPrice = Math.max(0, Number(req.body?.budgetPrice) || 0);
  const notes = String(req.body?.notes || '').trim().slice(0, 500);
  const referenceImageUrl = sanitizeImageUrl(req.body?.referenceImageUrl);

  if (customerName.length < 2 || customerPhone.length < 8 || itemType.length < 2) {
    res.status(400).json({ error: 'يرجى إدخال الاسم ورقم الهاتف ونوع القطعة.' });
    return;
  }

  const now = new Date().toISOString();
  const craftRequest: CraftRequestRecord = {
    id: `req-${crypto.randomUUID()}`,
    requestNumber: `CR-${db.requestCounter++}`,
    userId: user?.id,
    kind,
    customerName,
    customerPhone,
    city,
    itemType,
    category,
    yarnType,
    color,
    size,
    budgetPrice,
    notes,
    referenceImageUrl: referenceImageUrl || undefined,
    status: 'pending',
    quotePrice: null,
    adminReply: '',
    createdAt: now,
    updatedAt: now,
  };

  db.craftRequests.unshift(craftRequest);
  saveDb(db);
  broadcastEvent('craft_request_created', { id: craftRequest.id });
  res.status(201).json({ craftRequest });
});

app.get('/api/craft-requests/mine', (req: Request, res: Response) => {
  const user = getCurrentUser(req);
  if (!user) {
    res.json({ craftRequests: [] });
    return;
  }
  res.json({ craftRequests: db.craftRequests.filter((r) => r.userId === user.id) });
});

// Admin overview & CRUD
app.get('/api/admin/overview', (req: Request, res: Response) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  const token = extractSessionToken(req);
  const currentSession = token ? db.sessions.find((s) => s.token === token) : undefined;
  const currentDeviceId = currentSession?.deviceId || parseCookies(req)[DEVICE_COOKIE] || '';
  const users = buildAdminUsersSummary();
  const adminDevices = buildAdminDevicesSummary(currentDeviceId);
  const revenue = db.orders
    .filter((o) => o.status !== 'cancelled')
    .reduce((sum, o) => sum + o.total, 0);
  res.json({
    stats: {
      productsCount: db.products.length,
      mediaCount: db.media.length,
      ordersCount: db.orders.length,
      pendingOrdersCount: db.orders.filter((o) => o.status === 'pending').length,
      craftRequestsCount: db.craftRequests.length,
      usersCount: users.length,
      activeSessionsCount: db.sessions.length,
      adminDevicesCount: adminDevices.length,
      revenue,
    },
    users,
    adminDevices,
    maxAdminDevices: MAX_ADMIN_DEVICES,
    products: db.products,
    media: [...db.media].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    orders: db.orders,
    craftRequests: db.craftRequests,
    settings: db.settings,
    adminDeviceLabel: db.adminLock?.deviceLabel || '',
  });
});

app.patch('/api/admin/devices/:id', (req: Request, res: Response) => {
  const admin = requireAdmin(req, res);
  if (!admin || !db.adminLock) return;
  const deviceKey = String(req.params.id || '');
  const newLabel = String(req.body?.label || '').trim().slice(0, 60);
  if (newLabel.length < 2) {
    res.status(400).json({ error: 'يرجى إدخال اسم واضح للجهاز.' });
    return;
  }
  const devices = getAuthorizedDevices(db.adminLock);
  const target = devices.find((d) => getDeviceKey(d.deviceId) === deviceKey);
  if (!target) {
    res.status(404).json({ error: 'الجهاز غير موجود.' });
    return;
  }
  target.deviceLabel = newLabel;
  db.adminLock.authorizedDevices = devices;
  if (db.adminLock.deviceId === target.deviceId) {
    db.adminLock.deviceLabel = newLabel;
  }
  db.adminLock.updatedAt = new Date().toISOString();
  saveDb(db);
  broadcastEvent('users_updated');
  res.json({ ok: true });
});

app.delete('/api/admin/devices/:id', (req: Request, res: Response) => {
  const admin = requireAdmin(req, res);
  if (!admin || !db.adminLock) return;
  const deviceKey = String(req.params.id || '');
  const token = extractSessionToken(req);
  const currentSession = token ? db.sessions.find((s) => s.token === token) : undefined;
  const devices = getAuthorizedDevices(db.adminLock);
  const targetIndex = devices.findIndex((d) => getDeviceKey(d.deviceId) === deviceKey);
  if (targetIndex === -1) {
    res.status(404).json({ error: 'الجهاز غير موجود.' });
    return;
  }
  if (devices.length <= 1) {
    res.status(400).json({ error: 'لا يمكن إزالة الجهاز الوحيد المصرح له بالإدارة.' });
    return;
  }
  const target = devices[targetIndex];
  if (currentSession && target.deviceId === currentSession.deviceId) {
    res.status(400).json({ error: 'لا يمكنك إزالة جهازك الحالي أثناء استخدامه.' });
    return;
  }
  devices.splice(targetIndex, 1);
  db.adminLock.authorizedDevices = devices;
  if (db.adminLock.deviceId === target.deviceId) {
    db.adminLock.deviceId = devices[0].deviceId;
    db.adminLock.deviceLabel = devices[0].deviceLabel;
  }
  db.adminLock.updatedAt = new Date().toISOString();
  const before = db.sessions.length;
  db.sessions = db.sessions.filter(
    (s) => !(s.userId === admin.id && s.deviceId === target.deviceId)
  );
  const revokedSessions = before - db.sessions.length;
  saveDb(db);
  broadcastEvent('admin_device_revoked', { deviceKey });
  broadcastEvent('users_updated');
  res.json({ ok: true, revokedSessions });
});

app.post('/api/admin/users/:id/reset-password', (req: Request, res: Response) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  const targetUserId = String(req.params.id || '');
  const targetUser = db.users.find((u) => u.id === targetUserId);
  if (!targetUser) {
    res.status(404).json({ error: 'المستخدم غير موجود.' });
    return;
  }
  const newPassword = String(req.body?.newPassword || '');
  const minLen = targetUser.role === 'admin' ? 8 : 6;
  if (newPassword.length < minLen) {
    res.status(400).json({
      error: `كلمة المرور الجديدة يجب أن تكون ${minLen} أحرف على الأقل.`,
    });
    return;
  }
  const { hash, salt } = hashSecret(newPassword);
  targetUser.passwordHash = hash;
  targetUser.passwordSalt = salt;

  // Revoke old sessions for security (preserve admin's own current session if resetting self)
  const currentToken = extractSessionToken(req);
  if (targetUser.id === admin.id) {
    db.sessions = db.sessions.filter((s) => s.userId !== targetUser.id || s.token === currentToken);
  } else {
    db.sessions = db.sessions.filter((s) => s.userId !== targetUser.id);
    broadcastEvent('user_force_logout', { userId: targetUser.id });
  }
  saveDb(db);
  broadcastEvent('users_updated', { userId: targetUser.id });
  res.json({ ok: true });
});

app.post('/api/admin/users/:id/logout', (req: Request, res: Response) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  const targetUserId = String(req.params.id || '');
  const targetUser = db.users.find((u) => u.id === targetUserId);
  if (!targetUser) {
    res.status(404).json({ error: 'المستخدم غير موجود.' });
    return;
  }
  if (targetUser.id === admin.id) {
    res.status(400).json({ error: 'استخدمي زر تسجيل الخروج من نافذة حسابك لتسجيل خروج جلستك الحالية.' });
    return;
  }
  const before = db.sessions.length;
  db.sessions = db.sessions.filter((s) => s.userId !== targetUserId);
  const revokedSessions = before - db.sessions.length;
  saveDb(db);
  broadcastEvent('user_force_logout', { userId: targetUserId });
  broadcastEvent('users_updated', { userId: targetUserId });
  res.json({ ok: true, revokedSessions });
});

app.post('/api/admin/users/logout-all-customers', (req: Request, res: Response) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  const customerIds = new Set(db.users.filter((u) => u.role !== 'admin').map((u) => u.id));
  const before = db.sessions.length;
  db.sessions = db.sessions.filter((s) => !customerIds.has(s.userId));
  const revokedSessions = before - db.sessions.length;
  saveDb(db);
  for (const id of customerIds) {
    broadcastEvent('user_force_logout', { userId: id });
  }
  broadcastEvent('users_updated');
  res.json({ ok: true, revokedSessions });
});

function parseProductPayload(body: Record<string, unknown>) {
  const name = String(body.name || '').trim().slice(0, 120);
  const category = VALID_CATEGORIES.has(body.category as CategoryId)
    ? (body.category as CategoryId)
    : 'bags';
  const availability: Availability = body.availability === 'ready' ? 'ready' : 'made_to_order';
  const price = Number(body.price);
  const originalPriceRaw = body.originalPrice ? Number(body.originalPrice) : undefined;
  const stock = Math.max(0, Math.floor(Number(body.stock) || 0));
  const material = String(body.material || '').trim().slice(0, 100);
  const size = String(body.size || '').trim().slice(0, 80);
  const color = String(body.color || '').trim().slice(0, 80);
  const prepTime = String(body.prepTime || '').trim().slice(0, 100);
  const careInstructions = String(body.careInstructions || '').trim().slice(0, 240);
  const description = String(body.description || '').trim().slice(0, 1000);
  const rawGallery = Array.isArray(body.galleryImages) ? body.galleryImages : [];
  const cleanGallery = Array.from(
    new Set(rawGallery.map(sanitizeImageUrl).filter(Boolean))
  ).slice(0, 8);
  let imageUrl = sanitizeImageUrl(body.imageUrl);
  if (!imageUrl && cleanGallery.length > 0) {
    imageUrl = cleanGallery[0];
  }
  if (imageUrl && !cleanGallery.includes(imageUrl)) {
    cleanGallery.unshift(imageUrl);
  }
  const featured = Boolean(body.featured);

  if (name.length < 2) {
    throw new Error('يرجى إدخال اسم القطعة.');
  }
  if (!Number.isFinite(price) || price <= 0) {
    throw new Error('يرجى إدخال سعر صحيح أكبر من صفر.');
  }

  return {
    name,
    category,
    availability,
    price: Math.round(price),
    originalPrice:
      originalPriceRaw && Number.isFinite(originalPriceRaw) && originalPriceRaw > price
        ? Math.round(originalPriceRaw)
        : undefined,
    stock,
    material: material || 'خيط قطن طبيعي',
    size: size || 'مقاس موحد',
    color: color || 'حسب الطلب',
    prepTime: prepTime || (availability === 'ready' ? 'جاهز للشحن الفوري' : 'التنفيذ خلال 5 أيام'),
    careInstructions: careInstructions || 'غسيل يدوي لطيف بماء بارد',
    description,
    imageUrl: imageUrl || '/src/assets/images/crochet_bag_beige_1797831668198.jpg',
    galleryImages:
      cleanGallery.length > 0
        ? cleanGallery
        : [imageUrl || '/src/assets/images/crochet_bag_beige_1797831668198.jpg'],
    featured,
  };
}

app.post('/api/admin/products', (req: Request, res: Response) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  try {
    const data = parseProductPayload(req.body || {});
    const now = new Date().toISOString();
    const product: ProductRecord = {
      id: `cr-${crypto.randomUUID()}`,
      ...data,
      createdAt: now,
      updatedAt: now,
    };
    db.products.unshift(product);
    saveDb(db);
    broadcastEvent('products_updated', { id: product.id });
    res.status(201).json({ product });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'تعذر إضافة المنتج.' });
  }
});

app.put('/api/admin/products/:id', (req: Request, res: Response) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  const id = String(req.params.id || '');
  const idx = db.products.findIndex((p) => p.id === id);
  if (idx === -1) {
    res.status(404).json({ error: 'المنتج غير موجود.' });
    return;
  }
  try {
    const data = parseProductPayload(req.body || {});
    const updated: ProductRecord = {
      ...db.products[idx],
      ...data,
      updatedAt: new Date().toISOString(),
    };
    db.products[idx] = updated;
    saveDb(db);
    broadcastEvent('products_updated', { id });
    res.json({ product: updated });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'تعذر تعديل المنتج.' });
  }
});

app.delete('/api/admin/products/:id', (req: Request, res: Response) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  const id = String(req.params.id || '');
  const idx = db.products.findIndex((p) => p.id === id);
  if (idx === -1) {
    res.status(404).json({ error: 'المنتج غير موجود.' });
    return;
  }
  db.products.splice(idx, 1);
  saveDb(db);
  broadcastEvent('products_updated', { id });
  res.json({ ok: true });
});

app.patch('/api/admin/orders/:id', (req: Request, res: Response) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  const id = String(req.params.id || '');
  const order = db.orders.find((o) => o.id === id);
  if (!order) {
    res.status(404).json({ error: 'الطلب غير موجود.' });
    return;
  }
  if (req.body?.status && VALID_ORDER_STATUSES.has(req.body.status)) {
    order.status = req.body.status;
  }
  order.updatedAt = new Date().toISOString();
  saveDb(db);
  broadcastEvent('order_updated', { id });
  res.json({ order });
});

app.patch('/api/admin/craft-requests/:id', (req: Request, res: Response) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  const id = String(req.params.id || '');
  const item = db.craftRequests.find((r) => r.id === id);
  if (!item) {
    res.status(404).json({ error: 'الطلب غير موجود.' });
    return;
  }
  if (req.body?.status && VALID_CRAFT_STATUSES.has(req.body.status)) {
    item.status = req.body.status;
  }
  if (req.body?.quotePrice !== undefined) {
    const qp = Number(req.body.quotePrice);
    item.quotePrice = Number.isFinite(qp) && qp >= 0 ? Math.round(qp) : null;
  }
  if (typeof req.body?.adminReply === 'string') {
    item.adminReply = req.body.adminReply.trim().slice(0, 500);
  }
  item.updatedAt = new Date().toISOString();
  saveDb(db);
  broadcastEvent('craft_request_updated', { id });
  res.json({ craftRequest: item });
});

app.put('/api/admin/settings', (req: Request, res: Response) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  db.settings = {
    whatsappNumber: String(req.body?.whatsappNumber ?? db.settings.whatsappNumber)
      .replace(/[^\d+]/g, '')
      .slice(0, 20),
    vodafoneCashNumber: String(req.body?.vodafoneCashNumber ?? db.settings.vodafoneCashNumber)
      .replace(/[^\d]/g, '')
      .slice(0, 20),
    etisalatCashNumber: String(req.body?.etisalatCashNumber ?? db.settings.etisalatCashNumber)
      .replace(/[^\d]/g, '')
      .slice(0, 20),
    shippingFee: Math.max(0, Math.round(Number(req.body?.shippingFee ?? db.settings.shippingFee) || 0)),
    freeShippingThreshold: Math.max(
      0,
      Math.round(Number(req.body?.freeShippingThreshold ?? db.settings.freeShippingThreshold) || 0)
    ),
  };
  saveDb(db);
  broadcastEvent('settings_updated');
  res.json({ settings: db.settings });
});

app.post('/api/admin/clear-store-data', (req: Request, res: Response) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  for (const item of db.media) {
    const fullPath = path.resolve(RESOLVED_UPLOADS_DIR, path.basename(item.filename));
    if (fullPath.startsWith(RESOLVED_UPLOADS_DIR + path.sep) && fs.existsSync(fullPath)) {
      try {
        fs.unlinkSync(fullPath);
      } catch {
        // ignore unlink errors
      }
    }
  }
  db.products = [];
  db.media = [];
  db.orders = [];
  db.craftRequests = [];
  saveDb(db);
  broadcastEvent('products_updated', { cleared: true });
  broadcastEvent('media_updated', { cleared: true });
  broadcastEvent('order_updated', { cleared: true });
  broadcastEvent('craft_request_updated', { cleared: true });
  res.json({ ok: true });
});

app.get('/api/admin/backup', (req: Request, res: Response) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  const mediaWithData = db.media.map((item) => {
    const fullPath = path.resolve(RESOLVED_UPLOADS_DIR, path.basename(item.filename));
    let dataUrl = '';
    if (fullPath.startsWith(RESOLVED_UPLOADS_DIR + path.sep) && fs.existsSync(fullPath)) {
      try {
        const buf = fs.readFileSync(fullPath);
        dataUrl = `data:${item.mimeType || 'image/jpeg'};base64,${buf.toString('base64')}`;
      } catch {
        dataUrl = '';
      }
    }
    return {
      id: item.id,
      url: item.url,
      label: item.label,
      mimeType: item.mimeType,
      dataUrl,
    };
  });
  res.json({
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: db.settings,
    products: db.products,
    media: mediaWithData,
  });
});

app.post('/api/admin/restore', (req: Request, res: Response) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  const rawProducts = Array.isArray(req.body?.products) ? req.body.products : [];
  const rawSettings = req.body?.settings && typeof req.body.settings === 'object' ? req.body.settings : null;
  const urlMap =
    req.body?.urlMap && typeof req.body.urlMap === 'object'
      ? (req.body.urlMap as Record<string, string>)
      : {};

  const remapUrl = (u?: string): string => {
    if (!u || typeof u !== 'string') return '';
    return urlMap[u] || u;
  };

  let restoredCount = 0;
  for (const raw of rawProducts) {
    if (!raw || typeof raw !== 'object') continue;
    try {
      const remappedGallery = Array.isArray(raw.galleryImages)
        ? raw.galleryImages.map((u: string) => remapUrl(u))
        : [];
      const payload = parseProductPayload({
        ...raw,
        imageUrl: remapUrl(raw.imageUrl),
        galleryImages: remappedGallery,
      });
      const existingId = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 80) : '';
      const nowIso = new Date().toISOString();
      const idx = existingId ? db.products.findIndex((p) => p.id === existingId) : -1;
      if (idx !== -1) {
        db.products[idx] = { ...db.products[idx], ...payload, updatedAt: nowIso };
      } else {
        db.products.push({
          id: existingId || `cr-${crypto.randomUUID()}`,
          ...payload,
          createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : nowIso,
          updatedAt: nowIso,
        });
      }
      restoredCount += 1;
    } catch {
      // skip invalid product entry
    }
  }

  if (rawSettings) {
    db.settings = {
      whatsappNumber: String(rawSettings.whatsappNumber ?? db.settings.whatsappNumber)
        .replace(/[^\d+]/g, '')
        .slice(0, 20),
      vodafoneCashNumber: String(rawSettings.vodafoneCashNumber ?? db.settings.vodafoneCashNumber)
        .replace(/[^\d]/g, '')
        .slice(0, 20),
      etisalatCashNumber: String(rawSettings.etisalatCashNumber ?? db.settings.etisalatCashNumber)
        .replace(/[^\d]/g, '')
        .slice(0, 20),
      shippingFee: Math.max(0, Math.round(Number(rawSettings.shippingFee ?? db.settings.shippingFee) || 0)),
      freeShippingThreshold: Math.max(
        0,
        Math.round(Number(rawSettings.freeShippingThreshold ?? db.settings.freeShippingThreshold) || 0)
      ),
    };
  }

  saveDb(db);
  broadcastEvent('products_updated', { restoredCount });
  broadcastEvent('settings_updated');
  res.json({ ok: true, restoredCount });
});

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// =====================================================================
// Web Push (VAPID) — Works even when the customer's browser/app is closed
// =====================================================================

interface PushSubscriptionRecord {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  role: 'customer' | 'admin';
  userId?: string;
  createdAt: string;
  updatedAt: string;
}

interface VerifiedFirebaseToken {
  uid: string;
  email: string;
  emailVerified: boolean;
}

const PUSH_SUBSCRIPTIONS_FILE = path.join(DATA_DIR, 'push_subscriptions.json');
const MAX_PUSH_SUBSCRIPTIONS = 10_000;
const FIREBASE_ADMIN_EMAIL = 'samehsaf2@gmail.com';
const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

const ALLOWED_PUSH_EXACT_HOSTS = new Set<string>([
  'fcm.googleapis.com',
  'android.googleapis.com',
  'updates.push.services.mozilla.com',
  'push.services.mozilla.com',
  'web.push.apple.com',
  'notify.windows.com',
]);

const ALLOWED_PUSH_HOST_SUFFIXES = [
  '.push.apple.com',
  '.notify.windows.com',
  '.push.services.mozilla.com',
  '.push.samsungosp.com',
];

function readFirebaseProjectId(): string {
  try {
    const cfgPath = path.join(ROOT_DIR, 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
      if (parsed.projectId && /^[a-z0-9-]+$/.test(parsed.projectId)) {
        return parsed.projectId;
      }
    }
  } catch {
    // ignore missing config
  }
  return (process.env.FIREBASE_PROJECT_ID || '').trim();
}

const FIREBASE_PROJECT_ID = readFirebaseProjectId();

function initVapidConfig(): { publicKey: string; persistentKeys: boolean } {
  const envPublic = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPrivate = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const rawSubject = (process.env.VAPID_SUBJECT || '').trim();
  const subject =
    rawSubject.startsWith('mailto:') || rawSubject.startsWith('https://')
      ? rawSubject
      : `mailto:${FIREBASE_ADMIN_EMAIL}`;

  if (envPublic && envPrivate) {
    try {
      setVapidDetails(subject, envPublic, envPrivate);
      return { publicKey: envPublic, persistentKeys: true };
    } catch (err) {
      console.warn('Invalid VAPID env keys provided; falling back to ephemeral in-memory keys:', err);
    }
  }

  const generated = generateVAPIDKeys();
  setVapidDetails(subject, generated.publicKey, generated.privateKey);
  return { publicKey: generated.publicKey, persistentKeys: false };
}

const VAPID_CONFIG = initVapidConfig();

function loadPushSubscriptions(): PushSubscriptionRecord[] {
  try {
    if (!fs.existsSync(PUSH_SUBSCRIPTIONS_FILE)) return [];
    const raw = fs.readFileSync(PUSH_SUBSCRIPTIONS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is PushSubscriptionRecord =>
          Boolean(item) &&
          typeof item.endpoint === 'string' &&
          item.keys &&
          typeof item.keys.p256dh === 'string' &&
          typeof item.keys.auth === 'string'
      )
      .slice(0, MAX_PUSH_SUBSCRIPTIONS);
  } catch {
    return [];
  }
}

function savePushSubscriptions(list: PushSubscriptionRecord[]): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(PUSH_SUBSCRIPTIONS_FILE, JSON.stringify(list, null, 2), 'utf8');
  } catch (err) {
    console.warn('Failed to persist push subscriptions:', err);
  }
}

let pushSubscriptions: PushSubscriptionRecord[] = loadPushSubscriptions();

function isAllowedPushEndpoint(rawEndpoint: unknown): rawEndpoint is string {
  if (typeof rawEndpoint !== 'string') return false;
  const trimmed = rawEndpoint.trim();
  if (trimmed.length < 16 || trimmed.length > 2048) return false;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  if (parsed.port && parsed.port !== '443') return false;
  const host = parsed.hostname.toLowerCase();
  if (ALLOWED_PUSH_EXACT_HOSTS.has(host)) return true;
  return ALLOWED_PUSH_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

function isValidPushKey(raw: unknown, minLen: number, maxLen: number): raw is string {
  return (
    typeof raw === 'string' &&
    raw.length >= minLen &&
    raw.length <= maxLen &&
    /^[A-Za-z0-9\-_=]+$/.test(raw)
  );
}

let cachedGoogleCerts: { certs: Record<string, string>; expiresAtMs: number } | null = null;

async function getGooglePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && cachedGoogleCerts && now < cachedGoogleCerts.expiresAtMs) {
    return cachedGoogleCerts.certs;
  }
  const resp = await fetch(FIREBASE_CERTS_URL);
  if (!resp.ok) {
    throw new Error(`Failed to fetch Firebase public certificates (${resp.status})`);
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
  const ttlSec = maxAgeMatch ? Math.max(300, Math.min(86400, Number(maxAgeMatch[1]))) : 3600;
  cachedGoogleCerts = { certs, expiresAtMs: now + ttlSec * 1000 };
  return certs;
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const json = Buffer.from(padded, 'base64').toString('utf8');
  return JSON.parse(json) as Record<string, unknown>;
}

async function verifyFirebaseIdToken(token: string): Promise<VerifiedFirebaseToken | null> {
  if (!FIREBASE_PROJECT_ID || !token || token.length > 8192) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  let header: Record<string, unknown>;
  let payload: Record<string, unknown>;
  try {
    header = decodeBase64UrlJson(headerB64);
    payload = decodeBase64UrlJson(payloadB64);
  } catch {
    return null;
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) return null;
  let certs = await getGooglePublicCerts(false);
  let certPem = certs[header.kid];
  if (!certPem) {
    certs = await getGooglePublicCerts(true);
    certPem = certs[header.kid];
  }
  if (!certPem) return null;

  const signingInput = `${headerB64}.${payloadB64}`;
  const sigBuf = Buffer.from(sigB64.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(signingInput);
  verifier.end();
  if (!verifier.verify(certPem, sigBuf)) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;
  if (payload.aud !== FIREBASE_PROJECT_ID) return null;
  if (payload.iss !== expectedIssuer) return null;
  if (typeof payload.sub !== 'string' || !payload.sub.trim()) return null;
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 60) return null;
  if (typeof payload.auth_time === 'number' && payload.auth_time > nowSec + 60) return null;

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : '',
    emailVerified: payload.email_verified === true,
  };
}

function extractBearerToken(req: Request): string {
  const raw = String(req.headers.authorization || '').trim();
  if (!raw.toLowerCase().startsWith('bearer ')) return '';
  return raw.slice(7).trim();
}

const pushRateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkPushRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const bucket = pushRateBuckets.get(key);
  if (!bucket || now >= bucket.resetAt) {
    pushRateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    if (pushRateBuckets.size > 5000) {
      for (const [k, v] of pushRateBuckets) {
        if (now >= v.resetAt) pushRateBuckets.delete(k);
      }
    }
    return true;
  }
  if (bucket.count >= maxRequests) return false;
  bucket.count += 1;
  return true;
}

async function dispatchWebPush(
  targets: PushSubscriptionRecord[],
  payload: { title: string; body: string; tag: string; url: string }
): Promise<{ sent: number; failed: number; pruned: number }> {
  const bodyJson = JSON.stringify(payload);
  let sent = 0;
  let failed = 0;
  const expiredEndpoints = new Set<string>();

  const chunkSize = 20;
  for (let i = 0; i < targets.length; i += chunkSize) {
    const batch = targets.slice(i, i + chunkSize);
    const results = await Promise.allSettled(
      batch.map(async (sub) => {
        if (!isAllowedPushEndpoint(sub.endpoint)) {
          throw Object.assign(new Error('Disallowed push endpoint'), { statusCode: 410 });
        }
        await sendNotification(
          {
            endpoint: sub.endpoint,
            keys: sub.keys,
          },
          bodyJson,
          { TTL: 86_400, urgency: 'high' }
        );
      })
    );

    results.forEach((result, idx) => {
      if (result.status === 'fulfilled') {
        sent += 1;
      } else {
        failed += 1;
        const statusCode =
          typeof result.reason === 'object' &&
          result.reason !== null &&
          'statusCode' in result.reason
            ? Number((result.reason as { statusCode?: unknown }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          expiredEndpoints.add(batch[idx].endpoint);
        }
      }
    });
  }

  let pruned = 0;
  if (expiredEndpoints.size > 0) {
    const before = pushSubscriptions.length;
    pushSubscriptions = pushSubscriptions.filter((s) => !expiredEndpoints.has(s.endpoint));
    pruned = before - pushSubscriptions.length;
    if (pruned > 0) {
      savePushSubscriptions(pushSubscriptions);
    }
  }

  return { sent, failed, pruned };
}

app.get('/api/push/vapid-public-key', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    publicKey: VAPID_CONFIG.publicKey,
    persistentKeys: VAPID_CONFIG.persistentKeys,
  });
});

app.post('/api/push/subscribe', async (req: Request, res: Response) => {
  const clientKey = `sub:${req.ip || 'anon'}`;
  if (!checkPushRateLimit(clientKey, 30, 60_000)) {
    res.status(429).json({ error: 'تم تجاوز الحد المسموح به للطلبات، حاول بعد دقيقة.' });
    return;
  }

  const subscription = req.body?.subscription as Record<string, unknown> | undefined;
  const endpoint = subscription?.endpoint;
  const keys = subscription?.keys as Record<string, unknown> | undefined;
  const p256dh = keys?.p256dh;
  const authKey = keys?.auth;

  if (!isAllowedPushEndpoint(endpoint) || !isValidPushKey(p256dh, 20, 200) || !isValidPushKey(authKey, 10, 100)) {
    res.status(400).json({ error: 'بيانات اشتراك الإشعارات غير صالحة.' });
    return;
  }

  let role: 'customer' | 'admin' = 'customer';
  let userId: string | undefined;
  const bearer = extractBearerToken(req);
  if (bearer) {
    try {
      const verified = await verifyFirebaseIdToken(bearer);
      if (verified) {
        userId = verified.uid;
        if (verified.emailVerified && verified.email.toLowerCase() === FIREBASE_ADMIN_EMAIL) {
          role = 'admin';
        }
      }
    } catch {
      // treat invalid token as anonymous customer subscription
    }
  }

  const nowIso = new Date().toISOString();
  const existingIdx = pushSubscriptions.findIndex((s) => s.endpoint === endpoint);
  if (existingIdx !== -1) {
    const prev = pushSubscriptions[existingIdx];
    const nextRole =
      role === 'admin'
        ? 'admin'
        : userId && prev.userId && prev.userId === userId
          ? 'customer'
          : prev.role;
    pushSubscriptions[existingIdx] = {
      ...prev,
      keys: { p256dh, auth: authKey },
      role: nextRole,
      userId: userId || prev.userId,
      updatedAt: nowIso,
    };
  } else {
    if (pushSubscriptions.length >= MAX_PUSH_SUBSCRIPTIONS) {
      pushSubscriptions.shift();
    }
    pushSubscriptions.push({
      endpoint,
      keys: { p256dh, auth: authKey },
      role,
      userId,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }
  savePushSubscriptions(pushSubscriptions);
  res.json({ ok: true, role: existingIdx !== -1 ? pushSubscriptions[existingIdx].role : role });
});

app.post('/api/push/unsubscribe', (req: Request, res: Response) => {
  const endpoint = req.body?.endpoint;
  if (!isAllowedPushEndpoint(endpoint)) {
    res.status(400).json({ error: 'رابط الاشتراك غير صالح.' });
    return;
  }
  const before = pushSubscriptions.length;
  pushSubscriptions = pushSubscriptions.filter((s) => s.endpoint !== endpoint);
  if (pushSubscriptions.length !== before) {
    savePushSubscriptions(pushSubscriptions);
  }
  res.json({ ok: true });
});

app.post('/api/push/broadcast-product', async (req: Request, res: Response) => {
  const bearer = extractBearerToken(req);
  if (!bearer) {
    res.status(401).json({ error: 'يلزم تسجيل الدخول بحساب الإدارة.' });
    return;
  }
  let verified: VerifiedFirebaseToken | null = null;
  try {
    verified = await verifyFirebaseIdToken(bearer);
  } catch {
    res.status(401).json({ error: 'تعذر التحقق من جلسة الإدارة.' });
    return;
  }
  if (!verified || !verified.emailVerified || verified.email.toLowerCase() !== FIREBASE_ADMIN_EMAIL) {
    res.status(403).json({ error: 'غير مصرح لك بإرسال إشعارات المنتجات.' });
    return;
  }

  if (!checkPushRateLimit(`bcast:${verified.uid}`, 20, 60_000)) {
    res.status(429).json({ error: 'يرجى الانتظار قليلاً قبل إرسال إشعار آخر.' });
    return;
  }

  const rawId = String(req.body?.id || '').trim();
  const rawName = String(req.body?.name || '').trim().slice(0, 120);
  const price = Number(req.body?.price);

  if (!/^[a-zA-Z0-9_\-]{1,128}$/.test(rawId) || !rawName || !Number.isFinite(price) || price <= 0 || price > 1_000_000) {
    res.status(400).json({ error: 'بيانات المنتج غير مكتملة.' });
    return;
  }

  const formattedPrice = Math.round(price).toLocaleString('en-US');
  const outcome = await dispatchWebPush(pushSubscriptions, {
    title: 'منتج جديد في AY SE Crochet',
    body: `${rawName} · ${formattedPrice} ج.م`,
    tag: `prod-${rawId}`,
    url: `/?product=${encodeURIComponent(rawId)}`,
  });
  res.json({ ok: true, ...outcome });
});

app.post('/api/push/notify-admin', async (req: Request, res: Response) => {
  const bearer = extractBearerToken(req);
  if (!bearer) {
    res.status(401).json({ error: 'يلزم تسجيل الدخول أولاً.' });
    return;
  }
  let verified: VerifiedFirebaseToken | null = null;
  try {
    verified = await verifyFirebaseIdToken(bearer);
  } catch {
    res.status(401).json({ error: 'تعذر التحقق من الجلسة.' });
    return;
  }
  if (!verified || !verified.emailVerified) {
    res.status(403).json({ error: 'يلزم تأكيد البريد الإلكتروني أولاً.' });
    return;
  }

  if (!checkPushRateLimit(`adminpush:${verified.uid}`, 15, 60_000)) {
    res.status(429).json({ error: 'تم إرسال عدد كبير من الإشعارات، حاول بعد دقيقة.' });
    return;
  }

  const kind = req.body?.kind === 'craft_request' ? 'craft_request' : req.body?.kind === 'order' ? 'order' : '';
  const rawId = String(req.body?.id || '').trim();
  const title = String(req.body?.title || '').trim().slice(0, 120);
  const body = String(req.body?.body || '').trim().slice(0, 240);

  if (!kind || !/^[a-zA-Z0-9_\-]{1,128}$/.test(rawId) || !title || !body) {
    res.status(400).json({ error: 'بيانات الإشعار غير صالحة.' });
    return;
  }

  const adminSubs = pushSubscriptions.filter((s) => s.role === 'admin');
  const outcome = await dispatchWebPush(adminSubs, {
    title,
    body,
    tag: kind === 'order' ? `ord-${rawId}` : `craft-${rawId}`,
    url: '/?view=admin',
  });
  res.json({ ok: true, ...outcome });
});

app.post('/api/push/test-self', async (req: Request, res: Response) => {
  const endpoint = req.body?.endpoint;
  if (!isAllowedPushEndpoint(endpoint)) {
    res.status(400).json({ error: 'رابط الاشتراك غير صالح.' });
    return;
  }
  if (!checkPushRateLimit(`test:${endpoint}`, 3, 60_000)) {
    res.status(429).json({ error: 'تم إرسال اختبارات متعددة، انتظر دقيقة.' });
    return;
  }
  const sub = pushSubscriptions.find((s) => s.endpoint === endpoint);
  if (!sub) {
    res.status(404).json({ error: 'هذا الجهاز غير مشترك في إشعارات الخلفية بعد.' });
    return;
  }
  const outcome = await dispatchWebPush([sub], {
    title: 'AY SE Crochet',
    body: 'إشعارات الخلفية شغّالة بنجاح — هتوصلك حتى لو المتجر مقفول.',
    tag: 'ayse-push-test',
    url: '/',
  });
  res.json({ ok: outcome.sent > 0, ...outcome });
});

function getSafeBaseUrl(req: Request): string {
  const envUrl = (process.env.APP_URL || '').trim();
  if (envUrl) {
    try {
      const parsed = new URL(envUrl);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      // fall back to request host
    }
  }
  const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim();
  const safeHost = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost) ? rawHost : `localhost:${PORT}`;
  const proto = isHttpsRequest(req) ? 'https' : 'http';
  return `${proto}://${safeHost}`;
}

const CANONICAL_SITE_URL = (process.env.SITE_URL || 'https://ay-se-crochet.ai.studio').replace(/\/+$/, '');

app.get('/robots.txt', (_req: Request, res: Response) => {
  res.type('text/plain; charset=utf-8');
  res.send(
    [
      'User-agent: *',
      'Allow: /',
      'Allow: /uploads/',
      'Disallow: /api/',
      '',
      `Sitemap: ${CANONICAL_SITE_URL}/sitemap.xml`,
      '',
    ].join('\n')
  );
});

app.get('/sitemap.xml', (_req: Request, res: Response) => {
  const lastmod = new Date().toISOString().slice(0, 10);
  const safeUrl = escapeXml(`${CANONICAL_SITE_URL}/`);
  res.type('application/xml; charset=utf-8');
  res.send(
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      '  <url>',
      `    <loc>${safeUrl}</loc>`,
      `    <lastmod>${lastmod}</lastmod>`,
      '    <changefreq>daily</changefreq>',
      '    <priority>1.0</priority>',
      '  </url>',
      '</urlset>',
      '',
    ].join('\n')
  );
});

app.get('/version.json', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  const versionPath = path.join(ROOT_DIR, 'dist', 'version.json');
  if (process.env.NODE_ENV === 'production' && fs.existsSync(versionPath)) {
    res.sendFile(versionPath);
    return;
  }
  res.json({ buildId: 'dev', builtAt: new Date().toISOString() });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(ROOT_DIR, 'dist');
    app.use(express.static(distDir, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.html') || filePath.endsWith('version.json')) {
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        }
      },
    }));
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AY SE Crochet server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
