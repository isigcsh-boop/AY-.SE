export type CategoryId = 'bags' | 'apparel' | 'home' | 'amigurumi' | 'yarn';
export type Availability = 'ready' | 'made_to_order';
export type OrderStatus = 'pending' | 'confirmed' | 'shipping' | 'delivered' | 'cancelled';
export type PaymentMethod = 'cod' | 'vodafone_cash' | 'etisalat_cash' | 'whatsapp_cash';
export type CraftKind = 'custom_order' | 'sell_piece';
export type CraftStatus = 'pending' | 'quoted' | 'accepted' | 'completed' | 'declined';

export interface Product {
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

export interface UploadedMedia {
  id: string;
  filename: string;
  url: string;
  label: string;
  sizeBytes: number;
  mimeType: string;
  createdAt: string;
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  phone: string;
  city: string;
  address: string;
  avatarUrl?: string;
  role: 'customer' | 'admin';
  createdAt: string;
}

export interface AdminUserSummary extends UserProfile {
  lastLoginAt: string;
  lastActiveAt: string;
  loginCount: number;
  activeSessionsCount: number;
  isOnline: boolean;
}

export interface OrderItem {
  productId: string;
  name: string;
  price: number;
  quantity: number;
  imageUrl: string;
}

export interface CustomerLocation {
  lat: number;
  lng: number;
  accuracyMeters?: number;
  mapsUrl: string;
  capturedAt: string;
}

export interface Order {
  id: string;
  orderNumber: string;
  userId?: string;
  customerName: string;
  customerPhone: string;
  city: string;
  address: string;
  notes: string;
  items: OrderItem[];
  subtotal: number;
  shippingFee: number;
  total: number;
  paymentMethod: PaymentMethod;
  transferReference?: string;
  customerLocation?: CustomerLocation;
  status: OrderStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CraftRequest {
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
  customerLocation?: CustomerLocation;
  status: CraftStatus;
  quotePrice: number | null;
  adminReply: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoreSettings {
  whatsappNumber: string;
  whatsappChannelUrl?: string;
  vodafoneCashNumber: string;
  etisalatCashNumber: string;
  facebookUrl?: string;
  instagramUrl?: string;
  youtubeUrl?: string;
  shippingFee: number;
  freeShippingThreshold: number;
  adminDevicesFull?: boolean;
}

export interface AuthState {
  user: UserProfile | null;
  adminClaimed: boolean;
  isAuthorizedAdminDevice: boolean;
  adminDeviceLabel: string;
}

export interface AuthorizedAdminDeviceSummary {
  id: string;
  label: string;
  addedAt: string;
  lastSeenAt: string;
  isCurrentDevice: boolean;
  activeSessionsCount: number;
  isOnline: boolean;
}

export interface CartItem {
  product: Product;
  quantity: number;
}

export interface StudioPresetImage {
  label: string;
  url: string;
}

export const HERO_IMAGE_URL = '/assets/ayse-hero-gold.jpg';
export const DEFAULT_WHATSAPP_CHANNEL_URL = 'https://whatsapp.com/channel/0029Vb8HRwL8aKvRzignTx0c';

export const STUDIO_PRESET_IMAGES: StudioPresetImage[] = [
  {
    label: 'شنطة توت كروشيه بيج',
    url: '/src/assets/images/crochet_bag_beige_1797831668198.jpg',
  },
  {
    label: 'كارديجان كروشيه زيتوني',
    url: '/src/assets/images/crochet_cardigan_olive_1797831665748.jpg',
  },
  {
    label: 'دبدوب أميجورومي يدوي',
    url: '/src/assets/images/crochet_amigurumi_bear_1797831668881.jpg',
  },
  {
    label: 'سلة وكوسترات منزلية',
    url: '/src/assets/images/crochet_home_basket_1797831668683.jpg',
  },
  {
    label: 'باقة خيوط وإبر كروشيه',
    url: '/src/assets/images/crochet_yarn_kit_1797831666875.jpg',
  },
  {
    label: 'مشهد متجر AY SE Crochet',
    url: '/assets/ayse-hero-gold.jpg',
  },
];

export const CATEGORY_OPTIONS: Array<{ id: 'all' | CategoryId; label: string }> = [
  { id: 'all', label: 'الكل' },
  { id: 'bags', label: 'شنط' },
  { id: 'apparel', label: 'ملابس وكوفيات' },
  { id: 'home', label: 'ديكور منزلي' },
  { id: 'amigurumi', label: 'أميجورومي وهدايا' },
  { id: 'yarn', label: 'خيوط ومستلزمات' },
];

export const EGYPT_CITIES = [
  'القاهرة',
  'الجيزة',
  'الإسكندرية',
  'المنصورة',
  'طنطا',
  'الزقازيق',
  'أسيوط',
  'السويس',
  'بورسعيد',
  'الإسماعيلية',
  'الأقصر',
  'أسوان',
  'محافظة أخرى',
];

export function formatEGP(value: number): string {
  return `${Math.round(value).toLocaleString('en-US')} ج.م`;
}

export function getCategoryLabel(category: CategoryId): string {
  switch (category) {
    case 'bags':
      return 'شنط';
    case 'apparel':
      return 'ملابس وكوفيات';
    case 'home':
      return 'ديكور منزلي';
    case 'amigurumi':
      return 'أميجورومي وهدايا';
    case 'yarn':
      return 'خيوط ومستلزمات';
  }
}

export function getAvailabilityLabel(availability: Availability): string {
  return availability === 'ready' ? 'جاهز للشحن' : 'تفصيل بالطلب';
}

export function getOrderStatusLabel(status: OrderStatus): string {
  switch (status) {
    case 'pending':
      return 'قيد المراجعة';
    case 'confirmed':
      return 'تم التأكيد';
    case 'shipping':
      return 'جاري التوصيل';
    case 'delivered':
      return 'تم التسليم';
    case 'cancelled':
      return 'ملغي';
  }
}

export function getPaymentMethodLabel(method: PaymentMethod): string {
  switch (method) {
    case 'cod':
      return 'الدفع عند الاستلام';
    case 'vodafone_cash':
      return 'فودافون كاش';
    case 'etisalat_cash':
      return 'اتصالات كاش';
    case 'whatsapp_cash':
      return 'تنسيق الدفع عبر واتساب';
  }
}

export function getCraftStatusLabel(status: CraftStatus): string {
  switch (status) {
    case 'pending':
      return 'قيد المراجعة';
    case 'quoted':
      return 'تم التسعير';
    case 'accepted':
      return 'مقبول وقيد التنفيذ';
    case 'completed':
      return 'مكتمل';
    case 'declined':
      return 'معتذر عنه';
  }
}

export function getProductImages(product: Pick<Product, 'imageUrl' | 'galleryImages'>): string[] {
  const unique: string[] = [];
  const pushUnique = (url?: string) => {
    const clean = (url || '').trim();
    if (clean && !unique.includes(clean)) unique.push(clean);
  };
  pushUnique(product.imageUrl);
  for (const img of product.galleryImages || []) {
    pushUnique(img);
  }
  return unique;
}
