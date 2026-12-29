import '../design/product-details.css';
import { SaleLabel, useFlashRefresh } from "../components/FlashSale";
import React, { useEffect, useRef, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import productService from '../services/productService';
import { useCart } from '../context/CartContext';
import { formatCurrency } from '../utils/formatters';
import WishlistButton from '../components/WishlistButton';
import RecommendationSection from '../components/RecommendationSection';
import recommendationService from '../services/recommendationService';
import { useRecommendations } from '../context/RecommendationContext';
import { getFbtMeta } from '../utils/recommendationHelpers';
import { getPurchaseState, productFacts, productLoadFailure } from '../utils/productDetails';
import {
  AlertCircle, ArrowLeft, ArrowRight, Check, ChevronRight, ImageOff, Maximize2, Minus, Plus,
  RefreshCw, Share2, ShoppingBag, ShoppingCart, Star, Truck, X, Lock,
} from 'lucide-react';

const EMPTY_FBT = { items: [], basis: 'none' };

function ProductImage({ product }) {
  const [failed, setFailed] = useState(false);
  const dialog = useRef(null);
  const trigger = useRef(null);
  const close = () => dialog.current?.close();
  const imageAvailable = Boolean(product.imageUrl && !failed);
  return (
    <div className="ss-detail-gallery">
      <div className="ss-detail-media">
        {imageAvailable ? <>
          <img src={product.imageUrl} alt={product.name} fetchPriority="high" decoding="async" onError={() => setFailed(true)} />
          <button ref={trigger} type="button" className="ss-detail-expand" aria-label="Enlarge product image" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
            <Maximize2 size={19} aria-hidden="true" /><span>Enlarge</span>
          </button>
        </> : <div className="ss-detail-image-empty"><ImageOff size={40} /><span>Product image unavailable</span></div>}
      </div>
      <dialog ref={dialog} className="ss-detail-image-dialog" aria-label={`Image of ${product.name}`} onClose={() => trigger.current?.focus()} onClick={event => { if (event.target === event.currentTarget) close(); }}>
        <div className="ss-detail-dialog-inner">
          <div className="ss-detail-dialog-header"><strong>{product.name}</strong><button type="button" className="ss-detail-icon-button" aria-label="Close image" onClick={close} autoFocus><X size={23}/></button></div>
          {imageAvailable ? <img src={product.imageUrl} alt={product.name} fetchPriority="high" decoding="async" onError={() => setFailed(true)}/> : <div className="ss-detail-image-empty"><ImageOff size={40}/><span>Product image unavailable</span></div>}
        </div>
      </dialog>
    </div>
  );
}

function ProductShare() {
  const [status, setStatus] = useState('');
  const [manual, setManual] = useState(false);
  const input = useRef(null);
  const link = `${window.location.origin}${window.location.pathname}`;
  const copy = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(link);
      setStatus('Link copied'); setManual(false);
    } catch {
      setManual(true); setStatus('Select and copy the link below.');
    }
  };
  useEffect(() => { if (manual) { input.current?.focus(); input.current?.select(); } }, [manual]);
  return <div className="ss-detail-share">
    <button type="button" className="ss-detail-text-action" onClick={copy}><Share2 size={17} aria-hidden="true"/> Share product</button>
    {manual && <input ref={input} aria-label="Product link" className="ss-input" value={link} readOnly/>}
    <span className="ss-detail-share-status" role="status">{status}</span>
  </div>;
}

function DetailSkeleton() {
  return <div role="status" aria-label="Loading product" className="ss-detail-page animate-pulse">
    <div className="h-5 w-40 rounded bg-slate-200"/>
    <div className="ss-detail-hero">
      <div className="ss-detail-skeleton-image rounded-2xl bg-slate-200"/>
      <div className="rounded-2xl bg-white p-6 space-y-5">
        <div className="h-4 bg-slate-200 rounded w-28"/><div className="h-10 bg-slate-200 rounded"/>
        <div className="h-5 bg-slate-200 rounded w-36"/><div className="h-9 bg-slate-200 rounded w-32"/>
        <div className="h-48 bg-slate-100 rounded-xl"/><div className="h-12 bg-slate-200 rounded-xl"/>
      </div>
    </div>
  </div>;
}

function ProductContent({ id }) {
  const navigate = useNavigate();
  const { addToCart, cartItems } = useCart();
  const { trackEvent } = useRecommendations();
  const [product, setProduct] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [retry, setRetry] = useState(0);
  const silent = useRef(false);
  const [requested, setRequested] = useState(1);
  const [notice, setNotice] = useState(null);
  const [similarItems, setSimilarItems] = useState([]);
  const [fbt, setFbt] = useState(EMPTY_FBT);
  const [recLoading, setRecLoading] = useState(false);
  const [recError, setRecError] = useState(false);
  const [recRetry, setRecRetry] = useState(0);
  const pending = useRef(false);
  const purchase = getPurchaseState(product, cartItems, requested);
  useEffect(() => { window.scrollTo({ top:0, behavior: 'instant' }); }, []);
  useEffect(() => { pending.current = false; }, [purchase.inCart]);
  useEffect(() => { setRequested(q => purchase.maxQuantity ? Math.max(1, Math.min(q,purchase.maxQuantity)) : 1); }, [purchase.maxQuantity]);

  useEffect(() => {
    let current = true;
    const controller = new AbortController();
    if (!silent.current) { setLoading(true); setProduct(null); }
    silent.current = false; setError(null);
    productService.getProductById(id, { signal: controller.signal })
      .then(data => {
        if (!current) return;
        if (data?.product?._id) setProduct(data.product);
        else setError({ missing: true, message: 'This product is no longer available or the link is incorrect.' });
      })
      .catch(err => { if (current && !controller.signal.aborted) setError(productLoadFailure(err)); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; controller.abort(); };
  }, [id, retry]);

  // Keep the actor-aware provider's tracking/deduplication semantics.
  useEffect(() => { if (product?._id) trackEvent({ eventType: 'view', productId: product._id }); }, [product?._id, trackEvent]);
  useEffect(() => {
    if (!product?._id) return;
    let current = true;
    setRecLoading(true); setRecError(false);
    Promise.allSettled([
      recommendationService.getSimilar(product._id, { limit: 4 }),
      recommendationService.getFrequentlyBoughtTogether(product._id, { limit: 4 }),
    ]).then(([similar, together]) => {
      if (!current) return;
      setSimilarItems(similar.status === 'fulfilled' && Array.isArray(similar.value?.items) ? similar.value.items : []);
      setFbt(together.status === 'fulfilled' && Array.isArray(together.value?.items) ? { items: together.value.items, basis: together.value.basis || 'none' } : EMPTY_FBT);
      setRecError(similar.status === 'rejected' || together.status === 'rejected');
      setRecLoading(false);
    });
    return () => { current = false; };
  }, [product?._id, recRetry]);

  useFlashRefresh([product,...similarItems.map(e=>e.product),...fbt.items.map(e=>e.product)], () => { if (!loading) { silent.current = true; setRetry(n=>n+1); setRecRetry(n=>n+1); } }, 60000);

  const add = buyNow => {
    if (pending.current || !product || !purchase.canPurchase) return;
    pending.current = true;
    const amount = purchase.quantity;
    const result = addToCart(product, amount);
    if (!result?.success) {
      pending.current = false;
      setNotice({ error:true, text:result?.message || 'Could not add this product. Try again.' });
      return;
    }
    setNotice({ error:false, text:`${amount} ${amount === 1 ? 'item' : 'items'} added to your cart.` });
    setRequested(1);
    if (buyNow) navigate('/checkout');
  };
  const changeQuantity = delta => { setRequested(purchase.quantity + delta); setNotice(null); };

  if (loading) return <DetailSkeleton/>;
  if (error || !product) return (
    <section className="ss-detail-state" role="alert">
      <span className="ss-detail-state-icon"><AlertCircle size={30}/></span>
      <h1>{error?.missing ? 'Product not found' : "We couldn't load this product"}</h1>
      <p>{error?.message || 'Please try again.'}</p>
      <div className="ss-detail-state-actions">
        {!error?.missing && <button className="ss-button ss-button--primary" type="button" onClick={() => setRetry(n => n+1)}><RefreshCw size={17}/> Retry</button>}
        <Link className="ss-button ss-button--secondary" to="/products"><ArrowLeft size={17}/> Browse products</Link>
      </div>
    </section>
  );

  const { stock, validPrice, inCart, remaining, maxQuantity, quantity, subtotal, canPurchase } = purchase;
  const categoryLink = `/products?category=${encodeURIComponent(product.category)}`;
  const facts = productFacts(product);
  const showFacts = facts.length > 1 || (facts.length === 1 && facts[0][0] !== 'Category');
  const reviewed = Number.isSafeInteger(product.numReviews) && product.numReviews > 0;
  const rated = typeof product.rating === 'number' && Number.isFinite(product.rating) && product.rating > 0 && product.rating <= 5;
  const fbtMeta = getFbtMeta(fbt.basis);
  return (
    <div className="ss-detail-page">
      <nav className="ss-detail-crumbs" aria-label="Breadcrumb">
        <Link to="/">Home</Link><ChevronRight size={15}/><Link to="/products">Shop</Link><ChevronRight size={15}/>
        <Link to={categoryLink}>{product.category}</Link><ChevronRight size={15}/><span aria-current="page">{product.name}</span>
      </nav>
      <div className="ss-detail-hero">
        <ProductImage key={product._id+':'+product.imageUrl} product={product}/>
        <section className="ss-detail-info" aria-labelledby="product-title">
          <div className="ss-detail-meta"><Link className="ss-detail-category" to={categoryLink}>{product.category}</Link><ProductShare/></div>
          {product.brand && <p className="ss-detail-brand">{product.brand}</p>}
          <h1 id="product-title">{product.name}</h1>
          <div className="ss-detail-rating">
            {rated && reviewed ? <><Star className="ss-detail-star" fill="currentColor" size={19}/><strong>{product.rating.toFixed(1)}</strong><span>/ 5</span><span className="ss-detail-rating-count">{product.numReviews} {product.numReviews === 1 ? 'rating' : 'ratings'}</span></> : <span>{reviewed ? `${product.numReviews} ratings` : 'No customer ratings yet'}</span>}
          </div>
          <div className="ss-detail-price-row">
            <div><p className="ss-detail-price">{validPrice ? formatCurrency(product.pricePaise) : 'Price unavailable'}</p>{validPrice && <p className="ss-detail-price-note">Per item · inclusive of taxes</p>}<SaleLabel sale={product.flashSale}/></div>
            <span className={`ss-detail-stock ${stock === 0 ? 'ss-detail-stock--out' : stock <= 5 ? 'ss-detail-stock--low' : ''}`}><i/>{stock === 0 ? 'Out of stock' : stock <= 5 ? `Only ${stock} left` : 'In stock'}</span>
          </div>
          <div className="ss-detail-purchase">
            {maxQuantity > 0 ? <div className="ss-detail-quantity-row">
              <div><label id="detail-qty-label">Quantity</label><p>{inCart ? `${inCart} already in cart · ${remaining} more available` : `${stock} available`}</p></div>
              <div className="ss-detail-stepper" role="group" aria-labelledby="detail-qty-label">
                <button type="button" aria-label="Decrease quantity" disabled={quantity <= 1} onClick={() => changeQuantity(-1)}><Minus size={19}/></button>
                <output aria-live="polite" aria-label="Selected quantity">{quantity}</output>
                <button type="button" aria-label="Increase quantity" disabled={quantity >= maxQuantity} onClick={() => changeQuantity(1)}><Plus size={19}/></button>
              </div>
            </div> : <div className="ss-detail-unavailable"><AlertCircle size={20}/><p>{!validPrice ? 'Pricing is temporarily unavailable.' : stock === 0 ? 'This item is currently unavailable.' : inCart > stock ? `Your cart contains ${inCart} items, but only ${stock} are available. Review your cart.` : `You already have all ${stock} available items in your cart.`}</p></div>}
            {canPurchase && <div className="ss-detail-subtotal"><span>Selected subtotal</span><strong>{formatCurrency(subtotal)}</strong></div>}
            <div className="ss-detail-actions">
              <button type="button" disabled={!canPurchase} className="ss-button ss-button--primary ss-detail-add" onClick={() => add(false)}><ShoppingCart size={20}/>{stock === 0 ? 'Unavailable' : 'Add to cart'}</button>
              <button type="button" disabled={!canPurchase} className="ss-button ss-button--secondary ss-detail-buy" onClick={() => add(true)}>Buy now <ArrowRight size={18}/></button>
            </div>
            <WishlistButton product={product} variant="text"/>
            {inCart > 0 && <Link to="/cart" className="ss-detail-cart-link"><ShoppingBag size={17}/> View cart <ChevronRight size={17}/></Link>}
            {notice && <div className={`ss-detail-notice ${notice.error ? 'ss-detail-notice--error' : ''}`} role={notice.error ? 'alert' : 'status'}>{notice.error ? <AlertCircle size={18}/> : <Check size={18}/>}<span>{notice.text}</span></div>}
            <p className="ss-detail-checkout-note">Buy now adds this selection and opens checkout with your current cart. Price and availability are confirmed at checkout.</p>
          </div>
          <div className="ss-detail-benefits">
            <div><Truck size={22}/><span><strong>Free delivery</strong><small>During test mode</small></span></div>
            <div><Lock size={21}/><span><strong>Secure checkout</strong><small>Payment options at checkout</small></span></div>
          </div>
        </section>
      </div>
      <section className={`ss-detail-about ${showFacts ? '' : 'ss-detail-about--single'}`} aria-labelledby="about-product">
        <div className="ss-detail-description">
          <h2 id="about-product">About this product</h2>
          <p>{product.description || 'A detailed description is not available.'}</p>
          <Link to={categoryLink} className="ss-detail-text-action">Explore more {product.category} <ArrowRight size={17}/></Link>
        </div>
        {showFacts && <div className="ss-detail-specs"><h2>Product information</h2><dl>{facts.map(([name,value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl></div>}
      </section>
      <div className="ss-detail-recommendations">
        <RecommendationSection id="fbt-products" title={fbtMeta.title} subtitle={fbtMeta.subtitle} badge={fbt.items.length > 0 ? fbtMeta.badge : null} items={fbt.items} loading={recLoading} skeletonCount={4} editorial/>
        <RecommendationSection id="similar-products" title="Similar products" subtitle="Matched by category, description similarity, and price range" items={similarItems} loading={recLoading} skeletonCount={4} editorial/>
        {recError && <div className="ss-detail-rec-error"><p>Some recommendations could not load. You can still shop this product.</p><button type="button" className="ss-button ss-button--secondary ss-button--sm" onClick={() => setRecRetry(n=>n+1)}><RefreshCw size={15}/> Retry recommendations</button></div>}
      </div>
    </div>
  );
}

export default function ProductDetailsPage() {
  const { id } = useParams();
  // Key by route to prevent stale product, image, quantity and feedback on navigation.
  return <ProductContent key={id} id={id}/>;
}
