import type { CustomerLocation, UserProfile } from '../types.ts';

const LOCATION_STORAGE_KEY = 'ayse_customer_location_v1';

export function buildGoogleMapsUrl(lat: number, lng: number): string {
  const safeLat = Number(lat.toFixed(6));
  const safeLng = Number(lng.toFixed(6));
  return `https://www.google.com/maps?q=${safeLat},${safeLng}`;
}

export function loadCachedCustomerLocation(): CustomerLocation | null {
  try {
    const raw = localStorage.getItem(LOCATION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CustomerLocation>;
    if (
      typeof parsed?.lat === 'number' &&
      typeof parsed?.lng === 'number' &&
      Number.isFinite(parsed.lat) &&
      Number.isFinite(parsed.lng) &&
      Math.abs(parsed.lat) <= 90 &&
      Math.abs(parsed.lng) <= 180
    ) {
      return {
        lat: Number(parsed.lat.toFixed(6)),
        lng: Number(parsed.lng.toFixed(6)),
        ...(typeof parsed.accuracyMeters === 'number' && Number.isFinite(parsed.accuracyMeters)
          ? { accuracyMeters: Math.max(0, Math.min(100_000, Math.round(parsed.accuracyMeters))) }
          : {}),
        mapsUrl: buildGoogleMapsUrl(parsed.lat, parsed.lng),
        capturedAt: typeof parsed.capturedAt === 'string' ? parsed.capturedAt.slice(0, 40) : new Date().toISOString(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveCachedCustomerLocation(loc: CustomerLocation): void {
  try {
    localStorage.setItem(LOCATION_STORAGE_KEY, JSON.stringify(loc));
  } catch {
    // ignore storage errors
  }
}

export function sanitizeCustomerLocation(loc?: CustomerLocation | null): CustomerLocation | undefined {
  if (!loc) return undefined;
  const lat = Number(loc.lat);
  const lng = Number(loc.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return undefined;
  }
  const roundedLat = Number(lat.toFixed(6));
  const roundedLng = Number(lng.toFixed(6));
  const out: CustomerLocation = {
    lat: roundedLat,
    lng: roundedLng,
    mapsUrl: buildGoogleMapsUrl(roundedLat, roundedLng),
    capturedAt: (loc.capturedAt || new Date().toISOString()).slice(0, 40),
  };
  if (typeof loc.accuracyMeters === 'number' && Number.isFinite(loc.accuracyMeters)) {
    out.accuracyMeters = Math.max(0, Math.min(100_000, Math.round(loc.accuracyMeters)));
  }
  return out;
}

export function requestBrowserLocation(timeoutMs = 10_000): Promise<CustomerLocation> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      reject(new Error('متصفحك لا يدعم تحديد الموقع الجغرافي.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        const loc: CustomerLocation = {
          lat,
          lng,
          mapsUrl: buildGoogleMapsUrl(lat, lng),
          capturedAt: new Date().toISOString(),
        };
        if (typeof pos.coords.accuracy === 'number' && Number.isFinite(pos.coords.accuracy)) {
          loc.accuracyMeters = Math.max(0, Math.min(100_000, Math.round(pos.coords.accuracy)));
        }
        saveCachedCustomerLocation(loc);
        resolve(loc);
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(new Error('تم رفض إذن الموقع. يمكنك السماح به من إعدادات المتصفح.'));
        } else if (err.code === err.TIMEOUT) {
          reject(new Error('انتهى وقت تحديد الموقع. حاولي مرة أخرى.'));
        } else {
          reject(new Error('تعذر تحديد الموقع حالياً.'));
        }
      },
      {
        enableHighAccuracy: true,
        timeout: timeoutMs,
        maximumAge: 300_000,
      }
    );
  });
}

export function normalizeSocialUrl(raw?: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  if (!/^https?:\/\/[^\s]+$/i.test(withProto)) return '';
  return withProto.slice(0, 300);
}

export function buildWhatsAppHref(rawNumber?: string, message?: string): string {
  const digits = String(rawNumber || '').replace(/[^\d]/g, '');
  if (!digits) return '';
  const intl = digits.startsWith('01') ? `2${digits}` : digits;
  const query = message ? `?text=${encodeURIComponent(message)}` : '';
  return `https://wa.me/${intl}${query}`;
}

export function buildCustomerInquiryWhatsAppMessage(
  user?: UserProfile | null,
  location?: CustomerLocation | null
): string {
  const lines: string[] = [
    'مرحباً متجر AY SE Crochet، أرغب في الاستعلام عن منتج أو طلب.',
  ];

  const details: string[] = [];
  if (user?.name?.trim()) details.push(`الاسم: ${user.name.trim()}`);
  if (user?.email?.trim()) details.push(`البريد الإلكتروني: ${user.email.trim()}`);
  if (user?.phone?.trim()) details.push(`رقم الهاتف: ${user.phone.trim()}`);
  if (user?.city?.trim()) details.push(`المحافظة: ${user.city.trim()}`);
  if (user?.address?.trim()) details.push(`العنوان: ${user.address.trim()}`);
  if (location?.mapsUrl?.trim()) details.push(`الموقع على الخريطة: ${location.mapsUrl.trim()}`);

  if (details.length > 0) {
    lines.push('', 'بياناتي:', ...details);
  }

  return lines.join('\n');
}
