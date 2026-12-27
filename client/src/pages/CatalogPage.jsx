import '../design/catalog.css';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import productService from '../services/productService';
import { useFlashRefresh } from "../components/FlashSale";
import ProductCard from '../components/ProductCard';
import ProductCardSkeleton from '../components/ProductCardSkeleton';
import ProductFilters from '../components/ProductFilters';
import Pagination from '../components/Pagination';
import { AlertCircle, ArrowUpRight, ChevronRight, Grid2X2, Layers, List, PackageSearch, RefreshCw, X } from 'lucide-react';
import { CATALOG_PAGE_SIZE, DEFAULT_CATALOG_STATE, SORT_OPTIONS, filterCount, loadDiscoveryPage, readCatalogState, writeCatalogState } from '../utils/catalogDiscovery';
import { formatCurrency } from '../utils/formatters';

const money = n => formatCurrency(n).replace(/\.00$/, '');

export default function CatalogPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const state = useMemo(() => readCatalogState(searchParams), [searchParams]);
  const { search, category, sort, stock, min, max, rating, page, view } = state;
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [categoryError, setCategoryError] = useState(false);
  const [categoryRetry, setCategoryRetry] = useState(0);
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [totalPages, setTotalPages] = useState(1);
  const [totalProducts, setTotalProducts] = useState(0);
  const [filtersOpen, setFiltersOpen] = useState(false);
  // A request key distinguishes rendered results from the current URL, even
  // before React effects run. Stale results cannot flash on filter changes.
  const requestKey = JSON.stringify([search,category,sort,stock,min,max,rating,page,retry]);
  const [resolvedKey, setResolvedKey] = useState(null);
  const waiting = loading || requestKey !== resolvedKey;
  const resultsTop = useRef(null);
  const setParamsRef = useRef(setSearchParams);
  setParamsRef.current = setSearchParams;
  const count = filterCount(state);

  useEffect(() => {
    let cancelled = false;
    setCategoryError(false);
    productService.getCategories().then(res => {
      if (!cancelled) setCategories(Array.isArray(res.categories) ? res.categories : []);
    }).catch(() => { if (!cancelled) setCategoryError(true); });
    return () => { cancelled = true; };
  }, [categoryRetry]);

  useEffect(() => {
    let current = true;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    const timer = setTimeout(async () => {
      try {
        const result = await loadDiscoveryPage(productService.getProducts, { search,category,sort,stock,min,max,rating,page }, controller.signal);
        if (!current) return;
        if (page > result.totalPages) {
          setParamsRef.current(previous => writeCatalogState({ ...readCatalogState(previous),page:result.totalPages }), { replace:true });
          return;
        }
        setProducts(result.products);
        setTotalPages(result.totalPages);
        setTotalProducts(result.totalProducts);
      } catch (err) {
        if (!current || controller.signal.aborted) return;
        setProducts([]);
        setTotalPages(1);
        setTotalProducts(0);
        setError(err.response?.data?.message || err.message || 'Could not load products. Please try again.');
      } finally {
        if (current) { setResolvedKey(requestKey); setLoading(false); }
      }
    }, 180);
    return () => { current = false; clearTimeout(timer); controller.abort(); };
  }, [search,category,sort,stock,min,max,rating,page,retry,requestKey]);

  useFlashRefresh(products, () => { if (!loading) setRetry(n=>n+1); }, 60000);

  const change = (patch, { replace = false, keepPage = false } = {}) => {
    setSearchParams(previous => writeCatalogState({ ...readCatalogState(previous), ...patch, ...(patch.search !== undefined && previous.get('sort') == null ? {sort:patch.search.trim()?'relevance':'newest'} : {}), ...(!keepPage ? { page:1 } : {}) }), { replace });
  };
  const reset = () => setSearchParams(writeCatalogState({ ...DEFAULT_CATALOG_STATE, view }), { replace: false });
  const goPage = newPage => {
    if (newPage < 1 || newPage > totalPages || newPage === page) return;
    change({page:newPage},{keepPage:true});
    resultsTop.current?.scrollIntoView({ behavior:'smooth', block:'start' });
  };
  const from = totalProducts ? (page - 1) * CATALOG_PAGE_SIZE + 1 : 0;
  const to = Math.min(page * CATALOG_PAGE_SIZE,totalProducts);
  const chips = [
    search.trim() && { text:`“${search.trim()}”`, remove:{search:''} },
    category !== 'all' && { text:category, remove:{category:'all'} },
    (min != null || max != null) && { text:min != null && max != null ? `${money(min)}–${money(max)}` : min != null ? `${money(min)} and up` : `Up to ${money(max)}`, remove:{min:null,max:null} },
    rating > 0 && { text:`${rating}+ stars`, remove:{rating:0} },
    stock && { text:'In stock only', remove:{stock:false} },
  ].filter(Boolean);

  return (
    <div className="ss-catalog">
      <nav className="ss-catalog-crumbs" aria-label="Breadcrumb"><Link to="/">Home</Link><ChevronRight size={15} /><Link to="/products" aria-current={category === 'all' && !search ? 'page' : undefined}>Shop</Link>{(category !== 'all' || search) && <><ChevronRight size={15} /><span aria-current="page">{category !== 'all' ? category : 'Search results'}</span></>}</nav>
      <section className="ss-catalog-heading" aria-labelledby="catalog-title">
        <div><h1 id="catalog-title">{search.trim() ? `Results for "${search.trim()}"` : category !== 'all' ? category : 'Explore the collection'}</h1><p>{search.trim() ? 'Refine your search to find the right gear.' : 'Discover tech by category, price, rating and availability.'}</p></div>
        <Link to="/kit" className="ss-catalog-kit-link"><span className="ss-catalog-kit-icon"><Layers size={22} /></span><span><strong>Build a tech kit</strong><small>Shop within your budget</small></span><ArrowUpRight size={18} /></Link>
      </section>
      <div className="ss-catalog-layout">
        <ProductFilters state={state} categories={categories} onChange={change} onReset={reset} categoryError={categoryError} onRetryCategories={() => setCategoryRetry(n=>n+1)} open={filtersOpen} onToggle={()=>setFiltersOpen(open=>!open)} count={count} />
        <section className="ss-catalog-main" aria-label="Product results" ref={resultsTop}>
          <div className="ss-catalog-toolbar">
            <p className="ss-catalog-result-count" aria-live="polite">{waiting ? 'Loading products…' : error ? 'Products unavailable' : totalProducts ? <><strong>{totalProducts}</strong> {totalProducts === 1 ? 'product' : 'products'} <span>· Showing {from}–{to}</span></> : '0 products'}</p>
            <div className="ss-catalog-toolbar-actions"><label>Sort by <select aria-label="Sort products" value={sort} onChange={e => change({sort:e.target.value})}>{SORT_OPTIONS.filter(([value])=>value!=='relevance'||Boolean(search.trim())).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
              <div className="ss-catalog-view" role="group" aria-label="Product view"><button type="button" aria-label="Grid view" aria-pressed={view==='grid'} onClick={()=>change({view:'grid'},{keepPage:true})}><Grid2X2 size={19}/></button><button type="button" aria-label="List view" aria-pressed={view==='list'} onClick={()=>change({view:'list'},{keepPage:true})}><List size={21}/></button></div>
            </div>
          </div>
          {chips.length > 0 && <div className="ss-catalog-chips" aria-label="Active filters">{chips.map(({text,remove})=><button type="button" key={Object.keys(remove).join(',')} aria-label={`Remove ${text} filter`} onClick={()=>change(remove)}>{text}<X size={14}/></button>)}<button type="button" className="ss-catalog-clear-chip" onClick={reset}>Clear all</button></div>}
          <div className={`ss-catalog-results ss-catalog-results--${view}`} aria-busy={waiting}>
            {waiting ? Array.from({length:6},(_,index)=><ProductCardSkeleton key={index}/>) : error ? <div className="ss-catalog-state" role="alert"><span className="ss-catalog-state-icon ss-catalog-state-icon--error"><AlertCircle size={30}/></span><h2>We couldn't load the results</h2><p>{error}</p><button type="button" className="ss-button ss-button--secondary" onClick={()=>setRetry(n=>n+1)}><RefreshCw size={17}/> Retry</button></div> : products.length ? products.map(product=><ProductCard key={product._id} product={product} presentation={`catalog-${view}`}/>) : <div className="ss-catalog-state"><span className="ss-catalog-state-icon"><PackageSearch size={32}/></span><h2>No matching products</h2><p>Try a broader search, different category, or wider price range.</p><button type="button" className="ss-button ss-button--primary" onClick={reset}>Clear all filters</button></div>}
          </div>
          {!waiting && !error && totalProducts > 0 && <Pagination currentPage={page} totalPages={totalPages} onPageChange={goPage}/>}
        </section>
      </div>
    </div>
  );
}
