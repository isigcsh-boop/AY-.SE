import { useEffect, useRef, useState } from 'react';
import { Bell, BellOff, BellRing, Check, Package, Scissors, ShoppingBag, Trash2, Volume2, VolumeX } from 'lucide-react';
import type { AppNotification, BrowserPermissionState } from '../utils/notifications.ts';

interface NotificationCenterProps {
  notifications: AppNotification[];
  browserPermission: BrowserPermissionState;
  soundEnabled: boolean;
  onEnableBrowserNotifications: () => Promise<void> | void;
  onTestPush?: () => Promise<void> | void;
  onToggleSound: () => void;
  onMarkAllRead: () => void;
  onClearAll: () => void;
  onSelectNotification: (item: AppNotification) => void;
}

function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'الآن';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `منذ ${diffMin} د`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `منذ ${diffHours} س`;
  const diffDays = Math.floor(diffHours / 24);
  return `منذ ${diffDays} ي`;
}

export function NotificationCenter({
  notifications,
  browserPermission,
  soundEnabled,
  onEnableBrowserNotifications,
  onTestPush,
  onToggleSound,
  onMarkAllRead,
  onClearAll,
  onSelectNotification,
}: NotificationCenterProps) {
  const [open, setOpen] = useState(false);
  const [testingPush, setTestingPush] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const unreadCount = notifications.filter((n) => !n.read).length;

  useEffect(() => {
    if (!open) return;
    const handleOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const renderIcon = (kind: AppNotification['kind']) => {
    if (kind === 'order') return <ShoppingBag className="w-4 h-4 text-[#2F4F3E] shrink-0" />;
    if (kind === 'craft_request') return <Scissors className="w-4 h-4 text-[#2F4F3E] shrink-0" />;
    return <Package className="w-4 h-4 text-[#2F4F3E] shrink-0" />;
  };

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="relative w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center rounded-xl text-[#1F1A17] border border-[#E7E2DA] bg-white hover:bg-[#EFEAE2] transition-colors cursor-pointer"
        aria-label={unreadCount > 0 ? `الإشعارات (${unreadCount} غير مقروء)` : 'الإشعارات'}
        title="الإشعارات"
      >
        {browserPermission === 'granted' ? (
          <BellRing className="w-4 h-4" />
        ) : (
          <Bell className="w-4 h-4" />
        )}
        {unreadCount > 0 && (
          <span className="absolute -top-1.5 -left-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white font-mono text-[10px] font-semibold flex items-center justify-center tabular-nums shadow-sm">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          className="fixed sm:absolute top-[68px] sm:top-[calc(100%+10px)] left-3 right-3 sm:right-auto sm:left-0 sm:w-[340px] z-50 bg-white border border-[#E7E2DA] rounded-2xl shadow-2xl overflow-hidden"
          role="dialog"
          aria-label="مركز الإشعارات"
        >
          {/* Header */}
          <div className="px-4 py-3 border-b border-[#E7E2DA] flex items-center justify-between gap-2 bg-[#FAF8F5]">
            <h3 className="font-display text-sm font-bold text-[#1F1A17]">الإشعارات</h3>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onToggleSound}
                aria-label={soundEnabled ? 'كتم صوت الإشعارات' : 'تشغيل صوت الإشعارات'}
                title={soundEnabled ? 'كتم الصوت' : 'تشغيل الصوت'}
                className="w-8 h-8 rounded-lg hover:bg-[#EFEAE2] flex items-center justify-center text-[#655A52] cursor-pointer"
              >
                {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </button>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={onMarkAllRead}
                  className="inline-flex items-center gap-1 min-h-[32px] px-2.5 py-1 text-[11px] font-medium text-[#2F4F3E] hover:bg-[#2F4F3E]/10 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>قراءة الكل</span>
                </button>
              )}
            </div>
          </div>

          {/* Device push control */}
          <div className="px-4 py-3 border-b border-[#E7E2DA] bg-white">
            {browserPermission === 'default' && (
              <div className="flex items-center justify-between gap-3">
                <p className="text-[11px] text-[#4E453E] leading-relaxed">
                  فعّلي إشعارات الجهاز ليصلك تنبيه فوري عند نزول منتج جديد أو وصول طلب — حتى لو المتجر مقفول.
                </p>
                <button
                  type="button"
                  onClick={() => void onEnableBrowserNotifications()}
                  className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-white bg-[#2F4F3E] hover:bg-[#1F1A17] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                >
                  تفعيل
                </button>
              </div>
            )}
            {browserPermission === 'granted' && (
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs text-[#2F4F3E] font-medium">
                  <BellRing className="w-3.5 h-3.5 shrink-0" />
                  <span>إشعارات الخلفية مفعّلة على جهازك</span>
                </div>
                {onTestPush && (
                  <button
                    type="button"
                    disabled={testingPush}
                    onClick={() => {
                      setTestingPush(true);
                      void Promise.resolve(onTestPush()).finally(() => setTestingPush(false));
                    }}
                    className="min-h-[30px] px-2.5 py-1 text-[11px] font-medium text-[#2F4F3E] border border-[#2F4F3E]/30 hover:bg-[#2F4F3E]/10 rounded-lg whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    {testingPush ? 'جاري...' : 'اختبار'}
                  </button>
                )}
              </div>
            )}
            {browserPermission === 'denied' && (
              <div className="flex items-start gap-2 text-[11px] text-[#655A52]">
                <BellOff className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>تم حظر الإشعارات من المتصفح. يمكنك تفعيلها من إعدادات الموقع في المتصفح.</span>
              </div>
            )}
            {browserPermission === 'unsupported' && (
              <p className="text-[11px] text-[#655A52]">
                ستصلك الإشعارات داخل المتجر مباشرة عند وجود تحديثات جديدة.
              </p>
            )}
          </div>

          {/* List */}
          <div className="max-h-[320px] overflow-y-auto divide-y divide-[#E7E2DA]">
            {notifications.length === 0 ? (
              <div className="py-10 px-4 text-center text-xs text-[#8A7F76]">
                لا توجد إشعارات جديدة حالياً.
              </div>
            ) : (
              notifications.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onSelectNotification(item);
                    setOpen(false);
                  }}
                  className={`w-full px-4 py-3 text-right flex items-start gap-3 hover:bg-[#FAF8F5] transition-colors cursor-pointer ${
                    !item.read ? 'bg-[#2F4F3E]/5' : ''
                  }`}
                >
                  <span className="w-8 h-8 rounded-lg bg-[#EFEAE2] flex items-center justify-center mt-0.5 shrink-0">
                    {renderIcon(item.kind)}
                  </span>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-[#1F1A17] truncate">{item.title}</p>
                      <span className="text-[10px] text-[#8A7F76] shrink-0">
                        {formatRelativeTime(item.createdAt)}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#655A52] leading-relaxed line-clamp-2">
                      {item.body}
                    </p>
                  </div>
                </button>
              ))
            )}
          </div>

          {/* Footer */}
          {notifications.length > 0 && (
            <div className="px-4 py-2.5 border-t border-[#E7E2DA] bg-[#FAF8F5] flex justify-end">
              <button
                type="button"
                onClick={onClearAll}
                className="inline-flex items-center gap-1 text-[11px] text-[#655A52] hover:text-red-700 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>مسح السجل</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
