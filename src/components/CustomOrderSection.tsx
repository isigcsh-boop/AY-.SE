import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { CheckCircle2, ImagePlus, Loader2, MapPin, X } from 'lucide-react';
import {
  EGYPT_CITIES,
  getCategoryLabel,
  type CategoryId,
  type CraftKind,
  type CraftRequest,
  type CustomerLocation,
  type UserProfile,
} from '../types.ts';
import { createCraftRequestInCloud, uploadMediaToCloud } from '../services/cloudStore.ts';
import { requestBrowserLocation } from '../utils/geolocation.ts';
import { SafeImage } from './SafeImage.tsx';

interface CustomOrderSectionProps {
  user: UserProfile | null;
  customerLocation: CustomerLocation | null;
  onLocationCaptured: (loc: CustomerLocation) => void;
  onCreated: (req: CraftRequest) => void;
  onRequireAuth: () => void;
}

export function CustomOrderSection({
  user,
  customerLocation,
  onLocationCaptured,
  onCreated,
  onRequireAuth,
}: CustomOrderSectionProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [kind, setKind] = useState<CraftKind>('custom_order');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [city, setCity] = useState('القاهرة');
  const [itemType, setItemType] = useState('');
  const [category, setCategory] = useState<CategoryId>('bags');
  const [yarnType, setYarnType] = useState('');
  const [color, setColor] = useState('');
  const [size, setSize] = useState('');
  const [budgetPrice, setBudgetPrice] = useState('');
  const [notes, setNotes] = useState('');
  const [referenceImageUrl, setReferenceImageUrl] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successNumber, setSuccessNumber] = useState('');

  useEffect(() => {
    if (user) {
      setCustomerName((p) => p || user.name);
      setCustomerPhone((p) => p || user.phone);
      setCity((p) => p || user.city || 'القاهرة');
    }
  }, [user]);

  const handlePhotoPick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!user) {
      setError('يرجى تسجيل الدخول بحساب جوجل أولاً لرفع صورة مرجعية.');
      if (fileRef.current) fileRef.current.value = '';
      onRequireAuth();
      return;
    }
    setUploadingImage(true);
    setError('');
    try {
      const saved = await uploadMediaToCloud(file, user.id, true);
      setReferenceImageUrl(saved.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر رفع الصورة من المعرض.');
    } finally {
      setUploadingImage(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      setError('يرجى تسجيل الدخول بحساب جوجل أولاً لإرسال طلب التفصيل الخاص وحفظه.');
      onRequireAuth();
      return;
    }
    setSubmitting(true);
    setError('');
    setSuccessNumber('');
    try {
      const created = await createCraftRequestInCloud({
        userId: user.id,
        kind,
        customerName,
        customerPhone,
        city,
        itemType,
        category,
        yarnType,
        color,
        size,
        budgetPrice: Number(budgetPrice) || 0,
        notes,
        referenceImageUrl,
        customerLocation,
      });
      onCreated(created);
      setSuccessNumber(created.requestNumber);
      setItemType('');
      setYarnType('');
      setColor('');
      setSize('');
      setBudgetPrice('');
      setNotes('');
      setReferenceImageUrl('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إرسال الطلب.');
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

  return (
    <section
      id="custom-order"
      className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 border-t border-[#E7E2DA]"
    >
      <div className="max-w-2xl mb-8">
        <p className="text-xs font-medium text-[#2F4F3E] mb-2">تفصيل خاص أو بيع قطعك</p>
        <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#1F1A17] mb-3">
          صمّمي قطعتك على ذوقك أو اعرضي شغلك للبيع
        </h2>
        <p className="text-sm leading-relaxed text-[#655A52]">
          أرفقي صورة من معرض هاتفك للتصميم الذي ترغبين في تنفيذه أو القطعة الجاهزة التي تريدين عرضها، وسنرد عليكِ بالسعر النهائي ومدة التنفيذ.
        </p>
      </div>

      <div className="inline-flex p-1 bg-[#EFEAE2] rounded-xl mb-8">
        <button
          type="button"
          onClick={() => setKind('custom_order')}
          className={`min-h-[42px] px-5 py-2 text-sm font-medium rounded-lg transition-colors cursor-pointer ${
            kind === 'custom_order'
              ? 'bg-white text-[#1F1A17] shadow-xs'
              : 'text-[#655A52] hover:text-[#1F1A17]'
          }`}
        >
          طلب تفصيل خاص
        </button>
        <button
          type="button"
          onClick={() => setKind('sell_piece')}
          className={`min-h-[42px] px-5 py-2 text-sm font-medium rounded-lg transition-colors cursor-pointer ${
            kind === 'sell_piece'
              ? 'bg-white text-[#1F1A17] shadow-xs'
              : 'text-[#655A52] hover:text-[#1F1A17]'
          }`}
        >
          اعرض قطعة للبيع
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 bg-white border border-[#E7E2DA] rounded-3xl p-6 sm:p-8 space-y-5 shadow-[0_12px_36px_-24px_rgba(28,22,20,0.16)]"
        >
          <h3 className="font-display text-lg font-bold text-[#1F1A17]">
            {kind === 'custom_order' ? 'تفاصيل التصميم المطلوب' : 'تفاصيل القطعة المعروضة للبيع'}
          </h3>

          {successNumber && (
            <div className="p-4 rounded-xl bg-[#2F4F3E]/5 border border-[#2F4F3E]/20 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-[#2F4F3E] shrink-0 mt-0.5" />
              <div className="text-sm text-[#1F1A17]">
                تم استلام طلبك بنجاح برقم{' '}
                <span className="font-mono font-semibold">{successNumber}</span>. سنتواصل معكِ قريباً بالتسعير والتفاصيل.
              </div>
            </div>
          )}

          {!user && (
            <div className="p-3.5 rounded-xl bg-[#FAF8F5] border border-[#E7E2DA] flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-[#4E453E]">
                سجّلي الدخول بحساب جوجل لحفظ طلبك وصورتك بشكل دائم ومتابعة الرد والتسعير.
              </p>
              <button
                type="button"
                onClick={onRequireAuth}
                className="min-h-[38px] px-4 py-1.5 text-xs font-semibold text-white bg-[#2F4F3E] hover:bg-[#1F1A17] rounded-lg cursor-pointer whitespace-nowrap"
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-[#655A52] mb-1">الاسم بالكامل</label>
              <input
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#D8D1C7] rounded-lg"
              />
            </div>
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
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
            <div>
              <label className="block text-xs text-[#655A52] mb-1">القسم</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as CategoryId)}
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#D8D1C7] rounded-lg bg-white"
              >
                {(['bags', 'apparel', 'home', 'amigurumi', 'yarn'] as CategoryId[]).map((cat) => (
                  <option key={cat} value={cat}>
                    {getCategoryLabel(cat)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-[#655A52] mb-1">نوع القطعة</label>
              <input
                required
                value={itemType}
                onChange={(e) => setItemType(e.target.value)}
                placeholder="مثال: شنطة توت / كارديجان شتوي"
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#D8D1C7] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs text-[#655A52] mb-1">
                {kind === 'custom_order' ? 'الميزانية التقريبية (ج.م)' : 'السعر المطلوب (ج.م)'}
              </label>
              <input
                type="number"
                min={0}
                value={budgetPrice}
                onChange={(e) => setBudgetPrice(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm font-mono border border-[#D8D1C7] rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs text-[#655A52] mb-1">نوع الخيط</label>
              <input
                value={yarnType}
                onChange={(e) => setYarnType(e.target.value)}
                placeholder="قطن / مكرمية"
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#D8D1C7] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs text-[#655A52] mb-1">اللون</label>
              <input
                value={color}
                onChange={(e) => setColor(e.target.value)}
                placeholder="زيتوني / بيج"
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#D8D1C7] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs text-[#655A52] mb-1">المقاس</label>
              <input
                value={size}
                onChange={(e) => setSize(e.target.value)}
                placeholder="M أو 30×25 سم"
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#D8D1C7] rounded-lg"
              />
            </div>
          </div>

          {/* Reference Photo Upload from Device Gallery */}
          <div>
            <label className="block text-xs text-[#655A52] mb-2">
              صورة مرجعية من المعرض (اختياري)
            </label>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              onChange={(e) => void handlePhotoPick(e)}
              className="hidden"
            />
            {referenceImageUrl ? (
              <div className="relative w-32 h-32 rounded-xl overflow-hidden border border-[#E7E2DA] bg-[#EFEAE2]">
                <SafeImage
                  src={referenceImageUrl}
                  alt="صورة مرجعية"
                  className="w-full h-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => setReferenceImageUrl('')}
                  className="absolute top-1.5 left-1.5 w-7 h-7 rounded-md bg-black/60 hover:bg-red-700 text-white flex items-center justify-center cursor-pointer"
                  aria-label="حذف الصورة"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={uploadingImage}
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 text-sm font-medium text-[#1F1A17] border border-dashed border-[#D8D1C7] bg-[#FAF8F5] hover:border-[#2F4F3E] rounded-lg transition-colors cursor-pointer disabled:opacity-60"
              >
                {uploadingImage ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[#2F4F3E]" />
                ) : (
                  <ImagePlus className="w-4 h-4 text-[#2F4F3E]" />
                )}
                <span>
                  {uploadingImage ? 'جاري رفع الصورة...' : 'اختاري صورة من معرض هاتفك'}
                </span>
              </button>
            )}
          </div>

          <div>
            <label className="block text-xs text-[#655A52] mb-1">ملاحظات وتفاصيل إضافية</label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="اكتبي أي تفاصيل عن البطانة أو المقابض أو موعد التسليم المطلوب..."
              className="w-full px-3 py-2 text-sm border border-[#D8D1C7] rounded-lg"
            />
          </div>

          <div className="p-3 rounded-lg bg-[#FAF8F5] border border-[#E7E2DA] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-[#4E453E] min-w-0">
              <MapPin className="w-4 h-4 text-[#2F4F3E] shrink-0" />
              <span className="truncate">
                {customerLocation
                  ? `تم إرفاق موقعك (${customerLocation.lat.toFixed(4)}, ${customerLocation.lng.toFixed(4)})`
                  : 'إرفاق موقعك الحالي مع الطلب (اختياري)'}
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

          <button
            type="submit"
            disabled={submitting}
            className="w-full sm:w-auto min-h-[48px] px-8 py-2.5 text-sm font-semibold text-white bg-[#2F4F3E] hover:bg-[#1F1A17] rounded-xl transition-colors cursor-pointer disabled:opacity-60 shadow-sm"
          >
            {submitting ? 'جاري إرسال الطلب...' : 'إرسال الطلب'}
          </button>
        </form>

        <div className="lg:col-span-5 space-y-6 py-2">
          <div className="pb-6 border-b border-[#E7E2DA]">
            <h3 className="font-display text-base font-bold text-[#1F1A17] mb-2">
              01. شاركينا الفكرة أو الصورة
            </h3>
            <p className="text-sm leading-relaxed text-[#655A52]">
              ارفعي صورة من معرض جهازك مع اللون والمقاس المفضلين لتكون الصورة واضحة منذ البداية.
            </p>
          </div>
          <div className="pb-6 border-b border-[#E7E2DA]">
            <h3 className="font-display text-base font-bold text-[#1F1A17] mb-2">
              02. تسعير واضح وتأكيد الخامات
            </h3>
            <p className="text-sm leading-relaxed text-[#655A52]">
              نراجع تفاصيل الطلب ونرسل لكِ السعر النهائي وموعد الشحن المتوقع قبل بدء التنفيذ.
            </p>
          </div>
          <div>
            <h3 className="font-display text-base font-bold text-[#1F1A17] mb-2">
              03. تنفيذ يدوي وشحن لكل المحافظات
            </h3>
            <p className="text-sm leading-relaxed text-[#655A52]">
              كل قطعة تُنفّذ يدوياً بغرز متماسكة وخامات قطن طبيعي، وتُشحن بتغليف يحافظ على شكلها.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
