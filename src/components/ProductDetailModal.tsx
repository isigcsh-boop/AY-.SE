import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, ShoppingBag, X } from 'lucide-react';
import {
  formatEGP,
  getAvailabilityLabel,
  getCategoryLabel,
  getProductImages,
  type Product,
} from '../types.ts';
import { SafeImage } from './SafeImage.tsx';

interface ProductDetailModalProps {
  product: Product | null;
  onClose: () => void;
  onAddToCart: (product: Product, quantity: number) => void;
}

export function ProductDetailModal({ product, onClose, onAddToCart }: ProductDetailModalProps) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [quantity, setQuantity] = useState(1);

  useEffect(() => {
    setSelectedIndex(0);
    setQuantity(1);
  }, [product?.id]);

  if (!product) return null;

  const images = getProductImages(product);
  const activeImage = images[selectedIndex] || product.imageUrl;

  const handleNext = () => {
    setSelectedIndex((prev) => (prev + 1) % images.length);
  };

  const handlePrev = () => {
    setSelectedIndex((prev) => (prev - 1 + images.length) % images.length);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[92vh] overflow-y-auto bg-white rounded-2xl border border-[#E7E2DA] shadow-xl grid grid-cols-1 md:grid-cols-12"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Image Gallery Column */}
        <div className="md:col-span-6 p-4 sm:p-6 bg-[#FAF8F5] flex flex-col gap-3">
          <div className="relative aspect-square rounded-xl overflow-hidden bg-[#EFEAE2]">
            <SafeImage
              src={activeImage}
              alt={product.name}
              className="w-full h-full object-cover"
            />
            {images.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={handlePrev}
                  className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/90 hover:bg-white text-[#1F1A17] flex items-center justify-center shadow-sm cursor-pointer"
                  aria-label="الصورة السابقة"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={handleNext}
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/90 hover:bg-white text-[#1F1A17] flex items-center justify-center shadow-sm cursor-pointer"
                  aria-label="الصورة التالية"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
              </>
            )}
          </div>

          {images.length > 1 && (
            <div className="grid grid-cols-5 gap-2">
              {images.map((url, index) => (
                <button
                  key={`${url}-${index}`}
                  type="button"
                  onClick={() => setSelectedIndex(index)}
                  className={`aspect-square rounded-lg overflow-hidden border-2 transition-colors cursor-pointer ${
                    index === selectedIndex
                      ? 'border-[#2F4F3E]'
                      : 'border-transparent opacity-70 hover:opacity-100'
                  }`}
                >
                  <SafeImage
                    src={url}
                    alt={`${product.name} - صورة ${index + 1}`}
                    className="w-full h-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Purchase Module Column */}
        <div className="md:col-span-6 p-6 sm:p-8 flex flex-col">
          <div className="flex items-start justify-between gap-4 mb-4">
            <div className="text-xs text-[#655A52] flex items-center gap-2">
              <span>{getCategoryLabel(product.category)}</span>
              <span aria-hidden="true">·</span>
              <span>{getAvailabilityLabel(product.availability)}</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-lg hover:bg-[#EFEAE2] flex items-center justify-center text-[#655A52] cursor-pointer shrink-0"
              aria-label="إغلاق"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <h2 className="font-display text-2xl font-bold text-[#1F1A17] mb-3">{product.name}</h2>

          <div className="flex items-baseline gap-3 mb-5">
            <span className="font-mono text-2xl font-semibold text-[#1F1A17] tabular-nums">
              {formatEGP(product.price)}
            </span>
            {product.originalPrice && product.originalPrice > product.price && (
              <span className="font-mono text-sm text-[#8A7F76] line-through tabular-nums">
                {formatEGP(product.originalPrice)}
              </span>
            )}
          </div>

          {product.description && (
            <p className="text-sm leading-relaxed text-[#4E453E] mb-6">{product.description}</p>
          )}

          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm py-5 border-y border-[#E7E2DA] mb-6">
            <div>
              <dt className="text-xs text-[#655A52]">الخامة</dt>
              <dd className="font-medium text-[#1F1A17] mt-0.5">{product.material}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#655A52]">المقاس</dt>
              <dd className="font-medium text-[#1F1A17] mt-0.5">{product.size}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#655A52]">اللون</dt>
              <dd className="font-medium text-[#1F1A17] mt-0.5">{product.color}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#655A52]">التنفيذ والشحن</dt>
              <dd className="font-medium text-[#1F1A17] mt-0.5">{product.prepTime}</dd>
            </div>
          </dl>

          {product.careInstructions && (
            <p className="text-xs text-[#655A52] mb-6">
              العناية بالقطعة: {product.careInstructions}
            </p>
          )}

          <div className="mt-auto flex items-center gap-3">
            <div className="flex items-center border border-[#D8D1C7] rounded-lg overflow-hidden">
              <button
                type="button"
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                className="w-10 h-11 text-base font-medium text-[#1F1A17] hover:bg-[#EFEAE2] cursor-pointer"
                aria-label="تقليل الكمية"
              >
                −
              </button>
              <span className="w-10 text-center font-mono text-sm tabular-nums">{quantity}</span>
              <button
                type="button"
                onClick={() => setQuantity((q) => Math.min(20, q + 1))}
                className="w-10 h-11 text-base font-medium text-[#1F1A17] hover:bg-[#EFEAE2] cursor-pointer"
                aria-label="زيادة الكمية"
              >
                +
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                onAddToCart(product, quantity);
                onClose();
              }}
              className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#2F4F3E] hover:bg-[#1F1A17] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <ShoppingBag className="w-4 h-4" />
              <span>أضيفي للسلة</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
