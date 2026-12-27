import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FlashShelf, useFlashRefresh } from '../components/FlashSale';
import ProductCard from '../components/ProductCard';
import ProductCardSkeleton from '../components/ProductCardSkeleton';
import RecommendationSection from '../components/RecommendationSection';
import recommendationService from '../services/recommendationService';
import { useAuth } from '../context/AuthContext';
import { useRecommendations } from '../context/RecommendationContext';
import { getPersonalizedMeta, getTrendingMeta } from '../utils/recommendationHelpers';
import { budgets, defaultBudget } from '../utils/kit';
import productService from '../services/productService';
import { Layers, Headphones, Watch, Laptop, Camera, ShoppingBag, ArrowRight, ArrowUpRight, SlidersHorizontal, ShieldCheck, AlertCircle, RefreshCw } from 'lucide-react';

const categoryIcons = { Audio: Headphones, Wearables: Watch, Electronics: Laptop, Photography: Camera, Accessories: ShoppingBag };
const categoryTones = { Audio: 'mint', Wearables: 'lavender', Electronics: 'blue', Photography: 'sand', Accessories: 'rose' };
const compactMoney = amount => `₹${amount.toLocaleString('en-IN')}`;

export default function HomePage() {
  const [budget, setBudget] = useState(defaultBudget);
  const [products, setProducts] = useState([]);
  const [categoryImages, setCategoryImages] = useState(() => new Map());
  const [categories, setCategories] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [loading, setLoading] = useState(true);
  const [catalogError, setCatalogError] = useState(false);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [categoryError, setCategoryError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [saleRevision, setSaleRevision] = useState(0);
  const { isAuthenticated } = useAuth();
  const { revision, personalizationEnabled, getActorContext, clearHistory } = useRecommendations();
  const [personalized, setPersonalized] = useState({ items: [], personalized: false, personalizationEnabled: true });
  const [trending, setTrending] = useState({ items: [], basis: 'popular_fallback' });
  const [recentlyViewed, setRecentlyViewed] = useState([]);
  const [recLoading, setRecLoading] = useState(true);
  const [clearingRecent, setClearingRecent] = useState(false);

  // Loading categories independently keeps shopping available during a partial API failure.
  useEffect(() => {
    let cancelled = false;
    setCategoryError(false);
    setCategoriesLoading(true);
    productService.getCategories().then(data => {
      if (!cancelled) setCategories(Array.isArray(data.categories) ? data.categories : []);
    }).catch(() => { if (!cancelled) setCategoryError(true); }).finally(() => { if (!cancelled) setCategoriesLoading(false); });
    return () => { cancelled = true; };
  }, [retry]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    setLoading(true);
    setCatalogError(false);
    productService.getProducts({ category: selectedCategory === 'all' ? undefined : selectedCategory,
      limit: 12, sort: 'rating' }, { signal: controller.signal }).then(data => {
      if (cancelled) return;
      const items = Array.isArray(data.products) ? data.products : [];
      setProducts(items);
      setCategoryImages(previous => {
        const next = new Map(previous);
        for (const item of items) {
          if (item.category && item.imageUrl && !next.has(item.category)) {
            next.set(item.category, item.imageUrl);
          }
        }
        return next;
      });
    }).catch(() => {
      if (!cancelled) { setProducts([]); setCatalogError(true); }
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; controller.abort(); };
  }, [selectedCategory, retry, saleRevision]);

  useEffect(() => {
    let cancelled = false;
    async function loadRecommendations() {
      setRecLoading(true);
      const actor = getActorContext();
      try {
        const [persRes, trendRes, recentRes] = await Promise.all([
          recommendationService.getPersonalized({ limit: 4, context: 'home', actor }),
          recommendationService.getTrending({ limit: 4, days: 30 }),
          recommendationService.getRecentlyViewed({ limit: 4, actor }),
        ]);
        if (!cancelled) {
          if (persRes?.items) setPersonalized(persRes);
          if (trendRes?.items) setTrending(trendRes);
          if (recentRes?.items) setRecentlyViewed(recentRes.items);
        }
      } catch {
        // Recommendation failures never block homepage browsing or keep a prior actor's picks visible.
        if (!cancelled) {
          setPersonalized({ items: [], personalized: false, personalizationEnabled: true });
          setTrending({ items: [], basis: 'popular_fallback' });
          setRecentlyViewed([]);
        }
      } finally { if (!cancelled) setRecLoading(false); }
    }
    loadRecommendations();
    return () => { cancelled = true; };
  }, [revision, getActorContext, saleRevision]);

  useFlashRefresh([...products,...personalized.items.map(e=>e.product),...trending.items.map(e=>e.product),...recentlyViewed.map(e=>e.product)], () => setSaleRevision(n=>n+1));

  const handleClearRecent = async () => {
    setClearingRecent(true);
    try { await clearHistory(); setRecentlyViewed([]); }
    finally { setClearingRecent(false); }
  };
  const personalizedMeta = getPersonalizedMeta({ personalized: personalized.personalized,
    personalizationEnabled: personalizationEnabled && personalized.personalizationEnabled !== false, isAuthenticated });
  const trendingMeta = getTrendingMeta(trending.basis);

  return (
    <div className="ss-home">
      <div className="ss-home-hero-grid">
        <section className="ss-home-hero" aria-labelledby="home-title">
          <div className="ss-home-hero-copy">
            <h1 id="home-title">Find your next <span>upgrade.</span></h1>
            <p>From everyday essentials to your dream setup, explore tech that fits your life.</p>
            <Link to="/products" className="ss-home-hero-button">Explore the store <ArrowRight size={19} /></Link>
          </div>
          <div className="ss-home-hero-image">
            <img alt="Black over-ear headphones on a warm yellow background" width="800" height="533" fetchPriority="high"
              src="/images/home-headphones.jpg" />
          </div>
        </section>
        <section className="ss-home-kit" aria-labelledby="kit-title">
          <div className="ss-home-kit-icon"><Layers size={26} strokeWidth={1.8} /></div>
          <div><p className="ss-home-kit-label">Smart Kit Builder</p><h2 id="kit-title">Your setup. <br />Your budget.</h2></div>
          <p>Choose a spending limit. We'll find a matching set of gear you can customize.</p>
          <div className="ss-home-budgets" role="group" aria-label="Starting budget">
            {budgets.map(n => <button key={n} type="button" onClick={() => setBudget(n)} aria-pressed={n === budget}>{compactMoney(n)}</button>)}
          </div>
          <Link to={`/kit?budget=${budget}`} className="ss-button ss-button--primary ss-home-kit-button">Build my kit <ArrowRight size={18} /></Link>
        </section>
      </div>

      <FlashShelf compact onChange={() => setSaleRevision(n=>n+1)} />

      <section aria-labelledby="categories-title" className="ss-home-section">
        <div className="ss-home-section-head"><h2 id="categories-title">Explore by category</h2><Link to="/products" className="ss-home-text-link">All categories <ArrowUpRight size={17} /></Link></div>
        {categories.length > 0 ? <div className="ss-home-category-grid">
          {categories.map(cat => {
            const Icon = Object.hasOwn(categoryIcons, cat) ? categoryIcons[cat] : ShoppingBag;
            const imageUrl = categoryImages.get(cat);
            const tone = Object.hasOwn(categoryTones, cat) ? categoryTones[cat] : 'mint';
            return <Link className={`ss-home-category ss-home-category--${tone}`} to={`/products?category=${encodeURIComponent(cat)}`} key={cat}>
              <div className="ss-home-category-art"><Icon size={34} strokeWidth={1.5} aria-hidden="true" />{imageUrl && <img src={imageUrl} alt="" loading="lazy" decoding="async" onError={event => { event.currentTarget.hidden = true; }} />}</div>
              <span>{cat}<ArrowUpRight size={15} /></span>
            </Link>;
          })}
        </div> : categoryError ? <div className="ss-home-state"><p>Categories couldn't load.</p><button className="ss-button ss-button--secondary ss-button--sm" type="button" onClick={() => setRetry(n => n + 1)}>Try again</button></div> : categoriesLoading ? <div className="ss-home-category-grid" aria-busy="true" aria-label="Loading categories">{Array.from({length: 5}, (_, index) => <div key={index} className="ss-home-category-placeholder animate-pulse" />)}</div> : <div className="ss-home-state">No categories available yet.</div>}
      </section>

      <RecommendationSection id="recommended-for-you" title={personalizedMeta.title}
        subtitle={recLoading ? 'Loading tailored picks…' : personalizedMeta.subtitle} badge={recLoading ? null : personalizedMeta.badge}
        items={personalized.items} loading={recLoading} skeletonCount={4} editorial />

      <section className="ss-home-section" aria-labelledby="featured-title">
        <div className="ss-home-section-head"><div><h2 id="featured-title">{selectedCategory === 'all' ? 'Discover top-rated gear' : `${selectedCategory} picks`}</h2><p>Explore the catalogue, ranked by rating.</p></div>
          <Link to={selectedCategory === 'all' ? '/products' : `/products?category=${encodeURIComponent(selectedCategory)}`} className="ss-home-text-link">See all <ArrowUpRight size={17} /></Link>
        </div>
        <div className="ss-home-filter" role="group" aria-label="Filter featured products">
          <SlidersHorizontal size={18} aria-hidden="true" />
          {['all', ...categories].map(cat => <button key={cat} type="button" aria-pressed={selectedCategory === cat} onClick={() => setSelectedCategory(cat)}>{cat === 'all' ? 'All products' : cat}</button>)}
        </div>
        <div className="ss-home-products" aria-busy={loading}>
          {loading ? Array.from({ length: 8 }, (_, i) => <ProductCardSkeleton key={i} />) : catalogError ?
            <div className="ss-home-state" role="alert"><AlertCircle size={24} /><p>Couldn't load products. Please try again.</p><button className="ss-button ss-button--secondary" type="button" onClick={() => setRetry(n => n + 1)}><RefreshCw size={16} /> Try again</button></div>
            : products.length ? products.map(product => <ProductCard key={product._id} product={product} />) :
              <div className="ss-home-state"><p>No products found in this category.</p><button className="ss-button ss-button--secondary" type="button" onClick={() => setSelectedCategory('all')}>View all products</button></div>}
        </div>
      </section>

      <RecommendationSection id="trending-products" title={trendingMeta.title} subtitle={recLoading ? 'Loading recent activity…' : trendingMeta.subtitle}
        badge={recLoading ? null : trendingMeta.badge} items={trending.items} loading={recLoading} skeletonCount={4} editorial />
      <RecommendationSection id="recently-viewed" title="Recently viewed" subtitle="Pick up where you left off" items={recLoading ? [] : recentlyViewed}
        loading={false} showReasons={false} editorial action={recentlyViewed.length > 0 ?
          <button type="button" onClick={handleClearRecent} disabled={clearingRecent} className="ss-home-text-link text-rose-700">{clearingRecent ? 'Clearing…' : 'Clear history'}</button> : null} />
      <section className="ss-home-end" aria-labelledby="home-privacy-title">
        <div className="ss-home-end-icon"><ShieldCheck size={27} /></div>
        <div><h2 id="home-privacy-title">Your recommendations, your choice.</h2><p>Manage personalization and clear your browsing history in your account.</p></div>
        <Link to={isAuthenticated ? '/profile' : '/login'} className="ss-button ss-button--secondary">{isAuthenticated ? 'Manage preferences' : 'Sign in to manage'} <ArrowUpRight size={17} /></Link>
      </section>
    </div>
  );
}
