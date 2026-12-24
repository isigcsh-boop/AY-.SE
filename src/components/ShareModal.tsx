import { useEffect, useState } from 'react';
import { Check, Copy, Share2, X } from 'lucide-react';

interface ShareModalProps {
  open: boolean;
  onClose: () => void;
  onToast?: (message: string) => void;
}

const STORE_SHARE_URL = 'https://ay-se-crochet.ai.studio/';
const STORE_SHARE_TITLE = 'AY SE Crochet — متجر الكروشيه والهاند ميد';
const STORE_SHARE_DESCRIPTION =
  'قطع كروشيه مصنوعة يدوياً بعناية في مصر: شنط، ملابس، أميجورومي، ديكور منزلي، وتفصيل خاص حسب الطلب.';
const STORE_SHARE_IMAGE_PATH = '/assets/ayse-og.png';

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to hidden textarea copy below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function ShareModal({ open, onClose, onToast }: ShareModalProps) {
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCardText, setCopiedCardText] = useState(false);
  const [sharingNative, setSharingNative] = useState(false);

  useEffect(() => {
    if (!open) {
      setCopiedLink(false);
      setCopiedCardText(false);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const shareText = `${STORE_SHARE_TITLE}\n${STORE_SHARE_DESCRIPTION}\n${STORE_SHARE_URL}`;
  const encodedUrl = encodeURIComponent(STORE_SHARE_URL);
  const encodedText = encodeURIComponent(`${STORE_SHARE_TITLE}\n${STORE_SHARE_DESCRIPTION}`);
  const encodedFull = encodeURIComponent(shareText);

  const handleCopyLink = async () => {
    const ok = await copyTextToClipboard(STORE_SHARE_URL);
    if (ok) {
      setCopiedLink(true);
      onToast?.('تم نسخ رابط المتجر بنجاح');
      window.setTimeout(() => setCopiedLink(false), 2500);
    } else {
      onToast?.('تعذر نسخ الرابط، يمكنك نسخه يدوياً');
    }
  };

  const handleCopyWithDetails = async () => {
    const ok = await copyTextToClipboard(shareText);
    if (ok) {
      setCopiedCardText(true);
      onToast?.('تم نسخ اسم المتجر والوصف والرابط');
      window.setTimeout(() => setCopiedCardText(false), 2500);
    } else {
      onToast?.('تعذر النسخ، يمكنك نسخ الرابط يدوياً');
    }
  };

  const handleNativeShare = async () => {
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
      await handleCopyWithDetails();
      return;
    }

    setSharingNative(true);
    try {
      let sharePayload: ShareData = {
        title: STORE_SHARE_TITLE,
        text: `${STORE_SHARE_TITLE} — ${STORE_SHARE_DESCRIPTION}`,
        url: STORE_SHARE_URL,
      };

      // Attach the actual 1200x630 store preview image when the device supports file sharing
      try {
        const res = await fetch(STORE_SHARE_IMAGE_PATH);
        if (res.ok) {
          const blob = await res.blob();
          const imageFile = new File([blob], 'ay-se-crochet.png', { type: 'image/png' });
          if (
            typeof navigator.canShare === 'function' &&
            navigator.canShare({ files: [imageFile] })
          ) {
            sharePayload = {
              title: STORE_SHARE_TITLE,
              text: shareText,
              files: [imageFile],
            };
          }
        }
      } catch {
        // Fall back gracefully to URL/title share so OS crawlers render OG preview card
      }

      await navigator.share(sharePayload);
    } catch (err) {
      // User cancelling share sheet is expected — don't show error toast
      if (!(err instanceof Error) || err.name !== 'AbortError') {
        await handleCopyWithDetails();
      }
    } finally {
      setSharingNative(false);
    }
  };

  const socialTargets = [
    {
      key: 'whatsapp',
      label: 'واتساب',
      href: `https://wa.me/?text=${encodedFull}`,
      className: 'hover:border-[#25D366] hover:text-[#128C7E]',
      icon: (
        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.25-1.38a9.86 9.86 0 0 0 4.79 1.22h.01c5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0 0 12.04 2zm5.79 14.11c-.24.68-1.42 1.31-1.95 1.39-.5.07-1.13.1-1.83-.12-.42-.13-.97-.31-1.66-.61-2.92-1.26-4.83-4.2-4.97-4.39-.14-.19-1.18-1.57-1.18-3 0-1.43.75-2.13 1.02-2.42.27-.29.58-.36.77-.36.19 0 .39 0 .56.01.18.01.42-.07.66.5.24.58.83 2.02.9 2.17.07.14.12.31.02.5-.1.19-.14.31-.29.48-.14.17-.3.38-.43.51-.14.14-.29.3-.13.58.17.29.75 1.24 1.61 2 .17.15 1.11.98 1.98 1.26.29.1.46.08.63-.1.17-.19.72-.84.91-1.13.19-.29.39-.24.65-.14.27.1 1.69.8 1.98.94.29.14.48.22.55.34.07.12.07.7-.17 1.38z" />
        </svg>
      ),
    },
    {
      key: 'facebook',
      label: 'فيسبوك',
      href: `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}&quote=${encodedText}`,
      className: 'hover:border-[#1877F2] hover:text-[#1877F2]',
      icon: (
        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M13.5 22v-8h2.7l.4-3h-3.1V9.1c0-.87.24-1.46 1.49-1.46H17V4.9c-.3-.04-1.3-.13-2.48-.13-2.45 0-4.12 1.5-4.12 4.24V11H7.7v3h2.7v8h3.1z" />
        </svg>
      ),
    },
    {
      key: 'telegram',
      label: 'تيليجرام',
      href: `https://t.me/share/url?url=${encodedUrl}&text=${encodedText}`,
      className: 'hover:border-[#229ED9] hover:text-[#229ED9]',
      icon: (
        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M21.9 4.6 18.6 20c-.2 1.1-.9 1.4-1.8.9l-5-3.7-2.4 2.3c-.3.3-.5.5-1 .5l.4-5.1 9.3-8.4c.4-.4-.1-.6-.6-.2L6 13.5l-4.9-1.5c-1.1-.3-1.1-1.1.2-1.6l19.2-7.4c.9-.3 1.7.2 1.4 1.6z" />
        </svg>
      ),
    },
    {
      key: 'x',
      label: 'إكس',
      href: `https://twitter.com/intent/tweet?url=${encodedUrl}&text=${encodedText}`,
      className: 'hover:border-[#1F1A17] hover:text-[#1F1A17]',
      icon: (
        <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M18.9 2H22l-6.8 7.8L23.2 22h-6.3l-4.9-7.1L5.7 22H2.6l7.3-8.4L.8 2h6.4l4.4 6.4L18.9 2zm-1.1 18h1.7L6.3 3.9H4.4L17.8 20z" />
        </svg>
      ),
    },
  ];

  const canUseNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="مشاركة متجر AY SE Crochet"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white border border-[#E7E2DA] rounded-3xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#E7E2DA] bg-[#FAF8F5] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Share2 className="w-4 h-4 text-[#2F4F3E]" />
            <h2 className="font-display text-base font-bold text-[#1F1A17]">مشاركة المتجر</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="w-8 h-8 rounded-lg hover:bg-[#EFEAE2] flex items-center justify-center text-[#655A52] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Rich Share Card Preview (Store Image + Name + Link) */}
          <div className="border border-[#E7E2DA] rounded-2xl overflow-hidden bg-[#FAF8F5]">
            <div className="aspect-[1200/630] w-full bg-[#2b1d15] overflow-hidden">
              <img
                src={STORE_SHARE_IMAGE_PATH}
                alt={STORE_SHARE_TITLE}
                className="w-full h-full object-cover"
              />
            </div>
            <div className="p-3.5 space-y-1">
              <h3 className="font-display text-sm font-bold text-[#1F1A17]">
                {STORE_SHARE_TITLE}
              </h3>
              <p className="text-xs text-[#655A52] leading-relaxed line-clamp-2">
                {STORE_SHARE_DESCRIPTION}
              </p>
              <p
                dir="ltr"
                className="font-mono text-[11px] text-[#2F4F3E] truncate pt-0.5 text-left"
              >
                {STORE_SHARE_URL}
              </p>
            </div>
          </div>

          {/* Copy Link Row */}
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={STORE_SHARE_URL}
              dir="ltr"
              aria-label="رابط المتجر"
              onFocus={(e) => e.currentTarget.select()}
              className="flex-1 min-w-0 h-11 px-3 text-xs font-mono bg-[#FAF8F5] border border-[#D8D1C7] rounded-xl text-[#1F1A17]"
            />
            <button
              type="button"
              onClick={() => void handleCopyLink()}
              className="h-11 px-4 rounded-xl bg-[#2F4F3E] hover:bg-[#1F1A17] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              {copiedLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copiedLink ? 'تم النسخ' : 'نسخ الرابط'}</span>
            </button>
          </div>

          {/* Native Share (sends actual store image + name + link to WhatsApp/Instagram/etc.) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {canUseNativeShare && (
              <button
                type="button"
                disabled={sharingNative}
                onClick={() => void handleNativeShare()}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#1F1A17] hover:bg-[#2F4F3E] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
              >
                <Share2 className="w-4 h-4" />
                <span>{sharingNative ? 'جاري التجهيز...' : 'مشاركة بالصورة والتفاصيل'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleCopyWithDetails()}
              className={`min-h-[42px] px-4 py-2 rounded-xl border border-[#D8D1C7] bg-white hover:border-[#2F4F3E] hover:text-[#2F4F3E] text-xs font-medium text-[#1F1A17] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                canUseNativeShare ? '' : 'sm:col-span-2'
              }`}
            >
              {copiedCardText ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copiedCardText ? 'تم نسخ البطاقة' : 'نسخ الاسم والوصف والرابط'}</span>
            </button>
          </div>

          {/* Direct Social Share Buttons */}
          <div className="pt-2 border-t border-[#E7E2DA] space-y-2.5">
            <p className="text-[11px] font-medium text-[#655A52]">
              أو شارك مباشرة على المنصات الاجتماعية:
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {socialTargets.map((target) => (
                <a
                  key={target.key}
                  href={target.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`min-h-[40px] px-2.5 py-2 rounded-xl border border-[#E7E2DA] bg-[#FAF8F5] text-xs font-medium text-[#1F1A17] inline-flex items-center justify-center gap-1.5 transition-colors ${target.className}`}
                >
                  {target.icon}
                  <span>{target.label}</span>
                </a>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
