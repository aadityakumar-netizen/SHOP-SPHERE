import React, { useState, useRef, useEffect } from 'react';
import { Link, NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { useOptionalRecommendations } from '../context/RecommendationContext';
import productService from '../services/productService';
import { BrandLogo } from '../design/primitives';
import { buildStoreSearch } from '../utils/storeNavigation';
import { Layers, ShoppingBag, User, LogOut, Shield, ChevronDown, Search, Package, Menu, X, ArrowUpRight, Zap } from 'lucide-react';

export default function Navbar() {
  const { user, isAuthenticated, isAdmin, logout } = useAuth();
  const { totalItemsCount } = useCart();
  const recommendations = useOptionalRecommendations();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [categories, setCategories] = useState([]);
  const [openPanel, setOpenPanel] = useState(null);
  const navRef = useRef(null);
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
  }, [location]);

  useEffect(() => {
    function outside(event) {
      if (!navRef.current?.contains(event.target)) setOpenPanel(null);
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

  const toggle = panel => setOpenPanel(current => current === panel ? null : panel);
  const handleSearchSubmit = e => {
    e.preventDefault();
    const { url, event } = buildStoreSearch(searchQuery, selectedCategory);
    if (event && recommendations?.trackEvent) recommendations.trackEvent(event);
    setOpenPanel(null);
    navigate(url);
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
        <form onSubmit={handleSearchSubmit} className="ss-nav-search" role="search" aria-label="Search products">
          <Search size={19} aria-hidden="true" />
          <input type="search" aria-label="Search products" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} placeholder="Find your next upgrade" />
          <select value={selectedCategory} onChange={e => setSelectedCategory(e.target.value)} aria-label="Search category">
            <option value="all">All</option>
            {categories.map(cat => <option key={cat} value={cat}>{cat}</option>)}
          </select>
          <button type="submit" aria-label="Submit search"><Search size={17} /></button>
        </form>
        <div className="ss-nav-actions">
          <Link to="/orders" className="ss-nav-order ss-nav-action" aria-label="Orders"><Package size={21} /><span>Orders</span></Link>
          <div className="ss-nav-popover-wrap ss-nav-account">
            {isAuthenticated ? <button ref={accountRef} type="button" className="ss-nav-action" aria-expanded={openPanel === 'account'} aria-controls={openPanel === 'account' ? 'ss-account-menu' : undefined} onClick={() => toggle('account')}>
              <User size={21} /><span>Account</span>
            </button> : <Link to="/login" className="ss-nav-action"><User size={21} /><span>Sign in</span></Link>}
            {isAuthenticated && openPanel === 'account' && <div className="ss-nav-panel ss-nav-account-panel" id="ss-account-menu">{accountLinks()}</div>}
          </div>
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
