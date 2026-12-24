import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { CheckCircle2, Loader2, MapPin, MessageCircle, Trash2, X } from 'lucide-react';
import {
  EGYPT_CITIES,
  formatEGP,
  getPaymentMethodLabel,
  type CartItem,
  type CustomerLocation,
  type Order,
  type PaymentMethod,
  type StoreSettings,
  type UserProfile,
} from '../types.ts';
import { PaymentBadge } from './PaymentBadge.tsx';
import { SafeImage } from './SafeImage.tsx';
import { createOrderInCloud } from '../services/cloudStore.ts';
import { buildWhatsAppHref, requestBrowserLocation } from '../utils/geolocation.ts';

interface CartDrawerProps {
  open: boolean;
  items: CartItem[];
  settings: StoreSettings;
  user: UserProfile | null;
  customerLocation: CustomerLocation | null;
  onLocationCaptured: (loc: CustomerLocation) => void;
  onClose: () => void;
  onRequireAuth: () => void;
  onUpdateQty: (productId: string, quantity: number) => void;
  onRemoveItem: (productId: string) => void;
  onOrderCreated: (order: Order) => void;
}

type DrawerStep = 'cart' | 'checkout' | 'success';

export function CartDrawer({
  open,
  items,
  settings,
  user,
  customerLocation,
  onLocationCaptured,
  onClose,
  onRequireAuth,
  onUpdateQty,
  onRemoveItem,
  onOrderCreated,
}: CartDrawerProps) {
  const [step, setStep] = useState<DrawerStep>('cart');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [city, setCity] = useState('القاهرة');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cod');
  const [transferReference, setTransferReference] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState('');
  const [error, setError] = useState('');
  const [createdOrder, setCreatedOrder] = useState<Order | null>(null);

  useEffect(() => {
    if (user) {
      setCustomerName((prev) => prev || user.name);
      setCustomerPhone((prev) => prev || user.phone);
      setCity((prev) => prev || user.city || 'القاهرة');
      setAddress((prev) => prev || user.address);
    }
  }, [user]);

  useEffect(() => {
    if (!open) {
      setError('');
      if (step === 'success') setStep('cart');
    }
  }, [open, step]);

  if (!open) return null;

  const subtotal = items.reduce((sum, item) => sum + item.product.price * item.quantity, 0);
  const shippingFee =
    subtotal === 0 || subtotal >= settings.freeShippingThreshold ? 0 : settings.shippingFee;
  const total = subtotal + shippingFee;

  const handleSubmitOrder = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      setError('يرجى تسجيل الدخول بحساب جوجل أولاً لتأكيد الطلب وحفظه في حسابك.');
      onRequireAuth();
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const order = await createOrderInCloud({
        userId: user.id,
        customerName,
        customerPhone,
        city,
        address,
        notes,
        paymentMethod,
        transferReference,
        customerLocation,
        items: items.map((i) => ({
          productId: i.product.id,
          name: i.product.name,
          price: i.product.price,
          quantity: i.quantity,
          imageUrl: i.product.imageUrl,
        })),
        subtotal,
        shippingFee,
        total,
      });
      setCreatedOrder(order);
      onOrderCreated(order);
      setStep('success');
      setTransferReference('');
      setNotes('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل الطلب.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCaptureLocation = async () => {
    setLocating(true);
    setLocationError('');
    try {
      const loc = await requestBrowserLocation();
      onLocationCaptured(loc);
    } catch (err) {
      setLocationError(err instanceof Error ? err.message : 'تعذر تحديد الموقع.');
    } finally {
      setLocating(false);
    }
  };

  const whatsappUrl = (() => {
    if (!createdOrder || !settings.whatsappNumber) return '';
    const details = [
      `رقم الطلب: ${createdOrder.orderNumber}`,
      `الاسم: ${createdOrder.customerName}`,
      `رقم الهاتف: ${createdOrder.customerPhone}`,
      `المحافظة: ${createdOrder.city}`,
      `العنوان: ${createdOrder.address}`,
      `طريقة الدفع: ${getPaymentMethodLabel(createdOrder.paymentMethod)}`,
      `الإجمالي: ${formatEGP(createdOrder.total)}`,
    ];
    if (createdOrder.customerLocation?.mapsUrl) {
      details.push(`الموقع على الخريطة: ${createdOrder.customerLocation.mapsUrl}`);
    }
    const msg = `مرحباً متجر AY SE Crochet 🧶، تم تسجيل طلبي وأرغب في متابعته وتأكيده:\n${details.join('\n')}`;
    return buildWhatsAppHref(settings.whatsappNumber, msg);
  })();

  return (
    <div className="fixed inset-0 z-50 bg-black/45 flex justify-start" onClick={onClose}>
      <aside
        className="w-full max-w-md h-full bg-white shadow-2xl flex flex-col border-l border-[#E7E2DA]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E7E2DA]">
          <h2 className="font-display text-lg font-bold text-[#1F1A17]">
            {step === 'cart' && `سلة المشتريات (${items.reduce((s, i) => s + i.quantity, 0)})`}
            {step === 'checkout' && 'إتمام الطلب'}
            {step === 'success' && 'تم تأكيد الطلب'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-lg hover:bg-[#EFEAE2] flex items-center justify-center text-[#655A52] cursor-pointer"
            aria-label="إغلاق السلة"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          {step === 'success' && createdOrder && (
            <div className="text-center py-6 space-y-5">
              <CheckCircle2 className="w-12 h-12 text-[#2F4F3E] mx-auto" />
              <div>
                <h3 className="font-display text-xl font-bold text-[#1F1A17] mb-1">
                  شكراً لطلبك من AY SE Crochet
                </h3>
                <p className="text-sm text-[#655A52]">
                  رقم الطلب:{' '}
                  <span className="font-mono font-semibold text-[#1F1A17]">
                    {createdOrder.orderNumber}
                  </span>
                </p>
              </div>
              <div className="text-right bg-[#FAF8F5] border border-[#E7E2DA] rounded-xl p-4 text-sm space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#655A52]">طريقة الدفع</span>
                  <span className="inline-flex items-center gap-2 font-medium text-[#1F1A17]">
                    <PaymentBadge method={createdOrder.paymentMethod} size="sm" />
                    <span>{getPaymentMethodLabel(createdOrder.paymentMethod)}</span>
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#655A52]">الإجمالي المطلوب</span>
                  <span className="font-mono font-semibold text-[#1F1A17] tabular-nums">
                    {formatEGP(createdOrder.total)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#655A52]">العنوان</span>
                  <span className="font-medium text-[#1F1A17] truncate max-w-[200px]">
                    {createdOrder.city} — {createdOrder.address}
                  </span>
                </div>
              </div>
              {whatsappUrl && (
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#2F4F3E] hover:bg-[#1F1A17] rounded-lg transition-colors"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>
                    {createdOrder.paymentMethod === 'whatsapp_cash'
                      ? 'إرسال تفاصيل الطلب عبر واتساب'
                      : 'إرسال صورة التحويل عبر واتساب'}
                  </span>
                </a>
              )}
              <button
                type="button"
                onClick={() => {
                  setStep('cart');
                  onClose();
                }}
                className="w-full min-h-[44px] py-2.5 text-sm font-semibold text-white bg-[#1F1A17] hover:bg-[#2F4F3E] rounded-lg transition-colors cursor-pointer"
              >
                العودة للمتجر
              </button>
            </div>
          )}

          {step === 'cart' && (
            <>
              {items.length === 0 ? (
                <div className="text-center py-16">
                  <p className="text-sm text-[#655A52] mb-4">السلة فارغة حالياً.</p>
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-[42px] px-5 py-2 text-sm font-semibold text-white bg-[#2F4F3E] rounded-lg cursor-pointer"
                  >
                    تصفحي القطع
                  </button>
                </div>
              ) : (
                <ul className="divide-y divide-[#E7E2DA]">
                  {items.map(({ product, quantity }) => (
                    <li key={product.id} className="py-4 flex gap-3.5">
                      <div className="w-20 h-20 rounded-lg overflow-hidden bg-[#EFEAE2] shrink-0">
                        <SafeImage
                          src={product.imageUrl}
                          alt={product.name}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="flex-1 min-w-0">
                        <h3 className="text-sm font-semibold text-[#1F1A17] truncate">
                          {product.name}
                        </h3>
                        <p className="font-mono text-sm text-[#2F4F3E] tabular-nums mt-0.5">
                          {formatEGP(product.price)}
                        </p>
                        <div className="mt-2.5 flex items-center justify-between">
                          <div className="flex items-center border border-[#D8D1C7] rounded-md overflow-hidden">
                            <button
                              type="button"
                              onClick={() => onUpdateQty(product.id, quantity - 1)}
                              className="w-8 h-8 text-sm hover:bg-[#EFEAE2] cursor-pointer"
                              aria-label="تقليل الكمية"
                            >
                              −
                            </button>
                            <span className="w-8 text-center font-mono text-xs tabular-nums">
                              {quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => onUpdateQty(product.id, quantity + 1)}
                              className="w-8 h-8 text-sm hover:bg-[#EFEAE2] cursor-pointer"
                              aria-label="زيادة الكمية"
                            >
                              +
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => onRemoveItem(product.id)}
                            className="p-2 text-[#8A7F76] hover:text-red-700 cursor-pointer"
                            aria-label="حذف المنتج"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}

          {step === 'checkout' && (
            <form id="checkout-form" onSubmit={handleSubmitOrder} className="space-y-4">
              {!user && (
                <div className="p-3.5 rounded-xl bg-[#FAF8F5] border border-[#E7E2DA] space-y-2.5 text-center">
                  <p className="text-xs text-[#4E453E] leading-relaxed">
                    سجّلي الدخول بحساب جوجل لحفظ طلبك ومتابعة حالته بشكل دائم.
                  </p>
                  <button
                    type="button"
                    onClick={onRequireAuth}
                    className="min-h-[38px] px-4 py-1.5 text-xs font-semibold text-white bg-[#2F4F3E] hover:bg-[#1F1A17] rounded-lg cursor-pointer"
                  >
                    تسجيل الدخول بحساب جوجل
                  </button>
                </div>
              )}
              {error && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {error}
                </p>
              )}
              <div>
                <label className="block text-xs text-[#655A52] mb-1">الاسم بالكامل</label>
                <input
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#D8D1C7] rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#655A52] mb-1">رقم الهاتف</label>
                  <input
                    required
                    dir="ltr"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="010..."
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#D8D1C7] rounded-lg text-right"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#655A52] mb-1">المحافظة</label>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#D8D1C7] rounded-lg bg-white"
                  >
                    {EGYPT_CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs text-[#655A52] mb-1">العنوان بالتفصيل</label>
                <input
                  required
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="المنطقة والشارع ورقم العمارة"
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#D8D1C7] rounded-lg"
                />
              </div>
              <div className="p-3 rounded-lg bg-[#FAF8F5] border border-[#E7E2DA] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs text-[#4E453E] min-w-0">
                  <MapPin className="w-4 h-4 text-[#2F4F3E] shrink-0" />
                  <span className="truncate">
                    {customerLocation
                      ? `تم حفظ موقعك (${customerLocation.lat.toFixed(4)}, ${customerLocation.lng.toFixed(4)})`
                      : 'مشاركة موقعك لتسهيل وصول المندوب'}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={locating}
                  onClick={() => void handleCaptureLocation()}
                  className="inline-flex items-center gap-1 min-h-[34px] px-3 py-1 text-xs font-medium text-[#2F4F3E] border border-[#2F4F3E]/30 bg-white hover:bg-[#EFEAE2] rounded-lg cursor-pointer shrink-0 disabled:opacity-60"
                >
                  {locating && <Loader2 className="w-3 h-3 animate-spin" />}
                  <span>{customerLocation ? 'تحديث الموقع' : 'تحديد موقعي'}</span>
                </button>
                {locationError && (
                  <p className="w-full text-[11px] text-red-700">{locationError}</p>
                )}
              </div>
              <div>
                <label className="block text-xs text-[#655A52] mb-2">طريقة الدفع</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {(
                    ['cod', 'vodafone_cash', 'etisalat_cash', 'whatsapp_cash'] as PaymentMethod[]
                  ).map((method) => (
                    <button
                      key={method}
                      type="button"
                      onClick={() => setPaymentMethod(method)}
                      className={`min-h-[54px] px-3 py-2.5 text-xs font-semibold rounded-xl border transition-all flex items-center gap-2.5 text-right cursor-pointer ${
                        paymentMethod === method
                          ? 'border-[#2F4F3E] bg-[#2F4F3E]/10 text-[#1F1A17] shadow-sm'
                          : 'border-[#D8D1C7] bg-white text-[#4E453E] hover:border-[#2F4F3E]/50 hover:text-[#1F1A17]'
                      }`}
                    >
                      <PaymentBadge method={method} size="md" />
                      <span className="leading-snug">{getPaymentMethodLabel(method)}</span>
                    </button>
                  ))}
                </div>
              </div>

              {(paymentMethod === 'vodafone_cash' || paymentMethod === 'etisalat_cash') && (
                <div className="p-3.5 rounded-xl bg-[#FAF8F5] border border-[#E7E2DA] space-y-2.5">
                  <div className="flex items-center gap-2.5">
                    <PaymentBadge method={paymentMethod} size="sm" />
                    <p className="text-xs text-[#4E453E]">
                      رقم التحويل ({getPaymentMethodLabel(paymentMethod)}):{' '}
                      <span className="font-mono font-semibold text-[#1F1A17]" dir="ltr">
                        {(paymentMethod === 'vodafone_cash'
                          ? settings.vodafoneCashNumber
                          : settings.etisalatCashNumber) || 'سيتم إرساله عبر واتساب'}
                      </span>
                    </p>
                  </div>
                  <input
                    value={transferReference}
                    onChange={(e) => setTransferReference(e.target.value)}
                    placeholder="رقم العملية أو الهاتف المحول منه (اختياري)"
                    className="w-full min-h-[40px] px-3 py-1.5 text-xs border border-[#D8D1C7] rounded-lg bg-white"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs text-[#655A52] mb-1">ملاحظات إضافية (اختياري)</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#D8D1C7] rounded-lg"
                />
              </div>
            </form>
          )}
        </div>

        {step !== 'success' && items.length > 0 && (
          <div className="px-6 py-4 border-t border-[#E7E2DA] bg-[#FAF8F5] space-y-3">
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between text-[#655A52]">
                <span>المجموع الفرعي</span>
                <span className="font-mono tabular-nums">{formatEGP(subtotal)}</span>
              </div>
              <div className="flex justify-between text-[#655A52]">
                <span>الشحن</span>
                <span className="font-mono tabular-nums">
                  {shippingFee === 0 ? 'مجاني' : formatEGP(shippingFee)}
                </span>
              </div>
              <div className="flex justify-between font-semibold text-[#1F1A17] pt-1.5 border-t border-[#E7E2DA]">
                <span>الإجمالي</span>
                <span className="font-mono tabular-nums">{formatEGP(total)}</span>
              </div>
            </div>

            {step === 'cart' ? (
              <button
                type="button"
                onClick={() => setStep('checkout')}
                className="w-full min-h-[46px] py-2.5 text-sm font-semibold text-white bg-[#2F4F3E] hover:bg-[#1F1A17] rounded-lg transition-colors cursor-pointer"
              >
                متابعة إتمام الطلب
              </button>
            ) : (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setStep('cart')}
                  className="min-h-[46px] px-4 py-2.5 text-sm font-medium text-[#1F1A17] border border-[#D8D1C7] bg-white hover:bg-[#EFEAE2] rounded-lg cursor-pointer"
                >
                  رجوع
                </button>
                <button
                  type="submit"
                  form="checkout-form"
                  disabled={submitting}
                  className="flex-1 min-h-[46px] py-2.5 text-sm font-semibold text-white bg-[#2F4F3E] hover:bg-[#1F1A17] rounded-lg transition-colors cursor-pointer disabled:opacity-60"
                >
                  {submitting ? 'جاري تسجيل الطلب...' : 'تأكيد الطلب الآن'}
                </button>
              </div>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}
