import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { wishlistService } from '../services/wishlistService';

const WishlistContext = createContext(null);
const empty = { actor: null, items: [], status: 'idle', error: '' };
const safeItems = data => {
  if (!data?.success || !Array.isArray(data.items)) throw new Error('Could not read wishlist.');
  return data.items;
};

export function WishlistProvider({ children }) {
  const { user, loading: authLoading } = useAuth();
  const actor = user ? String(user.id || user._id) : null;
  const currentActor = useRef(actor);
  currentActor.current = actor;
  const request = useRef(null);
  const [snapshot, setSnapshot] = useState(empty);
  const [pending, setPending] = useState(null);
  const [notice, setNotice] = useState(null);
  const visible = snapshot.actor === actor ? snapshot : empty;
  const visiblePending = pending?.actor === actor ? pending.id : null;

  const refresh = useCallback(async () => {
    if (!actor || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setSnapshot(previous => ({ actor, items: previous.actor === actor ? previous.items : [], status: 'loading', error: '' }));
    try {
      const items = safeItems(await wishlistService.list(controller.signal));
      if (!controller.signal.aborted && currentActor.current === actor) setSnapshot({ actor, items, status: 'ready', error: '' });
    } catch {
      if (!controller.signal.aborted && currentActor.current === actor) setSnapshot(previous => ({ ...previous, actor, status: 'error', error: 'Could not load your wishlist. Try again.' }));
    } finally { if (request.current === controller) request.current = null; }
  }, [actor]);

  useEffect(() => {
    setPending(null); setNotice(null);
    if (!actor) setSnapshot(empty); else refresh();
    return () => { request.current?.abort(); request.current = null; };
  }, [actor, refresh]);

  async function change(productId, save) {
    if (!actor || request.current || visible.status !== 'ready') return false;
    const controller = new AbortController();
    request.current = controller;
    setPending({ actor, id: productId }); setNotice(null);
    try {
      const data = await (save ? wishlistService.add : wishlistService.remove)(productId, controller.signal);
      const items = safeItems(data);
      if (controller.signal.aborted || currentActor.current !== actor) return false;
      setSnapshot({ actor, items, status: 'ready', error: '' });
      setNotice({ actor, text: save ? 'Added to your wishlist.' : 'Removed from your wishlist.', error: false });
      return true;
    } catch (error) {
      if (!controller.signal.aborted && currentActor.current === actor) {
        setNotice({ actor, text: error.status && error.status < 500 ? error.message : 'Could not confirm the change. Refresh your wishlist and try again.', error: true });
        // A lost response may have committed the mutation; don't display a
        // guessed state or send another toggle until it has been reloaded.
        setSnapshot(previous => ({ ...previous, status: 'error', error: 'Refresh to confirm your saved products.' }));
      }
      return false;
    } finally {
      if (request.current === controller) {
        request.current = null;
        if (currentActor.current === actor) setPending(null);
      }
    }
  }

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  return <WishlistContext.Provider value={{
    actor, authLoading, items: visible.items,
    status: actor && visible.actor !== actor ? 'loading' : visible.status,
    error: visible.error, pending: visiblePending,
    isSaved: id => visible.items.some(item => item.productId === id), refresh, change,
  }}>
    {children}
    {notice?.actor === actor && <div className={'ss-wishlist-toast' + (notice.error ? ' is-error' : '')} role={notice.error ? 'alert' : 'status'}>{notice.text}<button type="button" aria-label="Dismiss wishlist message" onClick={() => setNotice(null)}>×</button></div>}
  </WishlistContext.Provider>;
}

export function useWishlist() {
  const context = useContext(WishlistContext);
  if (!context) throw new Error('useWishlist must be used within a WishlistProvider');
  return context;
}
