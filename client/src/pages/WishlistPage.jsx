import '../design/catalog.css';
import '../design/purchase.css';
import '../design/wishlist.css';
import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Heart, RefreshCw, ShoppingBag, Trash2 } from 'lucide-react';
import { useWishlist } from '../context/WishlistContext';
import { useFlashRefresh } from '../components/FlashSale';
import { Button, Surface } from '../design/primitives';
import ProductCard from '../components/ProductCard';

export default function WishlistPage() {
  const { actor, authLoading, items, status, error, pending, refresh, change } = useWishlist();
  useEffect(() => { if (actor) refresh(); }, [actor, refresh]);
  useFlashRefresh(items.map(item => item.product).filter(Boolean), () => { if (actor && !pending && status === 'ready') refresh(); }, 60000);
  return <div className="ss-wishlist-page">
    <nav className="ss-purchase-crumbs" aria-label="Breadcrumb"><Link to="/">Home</Link><ChevronRight size={15}/><span aria-current="page">Wishlist</span></nav>
    <header className="ss-wishlist-header"><div><h1>My wishlist</h1><p>{actor && status === 'ready' ? `${items.length} saved product${items.length === 1 ? '' : 's'}` : 'Keep your favourite products in one place.'}</p></div>
      {actor && <Button variant="secondary" disabled={status === 'loading' || Boolean(pending)} onClick={refresh}><RefreshCw size={16}/>Refresh</Button>}</header>
    {authLoading || (actor && status === 'loading' && !items.length) ? <Surface className="ss-wishlist-empty" role="status"><RefreshCw className="animate-spin" size={24}/><p>Loading wishlist…</p></Surface>
    : !actor ? <Surface className="ss-wishlist-empty"><Heart size={38}/><h2>Sign in to save your favourites</h2><p>Your wishlist is private and follows your account across devices.</p><Link className="ss-button ss-button--primary" to="/login" state={{from:{pathname:'/wishlist'}}}>Sign in</Link></Surface>
    : <>
      {error && <Surface className="ss-wishlist-error" role="alert"><p>{error}</p><Button variant="secondary" onClick={refresh} disabled={status === 'loading' || Boolean(pending)}>Try again</Button></Surface>}
      {status === 'ready' && !items.length ? <Surface className="ss-wishlist-empty"><Heart size={38}/><h2>Your wishlist is empty</h2><p>Tap the heart on any product to save it for later.</p><Link className="ss-button ss-button--primary" to="/products"><ShoppingBag size={17}/>Browse products</Link></Surface>
      : items.length > 0 && <div className="ss-wishlist-grid">{items.map(({ productId, product }) => product ? <ProductCard key={productId} product={product} presentation="catalog-grid"/> :
        <Surface key={productId} className="ss-wishlist-unavailable"><h2>Product no longer available</h2><p>It may have been removed from the catalogue.</p><Button variant="secondary" disabled={status !== 'ready' || Boolean(pending)} onClick={() => change(productId,false)}><Trash2 size={16}/>Remove from wishlist</Button></Surface>)}</div>}
    </>}
  </div>;
}
