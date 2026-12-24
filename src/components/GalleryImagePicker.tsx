import { useRef, useState } from 'react';
import type { DragEvent, ChangeEvent } from 'react';
import {
  Check,
  ImagePlus,
  Link as LinkIcon,
  Loader2,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { STUDIO_PRESET_IMAGES, type UploadedMedia } from '../types.ts';
import { uploadMediaToCloud } from '../services/cloudStore.ts';
import { SafeImage } from './SafeImage.tsx';

interface GalleryImagePickerProps {
  ownerUid: string;
  imageUrl: string;
  galleryImages: string[];
  uploadedMedia: UploadedMedia[];
  onChange: (next: { imageUrl: string; galleryImages: string[] }) => void;
  onMediaUploaded: (media: UploadedMedia) => void;
  onMediaDeleted: (mediaId: string) => Promise<void>;
}

type PickerTab = 'device' | 'library' | 'presets' | 'url';

export function GalleryImagePicker({
  ownerUid,
  imageUrl,
  galleryImages,
  uploadedMedia,
  onChange,
  onMediaUploaded,
  onMediaDeleted,
}: GalleryImagePickerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [activeTab, setActiveTab] = useState<PickerTab>('device');
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const normalizedGallery = Array.from(
    new Set([imageUrl, ...galleryImages].map((u) => u.trim()).filter(Boolean))
  );

  const addImageUrl = (url: string, makePrimary = false) => {
    const clean = url.trim();
    if (!clean) return;
    const exists = normalizedGallery.includes(clean);
    let nextGallery = exists ? normalizedGallery : [...normalizedGallery, clean].slice(0, 8);
    let nextPrimary = imageUrl || clean;
    if (makePrimary || !imageUrl) {
      nextPrimary = clean;
      nextGallery = [clean, ...nextGallery.filter((item) => item !== clean)].slice(0, 8);
    }
    onChange({ imageUrl: nextPrimary, galleryImages: nextGallery });
  };

  const toggleImageFromLibrary = (url: string) => {
    if (normalizedGallery.includes(url)) {
      removeImage(url);
    } else {
      addImageUrl(url, !imageUrl);
    }
  };

  const removeImage = (url: string) => {
    const nextGallery = normalizedGallery.filter((item) => item !== url);
    const nextPrimary = imageUrl === url ? nextGallery[0] || '' : imageUrl;
    onChange({ imageUrl: nextPrimary, galleryImages: nextGallery });
  };

  const setPrimaryImage = (url: string) => {
    const nextGallery = [url, ...normalizedGallery.filter((item) => item !== url)];
    onChange({ imageUrl: url, galleryImages: nextGallery });
  };

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const remainingSlots = Math.max(1, 8 - normalizedGallery.length);
    const files = Array.from(fileList).slice(0, remainingSlots);
    setUploadError('');
    setIsUploading(true);

    try {
      let nextGallery = [...normalizedGallery];
      let nextPrimary = imageUrl;
      for (const file of files) {
        const saved = await uploadMediaToCloud(file, ownerUid, false);
        onMediaUploaded(saved);
        if (!nextGallery.includes(saved.url)) {
          nextGallery = [...nextGallery, saved.url].slice(0, 8);
        }
        if (!nextPrimary) {
          nextPrimary = saved.url;
        }
      }
      onChange({ imageUrl: nextPrimary, galleryImages: nextGallery });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'حدث خطأ أثناء رفع الصور من المعرض.');
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const onFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    void handleFiles(e.target.files);
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    void handleFiles(e.dataTransfer.files);
  };

  const handleAddExternalUrl = () => {
    const trimmed = urlInput.trim();
    if (!trimmed) return;
    if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://') && !trimmed.startsWith('/')) {
      setUploadError('يرجى إدخال رابط صورة يبدأ بـ https:// أو http://');
      return;
    }
    setUploadError('');
    addImageUrl(trimmed, !imageUrl);
    setUrlInput('');
  };

  const handleDeleteMedia = async (item: UploadedMedia) => {
    setDeletingId(item.id);
    setUploadError('');
    try {
      await onMediaDeleted(item.id);
      if (normalizedGallery.includes(item.url)) {
        removeImage(item.url);
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'تعذر حذف الصورة من المعرض.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="text-sm font-medium text-[#1F1A17]">
          صور المنتج ({normalizedGallery.length}/8)
        </label>
        <span className="text-xs text-[#655A52]">أول صورة هي الغلاف الرئيسي في المتجر</span>
      </div>

      {/* Selected Product Images Preview Strip */}
      {normalizedGallery.length > 0 && (
        <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
          {normalizedGallery.map((url) => {
            const isPrimary = url === imageUrl;
            return (
              <div
                key={url}
                className={`group relative aspect-square rounded-lg overflow-hidden bg-[#EFEAE2] border ${
                  isPrimary ? 'border-[#2F4F3E] ring-2 ring-[#2F4F3E]/20' : 'border-[#E7E2DA]'
                }`}
              >
                <SafeImage src={url} alt="صورة المنتج" className="w-full h-full object-cover" />
                <div className="absolute inset-x-0 bottom-0 p-1.5 bg-gradient-to-t from-black/75 via-black/40 to-transparent flex items-center justify-between gap-1">
                  {isPrimary ? (
                    <span className="text-[11px] font-medium text-white px-1">الرئيسية</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setPrimaryImage(url)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-white/95 hover:text-white px-1 cursor-pointer"
                      title="تعيين كصورة رئيسية"
                    >
                      <Star className="w-3 h-3" />
                      <span>رئيسية</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => removeImage(url)}
                    className="w-6 h-6 rounded-md bg-black/55 hover:bg-red-700 text-white flex items-center justify-center transition-colors cursor-pointer"
                    aria-label="إزالة الصورة"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Picker Mode Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-[#EFEAE2] rounded-lg">
        {(
          [
            { id: 'device', label: 'من المعرض / الجهاز' },
            { id: 'library', label: `صورك المرفوعة (${uploadedMedia.length})` },
            { id: 'presets', label: 'صور جاهزة' },
            { id: 'url', label: 'رابط صورة' },
          ] as Array<{ id: PickerTab; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setActiveTab(tab.id);
              setUploadError('');
            }}
            className={`min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === tab.id
                ? 'bg-white text-[#1F1A17] shadow-xs'
                : 'text-[#655A52] hover:text-[#1F1A17]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {uploadError && (
        <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
          {uploadError}
        </p>
      )}

      {/* Tab 1: Upload from Phone/PC Gallery */}
      {activeTab === 'device' && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={onDrop}
          className={`border-2 border-dashed rounded-xl p-6 text-center transition-colors ${
            isDragging
              ? 'border-[#2F4F3E] bg-[#2F4F3E]/5'
              : 'border-[#D8D1C7] bg-[#FAF8F5] hover:border-[#2F4F3E]/60'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={onFileInputChange}
            className="hidden"
          />

          <div className="flex flex-col items-center justify-center gap-3">
            <div className="w-12 h-12 rounded-full bg-white border border-[#E7E2DA] flex items-center justify-center text-[#2F4F3E]">
              {isUploading ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <ImagePlus className="w-5 h-5" />
              )}
            </div>
            <div>
              <p className="text-sm font-medium text-[#1F1A17]">
                {isUploading
                  ? 'جاري ضغط وحفظ الصور في المتجر...'
                  : 'اختاري صورة أو أكثر من معرض هاتفك أو جهازك'}
              </p>
              <p className="text-xs text-[#655A52] mt-1">
                يمكنكِ اختيار عدة صور معاً أو سحبها وإفلاتها هنا (JPG, PNG, WEBP)
              </p>
            </div>
            <button
              type="button"
              disabled={isUploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 min-h-[42px] px-5 py-2 text-sm font-semibold text-white bg-[#2F4F3E] hover:bg-[#1F1A17] rounded-lg transition-colors cursor-pointer disabled:opacity-60"
            >
              <Upload className="w-4 h-4" />
              <span>فتح المعرض واختيار الصور</span>
            </button>
          </div>
        </div>
      )}

      {/* Tab 2: Uploaded Store Library */}
      {activeTab === 'library' && (
        <div className="space-y-2">
          {uploadedMedia.length === 0 ? (
            <div className="rounded-xl border border-[#E7E2DA] bg-[#FAF8F5] p-6 text-center">
              <p className="text-sm text-[#655A52] mb-3">
                لا توجد صور مرفوعة بعد. ارفعي صورك من تبويب «من المعرض / الجهاز» لتظهر هنا ويمكنك إعادة استخدامها.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('device')}
                className="min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-[#2F4F3E] rounded-lg cursor-pointer"
              >
                رفع أول صورة من المعرض
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5 max-h-60 overflow-y-auto p-1">
              {uploadedMedia.map((item) => {
                const selected = normalizedGallery.includes(item.url);
                return (
                  <div
                    key={item.id}
                    className={`relative aspect-square rounded-lg overflow-hidden border-2 transition-colors ${
                      selected ? 'border-[#2F4F3E]' : 'border-[#E7E2DA] hover:border-[#2F4F3E]/50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleImageFromLibrary(item.url)}
                      className="w-full h-full cursor-pointer block"
                      title={item.label}
                    >
                      <SafeImage
                        src={item.url}
                        alt={item.label}
                        className="w-full h-full object-cover"
                      />
                      {selected && (
                        <span className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-[#2F4F3E] text-white flex items-center justify-center">
                          <Check className="w-3.5 h-3.5" />
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={deletingId === item.id}
                      onClick={() => void handleDeleteMedia(item)}
                      className="absolute bottom-1.5 left-1.5 w-6 h-6 rounded-md bg-black/60 hover:bg-red-700 text-white flex items-center justify-center cursor-pointer disabled:opacity-50"
                      title="حذف الصورة نهائياً من المعرض"
                      aria-label="حذف الصورة من المعرض"
                    >
                      {deletingId === item.id ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Trash2 className="w-3 h-3" />
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Built-in Studio Presets */}
      {activeTab === 'presets' && (
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
          {STUDIO_PRESET_IMAGES.map((preset) => {
            const selected = normalizedGallery.includes(preset.url);
            return (
              <button
                key={preset.url}
                type="button"
                onClick={() => toggleImageFromLibrary(preset.url)}
                className={`relative aspect-square rounded-lg overflow-hidden border-2 transition-colors cursor-pointer ${
                  selected ? 'border-[#2F4F3E]' : 'border-transparent hover:border-[#2F4F3E]/50'
                }`}
                title={preset.label}
              >
                <SafeImage
                  src={preset.url}
                  alt={preset.label}
                  className="w-full h-full object-cover"
                />
                {selected && (
                  <span className="absolute top-1 right-1 w-5 h-5 rounded-full bg-[#2F4F3E] text-white flex items-center justify-center">
                    <Check className="w-3 h-3" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Tab 4: External Image URL */}
      {activeTab === 'url' && (
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <LinkIcon className="w-4 h-4 text-[#655A52] absolute top-1/2 -translate-y-1/2 right-3 pointer-events-none" />
            <input
              type="text"
              dir="ltr"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddExternalUrl();
                }
              }}
              placeholder="https://example.com/crochet-bag.jpg"
              className="w-full min-h-[42px] pr-9 pl-3 py-2 text-sm border border-[#D8D1C7] rounded-lg bg-white"
            />
          </div>
          <button
            type="button"
            onClick={handleAddExternalUrl}
            className="min-h-[42px] px-4 py-2 text-sm font-medium text-white bg-[#1F1A17] hover:bg-[#2F4F3E] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            إضافة الرابط
          </button>
        </div>
      )}
    </div>
  );
}
