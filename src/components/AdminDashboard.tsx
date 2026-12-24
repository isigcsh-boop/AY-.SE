import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import {
  Download,
  ExternalLink,
  ImagePlus,
  Loader2,
  LogOut,
  MapPin,
  Pencil,
  Plus,
  Search,
  Smartphone,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  DEFAULT_WHATSAPP_CHANNEL_URL,
  formatEGP,
  getAvailabilityLabel,
  getCategoryLabel,
  getCraftStatusLabel,
  getOrderStatusLabel,
  getPaymentMethodLabel,
  getProductImages,
  type AdminUserSummary,
  type AuthState,
  type AuthorizedAdminDeviceSummary,
  type Availability,
  type CategoryId,
  type CraftRequest,
  type CraftStatus,
  type Order,
  type OrderStatus,
  type Product,
  type StoreSettings,
  type UploadedMedia,
} from '../types.ts';
import { collection, limit, onSnapshot, query } from 'firebase/firestore';
import { db } from '../firebase.ts';
import {
  clearStoreDataInCloud,
  deleteAdminMediaInCloud,
  deleteCraftRequestInCloud,
  deleteOrderInCloud,
  deleteProductInCloud,
  exportBackupFromCloud,
  forceLogoutAllCustomersInCloud,
  forceLogoutUserInCloud,
  getStoreSettings,
  listAdminDevices,
  listAdminMedia,
  listAllCraftRequests,
  listAllOrders,
  listAllUsers,
  listProducts,
  MAX_ADMIN_DEVICES,
  renameAdminDeviceInCloud,
  restoreBackupToCloud,
  revokeAdminDeviceInCloud,
  saveProductInCloud,
  saveStoreSettingsInCloud,
  updateCraftRequestInCloud,
  updateOrderStatusInCloud,
  uploadMediaToCloud,
} from '../services/cloudStore.ts';
import { GalleryImagePicker } from './GalleryImagePicker.tsx';
import { SafeImage } from './SafeImage.tsx';

interface AdminDashboardProps {
  auth: AuthState;
  onOpenAuth: () => void;
  onStoreChanged: () => Promise<void>;
}

type AdminTab =
  | 'overview'
  | 'products'
  | 'gallery'
  | 'users'
  | 'orders'
  | 'requests'
  | 'payments'
  | 'security';

function formatDateTime(iso: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('ar-EG', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

interface ProductFormState {
  id: string;
  name: string;
  category: CategoryId;
  availability: Availability;
  price: string;
  originalPrice: string;
  stock: string;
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

const EMPTY_FORM: ProductFormState = {
  id: '',
  name: '',
  category: 'bags',
  availability: 'ready',
  price: '',
  originalPrice: '',
  stock: '5',
  material: 'خيط قطن طبيعي',
  size: 'مقاس موحد',
  color: '',
  prepTime: 'جاهز للشحن الفوري',
  careInstructions: 'غسيل يدوي لطيف بماء بارد',
  description: '',
  imageUrl: '',
  galleryImages: [],
  featured: false,
};

export function AdminDashboard({ auth, onOpenAuth, onStoreChanged }: AdminDashboardProps) {
  const galleryFileRef = useRef<HTMLInputElement | null>(null);
  const [activeTab, setActiveTab] = useState<AdminTab>('products');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [stats, setStats] = useState({
    productsCount: 0,
    mediaCount: 0,
    ordersCount: 0,
    pendingOrdersCount: 0,
    craftRequestsCount: 0,
    usersCount: 0,
    activeSessionsCount: 0,
    adminDevicesCount: 0,
    revenue: 0,
  });
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [adminDevices, setAdminDevices] = useState<AuthorizedAdminDeviceSummary[]>([]);
  const [maxAdminDevices, setMaxAdminDevices] = useState(2);
  const [userSearch, setUserSearch] = useState('');
  const [loggingOutUserId, setLoggingOutUserId] = useState<string | null>(null);
  const [confirmLogoutAll, setConfirmLogoutAll] = useState(false);
  const [loggingOutAll, setLoggingOutAll] = useState(false);

  // Admin devices management
  const [editingDeviceId, setEditingDeviceId] = useState<string | null>(null);
  const [deviceLabelDraft, setDeviceLabelDraft] = useState('');
  const [deviceBusyId, setDeviceBusyId] = useState<string | null>(null);
  const [confirmRevokeDeviceId, setConfirmRevokeDeviceId] = useState<string | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [media, setMedia] = useState<UploadedMedia[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [craftRequests, setCraftRequests] = useState<CraftRequest[]>([]);
  const [settings, setSettings] = useState<StoreSettings>({
    whatsappNumber: '',
    whatsappChannelUrl: DEFAULT_WHATSAPP_CHANNEL_URL,
    vodafoneCashNumber: '',
    etisalatCashNumber: '',
    shippingFee: 55,
    freeShippingThreshold: 1200,
    facebookUrl: '',
    instagramUrl: '',
    youtubeUrl: '',
  });

  // Product modal
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM);
  const [savingProduct, setSavingProduct] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmCancelOrderId, setConfirmCancelOrderId] = useState<string | null>(null);
  const [deletingOrderId, setDeletingOrderId] = useState<string | null>(null);
  const [confirmDeleteCraftId, setConfirmDeleteCraftId] = useState<string | null>(null);
  const [deletingCraftId, setDeletingCraftId] = useState<string | null>(null);

  // Bulk gallery upload
  const [uploadingGallery, setUploadingGallery] = useState(false);

  // Craft request draft replies
  const [craftDrafts, setCraftDrafts] = useState<
    Record<string, { status: CraftStatus; quotePrice: string; adminReply: string }>
  >({});

  // Clear store data confirmation
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);

  // Catalog backup & restore
  const restoreFileRef = useRef<HTMLInputElement | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [restoreBusy, setRestoreBusy] = useState(false);

  const loadOverview = useCallback(
    async (silent = false) => {
      if (!auth.user || auth.user.role !== 'admin' || !auth.isAuthorizedAdminDevice) return;
      if (!silent) {
        setLoading(true);
        setError('');
      }
      try {
        const [
          nextProducts,
          nextMedia,
          nextOrders,
          nextRequests,
          nextUsers,
          nextDevices,
          nextSettings,
        ] = await Promise.all([
          listProducts(),
          listAdminMedia(),
          listAllOrders(),
          listAllCraftRequests(),
          listAllUsers(),
          listAdminDevices(),
          getStoreSettings(),
        ]);
        const revenue = nextOrders
          .filter((o) => o.status !== 'cancelled')
          .reduce((sum, o) => sum + Number(o.total || 0), 0);
        const pendingOrdersCount = nextOrders.filter((o) => o.status === 'pending').length;
        const activeSessionsCount = nextUsers.filter((u) => u.isOnline).length;
        setStats({
          productsCount: nextProducts.length,
          mediaCount: nextMedia.length,
          ordersCount: nextOrders.length,
          pendingOrdersCount,
          craftRequestsCount: nextRequests.length,
          usersCount: nextUsers.length,
          activeSessionsCount,
          adminDevicesCount: nextDevices.length,
          revenue,
        });
        setUsers(nextUsers);
        setAdminDevices(nextDevices);
        setMaxAdminDevices(MAX_ADMIN_DEVICES);
        setProducts(nextProducts);
        setMedia(nextMedia);
        setOrders(nextOrders);
        setCraftRequests(nextRequests);
        setSettings(nextSettings);
      } catch (err) {
        if (!silent) {
          setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات الإدارة.');
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [auth.user, auth.isAuthorizedAdminDevice]
  );

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (!auth.user || auth.user.role !== 'admin' || !auth.isAuthorizedAdminDevice) return;
    const unsubs = [
      onSnapshot(query(collection(db, 'orders'), limit(200)), () => void loadOverview(true)),
      onSnapshot(query(collection(db, 'craft_requests'), limit(200)), () => void loadOverview(true)),
      onSnapshot(query(collection(db, 'users'), limit(300)), () => void loadOverview(true)),
      onSnapshot(query(collection(db, 'admin_devices'), limit(10)), () => void loadOverview(true)),
    ];
    return () => {
      for (const unsub of unsubs) unsub();
    };
  }, [auth.user, auth.isAuthorizedAdminDevice, loadOverview]);

  if (!auth.user || auth.user.role !== 'admin' || !auth.isAuthorizedAdminDevice) {
    return (
      <section className="max-w-xl mx-auto px-4 py-16 text-center">
        <h1 className="font-display text-2xl font-bold text-[#1F1A17] mb-2">
          تسجيل دخول الإدارة
        </h1>
        <p className="text-sm text-[#655A52] mb-6 leading-relaxed">
          سجّلي الدخول بحساب جوجل الخاص بالإدارة من جهاز مصرح به لفتح لوحة التحكم وإدارة المنتجات وصور المعرض.
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="min-h-[44px] px-6 py-2.5 text-sm font-semibold text-white bg-[#2F4F3E] hover:bg-[#1F1A17] rounded-lg cursor-pointer"
        >
          تسجيل دخول الأدمن
        </button>
      </section>
    );
  }

  const openEditProduct = (product: Product) => {
    const imgs = getProductImages(product);
    setForm({
      id: product.id,
      name: product.name,
      category: product.category,
      availability: product.availability,
      price: String(product.price),
      originalPrice: product.originalPrice ? String(product.originalPrice) : '',
      stock: String(product.stock),
      material: product.material,
      size: product.size,
      color: product.color,
      prepTime: product.prepTime,
      careInstructions: product.careInstructions,
      description: product.description,
      imageUrl: product.imageUrl,
      galleryImages: imgs,
      featured: Boolean(product.featured),
    });
    setModalOpen(true);
  };

  const openNewProduct = () => {
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const handleSaveProduct = async (e: FormEvent) => {
    e.preventDefault();
    setSavingProduct(true);
    setError('');
    setNotice('');
    try {
      const payload = {
        name: form.name.trim(),
        category: form.category,
        availability: form.availability,
        price: Number(form.price),
        originalPrice: form.originalPrice ? Number(form.originalPrice) : undefined,
        stock: Number(form.stock),
        material: form.material.trim(),
        size: form.size.trim(),
        color: form.color.trim(),
        prepTime: form.prepTime.trim(),
        careInstructions: form.careInstructions.trim(),
        description: form.description.trim(),
        imageUrl: form.imageUrl.trim(),
        galleryImages: form.galleryImages,
        featured: form.featured,
      };
      await saveProductInCloud(form.id || null, payload);
      setNotice(
        form.id
          ? 'تم تحديث الويب سايت — تم حفظ تعديلات القطعة وصورها بشكل دائم.'
          : 'تم تحديث الويب سايت — تمت إضافة القطعة الجديدة وصورها بشكل دائم.'
      );
      setModalOpen(false);
      setForm(EMPTY_FORM);
      await Promise.all([onStoreChanged(), loadOverview(true)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ القطعة.');
    } finally {
      setSavingProduct(false);
    }
  };

  const handleDeleteProduct = async (id: string) => {
    setError('');
    try {
      await deleteProductInCloud(id);
      setConfirmDeleteId(null);
      await Promise.all([onStoreChanged(), loadOverview(true)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف القطعة.');
    }
  };

  const handleMediaUploaded = (item: UploadedMedia) => {
    setMedia((prev) => [item, ...prev.filter((m) => m.id !== item.id)]);
    setStats((prev) => ({ ...prev, mediaCount: prev.mediaCount + 1 }));
  };

  const handleMediaDeleted = async (mediaId: string) => {
    await deleteAdminMediaInCloud(mediaId);
    setMedia((prev) => prev.filter((m) => m.id !== mediaId));
    setStats((prev) => ({ ...prev, mediaCount: Math.max(0, prev.mediaCount - 1) }));
  };

  const handleBulkGalleryUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || !auth.user) return;
    const ownerUid = auth.user.id;
    setUploadingGallery(true);
    setError('');
    setNotice('');
    try {
      let count = 0;
      for (const file of Array.from(files).slice(0, 12)) {
        const saved = await uploadMediaToCloud(file, ownerUid, false);
        handleMediaUploaded(saved);
        count += 1;
      }
      setNotice(`تم حفظ ${count} ${count === 1 ? 'صورة' : 'صور'} بشكل دائم في معرض المتجر.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر رفع بعض الصور.');
    } finally {
      setUploadingGallery(false);
      if (galleryFileRef.current) galleryFileRef.current.value = '';
    }
  };

  const handleUpdateOrderStatus = async (orderId: string, status: OrderStatus) => {
    setError('');
    setNotice('');
    if (status === 'cancelled') {
      setConfirmCancelOrderId(orderId);
      return;
    }
    setConfirmCancelOrderId((prev) => (prev === orderId ? null : prev));
    try {
      await updateOrderStatusInCloud(orderId, status);
      await loadOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث حالة الطلب.');
    }
  };

  const handleConfirmCancelAndDeleteOrder = async (order: Order) => {
    setDeletingOrderId(order.id);
    setError('');
    setNotice('');
    try {
      await deleteOrderInCloud(order.id);
      setConfirmCancelOrderId(null);
      setOrders((prev) => prev.filter((o) => o.id !== order.id));
      setNotice(`تم إلغاء وحذف الطلب ${order.orderNumber} نهائياً.`);
      await loadOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إلغاء وحذف الطلب.');
    } finally {
      setDeletingOrderId(null);
    }
  };

  const getCraftDraft = (req: CraftRequest) =>
    craftDrafts[req.id] || {
      status: req.status,
      quotePrice: req.quotePrice === null ? '' : String(req.quotePrice),
      adminReply: req.adminReply || '',
    };

  const handleSaveCraftReply = async (req: CraftRequest) => {
    const draft = getCraftDraft(req);
    setError('');
    try {
      await updateCraftRequestInCloud(req.id, {
        status: draft.status,
        quotePrice: draft.quotePrice === '' ? null : Number(draft.quotePrice),
        adminReply: draft.adminReply,
      });
      setNotice('تم تحديث الرد والتسعير بنجاح.');
      await loadOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث الطلب.');
    }
  };

  const handleConfirmDeleteCraftRequest = async (req: CraftRequest) => {
    setDeletingCraftId(req.id);
    setError('');
    setNotice('');
    try {
      await deleteCraftRequestInCloud(req.id);
      setConfirmDeleteCraftId(null);
      setCraftRequests((prev) => prev.filter((r) => r.id !== req.id));
      setCraftDrafts((prev) => {
        const next = { ...prev };
        delete next[req.id];
        return next;
      });
      setNotice(`تم حذف الطلب ${req.requestNumber} نهائياً.`);
      await loadOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف الطلب.');
    } finally {
      setDeletingCraftId(null);
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await saveStoreSettingsInCloud(settings);
      setNotice('تم تحديث الويب سايت — تم حفظ إعدادات التواصل والدفع والشحن بشكل دائم.');
      await onStoreChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ الإعدادات.');
    }
  };

  const handleClearStoreData = async () => {
    setClearingAll(true);
    setError('');
    setNotice('');
    try {
      await clearStoreDataInCloud();
      setConfirmClearAll(false);
      setNotice('تم مسح جميع المنتجات والصور والطلبات القديمة بنجاح.');
      await Promise.all([onStoreChanged(), loadOverview(true)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر مسح البيانات القديمة.');
    } finally {
      setClearingAll(false);
    }
  };

  const handleForceLogoutUser = async (target: AdminUserSummary) => {
    setLoggingOutUserId(target.id);
    setError('');
    setNotice('');
    try {
      await forceLogoutUserInCloud(target.id);
      setNotice(`تم تسجيل خروج «${target.name}» وإلغاء جلسته النشطة.`);
      await loadOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل خروج المستخدم.');
    } finally {
      setLoggingOutUserId(null);
    }
  };

  const handleLogoutAllCustomers = async () => {
    setLoggingOutAll(true);
    setError('');
    setNotice('');
    try {
      const count = await forceLogoutAllCustomersInCloud(users);
      setConfirmLogoutAll(false);
      setNotice(
        count > 0
          ? `تم تسجيل خروج جميع العملاء وإلغاء ${count} ${count === 1 ? 'جلسة' : 'جلسات'} نشطة.`
          : 'لا توجد جلسات عملاء نشطة حالياً.'
      );
      await loadOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل خروج العملاء.');
    } finally {
      setLoggingOutAll(false);
    }
  };

  const handleRenameDevice = async (deviceId: string) => {
    setDeviceBusyId(deviceId);
    setError('');
    setNotice('');
    try {
      await renameAdminDeviceInCloud(deviceId, deviceLabelDraft.trim());
      setEditingDeviceId(null);
      setDeviceLabelDraft('');
      setNotice('تم تحديث اسم جهاز الإدارة بنجاح.');
      await loadOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تعديل اسم الجهاز.');
    } finally {
      setDeviceBusyId(null);
    }
  };

  const handleRevokeDevice = async (device: AuthorizedAdminDeviceSummary) => {
    setDeviceBusyId(device.id);
    setError('');
    setNotice('');
    try {
      await revokeAdminDeviceInCloud(device.id);
      setConfirmRevokeDeviceId(null);
      setNotice(`تم إلغاء تصريح الجهاز «${device.label}» وتسجيل خروجه فوراً.`);
      await loadOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إزالة الجهاز.');
    } finally {
      setDeviceBusyId(null);
    }
  };

  const handleExportBackup = async () => {
    setBackupBusy(true);
    setError('');
    setNotice('');
    try {
      const data = await exportBackupFromCloud();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ayse-crochet-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setNotice('تم تحميل النسخة الاحتياطية للمنتجات والصور والإعدادات بنجاح.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تصدير النسخة الاحتياطية.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleImportBackup = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !auth.user) return;
    const ownerUid = auth.user.id;
    setRestoreBusy(true);
    setError('');
    setNotice('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      const restoredCount = await restoreBackupToCloud(parsed, ownerUid);
      setNotice(`تمت استعادة ${restoredCount} منتج بنجاح وحفظها بشكل دائم على السحابة.`);
      await Promise.all([onStoreChanged(), loadOverview(true)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ملف النسخة الاحتياطية غير صالح.');
    } finally {
      setRestoreBusy(false);
      if (restoreFileRef.current) restoreFileRef.current.value = '';
    }
  };

  const normalizedUserQuery = userSearch.trim().toLowerCase();
  const filteredUsers = users.filter((u) => {
    if (!normalizedUserQuery) return true;
    return (
      u.name.toLowerCase().includes(normalizedUserQuery) ||
      u.email.toLowerCase().includes(normalizedUserQuery) ||
      u.phone.toLowerCase().includes(normalizedUserQuery) ||
      u.city.toLowerCase().includes(normalizedUserQuery) ||
      u.address.toLowerCase().includes(normalizedUserQuery)
    );
  });
  const customersCount = users.filter((u) => u.role !== 'admin').length;
  const adminsCount = users.filter((u) => u.role === 'admin').length;
  const onlineCustomersSessions = users
    .filter((u) => u.role !== 'admin')
    .reduce((sum, u) => sum + (u.activeSessionsCount || 0), 0);

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <p className="text-xs font-medium text-[#2F4F3E] mb-1">
            لوحة الإدارة · {auth.adminDeviceLabel || 'الجهاز المصرح'}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#1F1A17]">
            إدارة متجر <span dir="ltr">AY SE Crochet</span>
          </h1>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setActiveTab('gallery')}
            className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 text-sm font-medium text-[#1F1A17] border border-[#D8D1C7] bg-white hover:bg-[#EFEAE2] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <ImagePlus className="w-4 h-4 text-[#2F4F3E]" />
            <span>رفع صور للمعرض</span>
          </button>
          <button
            type="button"
            onClick={openNewProduct}
            className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-[#2F4F3E] hover:bg-[#1F1A17] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة قطعة جديدة</span>
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-2 mb-6 border-b border-[#E7E2DA]">
        {(
          [
            { id: 'products', label: `المنتجات (${products.length})` },
            { id: 'gallery', label: `معرض الصور (${media.length})` },
            { id: 'users', label: `المستخدمين (${users.length})` },
            { id: 'overview', label: 'الملخص' },
            { id: 'orders', label: `الطلبات (${orders.length})` },
            { id: 'requests', label: `التفصيل والبيع (${craftRequests.length})` },
            { id: 'payments', label: 'التواصل والدفع' },
            { id: 'security', label: 'الجهاز والأمان' },
          ] as Array<{ id: AdminTab; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`min-h-[40px] px-4 py-2 text-sm font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeTab === tab.id
                ? 'bg-[#1F1A17] text-white'
                : 'text-[#655A52] hover:bg-[#EFEAE2] hover:text-[#1F1A17]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="mb-5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="mb-5 p-3.5 rounded-lg bg-[#2F4F3E]/5 border border-[#2F4F3E]/20 text-sm text-[#2F4F3E]">
          {notice}
        </div>
      )}

      {loading && (
        <div className="py-12 text-center text-sm text-[#655A52]">جاري تحميل بيانات المتجر...</div>
      )}

      {/* Overview */}
      {!loading && activeTab === 'overview' && (
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-5">
          {[
            { label: 'إجمالي المنتجات', value: stats.productsCount },
            { label: 'الصور المرفوعة', value: stats.mediaCount },
            { label: 'المستخدمين المسجلين', value: stats.usersCount },
            { label: 'الجلسات النشطة الآن', value: stats.activeSessionsCount },
            { label: 'الطلبات قيد المراجعة', value: stats.pendingOrdersCount },
            { label: 'إجمالي المبيعات', value: formatEGP(stats.revenue) },
          ].map((item) => (
            <div
              key={item.label}
              className="bg-white border border-[#E7E2DA] rounded-xl p-5 space-y-1.5"
            >
              <p className="text-xs text-[#655A52]">{item.label}</p>
              <p className="font-mono text-2xl font-semibold text-[#1F1A17] tabular-nums">
                {item.value}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Users & Active Sessions */}
      {!loading && activeTab === 'users' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'إجمالي الحسابات', value: stats.usersCount },
              { label: 'الجلسات النشطة', value: stats.activeSessionsCount },
              { label: 'حسابات العملاء', value: customersCount },
              { label: 'حسابات الإدارة', value: adminsCount },
            ].map((item) => (
              <div
                key={item.label}
                className="bg-white border border-[#E7E2DA] rounded-xl p-4 space-y-1"
              >
                <p className="text-xs text-[#655A52]">{item.label}</p>
                <p className="font-mono text-2xl font-semibold text-[#1F1A17] tabular-nums">
                  {item.value}
                </p>
              </div>
            ))}
          </div>

          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative w-full md:w-96">
              <Search className="w-4 h-4 text-[#8A7F76] absolute top-1/2 -translate-y-1/2 right-3 pointer-events-none" />
              <input
                type="search"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="ابحثي بالاسم أو البريد أو الهاتف أو المحافظة..."
                className="w-full min-h-[42px] pr-9 pl-3 py-2 text-sm bg-white border border-[#D8D1C7] rounded-lg"
              />
            </div>

            {!confirmLogoutAll ? (
              <button
                type="button"
                disabled={onlineCustomersSessions === 0}
                onClick={() => setConfirmLogoutAll(true)}
                className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 text-xs font-semibold text-red-700 border border-red-200 bg-red-50 hover:bg-red-100 rounded-lg cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
              >
                <LogOut className="w-4 h-4" />
                <span>تسجيل خروج جميع العملاء</span>
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={loggingOutAll}
                  onClick={() => void handleLogoutAllCustomers()}
                  className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg cursor-pointer disabled:opacity-60"
                >
                  {loggingOutAll && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>تأكيد خروج الجميع</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmLogoutAll(false)}
                  className="min-h-[42px] px-3 py-2 text-xs font-medium text-[#655A52] hover:bg-[#EFEAE2] rounded-lg cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            )}
          </div>

          <div className="bg-[#FAF8F5] border border-[#E7E2DA] rounded-xl px-4 py-3 text-xs text-[#4E453E] leading-relaxed">
            أرقام الهواتف والبيانات محفوظة بشكل دائم وتظهر هنا للإدارة فقط. الدخول مؤمّن بالكامل عبر حسابات Google.
          </div>

          {filteredUsers.length === 0 ? (
            <div className="bg-white border border-[#E7E2DA] rounded-xl p-12 text-center text-sm text-[#655A52]">
              {users.length === 0
                ? 'لا يوجد مستخدمون مسجلون بعد.'
                : 'لا توجد نتائج مطابقة للبحث.'}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredUsers.map((u) => {
                const isSelf = u.id === auth.user?.id;
                const isAdminRole = u.role === 'admin';
                const busy = loggingOutUserId === u.id;
                return (
                  <div
                    key={u.id}
                    className="bg-white border border-[#E7E2DA] rounded-xl p-5 space-y-4"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                      <div className="space-y-2 min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                          <span className="font-display font-bold text-[#1F1A17]">{u.name}</span>
                          <span className="text-[#D8D1C7]" aria-hidden="true">
                            ·
                          </span>
                          <span
                            className={
                              isAdminRole ? 'text-[#2F4F3E] font-medium' : 'text-[#655A52]'
                            }
                          >
                            {isAdminRole ? 'صاحبة المتجر' : 'عميلة'}
                          </span>
                          <span className="text-[#D8D1C7]" aria-hidden="true">
                            ·
                          </span>
                          <span
                            className={`text-xs font-medium tabular-nums ${
                              u.isOnline ? 'text-[#2F4F3E]' : 'text-[#8A7F76]'
                            }`}
                          >
                            {u.isOnline
                              ? `نشط الآن (${u.activeSessionsCount} ${
                                  u.activeSessionsCount === 1 ? 'جلسة' : 'جلسات'
                                })`
                              : 'غير متصل'}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#4E453E]">
                          <span className="font-mono" dir="ltr">
                            {u.email}
                          </span>
                          <span className="text-[#D8D1C7]" aria-hidden="true">
                            ·
                          </span>
                          <span>
                            الهاتف:{' '}
                            {u.phone ? (
                              <span className="font-mono font-medium text-[#1F1A17]" dir="ltr">
                                {u.phone}
                              </span>
                            ) : (
                              <span className="text-[#8A7F76]">غير مسجل</span>
                            )}
                          </span>
                          {(u.city || u.address) && (
                            <>
                              <span className="text-[#D8D1C7]" aria-hidden="true">
                                ·
                              </span>
                              <span>{[u.city, u.address].filter(Boolean).join(' — ')}</span>
                            </>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#655A52] tabular-nums">
                          <span>تاريخ التسجيل: {formatDateTime(u.createdAt)}</span>
                          <span className="text-[#D8D1C7]" aria-hidden="true">
                            ·
                          </span>
                          <span>آخر دخول: {formatDateTime(u.lastLoginAt)}</span>
                          <span className="text-[#D8D1C7]" aria-hidden="true">
                            ·
                          </span>
                          <span>آخر نشاط: {formatDateTime(u.lastActiveAt)}</span>
                          <span className="text-[#D8D1C7]" aria-hidden="true">
                            ·
                          </span>
                          <span>مرات الدخول: {u.loginCount}</span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={isSelf || !u.isOnline || busy}
                          onClick={() => void handleForceLogoutUser(u)}
                          className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-semibold text-red-700 border border-red-200 bg-white hover:bg-red-50 rounded-lg transition-colors cursor-pointer disabled:opacity-50 disabled:text-[#8A7F76] disabled:border-[#E7E2DA] disabled:bg-[#FAF8F5] disabled:cursor-not-allowed whitespace-nowrap"
                        >
                          {busy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <LogOut className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {isSelf ? 'جلستك الحالية' : u.isOnline ? 'تسجيل خروج' : 'مسجل خروج'}
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Products Table / Cards */}
      {!loading && activeTab === 'products' && (
        <div className="space-y-4">
          {products.length === 0 ? (
            <div className="bg-white border border-[#E7E2DA] rounded-xl p-12 text-center">
              <p className="text-sm text-[#655A52] mb-4">لا توجد منتجات بعد.</p>
              <button
                type="button"
                onClick={openNewProduct}
                className="min-h-[42px] px-5 py-2 text-sm font-semibold text-white bg-[#2F4F3E] rounded-lg cursor-pointer"
              >
                أضيفي أول قطعة مع صورها من المعرض
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {products.map((product) => {
                const imgs = getProductImages(product);
                return (
                  <div
                    key={product.id}
                    className="bg-white border border-[#E7E2DA] rounded-xl overflow-hidden flex flex-col"
                  >
                    <div className="relative aspect-[4/3] bg-[#EFEAE2]">
                      <SafeImage
                        src={product.imageUrl}
                        alt={product.name}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="p-4 flex-1 flex flex-col">
                      <div className="text-xs text-[#655A52] flex items-center gap-1.5 mb-1">
                        <span>{getCategoryLabel(product.category)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{getAvailabilityLabel(product.availability)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{imgs.length} صور</span>
                      </div>
                      <h3 className="font-display text-base font-bold text-[#1F1A17] mb-1">
                        {product.name}
                      </h3>
                      <p className="font-mono text-sm font-semibold text-[#2F4F3E] tabular-nums mb-4">
                        {formatEGP(product.price)}
                      </p>

                      <div className="mt-auto flex items-center gap-2 pt-3 border-t border-[#E7E2DA]">
                        <button
                          type="button"
                          onClick={() => openEditProduct(product)}
                          className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1F1A17] bg-[#FAF8F5] hover:bg-[#EFEAE2] border border-[#E7E2DA] rounded-lg cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>تعديل وإدارة الصور</span>
                        </button>
                        {confirmDeleteId === product.id ? (
                          <button
                            type="button"
                            onClick={() => void handleDeleteProduct(product.id)}
                            className="min-h-[40px] px-3 py-1.5 text-xs font-semibold text-white bg-red-700 rounded-lg cursor-pointer"
                          >
                            تأكيد الحذف
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(product.id)}
                            className="w-10 h-10 flex items-center justify-center text-[#8A7F76] hover:text-red-700 hover:bg-red-50 rounded-lg cursor-pointer"
                            aria-label="حذف المنتج"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Store Gallery Tab */}
      {!loading && activeTab === 'gallery' && (
        <div className="space-y-6">
          <div className="bg-white border border-dashed border-[#D8D1C7] rounded-2xl p-8 text-center">
            <input
              ref={galleryFileRef}
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => void handleBulkGalleryUpload(e)}
              className="hidden"
            />
            <div className="w-12 h-12 rounded-full bg-[#FAF8F5] border border-[#E7E2DA] flex items-center justify-center text-[#2F4F3E] mx-auto mb-3">
              {uploadingGallery ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <Upload className="w-5 h-5" />
              )}
            </div>
            <h2 className="font-display text-lg font-bold text-[#1F1A17] mb-1">
              مكتبة صور المعرض
            </h2>
            <p className="text-sm text-[#655A52] max-w-md mx-auto mb-5">
              ارفعي صور منتجاتك من معرض الهاتف أو الجهاز هنا لتتمكني من استخدامها بسهولة في أي منتج جديد أو تعديل.
            </p>
            <button
              type="button"
              disabled={uploadingGallery}
              onClick={() => galleryFileRef.current?.click()}
              className="inline-flex items-center gap-2 min-h-[44px] px-6 py-2.5 text-sm font-semibold text-white bg-[#2F4F3E] hover:bg-[#1F1A17] rounded-lg cursor-pointer disabled:opacity-60"
            >
              <ImagePlus className="w-4 h-4" />
              <span>{uploadingGallery ? 'جاري الرفع...' : 'اختيار صور من المعرض'}</span>
            </button>
          </div>

          {media.length === 0 ? (
            <p className="text-sm text-[#655A52] text-center py-8">
              لم يتم رفع أي صور مخصصة بعد.
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-4">
              {media.map((item) => (
                <div
                  key={item.id}
                  className="bg-white border border-[#E7E2DA] rounded-xl overflow-hidden flex flex-col"
                >
                  <div className="aspect-square bg-[#EFEAE2]">
                    <SafeImage
                      src={item.url}
                      alt={item.label}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="p-2.5 flex items-center justify-between gap-2">
                    <span className="text-xs text-[#4E453E] truncate">{item.label}</span>
                    <button
                      type="button"
                      onClick={() => void handleMediaDeleted(item.id)}
                      className="p-1.5 text-[#8A7F76] hover:text-red-700 cursor-pointer shrink-0"
                      aria-label="حذف الصورة"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Orders */}
      {!loading && activeTab === 'orders' && (
        <div className="space-y-4">
          {orders.length === 0 ? (
            <p className="text-sm text-[#655A52] text-center py-12">لا توجد طلبات مسجلة بعد.</p>
          ) : (
            orders.map((order) => (
              <div
                key={order.id}
                className="bg-white border border-[#E7E2DA] rounded-xl p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <span className="font-mono text-sm font-semibold text-[#1F1A17]">
                      {order.orderNumber}
                    </span>
                    <span className="mx-2 text-[#D8D1C7]">·</span>
                    <span className="text-sm text-[#1F1A17]">{order.customerName}</span>
                    <span className="mx-2 text-[#D8D1C7]">·</span>
                    <span className="font-mono text-xs text-[#655A52]" dir="ltr">
                      {order.customerPhone}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={confirmCancelOrderId === order.id ? 'cancelled' : order.status}
                      onChange={(e) =>
                        void handleUpdateOrderStatus(order.id, e.target.value as OrderStatus)
                      }
                      disabled={deletingOrderId === order.id}
                      className="min-h-[38px] px-3 py-1.5 text-xs font-medium border border-[#D8D1C7] rounded-lg bg-[#FAF8F5] disabled:opacity-60"
                    >
                      {(
                        ['pending', 'confirmed', 'shipping', 'delivered', 'cancelled'] as OrderStatus[]
                      ).map((st) => (
                        <option key={st} value={st}>
                          {st === 'cancelled' ? 'إلغاء وحذف الطلب' : getOrderStatusLabel(st)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                {(confirmCancelOrderId === order.id || order.status === 'cancelled') && (
                  <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                    <span>عند تأكيد إلغاء هذا الطلب سيتم حذفه نهائياً من قائمة الطلبات.</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={deletingOrderId === order.id}
                        onClick={() => void handleConfirmCancelAndDeleteOrder(order)}
                        className="inline-flex items-center gap-1 min-h-[34px] px-3 py-1 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg cursor-pointer disabled:opacity-60"
                      >
                        {deletingOrderId === order.id && (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        )}
                        <span>تأكيد إلغاء وحذف الطلب</span>
                      </button>
                      {confirmCancelOrderId === order.id && order.status !== 'cancelled' && (
                        <button
                          type="button"
                          disabled={deletingOrderId === order.id}
                          onClick={() => setConfirmCancelOrderId(null)}
                          className="min-h-[34px] px-3 py-1 text-xs font-medium text-[#655A52] hover:bg-white rounded-lg cursor-pointer"
                        >
                          تراجع
                        </button>
                      )}
                    </div>
                  </div>
                )}
                <p className="text-xs text-[#655A52]">
                  {order.city} — {order.address} · {getPaymentMethodLabel(order.paymentMethod)}
                  {order.transferReference ? ` · رقم التحويل: ${order.transferReference}` : ''}
                </p>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {order.customerLocation ? (
                    <a
                      href={order.customerLocation.mapsUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1 rounded-lg bg-[#2F4F3E]/10 text-[#2F4F3E] hover:bg-[#2F4F3E] hover:text-white font-medium transition-colors"
                    >
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      <span>فتح موقع العميل على الخريطة</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[#8A7F76]">
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      <span>لم يتم مشاركة الموقع</span>
                    </span>
                  )}
                  {order.customerLocation && (
                    <span className="font-mono text-[11px] text-[#655A52] tabular-nums" dir="ltr">
                      {order.customerLocation.lat.toFixed(5)}, {order.customerLocation.lng.toFixed(5)}
                      {typeof order.customerLocation.accuracyMeters === 'number'
                        ? ` (±${order.customerLocation.accuracyMeters}m)`
                        : ''}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-2 pt-2 border-t border-[#E7E2DA] text-xs text-[#4E453E]">
                  {order.items.map((item) => (
                    <span key={`${order.id}-${item.productId}`}>
                      {item.name} × {item.quantity}
                    </span>
                  ))}
                  <span className="mr-auto font-mono font-semibold text-[#1F1A17] tabular-nums">
                    الإجمالي: {formatEGP(order.total)}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Craft Requests */}
      {!loading && activeTab === 'requests' && (
        <div className="space-y-4">
          {craftRequests.length === 0 ? (
            <p className="text-sm text-[#655A52] text-center py-12">
              لا توجد طلبات تفصيل خاص أو عرض بيع بعد.
            </p>
          ) : (
            craftRequests.map((req) => {
              const draft = getCraftDraft(req);
              return (
                <div
                  key={req.id}
                  className="bg-white border border-[#E7E2DA] rounded-xl p-5 grid grid-cols-1 md:grid-cols-12 gap-5"
                >
                  <div className="md:col-span-7 flex gap-4">
                    {req.referenceImageUrl && (
                      <div className="w-24 h-24 rounded-lg overflow-hidden bg-[#EFEAE2] shrink-0">
                        <SafeImage
                          src={req.referenceImageUrl}
                          alt={req.itemType}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}
                    <div className="space-y-1.5 min-w-0">
                      <div className="text-xs text-[#655A52] flex flex-wrap items-center gap-1.5">
                        <span className="font-mono font-semibold text-[#1F1A17]">
                          {req.requestNumber}
                        </span>
                        <span>·</span>
                        <span>{req.kind === 'custom_order' ? 'تفصيل خاص' : 'عرض للبيع'}</span>
                        <span>·</span>
                        <span>{getCategoryLabel(req.category)}</span>
                      </div>
                      <h3 className="font-display text-base font-bold text-[#1F1A17]">
                        {req.itemType}
                      </h3>
                      <p className="text-xs text-[#655A52]">
                        {req.customerName} · {req.customerPhone} · {req.city}
                      </p>
                      <p className="text-xs text-[#4E453E]">
                        الخيط: {req.yarnType || 'غير محدد'} · اللون: {req.color || 'غير محدد'} ·
                        المقاس: {req.size || 'غير محدد'}
                      </p>
                      {req.notes && <p className="text-xs text-[#655A52]">{req.notes}</p>}
                      <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                        {req.customerLocation ? (
                          <a
                            href={req.customerLocation.mapsUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 min-h-[32px] px-2.5 py-1 rounded-lg bg-[#2F4F3E]/10 text-[#2F4F3E] hover:bg-[#2F4F3E] hover:text-white font-medium transition-colors"
                          >
                            <MapPin className="w-3.5 h-3.5 shrink-0" />
                            <span>فتح موقع العميل على الخريطة</span>
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[#8A7F76]">
                            <MapPin className="w-3.5 h-3.5 shrink-0" />
                            <span>لم يتم مشاركة الموقع</span>
                          </span>
                        )}
                        {req.customerLocation && (
                          <span
                            className="font-mono text-[11px] text-[#655A52] tabular-nums"
                            dir="ltr"
                          >
                            {req.customerLocation.lat.toFixed(5)},{' '}
                            {req.customerLocation.lng.toFixed(5)}
                            {typeof req.customerLocation.accuracyMeters === 'number'
                              ? ` (±${req.customerLocation.accuracyMeters}m)`
                              : ''}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="md:col-span-5 space-y-2.5 border-t md:border-t-0 md:border-r border-[#E7E2DA] pt-4 md:pt-0 md:pr-5">
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={draft.status}
                        onChange={(e) => {
                          const nextStatus = e.target.value as CraftStatus;
                          setCraftDrafts((prev) => ({
                            ...prev,
                            [req.id]: { ...draft, status: nextStatus },
                          }));
                          if (nextStatus !== 'declined' && confirmDeleteCraftId === req.id) {
                            setConfirmDeleteCraftId(null);
                          }
                        }}
                        className="min-h-[38px] px-2.5 py-1.5 text-xs border border-[#D8D1C7] rounded-lg bg-[#FAF8F5]"
                      >
                        {(
                          ['pending', 'quoted', 'accepted', 'completed', 'declined'] as CraftStatus[]
                        ).map((st) => (
                          <option key={st} value={st}>
                            {getCraftStatusLabel(st)}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        placeholder="السعر المقترح"
                        value={draft.quotePrice}
                        onChange={(e) =>
                          setCraftDrafts((prev) => ({
                            ...prev,
                            [req.id]: { ...draft, quotePrice: e.target.value },
                          }))
                        }
                        className="min-h-[38px] px-2.5 py-1.5 text-xs font-mono border border-[#D8D1C7] rounded-lg"
                      />
                    </div>
                    <input
                      placeholder="رد للعميلة..."
                      value={draft.adminReply}
                      onChange={(e) =>
                        setCraftDrafts((prev) => ({
                          ...prev,
                          [req.id]: { ...draft, adminReply: e.target.value },
                        }))
                      }
                      className="w-full min-h-[38px] px-3 py-1.5 text-xs border border-[#D8D1C7] rounded-lg"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleSaveCraftReply(req)}
                        className="min-h-[38px] px-4 py-1.5 text-xs font-semibold text-white bg-[#2F4F3E] hover:bg-[#1F1A17] rounded-lg cursor-pointer"
                      >
                        حفظ الرد
                      </button>
                      {draft.status === 'declined' && (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteCraftId(req.id)}
                          disabled={deletingCraftId === req.id}
                          className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 text-xs font-semibold text-red-700 border border-red-300 hover:bg-red-50 rounded-lg cursor-pointer disabled:opacity-60"
                        >
                          <Trash2 className="w-3.5 h-3.5 shrink-0" />
                          <span>حذف الطلب</span>
                        </button>
                      )}
                    </div>
                    {draft.status === 'declined' && confirmDeleteCraftId === req.id && (
                      <div className="p-3 rounded-lg bg-red-50 border border-red-200 flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs text-red-800 font-medium">
                          تأكيد حذف الطلب {req.requestNumber} نهائياً؟
                        </p>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={deletingCraftId === req.id}
                            onClick={() => void handleConfirmDeleteCraftRequest(req)}
                            className="inline-flex items-center gap-1 min-h-[34px] px-3 py-1 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg cursor-pointer disabled:opacity-60"
                          >
                            {deletingCraftId === req.id && (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            )}
                            <span>تأكيد الحذف</span>
                          </button>
                          <button
                            type="button"
                            disabled={deletingCraftId === req.id}
                            onClick={() => setConfirmDeleteCraftId(null)}
                            className="min-h-[34px] px-3 py-1 text-xs font-medium text-[#1F1A17] bg-white border border-[#D8D1C7] hover:bg-[#EFEAE2] rounded-lg cursor-pointer disabled:opacity-60"
                          >
                            تراجع
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Payments & Settings */}
      {!loading && activeTab === 'payments' && (
        <form
          onSubmit={handleSaveSettings}
          className="max-w-xl bg-white border border-[#E7E2DA] rounded-2xl p-6 space-y-4"
        >
          <div>
            <label className="block text-xs text-[#655A52] mb-1">رقم واتساب المتجر</label>
            <input
              dir="ltr"
              value={settings.whatsappNumber}
              onChange={(e) => setSettings({ ...settings, whatsappNumber: e.target.value })}
              placeholder="2010XXXXXXXX"
              className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#D8D1C7] rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs text-[#655A52] mb-1">رقم فودافون كاش</label>
            <input
              dir="ltr"
              value={settings.vodafoneCashNumber}
              onChange={(e) => setSettings({ ...settings, vodafoneCashNumber: e.target.value })}
              placeholder="010XXXXXXXX"
              className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#D8D1C7] rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs text-[#655A52] mb-1">رقم اتصالات كاش</label>
            <input
              dir="ltr"
              value={settings.etisalatCashNumber}
              onChange={(e) => setSettings({ ...settings, etisalatCashNumber: e.target.value })}
              placeholder="011XXXXXXXX"
              className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#D8D1C7] rounded-lg"
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-[#655A52] mb-1">تكلفة الشحن (ج.م)</label>
              <input
                type="number"
                value={settings.shippingFee}
                onChange={(e) =>
                  setSettings({ ...settings, shippingFee: Number(e.target.value) || 0 })
                }
                className="w-full min-h-[42px] px-3 py-2 text-sm font-mono border border-[#D8D1C7] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs text-[#655A52] mb-1">
                شحن مجاني للطلبات فوق (ج.م)
              </label>
              <input
                type="number"
                value={settings.freeShippingThreshold}
                onChange={(e) =>
                  setSettings({ ...settings, freeShippingThreshold: Number(e.target.value) || 0 })
                }
                className="w-full min-h-[42px] px-3 py-2 text-sm font-mono border border-[#D8D1C7] rounded-lg"
              />
            </div>
          </div>
          <div className="pt-3 border-t border-[#E7E2DA] space-y-4">
            <div>
              <h2 className="font-display text-sm font-bold text-[#1F1A17]">
                روابط التواصل الاجتماعي
              </h2>
              <p className="text-xs text-[#655A52] mt-0.5">
                تظهر الروابط المضافة تلقائياً في أسفل المتجر للعملاء.
              </p>
            </div>
            <div>
              <label className="block text-xs text-[#655A52] mb-1">
                رابط قناة واتساب (WhatsApp Channel)
              </label>
              <input
                type="url"
                dir="ltr"
                value={settings.whatsappChannelUrl || ''}
                onChange={(e) => setSettings({ ...settings, whatsappChannelUrl: e.target.value })}
                placeholder="https://whatsapp.com/channel/..."
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#D8D1C7] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs text-[#655A52] mb-1">
                رابط صفحة فيسبوك (Facebook)
              </label>
              <input
                type="url"
                dir="ltr"
                value={settings.facebookUrl || ''}
                onChange={(e) => setSettings({ ...settings, facebookUrl: e.target.value })}
                placeholder="https://facebook.com/..."
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#D8D1C7] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs text-[#655A52] mb-1">
                رابط حساب إنستجرام (Instagram)
              </label>
              <input
                type="url"
                dir="ltr"
                value={settings.instagramUrl || ''}
                onChange={(e) => setSettings({ ...settings, instagramUrl: e.target.value })}
                placeholder="https://instagram.com/..."
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#D8D1C7] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs text-[#655A52] mb-1">
                رابط قناة يوتيوب (YouTube)
              </label>
              <input
                type="url"
                dir="ltr"
                value={settings.youtubeUrl || ''}
                onChange={(e) => setSettings({ ...settings, youtubeUrl: e.target.value })}
                placeholder="https://youtube.com/@..."
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#D8D1C7] rounded-lg"
              />
            </div>
          </div>
          <button
            type="submit"
            className="min-h-[44px] px-6 py-2.5 text-sm font-semibold text-white bg-[#2F4F3E] hover:bg-[#1F1A17] rounded-lg cursor-pointer"
          >
            حفظ الإعدادات
          </button>
        </form>
      )}

      {/* Security */}
      {!loading && activeTab === 'security' && (
        <div className="max-w-2xl space-y-5">
          <div className="bg-white border border-[#E7E2DA] rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Smartphone className="w-5 h-5 text-[#2F4F3E]" />
                <h2 className="font-display text-lg font-bold text-[#1F1A17]">
                  أجهزة الإدارة المصرح بها
                </h2>
              </div>
              <span className="font-mono text-xs font-semibold text-[#2F4F3E] tabular-nums">
                {adminDevices.length} / {maxAdminDevices} أجهزة
              </span>
            </div>
            <p className="text-sm text-[#655A52] leading-relaxed">
              الحساب مقيد بحد أقصى <strong className="text-[#1F1A17]">جهازين أدمن فقط</strong>. لا يُسمح لأي جهاز ثالث بالدخول إلا بعد إزالة أحد الأجهزة من هنا أو استخدام رمز النقل السري.
            </p>
            <div className="text-xs text-[#4E453E] bg-[#FAF8F5] border border-[#E7E2DA] rounded-lg px-3.5 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>
                بريد الأدمن: <span className="font-mono" dir="ltr">{auth.user.email}</span>
              </span>
              <span className="text-[#D8D1C7]" aria-hidden="true">·</span>
              <span>
                رقم الهاتف:{' '}
                {auth.user.phone ? (
                  <span className="font-mono font-medium" dir="ltr">{auth.user.phone}</span>
                ) : (
                  <span className="text-[#8A7F76]">غير مسجل (يمكن إضافته من نافذة حسابي)</span>
                )}
              </span>
            </div>

            <div className="space-y-3">
              {adminDevices.map((dev, idx) => {
                const isEditing = editingDeviceId === dev.id;
                const isConfirming = confirmRevokeDeviceId === dev.id;
                const busy = deviceBusyId === dev.id;
                const canRemove = !dev.isCurrentDevice && adminDevices.length > 1;
                return (
                  <div
                    key={dev.id}
                    className="border border-[#E7E2DA] rounded-xl p-4 space-y-2.5 bg-[#FAF8F5]/60"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {isEditing ? (
                        <div className="flex flex-1 items-center gap-2">
                          <input
                            value={deviceLabelDraft}
                            onChange={(e) => setDeviceLabelDraft(e.target.value)}
                            className="flex-1 min-h-[36px] px-3 py-1 text-sm bg-white border border-[#D8D1C7] rounded-lg"
                            placeholder="اسم الجهاز..."
                          />
                          <button
                            type="button"
                            disabled={busy || deviceLabelDraft.trim().length < 2}
                            onClick={() => void handleRenameDevice(dev.id)}
                            className="min-h-[36px] px-3 py-1 text-xs font-semibold text-white bg-[#2F4F3E] rounded-lg cursor-pointer disabled:opacity-50"
                          >
                            حفظ
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingDeviceId(null);
                              setDeviceLabelDraft('');
                            }}
                            className="min-h-[36px] px-2.5 py-1 text-xs text-[#655A52] hover:bg-[#EFEAE2] rounded-lg cursor-pointer"
                          >
                            إلغاء
                          </button>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                          <span className="font-semibold text-[#1F1A17]">
                            {idx + 1}. {dev.label}
                          </span>
                          {dev.isCurrentDevice && (
                            <>
                              <span className="text-[#D8D1C7]" aria-hidden="true">·</span>
                              <span className="text-xs font-medium text-[#2F4F3E]">هذا الجهاز</span>
                            </>
                          )}
                          <span className="text-[#D8D1C7]" aria-hidden="true">·</span>
                          <span
                            className={`text-xs font-medium tabular-nums ${
                              dev.isOnline ? 'text-[#2F4F3E]' : 'text-[#8A7F76]'
                            }`}
                          >
                            {dev.isOnline ? `نشط (${dev.activeSessionsCount})` : 'غير متصل'}
                          </span>
                        </div>
                      )}

                      {!isEditing && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingDeviceId(dev.id);
                              setDeviceLabelDraft(dev.label);
                            }}
                            className="min-h-[34px] px-3 py-1 text-xs font-medium text-[#1F1A17] border border-[#D8D1C7] bg-white hover:bg-[#EFEAE2] rounded-lg cursor-pointer"
                          >
                            تسمية
                          </button>
                          {isConfirming ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleRevokeDevice(dev)}
                                className="min-h-[34px] px-3 py-1 text-xs font-semibold text-white bg-red-700 rounded-lg cursor-pointer disabled:opacity-50"
                              >
                                تأكيد الإزالة
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmRevokeDeviceId(null)}
                                className="min-h-[34px] px-2.5 py-1 text-xs text-[#655A52] hover:bg-[#EFEAE2] rounded-lg cursor-pointer"
                              >
                                إلغاء
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={!canRemove}
                              onClick={() => setConfirmRevokeDeviceId(dev.id)}
                              className="min-h-[34px] px-3 py-1 text-xs font-semibold text-red-700 border border-red-200 bg-white hover:bg-red-50 rounded-lg cursor-pointer disabled:opacity-40 disabled:text-[#8A7F76] disabled:border-[#E7E2DA] disabled:bg-transparent disabled:cursor-not-allowed"
                            >
                              إزالة الجهاز
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="text-xs text-[#655A52] flex flex-wrap gap-x-3 gap-y-1 tabular-nums">
                      <span>أُضيف: {formatDateTime(dev.addedAt)}</span>
                      <span className="text-[#D8D1C7]" aria-hidden="true">·</span>
                      <span>آخر ظهور: {formatDateTime(dev.lastSeenAt)}</span>
                    </div>
                  </div>
                );
              })}

              {adminDevices.length < maxAdminDevices && (
                <div className="border border-dashed border-[#D8D1C7] rounded-xl p-4 text-xs text-[#655A52]">
                  يتوفر مكان لجهاز أدمن ثانٍ ({maxAdminDevices - adminDevices.length} متبقي). عند تسجيل الدخول بحساب جوجل للإدارة من الجهاز الثاني سيتم إضافته تلقائياً.
                </div>
              )}
            </div>
          </div>

          <div className="bg-white border border-[#E7E2DA] rounded-2xl p-6 space-y-2">
            <h2 className="font-display text-lg font-bold text-[#1F1A17]">
              حفظ سحابي دائم
            </h2>
            <p className="text-sm text-[#655A52] leading-relaxed">
              جميع المنتجات وصور المعرض والإعدادات والطلبات والحسابات محفوظة بشكل دائم في قاعدة البيانات السحابية، ولن تُمسح عند إعادة النشر أو إغلاق المتصفح.
            </p>
          </div>

          <div className="bg-white border border-[#E7E2DA] rounded-2xl p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-[#1F1A17]">
              نسخة احتياطية للمنتجات والصور
            </h2>
            <p className="text-sm text-[#655A52] leading-relaxed">
              احفظي نسخة احتياطية من جميع المنتجات وصورها وإعدادات الدفع على جهازك في ملف واحد، واستعيديها بضغطة واحدة في أي وقت.
            </p>
            <input
              ref={restoreFileRef}
              type="file"
              accept="application/json,.json"
              onChange={(e) => void handleImportBackup(e)}
              className="hidden"
            />
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={backupBusy}
                onClick={() => void handleExportBackup()}
                className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 text-sm font-semibold text-white bg-[#2F4F3E] hover:bg-[#1F1A17] rounded-lg cursor-pointer disabled:opacity-60"
              >
                {backupBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                <span>تحميل نسخة احتياطية</span>
              </button>
              <button
                type="button"
                disabled={restoreBusy}
                onClick={() => restoreFileRef.current?.click()}
                className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 text-sm font-medium text-[#1F1A17] border border-[#D8D1C7] bg-white hover:bg-[#EFEAE2] rounded-lg cursor-pointer disabled:opacity-60"
              >
                {restoreBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Upload className="w-4 h-4" />
                )}
                <span>استعادة من ملف</span>
              </button>
            </div>
          </div>

          <div className="bg-white border border-red-200 rounded-2xl p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-red-800">
              مسح البيانات القديمة
            </h2>
            <p className="text-sm text-[#655A52] leading-relaxed">
              يحذف جميع المنتجات والصور المرفوعة والطلبات وطلبات التفصيل الحالية لتبدأي من جديد مع الاحتفاظ بحساب الأدمن وإعدادات الدفع.
            </p>
            {!confirmClearAll ? (
              <button
                type="button"
                onClick={() => setConfirmClearAll(true)}
                className="min-h-[44px] px-5 py-2.5 text-sm font-semibold text-red-700 border border-red-300 bg-red-50 hover:bg-red-100 rounded-lg cursor-pointer"
              >
                مسح جميع البيانات القديمة
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={clearingAll}
                  onClick={() => void handleClearStoreData()}
                  className="min-h-[44px] px-5 py-2.5 text-sm font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg cursor-pointer disabled:opacity-60"
                >
                  {clearingAll ? 'جاري المسح...' : 'نعم، تأكيد المسح النهائي'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(false)}
                  className="min-h-[44px] px-4 py-2.5 text-sm font-medium text-[#655A52] hover:bg-[#EFEAE2] rounded-lg cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Add / Edit Product Modal with Full Gallery Upload */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="w-full max-w-2xl max-h-[92vh] overflow-y-auto bg-white rounded-2xl border border-[#E7E2DA] shadow-xl p-6 sm:p-8"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-6">
              <h2 className="font-display text-xl font-bold text-[#1F1A17]">
                {form.id ? 'تعديل القطعة وإدارة صورها' : 'إضافة قطعة جديدة'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="w-9 h-9 rounded-lg hover:bg-[#EFEAE2] flex items-center justify-center text-[#655A52] cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="space-y-5">
              {/* Upgraded Gallery Image Uploader & Picker */}
              <GalleryImagePicker
                ownerUid={auth.user.id}
                imageUrl={form.imageUrl}
                galleryImages={form.galleryImages}
                uploadedMedia={media}
                onChange={({ imageUrl, galleryImages }) =>
                  setForm((prev) => ({ ...prev, imageUrl, galleryImages }))
                }
                onMediaUploaded={handleMediaUploaded}
                onMediaDeleted={handleMediaDeleted}
              />

              <div className="pt-4 border-t border-[#E7E2DA] grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-[#655A52] mb-1">اسم القطعة</label>
                  <input
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="مثال: شنطة كروشيه كريز"
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#D8D1C7] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#655A52] mb-1">القسم</label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value as CategoryId })}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#D8D1C7] rounded-lg bg-white"
                  >
                    {(['bags', 'apparel', 'home', 'amigurumi', 'yarn'] as CategoryId[]).map(
                      (cat) => (
                        <option key={cat} value={cat}>
                          {getCategoryLabel(cat)}
                        </option>
                      )
                    )}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs text-[#655A52] mb-1">السعر (ج.م)</label>
                  <input
                    required
                    type="number"
                    min={1}
                    value={form.price}
                    onChange={(e) => setForm({ ...form, price: e.target.value })}
                    className="w-full min-h-[42px] px-3 py-2 text-sm font-mono border border-[#D8D1C7] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#655A52] mb-1">السعر قبل الخصم</label>
                  <input
                    type="number"
                    min={0}
                    value={form.originalPrice}
                    onChange={(e) => setForm({ ...form, originalPrice: e.target.value })}
                    className="w-full min-h-[42px] px-3 py-2 text-sm font-mono border border-[#D8D1C7] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#655A52] mb-1">المخزون</label>
                  <input
                    type="number"
                    min={0}
                    value={form.stock}
                    onChange={(e) => setForm({ ...form, stock: e.target.value })}
                    className="w-full min-h-[42px] px-3 py-2 text-sm font-mono border border-[#D8D1C7] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#655A52] mb-1">التوفر</label>
                  <select
                    value={form.availability}
                    onChange={(e) =>
                      setForm({ ...form, availability: e.target.value as Availability })
                    }
                    className="w-full min-h-[42px] px-2.5 py-2 text-xs border border-[#D8D1C7] rounded-lg bg-white"
                  >
                    <option value="ready">جاهز للشحن</option>
                    <option value="made_to_order">تفصيل بالطلب</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-[#655A52] mb-1">الخامة</label>
                  <input
                    value={form.material}
                    onChange={(e) => setForm({ ...form, material: e.target.value })}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#D8D1C7] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#655A52] mb-1">المقاس</label>
                  <input
                    value={form.size}
                    onChange={(e) => setForm({ ...form, size: e.target.value })}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#D8D1C7] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#655A52] mb-1">اللون</label>
                  <input
                    value={form.color}
                    onChange={(e) => setForm({ ...form, color: e.target.value })}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#D8D1C7] rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#655A52] mb-1">مدة التجهيز</label>
                  <input
                    value={form.prepTime}
                    onChange={(e) => setForm({ ...form, prepTime: e.target.value })}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#D8D1C7] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#655A52] mb-1">تعليمات العناية</label>
                  <input
                    value={form.careInstructions}
                    onChange={(e) => setForm({ ...form, careInstructions: e.target.value })}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#D8D1C7] rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-[#655A52] mb-1">وصف القطعة</label>
                <textarea
                  rows={3}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-[#D8D1C7] rounded-lg"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-sm text-[#1F1A17] cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.featured}
                  onChange={(e) => setForm({ ...form, featured: e.target.checked })}
                  className="w-4 h-4 accent-[#2F4F3E]"
                />
                <span>تمييز القطعة في مقدمة المتجر</span>
              </label>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#E7E2DA]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[44px] px-5 py-2 text-sm font-medium text-[#655A52] hover:bg-[#EFEAE2] rounded-lg cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={savingProduct}
                  className="min-h-[44px] px-6 py-2 text-sm font-semibold text-white bg-[#2F4F3E] hover:bg-[#1F1A17] rounded-lg cursor-pointer disabled:opacity-60"
                >
                  {savingProduct
                    ? 'جاري الحفظ...'
                    : form.id
                      ? 'حفظ التعديلات'
                      : 'إضافة القطعة للمتجر'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
