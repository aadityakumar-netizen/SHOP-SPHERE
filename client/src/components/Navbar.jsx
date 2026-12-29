import '../design/wishlist.css';
import React, { useState, useRef, useEffect } from 'react';
import { Link, NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useWishlist } from '../context/WishlistContext';
import { useCart } from '../context/CartContext';
import { useOptionalRecommendations } from '../context/RecommendationContext';
import productService from '../services/productService';
import { BrandLogo } from '../design/primitives';
import { buildStoreSearch, parseShoppingQuery } from '../utils/storeNavigation';
import { serverCatalogParams, DEFAULT_CATALOG_STATE } from '../utils/catalogDiscovery';
import { formatCurrency } from '../utils/formatters';
import { Layers, ShoppingBag, User, LogOut, Shield, ChevronDown, Search, Package, Menu, X, ArrowUpRight, Zap, Heart } from 'lucide-react';

export default function Navbar() {
  const { user, isAuthenticated, isAdmin, logout } = useAuth();
  const { totalItemsCount } = useCart();
  const wishlist = useWishlist();
  const recommendations = useOptionalRecommendations();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [categories, setCategories] = useState([]);
  const [openPanel, setOpenPanel] = useState(null);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [suggestions, setSuggestions] = useState([]);
  const [suggestStatus, setSuggestStatus] = useState('idle');
  const [activeSuggestion, setActiveSuggestion] = useState(-1);
  const [recent, setRecent] = useState([]);
  const searchRef = useRef(null);
  const navRef = useRef(null);
  useEffect(() => { setRecent([]); }, [user?._id, user?.id, isAuthenticated]);
  const shopRef = useRef(null);
  const accountRef = useRef(null);
  const mobileRef = useRef(null);

  useEffect(() => {
    let active = true;
    productService.getCategories().then(res => {
      if (active && Array.isArray(res.categories)) setCategories(res.categories);
    }).catch(() => { /* Search and all products remain available. */ });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (location.pathname === '/products') {
      const params = new URLSearchParams(location.search);
      setSearchQuery(params.get('search') || '');
      setSelectedCategory(params.get('category') || 'all');
    } else {
      setSearchQuery('');
      setSelectedCategory('all');
    }
    setOpenPanel(null);
    setSuggestOpen(false);
  }, [location]);

  useEffect(() => {
    function outside(event) {
      if (!navRef.current?.contains(event.target)) setOpenPanel(null);
      if (!searchRef.current?.contains(event.target)) setSuggestOpen(false);
    }
    function escape(event) {
      if (event.key !== 'Escape' || !openPanel) return;
      ({ shop: shopRef, account: accountRef, mobile: mobileRef })[openPanel]?.current?.focus();
      setOpenPanel(null);
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [openPanel]);

  useEffect(() => {
    setSuggestions([]);
    setActiveSuggestion(-1);
    const { terms, min, max } = parseShoppingQuery(searchQuery);
    if (!suggestOpen || terms.length < 2) { setSuggestStatus('idle'); return; }
    const controller = new AbortController();
    setSuggestStatus('loading');
    const timer = setTimeout(async () => {
      try {
        const data = await productService.getProducts({
          ...serverCatalogParams({...DEFAULT_CATALOG_STATE,search:terms,category:selectedCategory,sort:'relevance',stock:true}),
          page:1,limit:12
        }, {signal:controller.signal});
        if (controller.signal.aborted) return;
        setSuggestions((Array.isArray(data.products)?data.products:[]).filter(p=>
          (min==null||p.pricePaise>=min)&&(max==null||p.pricePaise<=max)).slice(0,5));
        setSuggestStatus('ready');
      } catch {
        if (!controller.signal.aborted) setSuggestStatus('unavailable');
      }
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [searchQuery,selectedCategory,suggestOpen]);

  const toggle = panel => setOpenPanel(current => current === panel ? null : panel);
  const submitQuery = (query) => {
    const { url, event } = buildStoreSearch(query, selectedCategory);
    // Recent entries are local to this mounted navbar; no persistent history.
    // Keep only short, simple shopping queries, not email/phone/URL input.
    const term = query.trim();
    if (term.length >= 2 && term.length <= 80 && /^[\p{L}\p{N} ,₹.-]+$/u.test(term) && !/\d{7,}|(?:https?|www)[. :/]/i.test(term)) {
      setRecent(previous=>[term,...previous.filter(value=>value!==term)].slice(0,5));
    }
    if (event && recommendations?.trackEvent) recommendations.trackEvent(event);
    setOpenPanel(null);
    setSuggestOpen(false);
    navigate(url);
  };
  const chooseProduct = product => {
    setSuggestOpen(false);
    navigate('/products/'+encodeURIComponent(product.slug || product._id));
  };
  const handleSearchSubmit = e => {
    e.preventDefault();
    submitQuery(searchQuery);
  };
  const handleSearchKey = e => {
    if (e.key==='Escape' && suggestOpen) { e.preventDefault(); setSuggestOpen(false); setActiveSuggestion(-1); }
    if (e.key==='Enter' && suggestOpen && activeSuggestion>=0 && suggestions[activeSuggestion]) {
      e.preventDefault(); chooseProduct(suggestions[activeSuggestion]);
    }
    if (e.key==='ArrowDown' || e.key==='ArrowUp') {
      e.preventDefault();
      setSuggestOpen(true);
      if (suggestions.length) setActiveSuggestion(index=>e.key==='ArrowDown'?(index+1)%suggestions.length:index<=0?suggestions.length-1:index-1);
    }
  };
  const handleLogout = () => {
    logout();
    setOpenPanel(null);
    navigate('/');
  };
  const categoryUrl = cat => `/products?category=${encodeURIComponent(cat)}`;
  const accountLinks = () => isAuthenticated ? (
    <>
      <div className="ss-nav-person"><strong>{user?.name || 'Your account'}</strong><span>{user?.email}</span></div>
      <Link to="/profile"><User size={17} /> Profile & settings</Link>
      <Link to="/orders"><Package size={17} /> My orders</Link>
      <Link to="/wishlist"><Heart size={17}/> My wishlist</Link>
      {isAdmin && <Link to="/admin"><Shield size={17} /> Admin dashboard</Link>}
      <button type="button" className="ss-nav-signout" onClick={handleLogout}><LogOut size={17} /> Sign out</button>
    </>
  ) : (
    <>
      <Link to="/login"><User size={17} /> Sign in</Link>
      <Link to="/register"><ArrowUpRight size={17} /> Create account</Link>
      <Link to="/orders"><Package size={17} /> Track orders</Link>
    </>
  );

  return (
    <header className="ss-nav" ref={navRef}>
      <a href="#main-content" className="ss-skip-link">Skip to content</a>
      <div className="ss-nav-inner max-w-7xl mx-auto px-3 sm:px-4 lg:px-6">
        <Link to="/" className="ss-nav-brand" aria-label="ShopSphere home"><BrandLogo /></Link>
        <nav className="ss-nav-desktop" aria-label="Main navigation">
          <NavLink to="/" end>Home</NavLink>
          <div className="ss-nav-popover-wrap">
            <button ref={shopRef} type="button" aria-expanded={openPanel === 'shop'} aria-controls={openPanel === 'shop' ? 'ss-shop-menu' : undefined}
              className={(location.pathname.startsWith('/products') || location.pathname === '/flash-sales') ? 'ss-nav-active' : ''} onClick={() => toggle('shop')}>
              Shop <ChevronDown size={15} />
            </button>
            {openPanel === 'shop' && <div className="ss-nav-panel ss-nav-shop-panel" id="ss-shop-menu">
              <Link to="/products"><ShoppingBag size={17} /> All products <ArrowUpRight size={15} className="ml-auto" /></Link>
              <Link to="/flash-sales"><Zap size={17}/> Flash sales</Link>
              {categories.map(cat => <Link key={cat} to={categoryUrl(cat)}>{cat}</Link>)}
            </div>}
          </div>
          <NavLink to="/kit" className="ss-nav-kit"><Layers size={17} /> Kit Builder</NavLink>
        </nav>
        <form ref={searchRef} onSubmit={handleSearchSubmit} className="ss-nav-search" role="search" aria-label="Search products" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget)) setSuggestOpen(false);}}>
          <Search size={19} aria-hidden="true" />
          <input type="search" aria-label="Search products" value={searchQuery} maxLength={120}
            autoComplete="off" role="combobox" aria-autocomplete="list" aria-expanded={suggestOpen&&suggestions.length>0}
            aria-controls={suggestOpen&&suggestions.length?'ss-search-options':undefined}
            aria-activedescendant={suggestOpen&&activeSuggestion>=0&&suggestions[activeSuggestion]?'ss-search-option-'+activeSuggestion:undefined}
            onFocus={()=>{setOpenPanel(null);setSuggestOpen(true);}} onKeyDown={handleSearchKey}
            onChange={e=>{setSuggestions([]);setActiveSuggestion(-1);setSearchQuery(e.target.value);setSuggestOpen(true);}} placeholder="Search products, brands or budget" />
          <select value={selectedCategory} onChange={e => {setSuggestions([]);setActiveSuggestion(-1);setSelectedCategory(e.target.value);}} aria-label="Search category">
            <option value="all">All</option>
            {categories.map(cat => <option key={cat} value={cat}>{cat}</option>)}
          </select>
          <button type="submit" aria-label="Submit search"><Search size={17} /></button>
          {suggestOpen && <div className="ss-search-suggestions">
            {searchQuery.trim().length<2 ? <>
              {recent.length>0 ? <><div className="ss-search-section"><strong>Recent searches</strong><button type="button" onClick={()=>setRecent([])}>Clear</button></div>
                {recent.map(term=><button type="button" key={term} className="ss-search-recent" onClick={()=>submitQuery(term)}><Search size={15}/>{term}</button>)}</> : <p>Try “headphones under ₹3000” or “wireless keyboard”.</p>}
            </> : <>
              <div className="ss-search-section"><strong>Product suggestions</strong></div>
              {suggestStatus==='loading' ? <p role="status">Finding matches…</p> : suggestStatus==='unavailable' ? <p>Suggestions unavailable. Press Enter to search.</p> : suggestions.length===0 ? <p>Press Enter to see all matching results.</p> : null}
              {suggestions.length>0 && <div id="ss-search-options" role="listbox" aria-label="Product suggestions">
                {suggestions.map((p,i)=><div key={p._id} role="option" id={'ss-search-option-'+i} aria-selected={i===activeSuggestion}
                  className={'ss-search-option'+(i===activeSuggestion?' is-active':'')} onPointerDown={e=>e.preventDefault()} onClick={()=>chooseProduct(p)} onMouseEnter={()=>setActiveSuggestion(i)}>
                  <img src={p.imageUrl} alt="" loading="lazy"/><span><strong>{p.name}</strong><small>{p.category} · {formatCurrency(p.pricePaise)}</small></span><ArrowUpRight size={15}/></div>)}
              </div>}
              <p className="ss-search-hint">Enter to see results · ↑↓ to choose a product</p>
            </>}
          </div>}
        </form>
        <div className="ss-nav-actions">
          <Link to="/orders" className="ss-nav-order ss-nav-action" aria-label="Orders"><Package size={21} /><span>Orders</span></Link>
          <div className="ss-nav-popover-wrap ss-nav-account">
            {isAuthenticated ? <button ref={accountRef} type="button" className="ss-nav-action" aria-expanded={openPanel === 'account'} aria-controls={openPanel === 'account' ? 'ss-account-menu' : undefined} onClick={() => toggle('account')}>
              <User size={21} /><span>Account</span>
            </button> : <Link to="/login" className="ss-nav-action"><User size={21} /><span>Sign in</span></Link>}
            {isAuthenticated && openPanel === 'account' && <div className="ss-nav-panel ss-nav-account-panel" id="ss-account-menu">{accountLinks()}</div>}
          </div>
          <NavLink to="/wishlist" className="ss-nav-action ss-nav-wishlist" aria-label={`Wishlist, ${wishlist.items.length} saved products`}><Heart size={21}/><span>Wishlist</span>{wishlist.items.length>0 && <span className="ss-nav-wishlist-count">{wishlist.items.length}</span>}</NavLink>
          <Link to="/cart" className="ss-nav-cart" aria-label={`Cart, ${totalItemsCount} items`}><ShoppingBag size={21} /><span className="ss-nav-cart-label">Cart</span><span className="ss-nav-cart-count">{totalItemsCount}</span></Link>
          <button ref={mobileRef} type="button" className="ss-nav-mobile-toggle" aria-label={openPanel === 'mobile' ? 'Close navigation' : 'Open navigation'} aria-expanded={openPanel === 'mobile'} aria-controls={openPanel === 'mobile' ? 'ss-mobile-menu' : undefined} onClick={() => toggle('mobile')}>
            {openPanel === 'mobile' ? <X size={24} /> : <Menu size={24} />}
          </button>
        </div>
      </div>
      {openPanel === 'mobile' && <nav className="ss-mobile-panel" id="ss-mobile-menu" aria-label="Mobile navigation">
        <div className="ss-mobile-grid max-w-7xl mx-auto px-4">
          <div className="ss-mobile-links">
            <Link to="/">Home</Link><Link to="/products">All products</Link><Link to="/kit"><Layers size={17} /> Kit Builder</Link><Link to="/flash-sales"><Zap size={17}/> Flash sales</Link>
            {categories.map(cat => <Link key={cat} to={categoryUrl(cat)}>{cat}</Link>)}
          </div>
          <div className="ss-mobile-links ss-mobile-account">{accountLinks()}</div>
        </div>
      </nav>}
    </header>
  );
}
