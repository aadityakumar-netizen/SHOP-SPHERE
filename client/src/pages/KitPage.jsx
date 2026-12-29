import '../design/kit.css';
import '../design/customKit.css';
import { SaleLabel, useFlashRefresh } from "../components/FlashSale";
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowDown, ArrowLeftRight, ArrowRight, Camera, Check, ChevronRight, Headphones,
  Laptop, Layers, LockKeyhole, LockKeyholeOpen, Plus, RefreshCw, ShoppingBag,
  ShoppingCart, Star, Watch, AlertCircle,
} from 'lucide-react';
import { useCart } from '../context/CartContext';
import productService from '../services/productService';
import { availableProducts, budgets, buildKit, defaultBudget, readBudget } from '../utils/kit';
import { budgetAllocation, initialKitCategories, kitRating } from '../utils/kitPresentation';
import { formatCurrency } from '../utils/formatters';
import { Button, Surface } from '../design/primitives';
import { PurchaseImage } from '../components/PurchaseSummary';

const money = paise => formatCurrency(paise).replace(/\.00$/, '');
const icons = new Map([['Audio', Headphones], ['Wearables', Watch], ['Electronics', Laptop], ['Photography', Camera]]);
const colors = ['#5eead4', '#a5b4fc', '#fcd34d', '#f9a8d4', '#93c5fd'];

function Rating({ product }) {
  const rating = kitRating(product);
  return rating == null ? <span>No reviews yet</span> : <span className="ss-kit-rating"><Star size={13} fill="currentColor"/>{rating} ({product.numReviews})</span>;
}

function KitRow({ product, color, pinned, alternatives, onPin, onSwap, expanded, estimate }) {
  const { category, name, pricePaise } = product;
  return <li className="ss-kit-product">
    <div className="ss-kit-product-row">
      <Link to={'/products/' + encodeURIComponent(product.slug || product._id)} aria-label={'View ' + name}>
        <PurchaseImage product={product}/>
      </Link>
      <div className="ss-kit-product-info">
        <div className="ss-kit-product-meta"><span className="ss-kit-dot" style={{background:color}}/>{category}<Rating product={product}/></div>
        <Link className="ss-kit-product-name" to={'/products/' + encodeURIComponent(product.slug || product._id)}>{name}</Link>
        <strong>{money(pricePaise)}</strong><SaleLabel sale={product.flashSale}/>
      </div>
      <div className="ss-kit-product-actions">
        <button type="button" aria-pressed={pinned} aria-label={(pinned ? 'Unlock ' : 'Lock ') + category}
          onClick={() => onPin(pinned ? null : product)} className={'ss-kit-small-button' + (pinned ? ' ss-kit-selected' : '')}>
          {pinned ? <LockKeyhole size={16}/> : <LockKeyholeOpen size={16}/>} {pinned ? 'Locked' : 'Lock'}
        </button>
        {alternatives.length > 0 && <button type="button" aria-expanded={expanded} aria-label={'Swap ' + category}
          className="ss-kit-small-button" onClick={onSwap}><ArrowLeftRight size={16}/>{expanded ? 'Close' : 'Swap'}</button>}
      </div>
    </div>
    {expanded && alternatives.length > 0 && <div className="ss-kit-alternatives">
      <h3>Swap {category}</h3>
      <p>Replacing this item locks it in. Other unlocked items may change to stay within budget.</p>
      {alternatives.map(item => {
        const change = estimate(item);
        return <button key={item._id} type="button" disabled={change.state !== 'ready'} onClick={() => onPin(item)} className="ss-kit-alternative">
          <PurchaseImage product={item}/>
          <span className="ss-kit-alternative-info"><strong>{item.name}</strong><span>{money(item.pricePaise)} · <Rating product={item}/></span></span>
          <span className="ss-kit-alternative-total">{change.state === 'ready' ? <>Kit total <strong>{money(change.total)}</strong></> : change.state === 'short' ? <>Needs <strong>{money(change.minimum)}</strong></> : 'Unavailable'}</span>
          <ArrowRight size={16} aria-hidden="true"/>
        </button>;
      })}
    </div>}
  </li>;
}

export default function KitPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { cartItems, addKit } = useCart();
  const currentCart = useRef({ cartItems, addKit });
  currentCart.current = { cartItems, addKit };
  const [catalog, setCatalog] = useState(null);
  const [loadState, setLoadState] = useState('loading');
  const [amount, setAmount] = useState(() => readBudget(params.get('budget')) ? params.get('budget') : String(defaultBudget));
  const [categories, setCategories] = useState([]);
  const [pins, setPins] = useState(new Map());
  const [expanded, setExpanded] = useState(null);
  const [notice, setNotice] = useState('');
  const [checking, setChecking] = useState(false);
  const active = useRef(false);
  const request = useRef(null);
  const busy = useRef(false);
  const summary = useRef(null);

  async function refresh(initial = false) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoadState('loading');
    setNotice('');
    try {
      const products = await productService.getKitCatalog({ signal: controller.signal });
      if (!active.current || controller.signal.aborted) return;
      setCatalog(products);
      if (initial) setCategories(initialKitCategories(products, currentCart.current.cartItems));
      setLoadState('ready');
      setExpanded(null);
    } catch {
      if (active.current && !controller.signal.aborted) setLoadState('error');
    }
  }

  useEffect(() => {
    active.current = true;
    refresh(true);
    return () => { active.current = false; request.current?.abort(); busy.current = false; };
  }, []);

  useFlashRefresh(catalog || [], () => { if (!busy.current && loadState === "ready") refresh(); }, 60000);

  const choices = useMemo(() => availableProducts(catalog || [], cartItems), [catalog, cartItems]);
  const budget = readBudget(amount);
  const kit = useMemo(() => buildKit(choices, categories, budget, pins), [choices, categories, budget, pins]);
  const allocation = budgetAllocation(kit, budget);
  const ready = kit.state === 'ready';
  const allCategories = [...new Set([...(catalog || []).map(p => p.category), ...categories])].sort();
  const locked = checking || loadState === 'loading';
  const clearNotice = () => { setExpanded(null); setNotice(''); };
  function setPin(category, product) {
    setPins(previous => {
      const next = new Map(previous);
      if (product) next.set(category, product._id); else next.delete(category);
      return next;
    });
    clearNotice();
  }
  function toggleCategory(category) {
    setCategories(previous => previous.includes(category) ? previous.filter(c => c !== category) : [...previous, category]);
    setPin(category, null);
  }
  function setLimit(value) { setAmount(value); clearNotice(); }
  function reset() {
    setAmount(String(defaultBudget)); setCategories(initialKitCategories(catalog, cartItems)); setPins(new Map()); clearNotice();
  }
  async function handleAdd() {
    if (!ready || busy.current || loadState !== 'ready') return;
    busy.current = true;
    const controller = new AbortController();
    request.current = controller;
    setChecking(true);
    setNotice('');
    try {
      const latest = await productService.getKitCatalog({ signal: controller.signal });
      if (!active.current || controller.signal.aborted) return;
      if (currentCart.current.addKit(kit.items, latest)) {
        navigate('/cart');
        window.scrollTo(0, 0);
        return;
      }
      setCatalog(latest);
      setExpanded(null);
      setNotice('Price or stock changed. Your cart is unchanged. Check the updated kit before adding it.');
    } catch {
      if (active.current && !controller.signal.aborted) {
        setLoadState('error');
        setNotice('Couldn’t confirm prices and stock. Your cart is unchanged. Refresh prices to try again.');
      }
    } finally {
      if (!controller.signal.aborted) { busy.current = false; if (active.current) setChecking(false); }
    }
  }

  return <div className="ss-kit">
    <nav className="ss-kit-breadcrumb" aria-label="Breadcrumb"><Link to="/">Home</Link><ChevronRight size={14}/><span>Kit Builder</span></nav>
    <header className="ss-kit-heading">
      <div><div className="ss-kit-eyebrow"><Layers size={18}/> Smart Kit Builder</div><h1>Build your tech kit</h1>
        <p>Set your budget, choose your categories, and find the highest-rated combination that fits. Swap or lock your favourites to make it yours.</p></div>
      <Link className="ss-kit-browse" to="/products">Browse all products <ArrowRight size={17}/></Link>
    </header>
    <nav className="ss-custom-nav" aria-label="Custom kit options"><Link to="/kit/studio">Build manually</Link><Link to="/kit/community">Explore kits &amp; templates</Link><Link to="/kit/mine">My kits</Link></nav>
    {!catalog ? <Surface className="ss-kit-load" role={loadState === 'error' ? 'alert' : 'status'}>
      {loadState === 'error' ? <><AlertCircle size={30}/><h2>We couldn’t load current prices.</h2><p>Try again to check the latest catalogue and stock.</p><Button onClick={() => refresh(true)}>Try again</Button></> :
        <><RefreshCw size={28} className="animate-spin"/><h2>Checking prices and stock…</h2></>}
    </Surface> : <div className="ss-kit-layout">
      <Surface as="section" className="ss-kit-settings" aria-labelledby="kit-settings-title">
        <div className="ss-kit-setting-head"><h2 id="kit-settings-title">Your preferences</h2><button type="button" disabled={locked} className="ss-kit-link" onClick={reset}>Reset</button></div>
        <fieldset disabled={locked}>
          <label htmlFor="kitBudget" className="ss-kit-label">Kit budget</label>
          <div className="ss-kit-budget-input"><span>₹</span><input id="kitBudget" inputMode="decimal" maxLength={13} value={amount} aria-invalid={!budget} aria-describedby="kit-budget-help" onChange={e => setLimit(e.target.value.replaceAll(',', ''))}/></div>
          <p id="kit-budget-help" className={budget ? 'ss-kit-muted' : 'ss-kit-error'}>{budget ? 'Choose a limit or enter your own.' : 'Enter a positive amount with up to 2 decimal places.'}</p>
          <div className="ss-kit-presets">{budgets.map(n => <button type="button" key={n} aria-pressed={budget === n * 100} onClick={() => setLimit(String(n))}>{money(n * 100)}</button>)}</div>
          <div className="ss-kit-category-heading"><h3>Categories</h3><span>{categories.length} selected</span></div>
          <div className="ss-kit-categories">{allCategories.map(category => {
            const selected = categories.includes(category);
            const Icon = icons.get(category) || ShoppingBag;
            const count = choices.filter(p => p.category === category).length;
            return <button type="button" key={category} aria-pressed={selected} disabled={!count && !selected} onClick={() => toggleCategory(category)}>
              <span className="ss-kit-category-icon"><Icon size={20}/></span><span className="ss-kit-category-label"><strong>{category}</strong><small>{count ? count + (count === 1 ? ' option' : ' options') : 'Unavailable'}</small></span>{selected ? <Check size={19}/> : <Plus size={19}/>}
            </button>;
          })}</div>
          {!allCategories.length && <p className="ss-kit-muted">No products are available in the catalogue.</p>}
          <p className="ss-kit-muted ss-kit-stock-note">Availability accounts for items already in your cart.</p>
          <button className="ss-kit-mobile-jump" type="button" onClick={() => summary.current?.scrollIntoView({block:'start'})}>See {ready ? 'kit · ' + money(kit.total) : 'options'} <ArrowDown size={16}/></button>
        </fieldset>
      </Surface>
      <section className="ss-kit-results" ref={summary} aria-label="Your kit">
        <div className="ss-kit-summary">
          <div className="ss-kit-summary-head"><h2>{ready ? 'Your kit · ' + kit.items.length + (kit.items.length === 1 ? ' item' : ' items') : 'Your kit'}</h2>
            {pins.size > 0 && <button type="button" disabled={locked} onClick={() => {setPins(new Map());clearNotice();}} className="ss-kit-unlock">Unlock all ({pins.size})</button>}</div>
          <div aria-live="polite">
            {ready ? <>
              <div className="ss-kit-budget-summary"><div><span>Kit total</span><strong>{money(kit.total)}</strong><small>of {money(budget)} budget</small></div><div className="ss-kit-remaining"><span>Remaining</span><strong>{money(allocation.remaining)}</strong></div></div>
              <div className="ss-kit-progress" role="progressbar" aria-label="Budget used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={allocation.percent} aria-valuetext={money(kit.total) + ' of ' + money(budget)}>
                {allocation.entries.map((entry,i) => <span key={entry.category} style={{width:entry.share+'%',background:colors[i%colors.length]}}/>)}</div>
              <div className="ss-kit-allocation">{allocation.entries.map((entry,i) => <span key={entry.category}><i style={{background:colors[i%colors.length]}}/>{entry.category} <b>{money(entry.price)}</b></span>)}</div>
            </> : <div className="ss-kit-state">
              {kit.state === 'budget' && <p>Enter a valid budget to build your kit.</p>}
              {kit.state === 'empty' && <p>Select at least one category with available products.</p>}
              {kit.state === 'missing' && <><p>No available match for {kit.missing.join(', ')}. Remove a category or unlock your selection.</p><div className="ss-kit-recovery">{kit.missing.map(category => <div key={category}>{pins.has(category) && <Button disabled={locked} onClick={() => setPin(category,null)}>Unlock {category}</Button>}<Button variant="secondary" disabled={locked} onClick={() => toggleCategory(category)}>Remove {category}</Button></div>)}</div></>}
              {kit.state === 'short' && <><p>You need {money(kit.minimum-budget)} more for this selection. Remove a category, unlock an item or increase your budget.</p><Button disabled={locked} onClick={() => setLimit(String(kit.minimum/100))}>Use minimum · {money(kit.minimum)}</Button></>}
            </div>}
          </div>
        </div>
        <Surface className="ss-kit-items">
          <div className="ss-kit-update" role="status"><span>{checking ? 'Checking current prices and stock…' : loadState === 'loading' ? 'Refreshing catalogue…' : loadState === 'error' ? 'Prices and stock could not be confirmed' : 'Based on current catalogue'}</span>
            <button className="ss-kit-link" type="button" disabled={locked} onClick={() => refresh()}><RefreshCw size={15}/> {loadState === 'error' ? 'Retry prices' : 'Refresh prices'}</button></div>
          {notice && <p role="alert" className="ss-kit-notice"><AlertCircle size={18}/>{notice}</p>}
          {loadState === 'error' && !notice && <p role="alert" className="ss-kit-notice"><AlertCircle size={18}/>Refresh to confirm availability before adding your kit.</p>}
          <fieldset disabled={locked}>
            {ready ? <><ul className="ss-kit-list">{kit.items.map((product,i) => <KitRow key={product._id} product={product} color={colors[i%colors.length]} pinned={pins.has(product.category)} expanded={expanded === product.category}
              onPin={p => setPin(product.category,p)} onSwap={() => setExpanded(expanded === product.category ? null : product.category)}
              alternatives={choices.filter(p => p.category===product.category && p._id!==product._id)}
              estimate={p => buildKit(choices,categories,budget,new Map(pins).set(p.category,p._id))}/>)}</ul>
              <div className="ss-custom-nav" style={{margin:'12px 20px'}}><Link to="/kit/studio" state={{picks: kit.items.map(product => ({productId:product._id,name:product.name})),amount}}>Customize, save or share this kit <ArrowRight size={15} style={{display:'inline'}}/></Link></div>
              <div className="ss-kit-cart"><p><LockKeyhole size={17}/> Lock items to keep them when your budget changes. Prices and stock are rechecked before adding.</p><Button onClick={handleAdd} disabled={locked || loadState !== 'ready'}><ShoppingCart size={19}/>{checking ? 'Checking stock…' : 'Add kit to cart'}</Button></div></>
              : <div className="ss-kit-empty"><Layers size={34}/><h3>Adjust your preferences</h3><p>Your available combination will appear here.</p></div>}
          </fieldset>
        </Surface>
        <p className="ss-kit-explanation">The optimizer gives equal weight to stored product ratings and chooses the cheaper kit when scores tie. Your budget covers these items only, before delivery.</p>
      </section>
    </div>}
  </div>;
}
