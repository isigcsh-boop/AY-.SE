const SESSION_STORAGE_KEY = 'ayse_session_token_v1';
const DEVICE_STORAGE_KEY = 'ayse_device_id_v1';

function safeGet(key: string): string {
  try {
    return localStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

function safeSet(key: string, value: string): void {
  try {
    if (value) {
      localStorage.setItem(key, value);
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore storage errors
  }
}

let memorySessionToken = safeGet(SESSION_STORAGE_KEY);
let memoryDeviceId = safeGet(DEVICE_STORAGE_KEY);

export function setSessionToken(token?: string | null): void {
  const clean = typeof token === 'string' ? token.trim() : '';
  memorySessionToken = clean;
  safeSet(SESSION_STORAGE_KEY, clean);
}

export function getSessionToken(): string {
  return memorySessionToken;
}

export function setDeviceId(deviceId?: string | null): void {
  const clean = typeof deviceId === 'string' ? deviceId.trim() : '';
  if (clean && /^[a-zA-Z0-9_-]{12,128}$/.test(clean)) {
    memoryDeviceId = clean;
    safeSet(DEVICE_STORAGE_KEY, clean);
  }
}

export function getDeviceId(): string {
  return memoryDeviceId;
}

export function buildAuthHeaders(extra?: HeadersInit): Headers {
  const headers = new Headers(extra);
  headers.set('X-Requested-With', 'fetch');
  if (memorySessionToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${memorySessionToken}`);
  }
  if (memoryDeviceId && !headers.has('X-Device-Id')) {
    headers.set('X-Device-Id', memoryDeviceId);
  }
  return headers;
}

export async function apiFetch(url: string, options?: RequestInit): Promise<Response> {
  const headers = buildAuthHeaders(options?.headers);
  if (
    options?.body &&
    typeof options.body === 'string' &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(url, {
    credentials: 'include',
    cache: 'no-store',
    ...options,
    headers,
  });
}
