import { SaleLabel } from "./FlashSale";
import React, { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Star, ShoppingCart, Check, ImageOff } from 'lucide-react';
import { formatCurrency } from '../utils/formatters';
import { useCart } from '../context/CartContext';
import WishlistButton from './WishlistButton';
import { Surface, Badge } from '../design/primitives';

export default function ProductCard({ product, recommendationReason = null, presentation = null }) {
  const { addToCart, cartItems } = useCart();
  const [added, setAdded] = useState(false);
  const [failedImage, setFailedImage] = useState(null);
  const titleId = useId();
  const feedbackTimer = useRef(null);
  useEffect(() => () => clearTimeout(feedbackTimer.current), []);

  const isOutOfStock = product.stock === 0;
  const isLowStock = product.stock > 0 && product.stock <= 5;
  const catalog = presentation === 'catalog-grid' || presentation === 'catalog-list';
  const quantityInCart = cartItems.find(item => item.product._id === product._id)?.quantity || 0;
  const atStockLimit = !isOutOfStock && quantityInCart >= product.stock;

  const handleAddToCart = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (isOutOfStock || atStockLimit) return;

    addToCart(product, 1);
    setAdded(true);
    clearTimeout(feedbackTimer.current);
    feedbackTimer.current = setTimeout(() => {
      setAdded(false);
    }, 1500);
  };

  if (catalog) return (
    <article className={`ss-catalog-card ss-catalog-card--${presentation === 'catalog-list' ? 'list' : 'grid'}`}>
      <Link to={`/products/${product.slug || product._id}`} className="ss-catalog-card-link">
        <div className="ss-catalog-card-media">
          {!product.imageUrl || failedImage === product.imageUrl ? <div className="ss-catalog-image-fallback" aria-hidden="true"><ImageOff size={28} /></div> : <img src={product.imageUrl} alt="" loading="lazy" decoding="async" onError={() => setFailedImage(product.imageUrl)} />}
        </div>
        <div className="ss-catalog-card-copy">
          <span className="ss-catalog-card-category">{product.category}</span>
          <h2 id={titleId}>{product.name}</h2>
          {typeof product.rating === 'number' && product.rating > 0 && <span className="ss-catalog-card-rating"><Star size={15} aria-hidden="true" /><strong>{product.rating.toFixed(1)}</strong>{Boolean(product.numReviews) && <small>({product.numReviews})</small>}</span>}
          {presentation === 'catalog-list' && product.description && <p>{product.description}</p>}
        </div>
      </Link>
      <div className="ss-catalog-card-bottom">
        <div className="ss-wishlist-price-row"><strong className="ss-catalog-card-price">{formatCurrency(product.pricePaise)}</strong><WishlistButton product={product}/></div>
        {product.flashSale?.remaining > 0 && <div className="col-span-full"><SaleLabel sale={product.flashSale}/></div>}
        <span className={`ss-catalog-card-stock ${isOutOfStock ? 'ss-catalog-card-stock--out' : isLowStock ? 'ss-catalog-card-stock--low' : ''}`}><i aria-hidden="true" />{isOutOfStock ? 'Out of stock' : isLowStock ? `Only ${product.stock} left` : 'In stock'}</span>
        <button type="button" onClick={handleAddToCart} disabled={isOutOfStock || atStockLimit} className="ss-button ss-button--primary ss-catalog-add" aria-label={`${isOutOfStock ? 'Out of stock' : atStockLimit ? 'Stock limit reached' : added ? 'Added to cart' : 'Add to cart'}: ${product.name}`}>
          {added ? <Check size={17}/> : <ShoppingCart size={17}/>}{isOutOfStock ? 'Unavailable' : added ? 'Added to cart' : atStockLimit ? 'Stock limit reached' : 'Add to cart'}
        </button>
        <span className="sr-only" role="status">{added ? product.name + ' added to cart.' : ''}</span>
      </div>
    </article>
  );

  return (
    <Surface className="hover:border-slate-300 hover:shadow-md transition-shadow duration-200 flex flex-col justify-between p-4 h-full">
      {/* Top: Product Image */}
      <Link
        to={`/products/${product.slug || product._id}`}
        className="block group"
      >
        <div className="aspect-square w-full bg-slate-50 rounded-md overflow-hidden flex items-center justify-center p-3 mb-3 border border-slate-100">
          {product.imageUrl && failedImage !== product.imageUrl ? <img
            src={product.imageUrl}
            alt=""
            className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
            loading="lazy" decoding="async" onError={() => setFailedImage(product.imageUrl)}
          /> : <ImageOff size={28} className="text-slate-500" aria-hidden="true" />}
        </div>

        {/* Category Tag */}
        <span className="text-[11px] font-medium text-slate-500 uppercase tracking-wider block mb-1">
          {product.category}
        </span>

        {/* Product Title */}
        <h3 id={titleId}
          className="text-sm font-medium text-slate-900 group-hover:text-brand-700 transition-colors line-clamp-2 leading-snug mb-1.5"
          title={product.name}
        >
          {product.name}
        </h3>
        {recommendationReason && (
          <Badge className="mb-2">
            {recommendationReason}
          </Badge>
        )}
      </Link>

      {/* Middle: Rating & Price */}
      <div className="mt-auto pt-2 space-y-2">
        {/* Real Rating (from database) */}
        {typeof product.rating === 'number' && product.rating > 0 && (
          <div className="flex items-center gap-1.5 text-xs text-slate-600">
            <div className="flex items-center text-amber-500">
              <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
              <span className="ml-1 font-semibold text-slate-800">
                {product.rating.toFixed(1)}
              </span>
            </div>
            {Boolean(product.numReviews) && (
              <span className="text-slate-500">({product.numReviews})</span>
            )}
          </div>
        )}

        {/* Price Display */}
        <div className="ss-wishlist-price-row">
          <span className="text-xl font-bold text-slate-900">
            {formatCurrency(product.pricePaise)}
          </span><WishlistButton product={product}/>
        </div>

        <SaleLabel sale={product.flashSale}/>
        {/* Stock Status */}
        <div className="text-xs">
          {isOutOfStock ? (
            <span className="font-semibold text-rose-600">Currently unavailable</span>
          ) : isLowStock ? (
            <span className="font-semibold text-amber-700">
              Only {product.stock} left in stock
            </span>
          ) : (
            <span className="font-medium text-emerald-700">In stock</span>
          )}
        </div>

        {/* Add to Cart Button */}
        <button
          type="button"
          onClick={handleAddToCart}
          disabled={isOutOfStock || atStockLimit}
          aria-describedby={titleId}
          className={`w-full mt-2 py-2 px-3 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.99] ${
            isOutOfStock || atStockLimit
              ? 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed shadow-none'
              : added
              ? 'bg-emerald-600 text-white shadow-emerald-200'
              : 'bg-brand-700 hover:bg-brand-800 text-white border border-brand-700 hover:border-brand-800'
          }`}
        >
          {added ? (
            <>
              <Check className="w-3.5 h-3.5 text-white stroke-[2.5]" />
              <span>Added to Cart</span>
            </>
          ) : isOutOfStock || atStockLimit ? (
            <span>{isOutOfStock ? 'Out of Stock' : 'Stock limit reached'}</span>
          ) : (
            <>
              <ShoppingCart className="w-3.5 h-3.5" />
              <span>Add to Cart</span>
            </>
          )}
        </button>
        <span className="sr-only" role="status">{added ? product.name + ' added to cart.' : ''}</span>
      </div>
    </Surface>
  );
}
