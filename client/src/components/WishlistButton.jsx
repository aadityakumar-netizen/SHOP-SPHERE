import '../design/wishlist.css';
import React from 'react';
import { Heart, RefreshCw } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useWishlist } from '../context/WishlistContext';

export default function WishlistButton({ product, variant = 'icon' }) {
  const wishlist = useWishlist();
  const navigate = useNavigate(), location = useLocation();
  const saved = wishlist.isSaved(product._id);
  const busy = wishlist.authLoading || (wishlist.actor && (wishlist.status === 'loading' || wishlist.pending || wishlist.status === 'idle'));
  const retry = wishlist.actor && wishlist.status === 'error';
  const action = saved ? 'Remove from wishlist' : 'Add to wishlist';
  const label = retry ? 'Reload wishlist' : wishlist.actor ? action : 'Sign in to save';
  return <button type="button" className={'ss-wishlist-button ss-wishlist-button--' + variant + (saved ? ' is-saved' : '')}
    aria-label={label + ': ' + product.name} title={label} aria-pressed={saved}
    disabled={Boolean(busy)} onClick={() => {
      if (!wishlist.actor) return navigate('/login', { state: { from: location } });
      if (retry) return wishlist.refresh();
      wishlist.change(product._id, !saved);
    }}>
    {retry ? <RefreshCw size={18} aria-hidden="true"/> : <Heart size={19} fill={saved ? 'currentColor' : 'none'} aria-hidden="true"/>}
    {variant === 'text' && <span>{label}</span>}
  </button>;
}
