import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { Camera, Loader2, LogOut, Mail, MapPin, Package, Phone, Trash2, X } from 'lucide-react';
import { BrandLogo } from './BrandLogo.tsx';
import { SafeImage } from './SafeImage.tsx';
import { EGYPT_CITIES, type AuthState } from '../types.ts';
import {
  ADMIN_EMAIL,
  signInWithGoogleAccount,
  signOutCurrentUser,
  updateUserProfileInCloud,
  uploadMediaToCloud,
} from '../services/cloudStore.ts';

interface AccountModalProps {
  open: boolean;
  auth: AuthState;
  hideAdminHint?: boolean;
  ordersCount?: number;
  craftRequestsCount?: number;
  onClose: () => void;
  onAuthUpdated: (nextAuth?: AuthState) => Promise<void> | void;
  onOpenAdmin: () => void;
  onOpenOrders?: () => void;
}

function getInitials(name?: string, email?: string): string {
  const clean = (name || '').trim();
  if (clean) {
    const parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return clean.slice(0, 2).toUpperCase();
  }
  return (email || 'A').slice(0, 1).toUpperCase();
}

function formatMemberSince(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return date.toLocaleDateString('ar-EG', { year: 'numeric', month: 'long' });
  } catch {
    return '';
  }
}

export function AccountModal({
  open,
  auth,
  hideAdminHint = false,
  ordersCount = 0,
  craftRequestsCount = 0,
  onClose,
  onAuthUpdated,
  onOpenAdmin,
  onOpenOrders,
}: AccountModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('القاهرة');
  const [address, setAddress] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setNotice('');
    if (auth.user) {
      setName(auth.user.name);
      setPhone(auth.user.phone);
      setCity(auth.user.city || 'القاهرة');
      setAddress(auth.user.address);
      setAvatarUrl(auth.user.avatarUrl || '');
    }
  }, [open, auth.user]);

  if (!open) return null;

  const handleGoogleSignIn = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await signInWithGoogleAccount();
      await onAuthUpdated({
        user: result.user,
        adminClaimed: true,
        isAuthorizedAdminDevice: result.isAuthorizedAdminDevice,
        adminDeviceLabel: result.adminDeviceLabel,
      });
      onClose();
      if (result.user.role === 'admin' && result.isAuthorizedAdminDevice) {
        onOpenAdmin();
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر تسجيل الدخول عبر جوجل.';
      if (message.includes('popup-closed-by-user')) {
        setError('تم إغلاق نافذة تسجيل الدخول قبل إكمال العملية.');
      } else if (message.includes('popup-blocked')) {
        setError('المتصفح منع نافذة تسجيل الدخول. يرجى السماح بالنوافذ المنبثقة والمحاولة مرة أخرى.');
      } else {
        setError(message);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAvatarSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !auth.user) return;
    if (!file.type.startsWith('image/')) {
      setError('يرجى اختيار ملف صورة صالح (JPG أو PNG أو WEBP).');
      return;
    }
    setUploadingAvatar(true);
    setError('');
    setNotice('');
    try {
      const uploaded = await uploadMediaToCloud(file, auth.user.id, true);
      const updated = await updateUserProfileInCloud(auth.user.id, {
        name: name.trim() || auth.user.name,
        phone,
        city,
        address,
        avatarUrl: uploaded.url,
      });
      setAvatarUrl(uploaded.url);
      await onAuthUpdated({ ...auth, user: updated });
      setNotice('تم تحديث صورتك الشخصية بنجاح.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر رفع الصورة الشخصية.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleRemoveAvatar = async () => {
    if (!auth.user) return;
    setUploadingAvatar(true);
    setError('');
    setNotice('');
    try {
      const updated = await updateUserProfileInCloud(auth.user.id, {
        name: name.trim() || auth.user.name,
        phone,
        city,
        address,
        avatarUrl: '',
      });
      setAvatarUrl('');
      await onAuthUpdated({ ...auth, user: updated });
      setNotice('تمت إزالة الصورة الشخصية.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إزالة الصورة.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleProfileSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!auth.user) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const updated = await updateUserProfileInCloud(auth.user.id, {
        name,
        phone,
        city,
        address,
        avatarUrl,
      });
      await onAuthUpdated({ ...auth, user: updated });
      setNotice('تم حفظ بيانات حسابك بشكل دائم بنجاح.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ التعديلات.');
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    setBusy(true);
    setError('');
    try {
      await signOutCurrentUser(auth.user);
      await onAuthUpdated({
        user: null,
        adminClaimed: true,
        isAuthorizedAdminDevice: false,
        adminDeviceLabel: '',
      });
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const memberSince = auth.user ? formatMemberSince(auth.user.createdAt) : '';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[92vh] overflow-y-auto bg-white rounded-2xl border border-[#E7E2DA] shadow-xl p-6 sm:p-7"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-5">
          <h2 className="font-display text-lg font-bold text-[#1F1A17]">حسابي الشخصي</h2>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-lg hover:bg-[#EFEAE2] flex items-center justify-center text-[#655A52] cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 mb-4 leading-relaxed">
            {error}
          </p>
        )}
        {notice && (
          <p className="text-xs text-[#2F4F3E] bg-[#2F4F3E]/5 border border-[#2F4F3E]/20 rounded-lg px-3 py-2 mb-4">
            {notice}
          </p>
        )}

        {auth.user ? (
          <div className="space-y-5">
            {/* Profile header with editable circular photo */}
            <div className="flex flex-col items-center text-center gap-3 pb-5 border-b border-[#E7E2DA]">
              <div className="relative">
                <div className="w-24 h-24 rounded-full overflow-hidden border-2 border-[#2F4F3E]/30 bg-[#EFEAE2] flex items-center justify-center shadow-sm">
                  {avatarUrl ? (
                    <SafeImage
                      src={avatarUrl}
                      alt={auth.user.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="font-display text-2xl font-bold text-[#2F4F3E] select-none">
                      {getInitials(auth.user.name, auth.user.email)}
                    </span>
                  )}
                  {uploadingAvatar && (
                    <div className="absolute inset-0 bg-black/45 flex items-center justify-center rounded-full">
                      <Loader2 className="w-6 h-6 text-white animate-spin" />
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={() => fileInputRef.current?.click()}
                  aria-label="تغيير صورة البروفايل"
                  title="إضافة أو تغيير الصورة"
                  className="absolute bottom-0 left-0 w-9 h-9 rounded-full bg-[#2F4F3E] hover:bg-[#1F1A17] text-white flex items-center justify-center border-2 border-white shadow-md cursor-pointer disabled:opacity-60"
                >
                  <Camera className="w-4 h-4" />
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => void handleAvatarSelected(e)}
                />
              </div>

              <div className="space-y-1 min-w-0 max-w-full">
                <h3 className="font-display text-base font-bold text-[#1F1A17] truncate">
                  {auth.user.name}
                </h3>
                <p className="text-xs text-[#655A52] flex items-center justify-center gap-1.5" dir="ltr">
                  <Mail className="w-3.5 h-3.5 shrink-0" />
                  <span className="font-mono truncate">{auth.user.email}</span>
                </p>
                <p className="text-[11px] text-[#8A7F76]">
                  <span className="font-medium text-[#2F4F3E]">
                    {auth.user.role === 'admin' ? 'صاحبة المتجر' : 'حساب عميل'}
                  </span>
                  {memberSince ? ` · عضو منذ ${memberSince}` : ''}
                </p>
              </div>

              <div className="flex items-center gap-2 pt-0.5">
                <button
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[34px] px-3.5 py-1 text-xs font-medium text-[#2F4F3E] border border-[#2F4F3E]/30 hover:bg-[#2F4F3E]/5 rounded-lg cursor-pointer disabled:opacity-60"
                >
                  {avatarUrl ? 'تغيير الصورة' : 'إضافة صورة بروفايل'}
                </button>
                {avatarUrl && (
                  <button
                    type="button"
                    disabled={uploadingAvatar}
                    onClick={() => void handleRemoveAvatar()}
                    aria-label="إزالة الصورة"
                    className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-lg cursor-pointer disabled:opacity-60"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>إزالة</span>
                  </button>
                )}
              </div>
            </div>

            {/* Account summary stats */}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  if (onOpenOrders) {
                    onOpenOrders();
                  } else {
                    onClose();
                  }
                }}
                className="p-3 rounded-xl bg-[#FAF8F5] border border-[#E7E2DA] hover:border-[#2F4F3E]/50 transition-colors text-right cursor-pointer"
              >
                <p className="text-[11px] text-[#655A52]">طلباتي</p>
                <p className="font-mono text-lg font-bold text-[#1F1A17] tabular-nums mt-0.5">
                  {ordersCount}
                </p>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (onOpenOrders) {
                    onOpenOrders();
                  } else {
                    onClose();
                  }
                }}
                className="p-3 rounded-xl bg-[#FAF8F5] border border-[#E7E2DA] hover:border-[#2F4F3E]/50 transition-colors text-right cursor-pointer"
              >
                <p className="text-[11px] text-[#655A52]">طلبات التفصيل والبيع</p>
                <p className="font-mono text-lg font-bold text-[#1F1A17] tabular-nums mt-0.5">
                  {craftRequestsCount}
                </p>
              </button>
            </div>

            {/* Current saved details preview */}
            <div className="p-3.5 rounded-xl bg-[#FAF8F5] border border-[#E7E2DA] space-y-2 text-xs text-[#4E453E]">
              <p className="font-semibold text-[#1F1A17]">تفاصيل الحساب المحفوظة</p>
              <div className="flex items-center gap-2">
                <Phone className="w-3.5 h-3.5 text-[#2F4F3E] shrink-0" />
                <span dir="ltr" className="font-mono">
                  {auth.user.phone || 'لم يُضف رقم هاتف بعد'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <MapPin className="w-3.5 h-3.5 text-[#2F4F3E] shrink-0" />
                <span>
                  {auth.user.city || 'القاهرة'}
                  {auth.user.address ? ` — ${auth.user.address}` : ' · لم يُضف عنوان بعد'}
                </span>
              </div>
              {onOpenOrders && (
                <button
                  type="button"
                  onClick={onOpenOrders}
                  className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium text-[#2F4F3E] hover:underline cursor-pointer"
                >
                  <Package className="w-3.5 h-3.5" />
                  <span>عرض كل الطلبات والتفصيل</span>
                </button>
              )}
            </div>

            {/* Edit account details form */}
            <form onSubmit={handleProfileSave} className="space-y-3.5 pt-2 border-t border-[#E7E2DA]">
              <p className="text-xs font-semibold text-[#1F1A17]">تعديل بيانات الحساب</p>
              <div>
                <label className="block text-xs text-[#655A52] mb-1">الاسم بالكامل</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#D8D1C7] rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#655A52] mb-1">رقم الهاتف</label>
                  <input
                    dir="ltr"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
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
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="المنطقة والشارع ورقم العمارة"
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#D8D1C7] rounded-lg"
                />
              </div>
              <button
                type="submit"
                disabled={busy || uploadingAvatar}
                className="w-full min-h-[44px] py-2.5 text-sm font-semibold text-white bg-[#2F4F3E] hover:bg-[#1F1A17] rounded-lg cursor-pointer disabled:opacity-60"
              >
                {busy ? 'جاري الحفظ...' : 'حفظ البيانات'}
              </button>
              {auth.user.role === 'admin' && auth.isAuthorizedAdminDevice && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAdmin();
                  }}
                  className="w-full min-h-[42px] py-2 text-sm font-medium text-[#2F4F3E] border border-[#2F4F3E] rounded-lg hover:bg-[#2F4F3E]/5 cursor-pointer"
                >
                  فتح لوحة إدارة المتجر
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleLogout()}
                className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 text-sm text-[#655A52] hover:text-red-700 cursor-pointer disabled:opacity-60"
              >
                <LogOut className="w-4 h-4" />
                <span>تسجيل الخروج</span>
              </button>
            </form>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="text-center space-y-2.5 py-2">
              <BrandLogo variant="mark" className="h-14 w-14 mx-auto" alt="AY SE Crochet" />
              <h3 className="font-display text-base font-bold text-[#1F1A17]">
                دخول آمن ودائم بحساب جوجل
              </h3>
              <p className="text-xs text-[#655A52] leading-relaxed">
                سجّلي الدخول مرة واحدة فقط ليبقى حسابك مفتوحاً بشكل دائم حتى تضغطي تسجيل الخروج بنفسك. يمكنك إضافة صورتك الشخصية وحفظ عنوانك ومتابعة طلباتك وطلبات التفصيل في أي وقت.
              </p>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleGoogleSignIn()}
              className="w-full min-h-[48px] inline-flex items-center justify-center gap-3 px-4 py-2.5 text-sm font-semibold text-white bg-[#2F4F3E] hover:bg-[#1F1A17] rounded-lg transition-colors cursor-pointer disabled:opacity-60"
            >
              <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#FFFFFF"
                  d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
                />
              </svg>
              <span>{busy ? 'جاري تسجيل الدخول...' : 'المتابعة باستخدام Google'}</span>
            </button>

            {!hideAdminHint && (
              <div className="bg-[#FAF8F5] border border-[#E7E2DA] rounded-xl p-3.5 text-xs text-[#655A52] leading-relaxed">
                حساب الإدارة (<span className="font-mono text-[#1F1A17]" dir="ltr">{ADMIN_EMAIL}</span>) يفتح لوحة التحكم تلقائياً بحد أقصى <strong className="text-[#1F1A17]">جهازين مصرح بهما فقط</strong>.
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
