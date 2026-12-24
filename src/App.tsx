import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { collection, doc, limit, onSnapshot, query } from 'firebase/firestore';
import { CheckCircle2, Menu, Moon, RefreshCw, Search, Share2, ShoppingBag, Sun, X } from 'lucide-react';
import { AccountModal } from './components/AccountModal.tsx';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { BrandLogo } from './components/BrandLogo.tsx';
import { CartDrawer } from './components/CartDrawer.tsx';
import { CustomOrderSection } from './components/CustomOrderSection.tsx';
import { NotificationCenter } from './components/NotificationCenter.tsx';
import { ProductDetailModal } from './components/ProductDetailModal.tsx';
import { SafeImage } from './components/SafeImage.tsx';
import { ShareModal } from './components/ShareModal.tsx';
import { SplashScreen } from './components/SplashScreen.tsx';
import { auth as firebaseAuth, db } from './firebase.ts';
import {
  DEFAULT_STORE_SETTINGS,
  getLocalAdminDeviceId,
  getSessionStartedMs,
  getStoreSettings,
  listMyCraftRequests,
  listMyOrders,
  listProducts,
  syncUserOnSignIn,
} from './services/cloudStore.ts';
import {
  CATEGORY_OPTIONS,
  formatEGP,
  getAvailabilityLabel,
  getCategoryLabel,
  getCraftStatusLabel,
  getOrderStatusLabel,
  getPaymentMethodLabel,
  getProductImages,
  DEFAULT_WHATSAPP_CHANNEL_URL,
  HERO_IMAGE_URL,
  type AuthState,
  type CartItem,
  type CategoryId,
  type CraftRequest,
  type CustomerLocation,
  type Order,
  type Product,
  type StoreSettings,
} from './types.ts';
import {
  buildCustomerInquiryWhatsAppMessage,
  buildWhatsAppHref,
  loadCachedCustomerLocation,
  normalizeSocialUrl,
  requestBrowserLocation,
} from './utils/geolocation.ts';
import {
  getBrowserNotificationPermission,
  getNotificationSoundEnabled,
  loadNotifications,
  playNotificationChime,
  registerNotificationServiceWorker,
  requestBrowserNotificationPermission,
  saveNotifications,
  sendTestBackgroundPush,
  setNotificationSoundEnabled,
  showBrowserNotification,
  subscribeDeviceToWebPush,
  syncWebPushSubscriptionIfGranted,
  type AppNotification,
  type BrowserPermissionState,
} from './utils/notifications.ts';

type AppView = 'store' | 'orders' | 'admin';

const CART_STORAGE_KEY = 'ayse_crochet_cart_v1';
const PRODUCTS_CACHE_KEY = 'ayse_crochet_products_cache_v1';
const SETTINGS_CACHE_KEY = 'ayse_crochet_settings_cache_v1';
const BUILD_ID_STORAGE_KEY = 'ayse_last_seen_build_id_v1';

function loadInitialCart(): CartItem[] {
  try {
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadCachedProducts(): Product[] {
  try {
    const raw = localStorage.getItem(PRODUCTS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadCachedSettings(): StoreSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_CACHE_KEY);
    if (!raw) return DEFAULT_STORE_SETTINGS;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object'
      ? { ...DEFAULT_STORE_SETTINGS, ...parsed }
      : DEFAULT_STORE_SETTINGS;
  } catch {
    return DEFAULT_STORE_SETTINGS;
  }
}

export default function App() {
  const [view, setView] = useState<AppView>('store');
  const [showSplash, setShowSplash] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleSplashFinish = useCallback(() => {
    setShowSplash(false);
  }, []);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return document.documentElement.classList.contains('dark');
    } catch {
      return false;
    }
  });

  const toggleDarkMode = useCallback(() => {
    setDarkMode((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle('dark', next);
      try {
        localStorage.setItem('ayse_theme', next ? 'dark' : 'light');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const [products, setProducts] = useState<Product[]>(loadCachedProducts);
  const [loadingProducts, setLoadingProducts] = useState<boolean>(
    () => loadCachedProducts().length === 0
  );
  const [settings, setSettings] = useState<StoreSettings>(loadCachedSettings);

  const [auth, setAuth] = useState<AuthState>({
    user: null,
    adminClaimed: true,
    isAuthorizedAdminDevice: false,
    adminDeviceLabel: '',
  });

  const [myOrders, setMyOrders] = useState<Order[]>([]);
  const [myCraftRequests, setMyCraftRequests] = useState<CraftRequest[]>([]);

  // Filters
  const [categoryFilter, setCategoryFilter] = useState<'all' | CategoryId>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Cart & Modals
  const [cart, setCart] = useState<CartItem[]>(loadInitialCart);
  const [cartOpen, setCartOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [toast, setToast] = useState('');
  const [siteUpdateNotice, setSiteUpdateNotice] = useState<'updated' | 'available' | null>(null);
  const [customerLocation, setCustomerLocation] = useState<CustomerLocation | null>(
    loadCachedCustomerLocation
  );

  // Notifications
  const [notifications, setNotifications] = useState<AppNotification[]>(loadNotifications);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(getNotificationSoundEnabled);
  const [browserPermission, setBrowserPermission] = useState<BrowserPermissionState>(
    getBrowserNotificationPermission
  );
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const knownProductIdsRef = useRef<Set<string>>(
    new Set(loadCachedProducts().map((p) => p.id))
  );
  const productsSeededRef = useRef(false);
  const knownOrderIdsRef = useRef<Set<string>>(new Set());
  const ordersSeededRef = useRef(false);
  const knownCraftIdsRef = useRef<Set<string>>(new Set());
  const craftsSeededRef = useRef(false);
  const productsRef = useRef<Product[]>(products);
  productsRef.current = products;

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? '' : prev));
    }, 3000);
  }, []);

  const pushNotification = useCallback(
    (input: {
      id: string;
      kind: AppNotification['kind'];
      title: string;
      body: string;
      targetId?: string;
      onClick?: () => void;
    }) => {
      const nextItem: AppNotification = {
        id: input.id,
        kind: input.kind,
        title: input.title,
        body: input.body,
        targetId: input.targetId,
        createdAt: new Date().toISOString(),
        read: false,
      };
      setNotifications((prev) => {
        if (prev.some((item) => item.id === input.id)) return prev;
        const updated = [nextItem, ...prev].slice(0, 20);
        saveNotifications(updated);
        return updated;
      });
      showToast(`${input.title} — ${input.body}`);
      if (soundEnabledRef.current) {
        playNotificationChime();
      }
      showBrowserNotification({
        title: input.title,
        body: input.body,
        tag: input.id,
        onClick: input.onClick,
      });
    },
    [showToast]
  );

  const handleEnableBrowserNotifications = useCallback(async () => {
    const perm = await requestBrowserNotificationPermission();
    setBrowserPermission(perm);
    if (perm === 'granted') {
      void registerNotificationServiceWorker();
      const token = await firebaseAuth.currentUser?.getIdToken().catch(() => null);
      const subscribed = await subscribeDeviceToWebPush(token);
      if (subscribed) {
        showToast('تم تفعيل إشعارات الخلفية بنجاح — هتوصلك حتى لو المتجر مقفول');
      } else {
        showToast('تم تفعيل إشعارات الجهاز بنجاح');
      }
      if (soundEnabledRef.current) playNotificationChime();
    } else if (perm === 'denied') {
      showToast('تم حظر الإشعارات من المتصفح — يمكنك تفعيلها من الإعدادات');
    }
  }, [showToast]);

  const handleTestBackgroundPush = useCallback(async () => {
    const token = await firebaseAuth.currentUser?.getIdToken().catch(() => null);
    const result = await sendTestBackgroundPush(token);
    if (result.ok) {
      showToast('تم إرسال إشعار اختبار لجهازك');
    } else {
      showToast(result.error || 'تعذر إرسال إشعار الاختبار');
    }
  }, [showToast]);

  // Keep Web Push subscription synced (and upgrade to admin role after admin signs in)
  useEffect(() => {
    if (browserPermission !== 'granted') return;
    let cancelled = false;
    const sync = async () => {
      const token = await firebaseAuth.currentUser?.getIdToken().catch(() => null);
      if (!cancelled) {
        await syncWebPushSubscriptionIfGranted(token);
      }
    };
    void sync();
    return () => {
      cancelled = true;
    };
  }, [browserPermission, auth.user?.id, auth.user?.role]);

  // Handle cold-start deep links when user taps a push notification from a closed app
  const pendingProductParamRef = useRef<string | null>(null);
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const targetView = params.get('view');
      const targetProductId = params.get('product');
      if (targetView === 'admin') {
        setView('admin');
        params.delete('view');
      } else if (targetProductId && /^[a-zA-Z0-9_\-]{1,128}$/.test(targetProductId)) {
        pendingProductParamRef.current = targetProductId;
        params.delete('product');
      } else {
        return;
      }
      const nextSearch = params.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
    } catch {
      // ignore invalid URL
    }
  }, []);

  useEffect(() => {
    const pendingId = pendingProductParamRef.current;
    if (!pendingId || products.length === 0) return;
    const found = products.find((p) => p.id === pendingId);
    if (found) {
      pendingProductParamRef.current = null;
      setView('store');
      setSelectedProduct(found);
    }
  }, [products]);

  // Register notification Service Worker and route taps on OS notifications
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    void registerNotificationServiceWorker();

    const handleServiceWorkerMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; tag?: string } | null;
      if (!data || data.type !== 'ayse_notification_click') return;
      const tag = String(data.tag || '');
      if (tag.startsWith('prod-')) {
        const productId = tag.slice(5);
        const found = productsRef.current.find((p) => p.id === productId);
        setView('store');
        if (found) {
          setSelectedProduct(found);
        }
        return;
      }
      if (tag.startsWith('ord-') || tag.startsWith('craft-')) {
        setView('admin');
      }
    };

    navigator.serviceWorker.addEventListener('message', handleServiceWorkerMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', handleServiceWorkerMessage);
    };
  }, []);

  const handleToggleNotificationSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      setNotificationSoundEnabled(next);
      if (next) playNotificationChime();
      return next;
    });
  }, []);

  const handleMarkAllNotificationsRead = useCallback(() => {
    setNotifications((prev) => {
      const updated = prev.map((n) => ({ ...n, read: true }));
      saveNotifications(updated);
      return updated;
    });
  }, []);

  const handleClearNotifications = useCallback(() => {
    setNotifications([]);
    saveNotifications([]);
  }, []);

  const handleSelectNotification = useCallback((item: AppNotification) => {
    setNotifications((prev) => {
      const updated = prev.map((n) => (n.id === item.id ? { ...n, read: true } : n));
      saveNotifications(updated);
      return updated;
    });
    if (item.kind === 'product' && item.targetId) {
      const found = productsRef.current.find((p) => p.id === item.targetId);
      if (found) {
        setView('store');
        setSelectedProduct(found);
        return;
      }
      setView('store');
      return;
    }
    if (item.kind === 'order' || item.kind === 'craft_request') {
      setView('admin');
    }
  }, []);

  // Detect newly published website builds and notify user
  useEffect(() => {
    const currentBuild = typeof __APP_BUILD_ID__ === 'string' ? __APP_BUILD_ID__ : 'dev';
    if (currentBuild !== 'dev') {
      try {
        const previousBuild = localStorage.getItem(BUILD_ID_STORAGE_KEY);
        if (previousBuild && previousBuild !== currentBuild) {
          setSiteUpdateNotice('updated');
        }
        localStorage.setItem(BUILD_ID_STORAGE_KEY, currentBuild);
      } catch {
        // ignore storage errors
      }
    }

    const checkForNewBuild = async () => {
      if (currentBuild === 'dev') return;
      try {
        const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as { buildId?: string };
        if (data?.buildId && data.buildId !== 'dev' && data.buildId !== currentBuild) {
          setSiteUpdateNotice('available');
        }
      } catch {
        // ignore transient network failures
      }
    };

    const intervalId = window.setInterval(() => {
      void checkForNewBuild();
    }, 60_000);
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void checkForNewBuild();
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // ignore storage errors
    }
  }, [cart]);

  // Smoothly request customer location after splash intro finishes (non-blocking)
  useEffect(() => {
    if (showSplash) return;
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void requestBrowserLocation()
        .then((loc) => {
          if (!cancelled) setCustomerLocation(loc);
        })
        .catch(() => {
          // Silently continue if user denies or device cannot determine location
        });
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [showSplash]);

  const fetchProductsAndSettings = useCallback(async () => {
    try {
      const [nextProducts, nextSettings] = await Promise.all([
        listProducts(),
        getStoreSettings(),
      ]);
      setProducts(nextProducts);
      setSettings(nextSettings);
      try {
        localStorage.setItem(PRODUCTS_CACHE_KEY, JSON.stringify(nextProducts));
        localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(nextSettings));
      } catch {
        // ignore storage quota errors
      }
    } catch {
      // Keep cached catalog on transient offline state
    } finally {
      setLoadingProducts(false);
    }
  }, []);

  const fetchAuth = useCallback(async (nextAuth?: AuthState) => {
    if (nextAuth) {
      setAuth(nextAuth);
      return;
    }
    const current = firebaseAuth.currentUser;
    if (!current) {
      setAuth({
        user: null,
        adminClaimed: true,
        isAuthorizedAdminDevice: false,
        adminDeviceLabel: '',
      });
      return;
    }
    try {
      const synced = await syncUserOnSignIn(current, false);
      setAuth({
        user: synced.user,
        adminClaimed: true,
        isAuthorizedAdminDevice: synced.isAuthorizedAdminDevice,
        adminDeviceLabel: synced.adminDeviceLabel,
      });
    } catch (err) {
      setAuth({
        user: null,
        adminClaimed: true,
        isAuthorizedAdminDevice: false,
        adminDeviceLabel: '',
      });
      if (err instanceof Error && err.message) {
        showToast(err.message);
      }
    }
  }, [showToast]);

  const fetchMyRecords = useCallback(async (uid: string) => {
    try {
      const [ordList, reqList] = await Promise.all([
        listMyOrders(uid),
        listMyCraftRequests(uid),
      ]);
      setMyOrders(ordList);
      setMyCraftRequests(reqList);
    } catch {
      // ignore transient errors
    }
  }, []);

  // Persistent Firebase Auth listener — never auto-logs out
  useEffect(() => {
    const unsub = onAuthStateChanged(firebaseAuth, async (fbUser) => {
      if (!fbUser) {
        setAuth({
          user: null,
          adminClaimed: true,
          isAuthorizedAdminDevice: false,
          adminDeviceLabel: '',
        });
        setMyOrders([]);
        setMyCraftRequests([]);
        return;
      }
      try {
        const synced = await syncUserOnSignIn(fbUser, false);
        setAuth({
          user: synced.user,
          adminClaimed: true,
          isAuthorizedAdminDevice: synced.isAuthorizedAdminDevice,
          adminDeviceLabel: synced.adminDeviceLabel,
        });
      } catch (err) {
        setAuth({
          user: null,
          adminClaimed: true,
          isAuthorizedAdminDevice: false,
          adminDeviceLabel: '',
        });
        if (err instanceof Error && err.message) {
          showToast(err.message);
        }
      }
    });
    return () => unsub();
  }, [showToast]);

  // Real-time cloud listeners for published products and store settings
  // (onSnapshot delivers initial cached/server state without duplicate reads)
  useEffect(() => {
    const unsubProducts = onSnapshot(
      query(collection(db, 'products'), limit(200)),
      (snap) => {
        const nextProducts: Product[] = snap.docs
          .map((d) => {
            const data = d.data() as Record<string, unknown>;
            const gallery = Array.isArray(data.galleryImages)
              ? data.galleryImages.map((u) => String(u)).filter(Boolean)
              : [];
            const orig =
              typeof data.originalPrice === 'number' && data.originalPrice > 0
                ? data.originalPrice
                : undefined;
            const createdIso =
              data.createdAt && typeof data.createdAt === 'object' && 'toDate' in data.createdAt
                ? (data.createdAt as { toDate: () => Date }).toDate().toISOString()
                : '';
            const updatedIso =
              data.updatedAt && typeof data.updatedAt === 'object' && 'toDate' in data.updatedAt
                ? (data.updatedAt as { toDate: () => Date }).toDate().toISOString()
                : '';
            return {
              id: d.id,
              name: String(data.name || ''),
              category: (data.category as Product['category']) || 'bags',
              availability: (data.availability === 'made_to_order'
                ? 'made_to_order'
                : 'ready') as Product['availability'],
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
              createdAt: createdIso,
              updatedAt: updatedIso,
            };
          })
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        setProducts(nextProducts);
        setLoadingProducts(false);
        try {
          localStorage.setItem(PRODUCTS_CACHE_KEY, JSON.stringify(nextProducts));
        } catch {
          // ignore quota errors
        }

        // Notify visitors only when a genuinely new product is added after initial load
        if (!productsSeededRef.current) {
          for (const p of nextProducts) knownProductIdsRef.current.add(p.id);
          productsSeededRef.current = true;
        } else {
          for (const change of snap.docChanges()) {
            if (change.type === 'added' && !knownProductIdsRef.current.has(change.doc.id)) {
              knownProductIdsRef.current.add(change.doc.id);
              const addedProduct = nextProducts.find((p) => p.id === change.doc.id);
              if (addedProduct) {
                pushNotification({
                  id: `prod-${addedProduct.id}`,
                  kind: 'product',
                  title: 'منتج جديد في AY SE Crochet',
                  body: `${addedProduct.name} · ${formatEGP(addedProduct.price)}`,
                  targetId: addedProduct.id,
                  onClick: () => {
                    setView('store');
                    setSelectedProduct(addedProduct);
                  },
                });
              }
            } else if (change.type === 'removed') {
              knownProductIdsRef.current.delete(change.doc.id);
            }
          }
        }
      },
      () => {
        setLoadingProducts(false);
      }
    );

    const unsubSettings = onSnapshot(
      doc(db, 'settings', 'store'),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as Record<string, unknown>;
        const nextSettings: StoreSettings = {
          whatsappNumber: String(data.whatsappNumber || ''),
          whatsappChannelUrl:
            data.whatsappChannelUrl !== undefined
              ? String(data.whatsappChannelUrl || '')
              : DEFAULT_WHATSAPP_CHANNEL_URL,
          vodafoneCashNumber: String(data.vodafoneCashNumber || ''),
          etisalatCashNumber: String(data.etisalatCashNumber || ''),
          shippingFee: Number(data.shippingFee ?? 55),
          freeShippingThreshold: Number(data.freeShippingThreshold ?? 1200),
          facebookUrl: String(data.facebookUrl || ''),
          instagramUrl: String(data.instagramUrl || ''),
          youtubeUrl: String(data.youtubeUrl || ''),
          adminDevicesFull: Boolean(data.adminDevicesFull),
        };
        setSettings(nextSettings);
        try {
          localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(nextSettings));
        } catch {
          // ignore storage errors
        }
      },
      () => undefined
    );

    return () => {
      unsubProducts();
      unsubSettings();
    };
  }, [pushNotification]);

  // Listen to own user profile for admin force-logout signals
  useEffect(() => {
    const uid = auth.user?.id;
    if (!uid) {
      setMyOrders([]);
      setMyCraftRequests([]);
      return;
    }
    void fetchMyRecords(uid);

    const unsubUser = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as Record<string, unknown>;
        const forceLogoutMs = Number(data.forceLogoutMs || 0);
        const sessionStartedMs = getSessionStartedMs();
        if (forceLogoutMs > 0 && sessionStartedMs > 0 && forceLogoutMs > sessionStartedMs) {
          void signOut(firebaseAuth);
          setAuth({
            user: null,
            adminClaimed: true,
            isAuthorizedAdminDevice: false,
            adminDeviceLabel: '',
          });
          setView('store');
          showToast('تم تسجيل خروجك بواسطة إدارة المتجر');
        }
      },
      () => undefined
    );

    let unsubDevice: (() => void) | undefined;
    if (auth.user?.role === 'admin' && auth.isAuthorizedAdminDevice) {
      const deviceId = getLocalAdminDeviceId();
      unsubDevice = onSnapshot(
        doc(db, 'admin_devices', deviceId),
        (snap) => {
          if (!snap.exists()) {
            void signOut(firebaseAuth);
            setAuth({
              user: null,
              adminClaimed: true,
              isAuthorizedAdminDevice: false,
              adminDeviceLabel: '',
            });
            setView('store');
            showToast('تم إلغاء تصريح هذا الجهاز من لوحة الإدارة');
          }
        },
        () => undefined
      );
    }

    return () => {
      unsubUser();
      if (unsubDevice) unsubDevice();
    };
  }, [auth.user?.id, auth.user?.role, auth.isAuthorizedAdminDevice, fetchMyRecords, showToast]);

  const isAuthorizedAdmin = Boolean(auth.user?.role === 'admin' && auth.isAuthorizedAdminDevice);
  const hideAdminEntry = !isAuthorizedAdmin && Boolean(settings.adminDevicesFull);

  useEffect(() => {
    if (view === 'admin' && hideAdminEntry) {
      setView('store');
    }
  }, [view, hideAdminEntry]);

  // Real-time admin notifications for new customer orders and custom/sell requests
  useEffect(() => {
    if (!isAuthorizedAdmin) {
      ordersSeededRef.current = false;
      knownOrderIdsRef.current.clear();
      craftsSeededRef.current = false;
      knownCraftIdsRef.current.clear();
      return;
    }

    const unsubOrders = onSnapshot(
      query(collection(db, 'orders'), limit(100)),
      (snap) => {
        if (!ordersSeededRef.current) {
          knownOrderIdsRef.current = new Set(snap.docs.map((d) => d.id));
          ordersSeededRef.current = true;
          return;
        }
        for (const change of snap.docChanges()) {
          if (change.type === 'added' && !knownOrderIdsRef.current.has(change.doc.id)) {
            knownOrderIdsRef.current.add(change.doc.id);
            const data = change.doc.data() as Record<string, unknown>;
            const orderNumber = String(data.orderNumber || change.doc.id);
            const customerName = String(data.customerName || 'عميل');
            const total = Number(data.total || 0);
            const payment = getPaymentMethodLabel(
              (data.paymentMethod as Order['paymentMethod']) || 'cod'
            );
            pushNotification({
              id: `ord-${change.doc.id}`,
              kind: 'order',
              title: `طلب شراء جديد · ${orderNumber}`,
              body: `${customerName} — ${formatEGP(total)} (${payment})`,
              targetId: change.doc.id,
              onClick: () => setView('admin'),
            });
          } else if (change.type === 'removed') {
            knownOrderIdsRef.current.delete(change.doc.id);
          }
        }
      },
      () => undefined
    );

    const unsubCrafts = onSnapshot(
      query(collection(db, 'craft_requests'), limit(100)),
      (snap) => {
        if (!craftsSeededRef.current) {
          knownCraftIdsRef.current = new Set(snap.docs.map((d) => d.id));
          craftsSeededRef.current = true;
          return;
        }
        for (const change of snap.docChanges()) {
          if (change.type === 'added' && !knownCraftIdsRef.current.has(change.doc.id)) {
            knownCraftIdsRef.current.add(change.doc.id);
            const data = change.doc.data() as Record<string, unknown>;
            const requestNumber = String(data.requestNumber || change.doc.id);
            const customerName = String(data.customerName || 'عميل');
            const itemType = String(data.itemType || 'قطعة كروشيه');
            const kindLabel = data.kind === 'sell_piece' ? 'عرض للبيع' : 'تفصيل خاص';
            pushNotification({
              id: `craft-${change.doc.id}`,
              kind: 'craft_request',
              title: `طلب ${kindLabel} جديد · ${requestNumber}`,
              body: `${customerName} — ${itemType}`,
              targetId: change.doc.id,
              onClick: () => setView('admin'),
            });
          } else if (change.type === 'removed') {
            knownCraftIdsRef.current.delete(change.doc.id);
          }
        }
      },
      () => undefined
    );

    return () => {
      unsubOrders();
      unsubCrafts();
    };
  }, [isAuthorizedAdmin, pushNotification]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.color.toLowerCase().includes(q) ||
        p.material.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q)
      );
    });
  }, [products, categoryFilter, searchQuery]);

  const cartCount = useMemo(() => cart.reduce((sum, item) => sum + item.quantity, 0), [cart]);

  const addToCart = useCallback(
    (product: Product, quantity = 1) => {
      setCart((prev) => {
        const existing = prev.find((i) => i.product.id === product.id);
        if (existing) {
          return prev.map((i) =>
            i.product.id === product.id
              ? { ...i, product, quantity: Math.min(20, i.quantity + quantity) }
              : i
          );
        }
        return [...prev, { product, quantity }];
      });
      showToast(`تمت إضافة «${product.name}» إلى السلة`);
    },
    [showToast]
  );

  const updateCartQty = (productId: string, quantity: number) => {
    if (quantity <= 0) {
      setCart((prev) => prev.filter((i) => i.product.id !== productId));
      return;
    }
    setCart((prev) =>
      prev.map((i) =>
        i.product.id === productId ? { ...i, quantity: Math.min(20, quantity) } : i
      )
    );
  };

  const removeCartItem = (productId: string) => {
    setCart((prev) => prev.filter((i) => i.product.id !== productId));
  };

  const goToCustomSection = () => {
    setView('store');
    setMobileMenuOpen(false);
    window.setTimeout(() => {
      document.getElementById('custom-order')?.scrollIntoView({ behavior: 'smooth' });
    }, 60);
  };

  const goToCatalog = () => {
    setView('store');
    setMobileMenuOpen(false);
    window.setTimeout(() => {
      document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' });
    }, 60);
  };

  return (
    <div className="min-h-screen bg-[#FAF8F5] text-[#1F1A17] flex flex-col">
      {showSplash && <SplashScreen onFinish={handleSplashFinish} />}
      {/* Top Navigation Bar — clean 3-zone contract */}
      <header className="sticky top-0 z-40 bg-[#FAF8F5]/95 backdrop-blur-md border-b border-[#E7E2DA]">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-[64px] sm:h-[72px] flex items-center justify-between gap-2 sm:gap-6">
          {/* Zone 1: Transparent monogram mark + refined serif wordmark */}
          <button
            type="button"
            onClick={() => {
              setView('store');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="inline-flex items-center gap-2 sm:gap-2.5 whitespace-nowrap shrink-0 cursor-pointer group"
            dir="ltr"
            aria-label="AY SE Crochet — الرئيسية"
          >
            <BrandLogo
              variant="mark"
              className="h-8 w-8 sm:h-9 sm:w-9 shrink-0 transition-transform duration-200 group-hover:scale-105"
            />
            <span className="font-brand text-[1.15rem] sm:text-[1.45rem] font-bold tracking-[0.14em] sm:tracking-[0.22em] text-gold-foil leading-none">
              AYSE
            </span>
          </button>

          {/* Zone 2: Concise single-line nav links with sleek hover underline */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#655A52]">
            <button
              type="button"
              onClick={goToCatalog}
              data-active={view === 'store'}
              className={`nav-link-underline hover:text-[#1F1A17] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'store' ? 'text-[#1F1A17]' : ''
              }`}
            >
              المتجر
            </button>
            <button
              type="button"
              onClick={goToCustomSection}
              className="nav-link-underline hover:text-[#1F1A17] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              تفصيل خاص
            </button>
            <button
              type="button"
              onClick={() => setView('orders')}
              data-active={view === 'orders'}
              className={`nav-link-underline hover:text-[#1F1A17] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'orders' ? 'text-[#1F1A17]' : ''
              }`}
            >
              طلباتي
            </button>
            {!hideAdminEntry && (
              <button
                type="button"
                onClick={() => setView('admin')}
                data-active={view === 'admin'}
                className={`nav-link-underline hover:text-[#1F1A17] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  view === 'admin' ? 'text-[#2F4F3E]' : ''
                }`}
              >
                الإدارة
              </button>
            )}
            <button
              type="button"
              onClick={() => setAccountOpen(true)}
              className="nav-link-underline inline-flex items-center gap-2 hover:text-[#1F1A17] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {auth.user?.avatarUrl && (
                <span className="w-6 h-6 rounded-full overflow-hidden border border-[#2F4F3E]/30 bg-[#EFEAE2] shrink-0">
                  <SafeImage
                    src={auth.user.avatarUrl}
                    alt={auth.user.name}
                    className="w-full h-full object-cover"
                  />
                </span>
              )}
              <span>{auth.user ? auth.user.name.split(' ')[0] : 'حسابي'}</span>
            </button>
          </nav>

          {/* Zone 3: Notifications + Theme Toggle + Cart + Mobile Menu */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <NotificationCenter
              notifications={notifications}
              browserPermission={browserPermission}
              soundEnabled={soundEnabled}
              onEnableBrowserNotifications={handleEnableBrowserNotifications}
              onTestPush={handleTestBackgroundPush}
              onToggleSound={handleToggleNotificationSound}
              onMarkAllRead={handleMarkAllNotificationsRead}
              onClearAll={handleClearNotifications}
              onSelectNotification={handleSelectNotification}
            />
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="hidden md:flex w-10 h-10 items-center justify-center rounded-xl text-[#1F1A17] border border-[#E7E2DA] bg-white hover:bg-[#EFEAE2] transition-colors cursor-pointer shrink-0"
              aria-label="مشاركة المتجر"
              title="مشاركة المتجر"
            >
              <Share2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={toggleDarkMode}
              className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center rounded-xl text-[#1F1A17] border border-[#E7E2DA] bg-white hover:bg-[#EFEAE2] transition-colors cursor-pointer shrink-0"
              aria-label={darkMode ? 'تفعيل الوضع الفاتح' : 'تفعيل الوضع الليلي'}
              title={darkMode ? 'الوضع الفاتح' : 'الوضع الليلي'}
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              aria-label={`السلة (${cartCount})`}
              className="inline-flex items-center gap-1.5 sm:gap-2 h-9 sm:min-h-[40px] px-2.5 sm:px-4 text-xs font-semibold text-white bg-[#2F4F3E] hover:bg-[#1F1A17] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-sm"
            >
              <ShoppingBag className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">السلة</span>
              <span className="font-mono tabular-nums">({cartCount})</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((p) => !p)}
              className="md:hidden w-9 h-9 flex items-center justify-center rounded-xl text-[#1F1A17] border border-[#E7E2DA] bg-white hover:bg-[#EFEAE2] transition-colors cursor-pointer shrink-0"
              aria-label="القائمة"
              title="القائمة والإعدادات"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Nav Menu */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-[#E7E2DA] bg-[#FAF8F5] px-4 py-3 flex flex-col gap-1 text-sm font-medium">
            <button
              type="button"
              onClick={goToCatalog}
              className="text-right py-2.5 px-2 rounded-lg hover:bg-[#EFEAE2]"
            >
              المتجر
            </button>
            <button
              type="button"
              onClick={goToCustomSection}
              className="text-right py-2.5 px-2 rounded-lg hover:bg-[#EFEAE2]"
            >
              تفصيل خاص
            </button>
            <button
              type="button"
              onClick={() => {
                setView('orders');
                setMobileMenuOpen(false);
              }}
              className="text-right py-2.5 px-2 rounded-lg hover:bg-[#EFEAE2]"
            >
              طلباتي
            </button>
            {!hideAdminEntry && (
              <button
                type="button"
                onClick={() => {
                  setView('admin');
                  setMobileMenuOpen(false);
                }}
                className="text-right py-2.5 px-2 rounded-lg hover:bg-[#EFEAE2] text-[#2F4F3E]"
              >
                إدارة المتجر والصور
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setAccountOpen(true);
                setMobileMenuOpen(false);
              }}
              className="text-right py-2.5 px-2 rounded-lg hover:bg-[#EFEAE2]"
            >
              {auth.user ? `حسابي (${auth.user.name})` : 'تسجيل الدخول / حسابي'}
            </button>
            <button
              type="button"
              onClick={() => {
                setShareOpen(true);
                setMobileMenuOpen(false);
              }}
              className="text-right py-2.5 px-2 rounded-lg hover:bg-[#EFEAE2] inline-flex items-center gap-2 text-[#2F4F3E] border-t border-[#E7E2DA] mt-1 pt-3"
            >
              <Share2 className="w-4 h-4 shrink-0" />
              <span>مشاركة المتجر</span>
            </button>
          </div>
        )}
      </header>

      <main className="flex-1">
        {view === 'admin' && (
          <AdminDashboard
            auth={auth}
            onOpenAuth={() => setAccountOpen(true)}
            onStoreChanged={fetchProductsAndSettings}
          />
        )}

        {view === 'orders' && (
          <section className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 space-y-10">
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#1F1A17] mb-2">
                طلباتي
              </h1>
              <p className="text-sm text-[#655A52]">
                تابعي حالة مشترياتك وطلبات التفصيل الخاص في مكان واحد.
              </p>
            </div>

            {!auth.user ? (
              <div className="bg-white border border-[#E7E2DA] rounded-2xl p-10 text-center">
                <p className="text-sm text-[#655A52] mb-4">
                  سجّلي الدخول لعرض طلباتك السابقة المرتبطة بحسابك.
                </p>
                <button
                  type="button"
                  onClick={() => setAccountOpen(true)}
                  className="min-h-[44px] px-6 py-2.5 text-sm font-semibold text-white bg-[#2F4F3E] rounded-lg cursor-pointer"
                >
                  تسجيل الدخول
                </button>
              </div>
            ) : (
              <div className="space-y-8">
                <div className="space-y-3">
                  <h2 className="font-display text-lg font-bold text-[#1F1A17]">
                    طلبات المتجر ({myOrders.length})
                  </h2>
                  {myOrders.length === 0 ? (
                    <p className="text-sm text-[#655A52]">لا توجد طلبات مسجلة بعد.</p>
                  ) : (
                    myOrders.map((order) => (
                      <div
                        key={order.id}
                        className="bg-white border border-[#E7E2DA] rounded-xl p-5 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-semibold text-[#1F1A17]">
                              {order.orderNumber}
                            </span>
                            <span className="text-[#D8D1C7]">·</span>
                            <span className="text-[#2F4F3E] font-medium">
                              {getOrderStatusLabel(order.status)}
                            </span>
                          </div>
                          <span className="font-mono font-semibold tabular-nums">
                            {formatEGP(order.total)}
                          </span>
                        </div>
                        <p className="text-xs text-[#655A52]">
                          {getPaymentMethodLabel(order.paymentMethod)} · {order.city} —{' '}
                          {order.address}
                        </p>
                      </div>
                    ))
                  )}
                </div>

                <div className="space-y-3 pt-6 border-t border-[#E7E2DA]">
                  <h2 className="font-display text-lg font-bold text-[#1F1A17]">
                    طلبات التفصيل والبيع ({myCraftRequests.length})
                  </h2>
                  {myCraftRequests.length === 0 ? (
                    <p className="text-sm text-[#655A52]">لا توجد طلبات تفصيل خاص بعد.</p>
                  ) : (
                    myCraftRequests.map((req) => (
                      <div
                        key={req.id}
                        className="bg-white border border-[#E7E2DA] rounded-xl p-5 flex gap-4"
                      >
                        {req.referenceImageUrl && (
                          <div className="w-20 h-20 rounded-lg overflow-hidden bg-[#EFEAE2] shrink-0">
                            <SafeImage
                              src={req.referenceImageUrl}
                              alt={req.itemType}
                              className="w-full h-full object-cover"
                            />
                          </div>
                        )}
                        <div className="space-y-1">
                          <div className="text-xs text-[#655A52] flex items-center gap-2">
                            <span className="font-mono font-semibold text-[#1F1A17]">
                              {req.requestNumber}
                            </span>
                            <span>·</span>
                            <span>{getCraftStatusLabel(req.status)}</span>
                          </div>
                          <h3 className="text-sm font-bold text-[#1F1A17]">{req.itemType}</h3>
                          {req.quotePrice !== null && (
                            <p className="text-xs font-medium text-[#2F4F3E] font-mono tabular-nums">
                              التسعير المقترح: {formatEGP(req.quotePrice)}
                            </p>
                          )}
                          {req.adminReply && (
                            <p className="text-xs text-[#4E453E]">{req.adminReply}</p>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </section>
        )}

        {view === 'store' && (
          <>
            {/* Hero Section — modern luxury editorial showcase */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 sm:pt-14 pb-14">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
                <div className="lg:col-span-6 flex flex-col justify-center py-2">
                  <div className="inline-flex items-center gap-3 mb-4">
                    <span className="w-10 h-px bg-[#2F4F3E]" aria-hidden="true" />
                    <span className="text-xs font-semibold text-[#2F4F3E]">
                      صناعة يدوية متقنة · شحن لجميع المحافظات
                    </span>
                  </div>
                  <h1 className="font-display text-3xl sm:text-4xl lg:text-[2.95rem] font-bold leading-[1.22] text-[#1F1A17] mb-5">
                    قطع كروشيه مصنوعة يدوياً تدوم معك كل يوم
                  </h1>
                  <p className="text-sm sm:text-base leading-relaxed text-[#655A52] mb-8 max-w-md">
                    شنط عملية، كارديجانات دافئة، أميجورومي وهدايا، ديكور منزلي وخيوط قطن طبيعية، مع إمكانية التفصيل الخاص على مقاسك ولونك.
                  </p>
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={goToCatalog}
                      className="min-h-[48px] px-7 py-2.5 text-sm font-semibold text-white bg-[#2F4F3E] hover:bg-[#1F1A17] rounded-xl transition-all duration-200 cursor-pointer shadow-[0_12px_28px_-12px_rgba(143,100,29,0.55)]"
                    >
                      تصفحي التشكيلة
                    </button>
                    <button
                      type="button"
                      onClick={goToCustomSection}
                      className="min-h-[48px] px-7 py-2.5 text-sm font-medium text-[#1F1A17] border border-[#D8D1C7] hover:border-[#2F4F3E] hover:text-[#2F4F3E] rounded-xl transition-colors cursor-pointer"
                    >
                      اطلبي تفصيل خاص
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-6">
                  <div className="aspect-[688/540] w-full rounded-3xl overflow-hidden bg-[#2b1d15] ring-1 ring-[#C9A04A]/30 shadow-[0_28px_65px_-24px_rgba(27,21,17,0.42)]">
                    <SafeImage
                      src={HERO_IMAGE_URL}
                      alt="شعار Ayse Crochet الذهبي المحفور على الخشب"
                      className="w-full h-full object-cover"
                    />
                  </div>
                </div>
              </div>

              <div className="mt-12 pt-8 border-t border-[#E7E2DA] grid grid-cols-2 lg:grid-cols-4 gap-6 sm:gap-8 text-sm">
                <div>
                  <div className="font-semibold text-[#1F1A17]">خامات قطن طبيعية</div>
                  <div className="text-xs text-[#655A52] mt-1.5 leading-relaxed">
                    خيوط ناعمة ومتينة قابلة للغسيل
                  </div>
                </div>
                <div>
                  <div className="font-semibold text-[#1F1A17]">تفصيل حسب الطلب</div>
                  <div className="text-xs text-[#655A52] mt-1.5 leading-relaxed">
                    أرفقي صورتك من المعرض مباشرة
                  </div>
                </div>
                <div>
                  <div className="font-semibold text-[#1F1A17]">طرق دفع مرنة</div>
                  <div className="text-xs text-[#655A52] mt-1.5 leading-relaxed">
                    عند الاستلام أو فودافون واتصالات كاش
                  </div>
                </div>
                <div>
                  <div className="font-semibold text-[#1F1A17]">شحن مجاني</div>
                  <div className="text-xs text-[#655A52] mt-1.5 leading-relaxed tabular-nums">
                    للطلبات فوق {formatEGP(settings.freeShippingThreshold)}
                  </div>
                </div>
              </div>
            </section>

            {/* Featured Collection Grid */}
            <section
              id="catalog"
              className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 border-t border-[#E7E2DA]"
            >
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-5 mb-8">
                <div>
                  <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#1F1A17] mb-1.5">
                    المعروضات والقطع الجاهزة
                  </h2>
                  <p className="text-sm text-[#655A52] tabular-nums">
                    {filteredProducts.length} قطعة متاحة حالياً
                  </p>
                </div>

                <div className="relative w-full md:w-80">
                  <Search className="w-4 h-4 text-[#8A7F76] absolute top-1/2 -translate-y-1/2 right-3.5 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="ابحثي بالاسم أو اللون أو الخامة..."
                    className="w-full min-h-[44px] pr-10 pl-4 py-2 text-sm bg-white border border-[#D8D1C7] rounded-xl transition-colors"
                  />
                </div>
              </div>

              {/* Interactive Category Filter Controls */}
              <div className="flex items-center gap-2 overflow-x-auto pb-2 mb-9">
                {CATEGORY_OPTIONS.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategoryFilter(cat.id)}
                    className={`min-h-[40px] px-4 py-2 text-sm font-medium rounded-xl whitespace-nowrap shrink-0 transition-all duration-200 cursor-pointer ${
                      categoryFilter === cat.id
                        ? 'bg-[#1F1A17] text-white shadow-xs'
                        : 'bg-[#EFEAE2]/70 text-[#655A52] hover:text-[#1F1A17] hover:bg-[#EFEAE2]'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              {loadingProducts ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4 lg:gap-5">
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <div
                      key={n}
                      className="bg-white border border-[#E7E2DA]/80 rounded-2xl overflow-hidden animate-pulse"
                    >
                      <div className="aspect-square bg-[#EFEAE2]" />
                      <div className="p-2.5 sm:p-3 space-y-2">
                        <div className="h-3 w-16 bg-[#EFEAE2] rounded" />
                        <div className="h-3.5 w-full bg-[#EFEAE2] rounded" />
                        <div className="h-8 w-full bg-[#EFEAE2] rounded-xl mt-2" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : filteredProducts.length === 0 ? (
                <div className="text-center py-16 bg-white border border-[#E7E2DA] rounded-3xl">
                  <p className="text-sm text-[#655A52] mb-4">
                    لا توجد قطع مطابقة لبحثك حالياً.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setCategoryFilter('all');
                      setSearchQuery('');
                    }}
                    className="min-h-[42px] px-6 py-2 text-xs font-semibold text-white bg-[#2F4F3E] hover:bg-[#1F1A17] rounded-xl cursor-pointer transition-colors"
                  >
                    عرض جميع المنتجات
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4 lg:gap-5">
                  {filteredProducts.map((product) => {
                    const imgs = getProductImages(product);
                    return (
                      <article
                        key={product.id}
                        className="group bg-white border border-[#E7E2DA]/80 rounded-2xl overflow-hidden flex flex-col transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_14px_30px_-18px_rgba(28,22,20,0.28)]"
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedProduct(product)}
                          className="relative aspect-square overflow-hidden bg-[#EFEAE2] text-right cursor-pointer block w-full shrink-0"
                        >
                          <SafeImage
                            src={product.imageUrl}
                            alt={product.name}
                            className="w-full h-full object-cover transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.04]"
                          />
                        </button>

                        <div className="p-2.5 sm:p-3 flex flex-col flex-1">
                          <div className="text-[10px] sm:text-[11px] text-[#655A52] flex items-center gap-1 truncate mb-0.5">
                            <span className="truncate">{getCategoryLabel(product.category)}</span>
                            <span aria-hidden="true">·</span>
                            <span className="shrink-0">{getAvailabilityLabel(product.availability)}</span>
                            {imgs.length > 1 && (
                              <>
                                <span aria-hidden="true" className="hidden sm:inline">·</span>
                                <span className="hidden sm:inline tabular-nums shrink-0">{imgs.length} صور</span>
                              </>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => setSelectedProduct(product)}
                            className="text-right cursor-pointer"
                          >
                            <h3 className="font-display text-xs sm:text-[13px] font-bold leading-snug text-[#1F1A17] group-hover:text-[#2F4F3E] transition-colors line-clamp-2 min-h-[2.4em]">
                              {product.name}
                            </h3>
                          </button>

                          <div className="mt-auto pt-2 flex flex-col gap-2">
                            <div className="flex flex-wrap items-baseline gap-1.5">
                              <span className="font-mono text-xs sm:text-[13px] font-semibold text-[#1F1A17] tabular-nums">
                                {formatEGP(product.price)}
                              </span>
                              {product.originalPrice && product.originalPrice > product.price && (
                                <span className="font-mono text-[10px] sm:text-[11px] text-[#8A7F76] line-through tabular-nums">
                                  {formatEGP(product.originalPrice)}
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => addToCart(product, 1)}
                              className="w-full min-h-[34px] px-2.5 py-1 text-[11px] sm:text-xs font-semibold text-[#1F1A17] border border-[#D8D1C7] hover:bg-[#2F4F3E] hover:border-[#2F4F3E] hover:text-white rounded-xl transition-all duration-200 whitespace-nowrap cursor-pointer"
                            >
                              أضيفي للسلة
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Editorial Brand Signature Band — full transparent logo printed cleanly onto the canvas */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-16 border-t border-[#E7E2DA]">
              <div className="flex flex-col items-center text-center gap-4">
                <BrandLogo
                  variant="full"
                  className="h-32 sm:h-40 w-auto mx-auto"
                  alt="AY SE Handmade Crochet"
                />
                <p className="text-sm text-[#655A52] max-w-md leading-relaxed">
                  كل غرزة تُحاك باليد بعناية وذوق هادئ، بخامات قطن مختارة لتصلكِ قطعة فريدة تشبهك.
                </p>
              </div>
            </section>

            {/* Custom Order & Sell Piece Section */}
            <CustomOrderSection
              user={auth.user}
              customerLocation={customerLocation}
              onLocationCaptured={setCustomerLocation}
              onRequireAuth={() => setAccountOpen(true)}
              onCreated={(req) => {
                setMyCraftRequests((prev) => [req, ...prev]);
              }}
            />
          </>
        )}
      </main>

      {/* Clean Modern Footer */}
      <footer className="border-t border-[#E7E2DA] bg-[#FAF8F5] py-12 mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-7">
          <div className="flex flex-col items-center text-center gap-5">
            <button
              type="button"
              onClick={() => {
                setView('store');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="cursor-pointer transition-opacity hover:opacity-85"
              aria-label="AY SE Crochet"
            >
              <BrandLogo variant="full" className="h-24 w-auto mx-auto" />
            </button>

            <div className="flex flex-wrap items-center justify-center gap-6 text-xs font-medium text-[#655A52]">
              <button
                type="button"
                onClick={goToCatalog}
                className="nav-link-underline hover:text-[#1F1A17] cursor-pointer"
              >
                المتجر
              </button>
              <button
                type="button"
                onClick={goToCustomSection}
                className="nav-link-underline hover:text-[#1F1A17] cursor-pointer"
              >
                تفصيل خاص
              </button>
              <button
                type="button"
                onClick={() => setView('orders')}
                className="nav-link-underline hover:text-[#1F1A17] cursor-pointer"
              >
                طلباتي
              </button>
              {!hideAdminEntry && (
                <button
                  type="button"
                  onClick={() => setView('admin')}
                  className="nav-link-underline hover:text-[#1F1A17] cursor-pointer"
                >
                  لوحة الإدارة والصور
                </button>
              )}
              <button
                type="button"
                onClick={() => setShareOpen(true)}
                className="nav-link-underline hover:text-[#1F1A17] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5 shrink-0" />
                <span>مشاركة المتجر</span>
              </button>
            </div>
          </div>

          {(() => {
            const whatsappHref = buildWhatsAppHref(
              settings.whatsappNumber,
              buildCustomerInquiryWhatsAppMessage(auth.user, customerLocation)
            );
            const whatsappChannelHref = normalizeSocialUrl(
              settings.whatsappChannelUrl !== undefined
                ? settings.whatsappChannelUrl
                : DEFAULT_WHATSAPP_CHANNEL_URL
            );
            const facebookHref = normalizeSocialUrl(settings.facebookUrl);
            const instagramHref = normalizeSocialUrl(settings.instagramUrl);
            const youtubeHref = normalizeSocialUrl(settings.youtubeUrl);

            const socialLinks = [
              whatsappHref
                ? {
                    key: 'whatsapp',
                    label: 'واتساب',
                    href: whatsappHref,
                    icon: (
                      <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                        <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.25-1.38a9.86 9.86 0 0 0 4.79 1.22h.01c5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0 0 12.04 2zm5.79 14.11c-.24.68-1.42 1.31-1.95 1.39-.5.07-1.13.1-1.83-.12-.42-.13-.97-.31-1.66-.61-2.92-1.26-4.83-4.2-4.97-4.39-.14-.19-1.18-1.57-1.18-3 0-1.43.75-2.13 1.02-2.42.27-.29.58-.36.77-.36.19 0 .39 0 .56.01.18.01.42-.07.66.5.24.58.83 2.02.9 2.17.07.14.12.31.02.5-.1.19-.14.31-.29.48-.14.17-.3.38-.43.51-.14.14-.29.3-.13.58.17.29.75 1.24 1.61 2 .17.15 1.11.98 1.98 1.26.29.1.46.08.63-.1.17-.19.72-.84.91-1.13.19-.29.39-.24.65-.14.27.1 1.69.8 1.98.94.29.14.48.22.55.34.07.12.07.7-.17 1.38z" />
                      </svg>
                    ),
                  }
                : null,
              whatsappChannelHref
                ? {
                    key: 'whatsapp_channel',
                    label: 'قناة واتساب',
                    href: whatsappChannelHref,
                    icon: (
                      <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="m3 11 18-5v12L3 14v-3z" />
                        <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
                      </svg>
                    ),
                  }
                : null,
              facebookHref
                ? {
                    key: 'facebook',
                    label: 'فيسبوك',
                    href: facebookHref,
                    icon: (
                      <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                        <path d="M13.5 22v-8h2.7l.4-3h-3.1V9.1c0-.87.24-1.46 1.49-1.46H17V4.9c-.3-.04-1.3-.13-2.48-.13-2.45 0-4.12 1.5-4.12 4.24V11H7.7v3h2.7v8h3.1z" />
                      </svg>
                    ),
                  }
                : null,
              instagramHref
                ? {
                    key: 'instagram',
                    label: 'إنستجرام',
                    href: instagramHref,
                    icon: (
                      <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
                        <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                        <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
                      </svg>
                    ),
                  }
                : null,
              youtubeHref
                ? {
                    key: 'youtube',
                    label: 'يوتيوب',
                    href: youtubeHref,
                    icon: (
                      <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                        <path d="M23.5 6.2a3.02 3.02 0 0 0-2.12-2.14C19.5 3.55 12 3.55 12 3.55s-7.5 0-9.38.51A3.02 3.02 0 0 0 .5 6.2 31.3 31.3 0 0 0 0 12a31.3 31.3 0 0 0 .5 5.8 3.02 3.02 0 0 0 2.12 2.14c1.88.51 9.38.51 9.38.51s7.5 0 9.38-.51a3.02 3.02 0 0 0 2.12-2.14A31.3 31.3 0 0 0 24 12a31.3 31.3 0 0 0-.5-5.8zM9.6 15.6V8.4l6.24 3.6-6.24 3.6z" />
                      </svg>
                    ),
                  }
                : null,
            ].filter((item): item is NonNullable<typeof item> => item !== null);

            if (socialLinks.length === 0) return null;

            return (
              <div className="pt-5 border-t border-[#E7E2DA] flex flex-wrap items-center justify-center gap-2.5">
                {socialLinks.map((social) => (
                  <a
                    key={social.key}
                    href={social.href}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={social.label}
                    className="inline-flex items-center gap-2 min-h-[40px] px-4 py-1.5 rounded-xl border border-[#E7E2DA] bg-white text-xs font-medium text-[#1F1A17] hover:border-[#2F4F3E] hover:text-[#2F4F3E] transition-colors"
                  >
                    {social.icon}
                    <span>{social.label}</span>
                  </a>
                ))}
              </div>
            );
          })()}

          <p className="text-center text-[11px] text-[#8A7F76]">
            © {new Date().getFullYear()} AY SE Crochet — جميع الحقوق محفوظة
          </p>
        </div>
      </footer>

      {/* Modals & Drawers */}
      <ProductDetailModal
        product={selectedProduct}
        onClose={() => setSelectedProduct(null)}
        onAddToCart={addToCart}
      />

      <CartDrawer
        open={cartOpen}
        items={cart}
        settings={settings}
        user={auth.user}
        customerLocation={customerLocation}
        onLocationCaptured={setCustomerLocation}
        onClose={() => setCartOpen(false)}
        onRequireAuth={() => setAccountOpen(true)}
        onUpdateQty={updateCartQty}
        onRemoveItem={removeCartItem}
        onOrderCreated={(order) => {
          setCart([]);
          setMyOrders((prev) => [order, ...prev]);
        }}
      />

      <AccountModal
        open={accountOpen}
        auth={auth}
        hideAdminHint={hideAdminEntry}
        ordersCount={myOrders.length}
        craftRequestsCount={myCraftRequests.length}
        onClose={() => setAccountOpen(false)}
        onAuthUpdated={fetchAuth}
        onOpenAdmin={() => setView('admin')}
        onOpenOrders={() => {
          setAccountOpen(false);
          setView('orders');
        }}
      />

      <ShareModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        onToast={showToast}
      />

      {/* Site Update Confirmation Banner (shown only after a real publish/update) */}
      {siteUpdateNotice && (
        <div
          role="status"
          className="fixed bottom-5 right-5 left-5 sm:left-auto sm:max-w-md z-50 bg-[#2F4F3E] text-white rounded-xl shadow-xl px-4 py-3 flex items-center justify-between gap-3 border border-white/15"
        >
          <div className="flex items-center gap-2.5 text-sm font-medium">
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            <span>
              {siteUpdateNotice === 'available'
                ? 'تم تحديث الويب سايت — اضغط للتحديث الآن'
                : 'تم تحديث الويب سايت'}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {siteUpdateNotice === 'available' && (
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex items-center gap-1 min-h-[34px] px-3 py-1 text-xs font-semibold bg-white text-[#1F1A17] hover:bg-[#EFEAE2] rounded-lg cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>تحديث</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setSiteUpdateNotice(null)}
              className="w-8 h-8 rounded-lg hover:bg-white/15 flex items-center justify-center cursor-pointer"
              aria-label="إغلاق الإشعار"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Non-intrusive Cart Feedback Toast */}
      {toast && (
        <div
          role="status"
          className={`fixed left-1/2 -translate-x-1/2 z-50 bg-[#1F1A17] text-white text-xs font-medium px-4 py-2.5 rounded-lg shadow-lg whitespace-nowrap ${
            siteUpdateNotice ? 'bottom-20' : 'bottom-5'
          }`}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
