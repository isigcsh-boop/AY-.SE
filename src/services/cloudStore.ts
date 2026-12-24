import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import { signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../firebase.ts';
import { normalizeSocialUrl, sanitizeCustomerLocation } from '../utils/geolocation.ts';
import { broadcastNewProductWebPush, notifyAdminWebPush } from '../utils/notifications.ts';
import {
  DEFAULT_WHATSAPP_CHANNEL_URL,
  formatEGP,
  getPaymentMethodLabel,
  type AdminUserSummary,
  type AuthorizedAdminDeviceSummary,
  type CraftRequest,
  type CraftStatus,
  type CustomerLocation,
  type Order,
  type OrderStatus,
  type PaymentMethod,
  type Product,
  type StoreSettings,
  type UploadedMedia,
  type UserProfile,
} from '../types.ts';

export const ADMIN_EMAIL = 'samehsaf2@gmail.com';
export const MAX_ADMIN_DEVICES = 2;
const DEVICE_ID_STORAGE_KEY = 'ayse_admin_device_id_v1';
const SESSION_STARTED_KEY = 'ayse_session_started_ms_v1';

const MEDIA_PREFIX = 'firestore-media://';
const CUST_MEDIA_PREFIX = 'firestore-cust-media://';
const MAX_MEDIA_DATA_URL_CHARS = 650_000;
const ALLOWED_MEDIA_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

const mediaDataUrlCache = new Map<string, string>();
const mediaInFlight = new Map<string, Promise<string | null>>();

const IDB_NAME = 'ayse_media_cache_v1';
const IDB_STORE = 'public_images';
let idbPromise: Promise<IDBDatabase | null> | null = null;

function openMediaIdb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (idbPromise) return idbPromise;
  idbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const database = req.result;
        if (!database.objectStoreNames.contains(IDB_STORE)) {
          database.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return idbPromise;
}

async function readMediaFromIdb(key: string): Promise<string | null> {
  const database = await openMediaIdb();
  if (!database) return null;
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => {
        const val = req.result;
        resolve(typeof val === 'string' && val.startsWith('data:image/') ? val : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeMediaToIdb(key: string, dataUrl: string): Promise<void> {
  const database = await openMediaIdb();
  if (!database) return;
  try {
    const tx = database.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(dataUrl, key);
  } catch {
    // ignore storage quota errors
  }
}

async function deleteMediaFromIdb(key: string): Promise<void> {
  const database = await openMediaIdb();
  if (!database) return;
  try {
    const tx = database.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).delete(key);
  } catch {
    // ignore errors
  }
}

async function clearMediaIdb(): Promise<void> {
  const database = await openMediaIdb();
  if (!database) return;
  try {
    const tx = database.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).clear();
  } catch {
    // ignore errors
  }
}

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  whatsappNumber: '',
  whatsappChannelUrl: DEFAULT_WHATSAPP_CHANNEL_URL,
  vodafoneCashNumber: '',
  etisalatCashNumber: '',
  facebookUrl: '',
  instagramUrl: '',
  youtubeUrl: '',
  shippingFee: 55,
  freeShippingThreshold: 1200,
};

function createValidId(prefix: string): string {
  const raw =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/[^a-zA-Z0-9_-]/g, '')
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${raw}`.slice(0, 120);
}

export function tsToIso(value: unknown): string {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && value !== null && 'toDate' in value) {
    const dt = (value as Timestamp).toDate();
    return Number.isNaN(dt.getTime()) ? '' : dt.toISOString();
  }
  if (typeof value === 'number') {
    const dt = new Date(value);
    return Number.isNaN(dt.getTime()) ? '' : dt.toISOString();
  }
  return '';
}

export function getLocalAdminDeviceId(): string {
  try {
    let existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY) || '';
    if (!/^[a-zA-Z0-9_-]{8,100}$/.test(existing)) {
      existing = createValidId('dev');
      localStorage.setItem(DEVICE_ID_STORAGE_KEY, existing);
    }
    return existing;
  } catch {
    return createValidId('dev');
  }
}

export function getSessionStartedMs(): number {
  try {
    const raw = Number(localStorage.getItem(SESSION_STARTED_KEY) || 0);
    return Number.isFinite(raw) && raw > 0 ? raw : 0;
  } catch {
    return 0;
  }
}

function setSessionStartedMs(ms: number): void {
  try {
    if (ms > 0) {
      localStorage.setItem(SESSION_STARTED_KEY, String(ms));
    } else {
      localStorage.removeItem(SESSION_STARTED_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function detectDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'جهاز إدارة';
  const ua = navigator.userAgent || '';
  if (/iPhone/i.test(ua)) return 'آيفون';
  if (/iPad/i.test(ua)) return 'آيباد';
  if (/Android/i.test(ua)) return 'موبايل أندرويد';
  if (/Windows/i.test(ua)) return 'كمبيوتر ويندوز';
  if (/Macintosh|Mac OS/i.test(ua)) return 'جهاز ماك';
  return 'جهاز إدارة';
}

function clampString(val: unknown, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  return Math.max(1, Math.round((base64.length * 3) / 4));
}

function detectMimeFromDataUrl(dataUrl: string): string {
  const match = dataUrl.match(/^data:([^;]+);base64,/i);
  const mime = (match?.[1] || 'image/jpeg').toLowerCase();
  return ALLOWED_MEDIA_MIME.has(mime) ? mime : 'image/jpeg';
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('تعذر قراءة ملف الصورة.'));
      }
    };
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة من المعرض.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('صيغة الصورة غير مدعومة أو الملف تالف.'));
    img.src = src;
  });
}

async function compressFileForFirestore(
  file: File
): Promise<{ dataUrl: string; mimeType: string; sizeBytes: number; label: string }> {
  if (!file.type.startsWith('image/')) {
    throw new Error('يرجى اختيار ملف صورة صالح (JPG, PNG, WEBP, GIF).');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('حجم الصورة كبير جداً. الحد الأقصى 15 ميجابايت قبل الضغط.');
  }

  const label = clampString(file.name.replace(/\.[^/.]+$/, '') || 'صورة من المعرض', 60);
  const rawDataUrl = await readFileAsDataUrl(file);

  if (file.type === 'image/gif' && rawDataUrl.length <= MAX_MEDIA_DATA_URL_CHARS) {
    return {
      dataUrl: rawDataUrl,
      mimeType: 'image/gif',
      sizeBytes: estimateDataUrlBytes(rawDataUrl),
      label,
    };
  }

  const img = await loadImage(rawDataUrl);
  const dimensionSteps = [960, 820, 680, 560, 440];
  const qualitySteps = [0.8, 0.72, 0.62, 0.52, 0.42];
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('متصفحك لا يدعم ضغط الصور.');
  }

  for (const maxDim of dimensionSteps) {
    let { width, height } = img;
    if (width > maxDim || height > maxDim) {
      const ratio = Math.min(maxDim / width, maxDim / height);
      width = Math.max(1, Math.round(width * ratio));
      height = Math.max(1, Math.round(height * ratio));
    }
    canvas.width = width;
    canvas.height = height;
    ctx.fillStyle = '#FAF8F5';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    for (const mime of ['image/webp', 'image/jpeg']) {
      for (const quality of qualitySteps) {
        const candidate = canvas.toDataURL(mime, quality);
        const actualMime = detectMimeFromDataUrl(candidate);
        const bytes = estimateDataUrlBytes(candidate);
        if (candidate.length <= MAX_MEDIA_DATA_URL_CHARS && bytes <= 680_000) {
          return {
            dataUrl: candidate,
            mimeType: actualMime,
            sizeBytes: bytes,
            label,
          };
        }
      }
    }
  }

  throw new Error('تعذر ضغط الصورة بما يكفي للحفظ السحابي. يرجى اختيار صورة أصغر.');
}

export function isCloudMediaUrl(url?: string): boolean {
  return Boolean(url && (url.startsWith(MEDIA_PREFIX) || url.startsWith(CUST_MEDIA_PREFIX)));
}

export function getCachedMediaUrl(url?: string): string | null {
  if (!url) return null;
  if (!isCloudMediaUrl(url)) return url;
  return mediaDataUrlCache.get(url) || null;
}

export async function resolveMediaUrl(url?: string): Promise<string | null> {
  if (!url) return null;
  if (!isCloudMediaUrl(url)) return url;

  const cached = mediaDataUrlCache.get(url);
  if (cached) return cached;

  const pending = mediaInFlight.get(url);
  if (pending) return pending;

  const isCustomer = url.startsWith(CUST_MEDIA_PREFIX);
  const collectionName = isCustomer ? 'customer_media' : 'media';
  const id = url.slice(isCustomer ? CUST_MEDIA_PREFIX.length : MEDIA_PREFIX.length);
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return null;

  const task = (async () => {
    const path = `${collectionName}/${id}`;
    try {
      // Check persistent IndexedDB cache first for public product images
      if (!isCustomer) {
        const persisted = await readMediaFromIdb(url);
        if (persisted) {
          mediaDataUrlCache.set(url, persisted);
          return persisted;
        }
      }
      const snap = await getDoc(doc(db, collectionName, id));
      if (!snap.exists()) return null;
      const dataUrl = String(snap.data()?.dataUrl || '');
      if (dataUrl.startsWith('data:image/')) {
        mediaDataUrlCache.set(url, dataUrl);
        if (!isCustomer) {
          void writeMediaToIdb(url, dataUrl);
        }
        return dataUrl;
      }
      return null;
    } catch {
      return null;
    } finally {
      mediaInFlight.delete(url);
    }
  })();

  mediaInFlight.set(url, task);
  return task;
}

export async function uploadMediaToCloud(
  file: File,
  ownerUid: string,
  isCustomerRef = false
): Promise<UploadedMedia> {
  const compressed = await compressFileForFirestore(file);
  const id = createValidId(isCustomerRef ? 'cimg' : 'img');
  const collectionName = isCustomerRef ? 'customer_media' : 'media';
  const url = `${isCustomerRef ? CUST_MEDIA_PREFIX : MEDIA_PREFIX}${id}`;
  const path = `${collectionName}/${id}`;

  try {
    await setDoc(doc(db, collectionName, id), {
      id,
      ownerUid,
      label: compressed.label,
      mimeType: compressed.mimeType,
      sizeBytes: compressed.sizeBytes,
      dataUrl: compressed.dataUrl,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }

  mediaDataUrlCache.set(url, compressed.dataUrl);
  if (!isCustomerRef) {
    void writeMediaToIdb(url, compressed.dataUrl);
  }
  return {
    id,
    filename: compressed.label,
    url,
    label: compressed.label,
    sizeBytes: compressed.sizeBytes,
    mimeType: compressed.mimeType,
    createdAt: new Date().toISOString(),
  };
}

export async function uploadRawDataUrlToCloud(
  dataUrl: string,
  label: string,
  ownerUid: string
): Promise<UploadedMedia> {
  const cleanLabel = clampString(label || 'صورة مستعادة', 60);
  if (!dataUrl.startsWith('data:image/') || dataUrl.length > 740_000) {
    throw new Error('صورة النسخة الاحتياطية غير صالحة أو حجمها أكبر من الحد المسموح.');
  }
  const mimeType = detectMimeFromDataUrl(dataUrl);
  const sizeBytes = estimateDataUrlBytes(dataUrl);
  if (sizeBytes > 690_000) {
    throw new Error('حجم الصورة يتجاوز الحد المسموح.');
  }
  const id = createValidId('img');
  const url = `${MEDIA_PREFIX}${id}`;
  const path = `media/${id}`;
  try {
    await setDoc(doc(db, 'media', id), {
      id,
      ownerUid,
      label: cleanLabel,
      mimeType,
      sizeBytes,
      dataUrl,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
  mediaDataUrlCache.set(url, dataUrl);
  return {
    id,
    filename: cleanLabel,
    url,
    label: cleanLabel,
    sizeBytes,
    mimeType,
    createdAt: new Date().toISOString(),
  };
}

function mapUserDoc(id: string, data: Record<string, unknown>): UserProfile {
  return {
    id,
    name: String(data.name || 'مستخدم'),
    email: String(data.email || ''),
    phone: String(data.phone || ''),
    city: String(data.city || 'القاهرة'),
    address: String(data.address || ''),
    avatarUrl: data.avatarUrl ? String(data.avatarUrl) : undefined,
    role: data.role === 'admin' ? 'admin' : 'customer',
    createdAt: tsToIso(data.createdAt),
  };
}

function mapProductDoc(id: string, data: Record<string, unknown>): Product {
  const gallery = Array.isArray(data.galleryImages)
    ? data.galleryImages.map((u) => String(u)).filter(Boolean)
    : [];
  const orig = typeof data.originalPrice === 'number' && data.originalPrice > 0 ? data.originalPrice : undefined;
  return {
    id,
    name: String(data.name || ''),
    category: (data.category as Product['category']) || 'bags',
    availability: data.availability === 'made_to_order' ? 'made_to_order' : 'ready',
    price: Number(data.price || 0),
    originalPrice: orig,
    stock: Number(data.stock || 0),
    material: String(data.material || ''),
    size: String(data.size || ''),
    color: String(data.color || ''),
    prepTime: String(data.prepTime || ''),
    careInstructions: String(data.careInstructions || ''),
    description: String(data.description || ''),
    imageUrl: String(data.imageUrl || ''),
    galleryImages: gallery,
    featured: Boolean(data.featured),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

function mapOrderDoc(id: string, data: Record<string, unknown>): Order {
  const items = Array.isArray(data.items)
    ? data.items.map((item) => {
        const obj = (item || {}) as Record<string, unknown>;
        return {
          productId: String(obj.productId || ''),
          name: String(obj.name || ''),
          price: Number(obj.price || 0),
          quantity: Number(obj.quantity || 1),
          imageUrl: String(obj.imageUrl || ''),
        };
      })
    : [];
  return {
    id,
    orderNumber: String(data.orderNumber || id),
    userId: data.userId ? String(data.userId) : undefined,
    customerName: String(data.customerName || ''),
    customerPhone: String(data.customerPhone || ''),
    city: String(data.city || ''),
    address: String(data.address || ''),
    notes: String(data.notes || ''),
    items,
    subtotal: Number(data.subtotal || 0),
    shippingFee: Number(data.shippingFee || 0),
    total: Number(data.total || 0),
    paymentMethod: (data.paymentMethod as PaymentMethod) || 'cod',
    transferReference: data.transferReference ? String(data.transferReference) : undefined,
    customerLocation: sanitizeCustomerLocation(data.customerLocation as CustomerLocation | undefined),
    status: (data.status as OrderStatus) || 'pending',
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

function mapCraftRequestDoc(id: string, data: Record<string, unknown>): CraftRequest {
  return {
    id,
    requestNumber: String(data.requestNumber || id),
    userId: data.userId ? String(data.userId) : undefined,
    kind: data.kind === 'sell_piece' ? 'sell_piece' : 'custom_order',
    customerName: String(data.customerName || ''),
    customerPhone: String(data.customerPhone || ''),
    city: String(data.city || ''),
    itemType: String(data.itemType || ''),
    category: (data.category as CraftRequest['category']) || 'bags',
    yarnType: String(data.yarnType || ''),
    color: String(data.color || ''),
    size: String(data.size || ''),
    budgetPrice: Number(data.budgetPrice || 0),
    notes: String(data.notes || ''),
    referenceImageUrl: data.referenceImageUrl ? String(data.referenceImageUrl) : undefined,
    customerLocation: sanitizeCustomerLocation(data.customerLocation as CustomerLocation | undefined),
    status: (data.status as CraftStatus) || 'pending',
    quotePrice: typeof data.quotePrice === 'number' ? data.quotePrice : null,
    adminReply: String(data.adminReply || ''),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export interface SyncedAuthResult {
  user: UserProfile;
  isAuthorizedAdminDevice: boolean;
  adminDeviceLabel: string;
  forceLogoutMs: number;
}

const inFlightUserSync = new Map<string, Promise<SyncedAuthResult>>();
const recentUserSync = new Map<string, { at: number; result: SyncedAuthResult }>();
const RECENT_SYNC_TTL_MS = 4000;

async function performUserSync(
  firebaseUser: User,
  isInteractiveLogin: boolean
): Promise<SyncedAuthResult> {
  const uid = firebaseUser.uid;
  const email = String(firebaseUser.email || '').toLowerCase();
  const isAdminEmail = Boolean(firebaseUser.emailVerified && email === ADMIN_EMAIL);
  const userPath = `users/${uid}`;
  const userRef = doc(db, 'users', uid);

  // Ensure a fresh auth token is attached before rules evaluate request.auth.token
  try {
    await firebaseUser.getIdToken(false);
  } catch {
    // Proceed with current token state if refresh is offline
  }

  let profile: UserProfile | null = null;
  let forceLogoutMs = 0;
  let shouldForceLogout = false;

  try {
    const txResult = await runTransaction(db, async (tx) => {
      const snap = await tx.get(userRef);
      if (!snap.exists()) {
        const initialName =
          clampString(firebaseUser.displayName || email.split('@')[0] || 'مستخدم', 80) ||
          'مستخدم';
        const role: 'admin' | 'customer' = isAdminEmail ? 'admin' : 'customer';
        tx.set(userRef, {
          uid,
          name: initialName,
          email: firebaseUser.email || '',
          phone: '',
          city: 'القاهرة',
          address: '',
          role,
          loginCount: 1,
          isOnline: true,
          forceLogoutMs: 0,
          createdAt: serverTimestamp(),
          lastLoginAt: serverTimestamp(),
          lastActiveAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return {
          kicked: false,
          forceLogoutMs: 0,
          profile: {
            id: uid,
            name: initialName,
            email: firebaseUser.email || '',
            phone: '',
            city: 'القاهرة',
            address: '',
            role,
            createdAt: new Date().toISOString(),
          } as UserProfile,
        };
      }

      const existingData = snap.data() as Record<string, unknown>;
      const existingForceLogoutMs = Number(existingData.forceLogoutMs || 0);
      const mapped = mapUserDoc(uid, existingData);

      if (!isInteractiveLogin) {
        const started = getSessionStartedMs();
        if (started > 0 && existingForceLogoutMs > started) {
          return { kicked: true, forceLogoutMs: existingForceLogoutMs, profile: mapped };
        }
      }

      const patch: Record<string, unknown> = {
        isOnline: true,
        lastActiveAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (isInteractiveLogin) {
        patch.lastLoginAt = serverTimestamp();
        patch.loginCount = increment(1);
      }
      tx.update(userRef, patch);
      return { kicked: false, forceLogoutMs: existingForceLogoutMs, profile: mapped };
    });

    shouldForceLogout = txResult.kicked;
    forceLogoutMs = txResult.forceLogoutMs;
    profile = txResult.profile;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, userPath);
  }

  if (shouldForceLogout) {
    await signOut(auth);
    setSessionStartedMs(0);
    throw new Error('تم تسجيل خروجك بواسطة إدارة المتجر');
  }

  if (isInteractiveLogin || getSessionStartedMs() === 0) {
    setSessionStartedMs(Date.now());
  }

  if (!profile) {
    throw new Error('تعذر مزامنة بيانات الحساب.');
  }

  let isAuthorizedAdminDevice = false;
  let adminDeviceLabel = '';

  if (profile.role === 'admin' && isAdminEmail) {
    const adminMarkerRef = doc(db, 'admins', uid);
    try {
      const markerSnap = await getDoc(adminMarkerRef);
      if (!markerSnap.exists()) {
        await setDoc(adminMarkerRef, {
          uid,
          email: firebaseUser.email || ADMIN_EMAIL,
          createdAt: serverTimestamp(),
        });
      }
    } catch {
      // Non-fatal; rules also bootstrap via verified admin email
    }

    const deviceId = getLocalAdminDeviceId();
    const devicesPath = 'admin_devices';
    try {
      const allDevicesSnap = await getDocs(query(collection(db, devicesPath), limit(10)));
      const existingDevice = allDevicesSnap.docs.find((d) => d.id === deviceId);
      if (existingDevice) {
        const data = existingDevice.data() as Record<string, unknown>;
        adminDeviceLabel = String(data.label || detectDeviceLabel());
        await updateDoc(doc(db, devicesPath, deviceId), {
          isOnline: true,
          lastSeenAt: serverTimestamp(),
        });
        isAuthorizedAdminDevice = true;
        await syncAdminDevicesFullFlag(allDevicesSnap.size >= MAX_ADMIN_DEVICES);
      } else if (allDevicesSnap.size < MAX_ADMIN_DEVICES) {
        adminDeviceLabel = `${detectDeviceLabel()} (${allDevicesSnap.size + 1})`;
        await setDoc(doc(db, devicesPath, deviceId), {
          id: deviceId,
          label: clampString(adminDeviceLabel, 60),
          ownerUid: uid,
          isOnline: true,
          addedAt: serverTimestamp(),
          lastSeenAt: serverTimestamp(),
        });
        isAuthorizedAdminDevice = true;
        await syncAdminDevicesFullFlag(allDevicesSnap.size + 1 >= MAX_ADMIN_DEVICES);
      } else {
        await syncAdminDevicesFullFlag(true);
        await updateDoc(userRef, {
          isOnline: false,
          updatedAt: serverTimestamp(),
        }).catch(() => undefined);
        await signOut(auth);
        setSessionStartedMs(0);
        throw new Error(
          'تم الوصول للحد الأقصى لأجهزة الإدارة (جهازين فقط). يرجى إزالة أحد الأجهزة من لوحة الإدارة على جهاز مصرح به أولاً.'
        );
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('الحد الأقصى لأجهزة الإدارة')) {
        throw err;
      }
      handleFirestoreError(err, OperationType.LIST, devicesPath);
    }
  }

  return {
    user: profile,
    isAuthorizedAdminDevice,
    adminDeviceLabel,
    forceLogoutMs,
  };
}

export async function syncUserOnSignIn(
  firebaseUser: User,
  isInteractiveLogin = false
): Promise<SyncedAuthResult> {
  const uid = firebaseUser.uid;
  const cached = recentUserSync.get(uid);
  if (!isInteractiveLogin && cached && Date.now() - cached.at < RECENT_SYNC_TTL_MS) {
    return cached.result;
  }

  const existing = inFlightUserSync.get(uid);
  if (existing) {
    return existing;
  }

  const task = performUserSync(firebaseUser, isInteractiveLogin)
    .then((result) => {
      recentUserSync.set(uid, { at: Date.now(), result });
      return result;
    })
    .finally(() => {
      inFlightUserSync.delete(uid);
    });

  inFlightUserSync.set(uid, task);
  return task;
}

export async function signInWithGoogleAccount(): Promise<SyncedAuthResult> {
  const credential = await signInWithPopup(auth, googleProvider);
  return syncUserOnSignIn(credential.user, true);
}

export async function signOutCurrentUser(currentUser: UserProfile | null): Promise<void> {
  if (currentUser) {
    recentUserSync.delete(currentUser.id);
    try {
      await updateDoc(doc(db, 'users', currentUser.id), {
        isOnline: false,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Ignore if offline or already revoked
    }
    if (currentUser.role === 'admin') {
      const deviceId = getLocalAdminDeviceId();
      try {
        await updateDoc(doc(db, 'admin_devices', deviceId), {
          isOnline: false,
          lastSeenAt: serverTimestamp(),
        });
      } catch {
        // Ignore if device was removed
      }
    }
  }
  setSessionStartedMs(0);
  await signOut(auth);
}

export async function updateUserProfileInCloud(
  uid: string,
  payload: { name: string; phone: string; city: string; address: string; avatarUrl?: string }
): Promise<UserProfile> {
  const path = `users/${uid}`;
  try {
    const updatePayload: Record<string, unknown> = {
      name: clampString(payload.name, 80) || 'مستخدم',
      phone: clampString(payload.phone, 30),
      city: clampString(payload.city, 40) || 'القاهرة',
      address: clampString(payload.address, 240),
      lastActiveAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (payload.avatarUrl !== undefined) {
      updatePayload.avatarUrl = clampString(payload.avatarUrl, 500);
    }
    await updateDoc(doc(db, 'users', uid), updatePayload);
    const snap = await getDoc(doc(db, 'users', uid));
    return mapUserDoc(uid, (snap.data() || {}) as Record<string, unknown>);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function listProducts(): Promise<Product[]> {
  try {
    const snap = await getDocs(query(collection(db, 'products'), limit(200)));
    return snap.docs
      .map((d) => mapProductDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'products');
  }
}

export async function saveProductInCloud(
  productId: string | null,
  payload: {
    name: string;
    category: Product['category'];
    availability: Product['availability'];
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
  }
): Promise<string> {
  const id = productId && /^[a-zA-Z0-9_-]{1,128}$/.test(productId) ? productId : createValidId('prod');
  const path = `products/${id}`;
  const cleanGallery = Array.from(
    new Set([payload.imageUrl, ...(payload.galleryImages || [])].map((u) => u.trim()).filter(Boolean))
  ).slice(0, 8);
  const primaryImage = payload.imageUrl.trim() || cleanGallery[0] || '';

  const baseData: Record<string, unknown> = {
    name: clampString(payload.name, 120),
    category: payload.category,
    availability: payload.availability,
    price: Math.max(1, Math.min(1_000_000, Number(payload.price) || 1)),
    stock: Math.max(0, Math.min(100_000, Math.round(Number(payload.stock) || 0))),
    material: clampString(payload.material, 100),
    size: clampString(payload.size, 80),
    color: clampString(payload.color, 80),
    prepTime: clampString(payload.prepTime, 100),
    careInstructions: clampString(payload.careInstructions, 240),
    description: clampString(payload.description, 1000),
    imageUrl: primaryImage.slice(0, 500),
    galleryImages: cleanGallery.map((u) => u.slice(0, 500)),
    featured: Boolean(payload.featured),
    updatedAt: serverTimestamp(),
  };

  try {
    if (productId) {
      if (payload.originalPrice && payload.originalPrice > 0) {
        baseData.originalPrice = Math.min(1_000_000, Number(payload.originalPrice));
      } else {
        baseData.originalPrice = deleteField();
      }
      await updateDoc(doc(db, 'products', id), baseData);
    } else {
      if (payload.originalPrice && payload.originalPrice > 0) {
        baseData.originalPrice = Math.min(1_000_000, Number(payload.originalPrice));
      }
      await setDoc(doc(db, 'products', id), {
        id,
        ...baseData,
        createdAt: serverTimestamp(),
      });
      void auth.currentUser
        ?.getIdToken()
        .then((token) =>
          broadcastNewProductWebPush(token, {
            id,
            name: String(baseData.name),
            price: Number(baseData.price),
          })
        )
        .catch(() => undefined);
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, productId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteProductInCloud(productId: string): Promise<void> {
  const path = `products/${productId}`;
  try {
    await deleteDoc(doc(db, 'products', productId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function listAdminMedia(): Promise<UploadedMedia[]> {
  try {
    const snap = await getDocs(query(collection(db, 'media'), limit(150)));
    return snap.docs
      .map((d) => {
        const data = d.data() as Record<string, unknown>;
        const url = `${MEDIA_PREFIX}${d.id}`;
        if (typeof data.dataUrl === 'string' && data.dataUrl.startsWith('data:image/')) {
          mediaDataUrlCache.set(url, data.dataUrl);
        }
        return {
          id: d.id,
          filename: String(data.label || d.id),
          url,
          label: String(data.label || 'صورة من المعرض'),
          sizeBytes: Number(data.sizeBytes || 0),
          mimeType: String(data.mimeType || 'image/jpeg'),
          createdAt: tsToIso(data.createdAt),
        };
      })
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'media');
  }
}

export async function deleteAdminMediaInCloud(mediaId: string): Promise<void> {
  const path = `media/${mediaId}`;
  try {
    await deleteDoc(doc(db, 'media', mediaId));
    mediaDataUrlCache.delete(`${MEDIA_PREFIX}${mediaId}`);
    void deleteMediaFromIdb(`${MEDIA_PREFIX}${mediaId}`);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function getStoreSettings(): Promise<StoreSettings> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'store'));
    if (!snap.exists()) return DEFAULT_STORE_SETTINGS;
    const data = snap.data() as Record<string, unknown>;
    return {
      whatsappNumber: String(data.whatsappNumber || ''),
      whatsappChannelUrl:
        data.whatsappChannelUrl !== undefined
          ? String(data.whatsappChannelUrl || '')
          : DEFAULT_WHATSAPP_CHANNEL_URL,
      vodafoneCashNumber: String(data.vodafoneCashNumber || ''),
      etisalatCashNumber: String(data.etisalatCashNumber || ''),
      facebookUrl: String(data.facebookUrl || ''),
      instagramUrl: String(data.instagramUrl || ''),
      youtubeUrl: String(data.youtubeUrl || ''),
      shippingFee: Number(data.shippingFee ?? 55),
      freeShippingThreshold: Number(data.freeShippingThreshold ?? 1200),
      adminDevicesFull: Boolean(data.adminDevicesFull),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'settings/store');
  }
}

async function syncAdminDevicesFullFlag(isFull: boolean): Promise<void> {
  try {
    const ref = doc(db, 'settings', 'store');
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        whatsappNumber: '',
        whatsappChannelUrl: DEFAULT_WHATSAPP_CHANNEL_URL,
        vodafoneCashNumber: '',
        etisalatCashNumber: '',
        facebookUrl: '',
        instagramUrl: '',
        youtubeUrl: '',
        shippingFee: DEFAULT_STORE_SETTINGS.shippingFee,
        freeShippingThreshold: DEFAULT_STORE_SETTINGS.freeShippingThreshold,
        adminDevicesFull: isFull,
        updatedAt: serverTimestamp(),
      });
      return;
    }
    const current = snap.data() as Record<string, unknown>;
    if (Boolean(current.adminDevicesFull) === isFull) return;
    await setDoc(
      ref,
      {
        adminDevicesFull: isFull,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch {
    // Non-fatal: keep sign-in / revoke flow responsive
  }
}

export async function saveStoreSettingsInCloud(settings: StoreSettings): Promise<void> {
  try {
    const ref = doc(db, 'settings', 'store');
    let adminDevicesFull = Boolean(settings.adminDevicesFull);
    if (settings.adminDevicesFull === undefined) {
      const existing = await getDoc(ref);
      if (existing.exists()) {
        adminDevicesFull = Boolean((existing.data() as Record<string, unknown>).adminDevicesFull);
      }
    }
    await setDoc(ref, {
      whatsappNumber: clampString(settings.whatsappNumber, 20),
      whatsappChannelUrl: normalizeSocialUrl(settings.whatsappChannelUrl),
      vodafoneCashNumber: clampString(settings.vodafoneCashNumber, 20),
      etisalatCashNumber: clampString(settings.etisalatCashNumber, 20),
      facebookUrl: normalizeSocialUrl(settings.facebookUrl),
      instagramUrl: normalizeSocialUrl(settings.instagramUrl),
      youtubeUrl: normalizeSocialUrl(settings.youtubeUrl),
      shippingFee: Math.max(0, Math.min(10_000, Number(settings.shippingFee) || 0)),
      freeShippingThreshold: Math.max(
        0,
        Math.min(100_000, Number(settings.freeShippingThreshold) || 0)
      ),
      adminDevicesFull,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/store');
  }
}

export async function createOrderInCloud(input: {
  userId: string;
  customerName: string;
  customerPhone: string;
  city: string;
  address: string;
  notes: string;
  paymentMethod: PaymentMethod;
  transferReference?: string;
  customerLocation?: CustomerLocation | null;
  items: Array<{ productId: string; name: string; price: number; quantity: number; imageUrl: string }>;
  subtotal: number;
  shippingFee: number;
  total: number;
}): Promise<Order> {
  const id = createValidId('ord');
  const orderNumber = `AY-${String(Date.now()).slice(-6)}`;
  const path = `orders/${id}`;
  const cleanLocation = sanitizeCustomerLocation(input.customerLocation);
  const docData: Record<string, unknown> = {
    id,
    orderNumber,
    userId: input.userId,
    customerName: clampString(input.customerName, 80),
    customerPhone: clampString(input.customerPhone, 30),
    city: clampString(input.city, 40),
    address: clampString(input.address, 240),
    notes: clampString(input.notes, 400),
    items: input.items.slice(0, 30).map((item) => ({
      productId: clampString(item.productId, 128),
      name: clampString(item.name, 120),
      price: Math.max(0, Number(item.price) || 0),
      quantity: Math.max(1, Math.min(50, Math.round(Number(item.quantity) || 1))),
      imageUrl: clampString(item.imageUrl, 500),
    })),
    subtotal: Math.max(0, Number(input.subtotal) || 0),
    shippingFee: Math.max(0, Number(input.shippingFee) || 0),
    total: Math.max(0, Number(input.total) || 0),
    paymentMethod: input.paymentMethod,
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (input.transferReference && input.transferReference.trim()) {
    docData.transferReference = clampString(input.transferReference, 120);
  }
  if (cleanLocation) {
    docData.customerLocation = cleanLocation;
  }
  try {
    await setDoc(doc(db, 'orders', id), docData);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
  void auth.currentUser
    ?.getIdToken()
    .then((token) =>
      notifyAdminWebPush(token, {
        kind: 'order',
        id,
        title: `طلب شراء جديد · ${orderNumber}`,
        body: `${String(docData.customerName)} — ${formatEGP(Number(docData.total || 0))} (${getPaymentMethodLabel(input.paymentMethod)})`,
      })
    )
    .catch(() => undefined);
  const nowIso = new Date().toISOString();
  return {
    id,
    orderNumber,
    userId: input.userId,
    customerName: String(docData.customerName),
    customerPhone: String(docData.customerPhone),
    city: String(docData.city),
    address: String(docData.address),
    notes: String(docData.notes),
    items: input.items,
    subtotal: input.subtotal,
    shippingFee: input.shippingFee,
    total: input.total,
    paymentMethod: input.paymentMethod,
    transferReference: docData.transferReference ? String(docData.transferReference) : undefined,
    customerLocation: cleanLocation,
    status: 'pending',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function listMyOrders(userId: string): Promise<Order[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'orders'), where('userId', '==', userId), limit(100))
    );
    return snap.docs
      .map((d) => mapOrderDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'orders');
  }
}

export async function listAllOrders(): Promise<Order[]> {
  try {
    const snap = await getDocs(query(collection(db, 'orders'), limit(200)));
    return snap.docs
      .map((d) => mapOrderDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'orders');
  }
}

export async function updateOrderStatusInCloud(
  orderId: string,
  status: OrderStatus
): Promise<void> {
  const path = `orders/${orderId}`;
  try {
    await updateDoc(doc(db, 'orders', orderId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteOrderInCloud(orderId: string): Promise<void> {
  const path = `orders/${orderId}`;
  try {
    await deleteDoc(doc(db, 'orders', orderId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function createCraftRequestInCloud(input: {
  userId: string;
  kind: CraftRequest['kind'];
  customerName: string;
  customerPhone: string;
  city: string;
  itemType: string;
  category: CraftRequest['category'];
  yarnType: string;
  color: string;
  size: string;
  budgetPrice: number;
  notes: string;
  referenceImageUrl?: string;
  customerLocation?: CustomerLocation | null;
}): Promise<CraftRequest> {
  const id = createValidId('cr');
  const requestNumber = `CR-${String(Date.now()).slice(-6)}`;
  const path = `craft_requests/${id}`;
  const cleanLocation = sanitizeCustomerLocation(input.customerLocation);
  const docData: Record<string, unknown> = {
    id,
    requestNumber,
    userId: input.userId,
    kind: input.kind,
    customerName: clampString(input.customerName, 80),
    customerPhone: clampString(input.customerPhone, 30),
    city: clampString(input.city, 40),
    itemType: clampString(input.itemType, 120),
    category: input.category,
    yarnType: clampString(input.yarnType, 80),
    color: clampString(input.color, 60),
    size: clampString(input.size, 60),
    budgetPrice: Math.max(0, Math.min(1_000_000, Number(input.budgetPrice) || 0)),
    notes: clampString(input.notes, 500),
    status: 'pending',
    quotePrice: null,
    adminReply: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (input.referenceImageUrl && input.referenceImageUrl.trim()) {
    docData.referenceImageUrl = clampString(input.referenceImageUrl, 500);
  }
  if (cleanLocation) {
    docData.customerLocation = cleanLocation;
  }
  try {
    await setDoc(doc(db, 'craft_requests', id), docData);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
  const kindLabel = input.kind === 'sell_piece' ? 'عرض للبيع' : 'تفصيل خاص';
  void auth.currentUser
    ?.getIdToken()
    .then((token) =>
      notifyAdminWebPush(token, {
        kind: 'craft_request',
        id,
        title: `طلب ${kindLabel} جديد · ${requestNumber}`,
        body: `${String(docData.customerName)} — ${String(docData.itemType)}`,
      })
    )
    .catch(() => undefined);
  const nowIso = new Date().toISOString();
  return {
    id,
    requestNumber,
    userId: input.userId,
    kind: input.kind,
    customerName: String(docData.customerName),
    customerPhone: String(docData.customerPhone),
    city: String(docData.city),
    itemType: String(docData.itemType),
    category: input.category,
    yarnType: String(docData.yarnType),
    color: String(docData.color),
    size: String(docData.size),
    budgetPrice: Number(docData.budgetPrice),
    notes: String(docData.notes),
    referenceImageUrl: docData.referenceImageUrl ? String(docData.referenceImageUrl) : undefined,
    customerLocation: cleanLocation,
    status: 'pending',
    quotePrice: null,
    adminReply: '',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function listMyCraftRequests(userId: string): Promise<CraftRequest[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'craft_requests'), where('userId', '==', userId), limit(100))
    );
    return snap.docs
      .map((d) => mapCraftRequestDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'craft_requests');
  }
}

export async function listAllCraftRequests(): Promise<CraftRequest[]> {
  try {
    const snap = await getDocs(query(collection(db, 'craft_requests'), limit(200)));
    return snap.docs
      .map((d) => mapCraftRequestDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'craft_requests');
  }
}

export async function updateCraftRequestInCloud(
  requestId: string,
  payload: { status: CraftStatus; quotePrice?: number | null; adminReply: string }
): Promise<void> {
  const path = `craft_requests/${requestId}`;
  try {
    const normalizedQuote =
      payload.quotePrice === null ||
      payload.quotePrice === undefined ||
      Number.isNaN(Number(payload.quotePrice))
        ? null
        : Math.max(0, Math.min(1_000_000, Number(payload.quotePrice)));
    await updateDoc(doc(db, 'craft_requests', requestId), {
      status: payload.status,
      quotePrice: normalizedQuote,
      adminReply: clampString(payload.adminReply, 500),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteCraftRequestInCloud(requestId: string): Promise<void> {
  const path = `craft_requests/${requestId}`;
  try {
    await deleteDoc(doc(db, 'craft_requests', requestId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function listAllUsers(): Promise<AdminUserSummary[]> {
  try {
    const snap = await getDocs(query(collection(db, 'users'), limit(300)));
    return snap.docs
      .map((d) => {
        const data = d.data() as Record<string, unknown>;
        const isOnline = Boolean(data.isOnline);
        return {
          ...mapUserDoc(d.id, data),
          lastLoginAt: tsToIso(data.lastLoginAt),
          lastActiveAt: tsToIso(data.lastActiveAt),
          loginCount: Number(data.loginCount || 0),
          activeSessionsCount: isOnline ? 1 : 0,
          isOnline,
        };
      })
      .sort((a, b) => (b.lastActiveAt || '').localeCompare(a.lastActiveAt || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }
}

export async function forceLogoutUserInCloud(targetUid: string): Promise<void> {
  const path = `users/${targetUid}`;
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      forceLogoutMs: Date.now(),
      isOnline: false,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function forceLogoutAllCustomersInCloud(users: AdminUserSummary[]): Promise<number> {
  const targets = users.filter((u) => u.role !== 'admin' && u.isOnline);
  if (targets.length === 0) return 0;
  try {
    const now = Date.now();
    const batch = writeBatch(db);
    for (const u of targets) {
      batch.update(doc(db, 'users', u.id), {
        forceLogoutMs: now,
        isOnline: false,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return targets.length;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'users');
  }
}

export async function listAdminDevices(): Promise<AuthorizedAdminDeviceSummary[]> {
  const currentId = getLocalAdminDeviceId();
  try {
    const snap = await getDocs(query(collection(db, 'admin_devices'), limit(10)));
    return snap.docs
      .map((d) => {
        const data = d.data() as Record<string, unknown>;
        const isOnline = Boolean(data.isOnline);
        return {
          id: d.id,
          label: String(data.label || 'جهاز إدارة'),
          addedAt: tsToIso(data.addedAt),
          lastSeenAt: tsToIso(data.lastSeenAt),
          isCurrentDevice: d.id === currentId,
          activeSessionsCount: isOnline ? 1 : 0,
          isOnline,
        };
      })
      .sort((a, b) => (a.addedAt || '').localeCompare(b.addedAt || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'admin_devices');
  }
}

export async function renameAdminDeviceInCloud(deviceId: string, label: string): Promise<void> {
  const path = `admin_devices/${deviceId}`;
  try {
    await updateDoc(doc(db, 'admin_devices', deviceId), {
      label: clampString(label, 60),
      lastSeenAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function revokeAdminDeviceInCloud(deviceId: string): Promise<void> {
  const path = `admin_devices/${deviceId}`;
  try {
    await deleteDoc(doc(db, 'admin_devices', deviceId));
    const remaining = await getDocs(query(collection(db, 'admin_devices'), limit(10)));
    await syncAdminDevicesFullFlag(remaining.size >= MAX_ADMIN_DEVICES);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function exportBackupFromCloud(): Promise<Record<string, unknown>> {
  const [productsSnap, mediaSnap, settings] = await Promise.all([
    getDocs(query(collection(db, 'products'), limit(200))),
    getDocs(query(collection(db, 'media'), limit(150))),
    getStoreSettings(),
  ]);
  const products = productsSnap.docs.map((d) => mapProductDoc(d.id, d.data() as Record<string, unknown>));
  const media = mediaSnap.docs.map((d) => {
    const data = d.data() as Record<string, unknown>;
    return {
      id: d.id,
      url: `${MEDIA_PREFIX}${d.id}`,
      label: String(data.label || ''),
      dataUrl: String(data.dataUrl || ''),
    };
  });
  return {
    version: 2,
    exportedAt: new Date().toISOString(),
    products,
    media,
    settings,
  };
}

export async function restoreBackupToCloud(
  parsed: Record<string, unknown>,
  ownerUid: string
): Promise<number> {
  const mediaList = Array.isArray(parsed.media) ? parsed.media : [];
  const urlMap: Record<string, string> = {};

  for (const rawItem of mediaList) {
    const item = (rawItem || {}) as Record<string, unknown>;
    if (typeof item.dataUrl === 'string' && item.dataUrl.startsWith('data:image/')) {
      const saved = await uploadRawDataUrlToCloud(
        item.dataUrl,
        String(item.label || 'صورة مستعادة'),
        ownerUid
      );
      if (typeof item.url === 'string') {
        urlMap[item.url] = saved.url;
      }
    }
  }

  const mapUrl = (u: string) => urlMap[u] || u;
  const productsList = Array.isArray(parsed.products) ? parsed.products : [];
  let restoredCount = 0;

  for (const rawProd of productsList) {
    const p = (rawProd || {}) as Record<string, unknown>;
    if (!p.name || !p.price) continue;
    const gallery = Array.isArray(p.galleryImages)
      ? p.galleryImages.map((u) => mapUrl(String(u))).filter(Boolean)
      : [];
    const primary = mapUrl(String(p.imageUrl || gallery[0] || ''));
    await saveProductInCloud(null, {
      name: String(p.name),
      category: (p.category as Product['category']) || 'bags',
      availability: p.availability === 'made_to_order' ? 'made_to_order' : 'ready',
      price: Number(p.price) || 1,
      originalPrice: typeof p.originalPrice === 'number' && p.originalPrice > 0 ? p.originalPrice : undefined,
      stock: Number(p.stock) || 0,
      material: String(p.material || ''),
      size: String(p.size || ''),
      color: String(p.color || ''),
      prepTime: String(p.prepTime || ''),
      careInstructions: String(p.careInstructions || ''),
      description: String(p.description || ''),
      imageUrl: primary,
      galleryImages: gallery,
      featured: Boolean(p.featured),
    });
    restoredCount += 1;
  }

  if (parsed.settings && typeof parsed.settings === 'object') {
    const s = parsed.settings as Record<string, unknown>;
    await saveStoreSettingsInCloud({
      whatsappNumber: String(s.whatsappNumber || ''),
      whatsappChannelUrl:
        s.whatsappChannelUrl !== undefined
          ? String(s.whatsappChannelUrl || '')
          : DEFAULT_WHATSAPP_CHANNEL_URL,
      vodafoneCashNumber: String(s.vodafoneCashNumber || ''),
      etisalatCashNumber: String(s.etisalatCashNumber || ''),
      facebookUrl: String(s.facebookUrl || ''),
      instagramUrl: String(s.instagramUrl || ''),
      youtubeUrl: String(s.youtubeUrl || ''),
      shippingFee: Number(s.shippingFee ?? 55),
      freeShippingThreshold: Number(s.freeShippingThreshold ?? 1200),
    });
  }

  return restoredCount;
}

export async function clearStoreDataInCloud(): Promise<void> {
  const collectionsToClear = ['products', 'media', 'orders', 'craft_requests'] as const;
  for (const name of collectionsToClear) {
    try {
      const snap = await getDocs(query(collection(db, name), limit(200)));
      if (snap.empty) continue;
      const batch = writeBatch(db);
      for (const d of snap.docs) {
        batch.delete(d.ref);
      }
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, name);
    }
  }
  mediaDataUrlCache.clear();
  void clearMediaIdb();
}
