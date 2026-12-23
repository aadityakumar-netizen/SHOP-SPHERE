import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import ProductCard from '../components/ProductCard';
import ProductCardSkeleton from '../components/ProductCardSkeleton';
import RecommendationSection from '../components/RecommendationSection';
import recommendationService from '../services/recommendationService';
import { useAuth } from '../context/AuthContext';
import { useRecommendations } from '../context/RecommendationContext';
import { getPersonalizedMeta, getTrendingMeta } from '../utils/recommendationHelpers';
import { budgets, defaultBudget } from '../utils/kit';
import productService from '../services/productService';
import {
  Layers,
  Headphones,
  Watch,
  Laptop,
  Camera,
  ShoppingBag,
  ArrowRight,
  ShieldCheck,
  Truck,
  RotateCcw,
  CreditCard,
} from 'lucide-react';

export default function HomePage() {
  const [budget, setBudget] = useState(defaultBudget);
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [loading, setLoading] = useState(true);
  const { isAuthenticated } = useAuth();
  const { revision, personalizationEnabled, getActorContext, clearHistory } = useRecommendations();
  const [personalized, setPersonalized] = useState({ items: [], personalized: false, personalizationEnabled: true });
  const [trending, setTrending] = useState({ items: [], basis: 'popular_fallback' });
  const [recentlyViewed, setRecentlyViewed] = useState([]);
  const [recLoading, setRecLoading] = useState(true);
  const [clearingRecent, setClearingRecent] = useState(false);

  // Category visual icons mapping
  const categoryIcons = {
    Audio: Headphones,
    Wearables: Watch,
    Electronics: Laptop,
    Photography: Camera,
    Accessories: ShoppingBag,
  };

  useEffect(() => {
    async function loadData() {
      setLoading(true);
      try {
        const [prodData, catData] = await Promise.all([
          productService.getProducts({
            category: selectedCategory === 'all' ? undefined : selectedCategory,
            limit: 12,
            sort: 'rating',
          }),
          productService.getCategories(),
        ]);

        if (prodData.products) {
          setProducts(prodData.products);
        }
        if (catData.categories) {
          setCategories(catData.categories);
        }
      } catch (err) {
        console.error('Failed to load homepage data:', err);
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, [selectedCategory]);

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
        // Recommendation failures never block homepage browsing
      } finally {
        if (!cancelled) setRecLoading(false);
      }
    }
    loadRecommendations();
    return () => {
      cancelled = true;
    };
  }, [revision, getActorContext]);

  const handleClearRecent = async () => {
    setClearingRecent(true);
    try {
      await clearHistory();
      setRecentlyViewed([]);
    } finally {
      setClearingRecent(false);
    }
  };

  const personalizedMeta = getPersonalizedMeta({
    personalized: personalized.personalized,
    personalizationEnabled: personalizationEnabled && personalized.personalizationEnabled !== false,
    isAuthenticated,
  });
  const trendingMeta = getTrendingMeta(trending.basis);

  return (
    <div className="space-y-8">
      <section className="relative isolate overflow-hidden rounded-2xl bg-[#ffda36] text-slate-950">
        <div className="absolute inset-y-0 right-0 w-1/2 hidden md:block -z-10">
          <img alt="" className="h-full w-full object-cover" fetchPriority="high"
            src="https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=800&q=80" />
          <div className="absolute inset-0 bg-gradient-to-r from-[#ffda36] via-transparent to-transparent" />
        </div>
        <div className="p-5 sm:p-8 lg:px-12 lg:py-10 md:w-[56%]">
          <p className="text-sm tracking-widest font-bold uppercase flex items-center gap-2">
            <Layers size={18} /> Smart kit builder
          </p>
          <h1 className="mt-3 text-4xl lg:text-5xl font-extrabold tracking-tight leading-tight">
            Your tech. Your budget.
          </h1>
          <p className="my-4 text-base max-w-md leading-relaxed">
            Pick a spending limit. Get a set of top-rated gear that fits it, then swap items to make it yours.
          </p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Starting budget">
            {budgets.map(n => (
              <button key={n} type="button" onClick={() => setBudget(n)} aria-pressed={n === budget}
                className={'rounded-full border font-semibold text-sm px-3 sm:px-4 py-2 ' +
                  (n === budget ? 'border-slate-950 bg-white' : 'border-black/35 hover:bg-white/40')}>
                ₹{n.toLocaleString('en-IN')}
              </button>
            ))}
          </div>
          <div className="mt-5 flex items-center flex-wrap gap-4 sm:gap-6">
            <Link to={'/kit?budget=' + budget}
              className="bg-slate-950 text-white px-5 py-3 rounded-xl text-base font-bold hover:bg-slate-800">
              Build my kit
            </Link>
            <Link to="/products" className="font-semibold text-sm underline underline-offset-4">
              Browse all products
            </Link>
          </div>
        </div>
      </section>

      {/* Recommended for You */}
      <RecommendationSection
        id="recommended-for-you"
        title={personalizedMeta.title}
        subtitle={recLoading ? 'Loading tailored picks…' : personalizedMeta.subtitle}
        badge={recLoading ? null : personalizedMeta.badge}
        items={personalized.items}
        loading={recLoading}
        skeletonCount={4}
      />

      {/* Category Quick Browse Grid */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900">Shop by Category</h2>
          <Link
            to="/products"
            className="text-xs font-semibold text-amber-700 hover:text-amber-800 flex items-center gap-1"
          >
            <span>View All</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
          {categories.map((cat) => {
            const Icon = categoryIcons[cat] || ShoppingBag;
            const isSelected = selectedCategory.toLowerCase() === cat.toLowerCase();

            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(isSelected ? 'all' : cat)}
                className={`p-4 rounded-lg border text-left transition-all flex flex-col justify-between h-28 ${
                  isSelected
                    ? 'bg-amber-50 border-amber-400 shadow-sm ring-1 ring-amber-400'
                    : 'bg-white border-slate-200 hover:border-slate-300 hover:shadow-sm'
                }`}
              >
                <div
                  className={`w-9 h-9 rounded-md flex items-center justify-center ${
                    isSelected
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-xs font-bold text-slate-900 block truncate">
                    {cat}
                  </span>
                  <span className="text-[11px] text-slate-500 font-medium">
                    {isSelected ? 'Viewing selected' : 'Browse items'}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Featured Products Grid */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-slate-200">
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-slate-900">
              {selectedCategory === 'all'
                ? 'Featured Products & Deals'
                : `${selectedCategory} Products`}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Available for immediate dispatch with live stock verification
            </p>
          </div>

          {/* Quick Category Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none py-1">
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${
                selectedCategory === 'all'
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              All Items
            </button>
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${
                  selectedCategory.toLowerCase() === cat.toLowerCase()
                    ? 'bg-slate-900 text-white'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Product Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {loading
            ? Array.from({ length: 8 }).map((_, i) => <ProductCardSkeleton key={i} />)
            : products.length > 0
            ? products.map((product) => (
                <ProductCard key={product._id} product={product} />
              ))
            : (
              <div className="col-span-full py-12 text-center bg-white rounded-lg border border-slate-200 p-6">
                <p className="text-sm text-slate-600">No products found in this category.</p>
                <button
                  type="button"
                  onClick={() => setSelectedCategory('all')}
                  className="mt-3 px-4 py-1.5 bg-slate-900 text-white text-xs font-semibold rounded-md hover:bg-slate-800"
                >
                  View All Products
                </button>
              </div>
            )}
        </div>
      </section>

      {/* Trending Products */}
      <RecommendationSection
        id="trending-products"
        title={trendingMeta.title}
        subtitle={recLoading ? 'Loading recent activity…' : trendingMeta.subtitle}
        badge={recLoading ? null : trendingMeta.badge}
        items={trending.items}
        loading={recLoading}
        skeletonCount={4}
      />

      {/* Recently Viewed */}
      <RecommendationSection
        id="recently-viewed"
        title="Recently Viewed"
        subtitle="Products you explored recently, in chronological order"
        items={recentlyViewed}
        loading={false}
        showReasons={false}
        action={
          recentlyViewed.length > 0 ? (
            <button
              type="button"
              onClick={handleClearRecent}
              disabled={clearingRecent}
              className="text-xs font-semibold text-rose-600 hover:text-rose-700 hover:underline disabled:opacity-50"
            >
              {clearingRecent ? 'Clearing...' : 'Clear history'}
            </button>
          ) : null
        }
      />

      {/* Customer Shopping Commitments / Trust Bar */}
      <section className="bg-white rounded-lg border border-slate-200 p-6 shadow-sm">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 text-slate-700">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0 border border-amber-100">
              <Truck className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-slate-900">Free Delivery</h4>
              <p className="text-[11px] text-slate-500">On eligible orders over ₹999</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0 border border-amber-100">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-slate-900">Genuine Products</h4>
              <p className="text-[11px] text-slate-500">Verified manufacturer stock</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0 border border-amber-100">
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-slate-900">Secure Payments</h4>
              <p className="text-[11px] text-slate-500">Encrypted checkout gateway</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0 border border-amber-100">
              <RotateCcw className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-slate-900">Hassle-Free Returns</h4>
              <p className="text-[11px] text-slate-500">Easy returns within 7 days</p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
