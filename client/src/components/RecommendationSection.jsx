import React from 'react';
import ProductCard from './ProductCard';
import ProductCardSkeleton from './ProductCardSkeleton';

export default function RecommendationSection({
  id,
  title,
  subtitle,
  badge,
  items = [],
  loading = false,
  skeletonCount = 4,
  emptyMessage = null,
  action = null,
  compact = false,
  showReasons = true,
  editorial = false,
}) {
  if (!loading && (!items || items.length === 0)) {
    if (!emptyMessage) return null;
    return (
      <section aria-labelledby={id} className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 id={id} className="text-lg font-bold text-slate-900">
              {title}
            </h2>
            {subtitle && <p className={editorial ? "" : "text-xs text-slate-500 mt-0.5"}>{subtitle}</p>}
          </div>
          {action}
        </div>
        <div className="bg-white rounded-lg border border-slate-200 p-6 text-center text-xs text-slate-500">
          {emptyMessage}
        </div>
      </section>
    );
  }

  const gridCols = editorial ? 'ss-home-products' : compact
    ? 'grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3'
    : 'grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4';

  return (
    <section aria-labelledby={id} className={editorial ? "ss-home-section ss-home-recommendations" : "space-y-3"}>
      <div className={editorial ? "ss-home-section-head" : "flex flex-col sm:flex-row sm:items-end justify-between gap-2 pb-2 border-b border-slate-200"}>
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={id} className={editorial ? '' : compact ? 'text-base font-bold text-slate-900' : 'text-lg sm:text-xl font-bold text-slate-900'}>
              {title}
            </h2>
            {badge && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide bg-brand-50 text-brand-800 border border-brand-200">
                {badge}
              </span>
            )}
          </div>
          {subtitle && <p className={editorial ? "" : "text-xs text-slate-500 mt-0.5"}>{subtitle}</p>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>

      <div className={gridCols} aria-busy={loading}>
        {loading
          ? Array.from({ length: skeletonCount }).map((_, idx) => (
              <ProductCardSkeleton key={idx} />
            ))
          : items.map((entry) => {
              const product = entry.product || entry;
              if (!product?._id) return null;
              return (
                <ProductCard
                  key={product._id}
                  product={product}
                  recommendationReason={showReasons ? entry.reason : null}
                />
              );
            })}
      </div>
    </section>
  );
}
