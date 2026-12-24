export type AppNotificationKind = 'product' | 'order' | 'craft_request';

export interface AppNotification {
  id: string;
  kind: AppNotificationKind;
  title: string;
  body: string;
  createdAt: string;
  read: boolean;
  targetId?: string;
}

export type BrowserPermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

const NOTIFICATIONS_STORAGE_KEY = 'ayse_notifications_v1';
const SOUND_STORAGE_KEY = 'ayse_notifications_sound_v1';
const MAX_STORED_NOTIFICATIONS = 20;

export function loadNotifications(): AppNotification[] {
  try {
    const raw = localStorage.getItem(NOTIFICATIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.id === 'string' && typeof item.title === 'string')
      .slice(0, MAX_STORED_NOTIFICATIONS);
  } catch {
    return [];
  }
}

export function saveNotifications(items: AppNotification[]): void {
  try {
    localStorage.setItem(
      NOTIFICATIONS_STORAGE_KEY,
      JSON.stringify(items.slice(0, MAX_STORED_NOTIFICATIONS))
    );
  } catch {
    // ignore storage errors
  }
}

export function getNotificationSoundEnabled(): boolean {
  try {
    const raw = localStorage.getItem(SOUND_STORAGE_KEY);
    if (raw === '0') return false;
    return true;
  } catch {
    return true;
  }
}

export function setNotificationSoundEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SOUND_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

export function getBrowserNotificationPermission(): BrowserPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission as BrowserPermissionState;
}

export async function requestBrowserNotificationPermission(): Promise<BrowserPermissionState> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const res = await Notification.requestPermission();
    return res as BrowserPermissionState;
  } catch {
    return getBrowserNotificationPermission();
  }
}

let sharedAudioCtx: AudioContext | null = null;

function getSharedAudioContext(): AudioContext | null {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume().catch(() => undefined);
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function playNotificationChime(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([45, 35, 65]);
    }
  } catch {
    // Ignore unsupported vibration API
  }

  try {
    const ctx = getSharedAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime + 0.01;
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.95, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2800, now);
    filter.Q.setValueAtTime(0.7, now);

    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    const playBellNote = (
      freq: number,
      startOffset: number,
      duration: number,
      volume: number,
      shimmer = 0.28
    ) => {
      const start = now + startOffset;

      // Warm fundamental sine tone
      const fund = ctx.createOscillator();
      const fundGain = ctx.createGain();
      fund.type = 'sine';
      fund.frequency.setValueAtTime(freq, start);
      fundGain.gain.setValueAtTime(0.0001, start);
      fundGain.gain.linearRampToValueAtTime(volume, start + 0.014);
      fundGain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      fund.connect(fundGain);
      fundGain.connect(filter);
      fund.start(start);
      fund.stop(start + duration + 0.04);

      // Soft octave harmonic for crystalline boutique sparkle
      const over = ctx.createOscillator();
      const overGain = ctx.createGain();
      over.type = 'triangle';
      over.frequency.setValueAtTime(freq * 2, start);
      overGain.gain.setValueAtTime(0.0001, start);
      overGain.gain.linearRampToValueAtTime(volume * shimmer, start + 0.01);
      overGain.gain.exponentialRampToValueAtTime(0.0001, start + duration * 0.65);
      over.connect(overGain);
      overGain.connect(filter);
      over.start(start);
      over.stop(start + duration * 0.72);
    };

    // Warm ascending luxury bell motif (G5 → B5 → D6 → G6)
    playBellNote(783.99, 0.0, 0.42, 0.11, 0.24);
    playBellNote(987.77, 0.085, 0.48, 0.1, 0.22);
    playBellNote(1174.66, 0.17, 0.6, 0.11, 0.28);
    playBellNote(1567.98, 0.255, 0.78, 0.065, 0.18);
  } catch {
    // Silently skip if browser blocks audio before interaction
  }
}

let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;

export function registerNotificationServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return Promise.resolve(null);
  }
  if (!swRegistrationPromise) {
    swRegistrationPromise = navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((reg) => reg)
      .catch(() => null);
  }
  return swRegistrationPromise;
}

export function showBrowserNotification(input: {
  title: string;
  body: string;
  tag: string;
  url?: string;
  onClick?: () => void;
}): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  const fallbackShow = () => {
    try {
      const notification = new Notification(input.title, {
        body: input.body,
        icon: '/assets/ayse-favicon.png',
        badge: '/assets/ayse-favicon.png',
        tag: input.tag,
        dir: 'rtl',
        lang: 'ar',
      });
      notification.onclick = () => {
        try {
          window.focus();
        } catch {
          // ignore focus error
        }
        notification.close();
        if (input.onClick) input.onClick();
      };
    } catch {
      // Android Chrome restricts direct Notification constructor — handled by Service Worker below
    }
  };

  if ('serviceWorker' in navigator) {
    void registerNotificationServiceWorker()
      .then(async (reg) => {
        const activeReg = reg || (await navigator.serviceWorker.ready.catch(() => null));
        if (!activeReg || typeof activeReg.showNotification !== 'function') {
          fallbackShow();
          return;
        }
        const options: NotificationOptions & { vibrate?: number[] } = {
          body: input.body,
          icon: '/assets/ayse-favicon.png',
          badge: '/assets/ayse-favicon.png',
          tag: input.tag,
          dir: 'rtl',
          lang: 'ar',
          vibrate: [180, 80, 180],
          data: { url: input.url || '/' },
        };
        await activeReg.showNotification(input.title, options);
      })
      .catch(() => fallbackShow());
    return;
  }

  fallbackShow();
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function arrayBufferToBase64Url(buf: ArrayBuffer | null): string {
  if (!buf) return '';
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function fetchVapidPublicKey(): Promise<string | null> {
  try {
    const res = await fetch('/api/push/vapid-public-key', { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as { publicKey?: string };
    return typeof data.publicKey === 'string' && data.publicKey.length > 20 ? data.publicKey : null;
  } catch {
    return null;
  }
}

export async function subscribeDeviceToWebPush(idToken?: string | null): Promise<boolean> {
  if (
    typeof window === 'undefined' ||
    !('Notification' in window) ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window)
  ) {
    return false;
  }
  if (Notification.permission !== 'granted') return false;

  try {
    const publicKey = await fetchVapidPublicKey();
    if (!publicKey) return false;

    const reg =
      (await registerNotificationServiceWorker()) ||
      (await navigator.serviceWorker.ready.catch(() => null));
    if (!reg || !reg.pushManager) return false;

    let subscription = await reg.pushManager.getSubscription();
    if (subscription) {
      const existingKey = arrayBufferToBase64Url(subscription.options?.applicationServerKey || null);
      if (existingKey && existingKey !== publicKey.replace(/=+$/, '')) {
        await subscription.unsubscribe().catch(() => false);
        subscription = null;
      }
    }

    if (!subscription) {
      subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
    }

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (idToken) {
      headers.Authorization = `Bearer ${idToken}`;
    }

    const res = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers,
      body: JSON.stringify({ subscription: subscription.toJSON() }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function syncWebPushSubscriptionIfGranted(idToken?: string | null): Promise<boolean> {
  if (getBrowserNotificationPermission() !== 'granted') return false;
  return subscribeDeviceToWebPush(idToken);
}

export async function sendTestBackgroundPush(idToken?: string | null): Promise<{ ok: boolean; error?: string }> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    return { ok: false, error: 'المتصفح لا يدعم إشعارات الخلفية.' };
  }
  try {
    const subscribed = await subscribeDeviceToWebPush(idToken);
    if (!subscribed) {
      return { ok: false, error: 'تعذر تفعيل اشتراك إشعارات الخلفية على هذا الجهاز.' };
    }
    const reg = await navigator.serviceWorker.ready;
    const subscription = await reg.pushManager.getSubscription();
    if (!subscription) {
      return { ok: false, error: 'لا يوجد اشتراك مفعّل لهذا الجهاز.' };
    }
    const res = await fetch('/api/push/test-self', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint: subscription.endpoint }),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || 'تعذر إرسال إشعار الاختبار.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'تعذر الاتصال بالسيرفر.' };
  }
}

export async function broadcastNewProductWebPush(
  idToken: string,
  product: { id: string; name: string; price: number }
): Promise<void> {
  try {
    await fetch('/api/push/broadcast-product', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(product),
    });
  } catch {
    // Non-blocking: product is already published in Firestore
  }
}

export async function notifyAdminWebPush(
  idToken: string,
  payload: { kind: 'order' | 'craft_request'; id: string; title: string; body: string }
): Promise<void> {
  try {
    await fetch('/api/push/notify-admin', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    });
  } catch {
    // Non-blocking: order/request is already saved in Firestore
  }
}

