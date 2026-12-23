import { SaleLabel, useFlashRefresh } from '../components/FlashSale';
import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeftRight, Camera, Check, Headphones, Laptop, Layers, LockKeyhole,
  Plus, ShoppingBag, ShoppingCart, Star, Watch,
} from 'lucide-react';
import { useCart } from '../context/CartContext';
import productService from '../services/productService';
import { availableProducts, budgets, buildKit, defaultBudget, readBudget, starterCategories } from '../utils/kit';
import { formatCurrency } from '../utils/formatters';

const money = paise => formatCurrency(paise).replace(/\.00$/, '');
const icons = new Map([['Audio', Headphones], ['Wearables', Watch], ['Electronics', Laptop], ['Photography', Camera]]);
const colors = ['#ffca42', '#73dbbf', '#a2baff', '#f7a2a2', '#d5b1fe'];
const linkStyle = 'font-semibold text-slate-700 underline underline-offset-4 hover:text-black';

function KitRow({ product, color, pinned, alternatives, onPin, onSwap, expanded, estimate }) {
  const { category, name, imageUrl, pricePaise, rating } = product;
  const buttonStyle = 'inline-flex gap-1.5 items-center rounded-lg px-3 py-2 text-sm font-semibold ';
  return (
    <li className="border-b border-slate-200 last:border-0">
      <div className="flex items-start gap-3 p-4 sm:items-center sm:gap-5 sm:px-6 sm:py-5">
        <img src={imageUrl} alt="" className="w-16 h-16 sm:w-24 sm:h-24 rounded-xl object-cover bg-slate-100" />
        <div className="flex flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-2 min-w-0">
          <div className="min-w-0 flex-1 basis-48">
            <div className="flex items-center text-sm gap-2 text-slate-600">
              <span style={{ background: color }} className="h-2.5 w-2.5 rounded-full" />
              {category}
              <span className="inline-flex items-center gap-1 text-slate-800 ml-1 font-semibold">
                <Star className="w-4 h-4 fill-amber-400 text-amber-500" /> {rating?.toFixed(1) || 'Unrated'}
              </span>
            </div>
            <h3 className="font-semibold text-slate-900 leading-snug mt-1 break-words">{name}</h3>
            <p className="mt-1 text-base font-bold">{money(pricePaise)}</p>
            <SaleLabel sale={product.flashSale} />
          </div>
          <div className="flex items-center gap-1">
            <button type="button" aria-pressed={pinned} aria-label={(pinned ? 'Unlock ' : 'Lock ') + category}
              onClick={() => onPin(pinned ? null : product)}
              className={buttonStyle + (pinned ? 'bg-amber-100 text-amber-950' : 'text-slate-600 hover:bg-slate-100')}>
              <LockKeyhole size={15} /> {pinned ? 'Locked' : 'Lock'}
            </button>
            {alternatives.length > 0 && (
              <button type="button" aria-expanded={expanded} onClick={onSwap} aria-label={'Swap ' + category}
                className={buttonStyle + 'border border-slate-300 hover:bg-slate-50'}>
                <ArrowLeftRight size={15} /> {expanded ? 'Close' : 'Swap'}
              </button>
            )}
          </div>
        </div>
      </div>
      {expanded && alternatives.length > 0 && (
        <div className="bg-slate-50 p-4 sm:px-6 space-y-2">
          <p className="text-sm text-slate-600">Choose a replacement to lock it in. Other unlocked items may change.</p>
          {alternatives.map(item => {
            const change = estimate(item);
            return (
              <button key={item._id} type="button" disabled={change.state !== 'ready'}
                onClick={() => onPin(item)}
                className="w-full flex items-center gap-3 bg-white rounded-lg border border-slate-200 p-3 text-left enabled:hover:border-slate-500 disabled:cursor-not-allowed">
                <img alt="" src={item.imageUrl} className="h-12 w-12 rounded-md object-cover" />
                <div className="flex-1 flex items-center justify-between flex-wrap gap-2 text-sm">
                  <div className="basis-48 grow">
                    <p className="font-semibold">{item.name}</p>
                    <span>{money(item.pricePaise)} · {item.rating?.toFixed(1) || 'Unrated'} ★</span>
                  </div>
                  {change.state === 'ready'
                    ? <span className="font-semibold text-emerald-800">Kit total {money(change.total)}</span>
                    : <span className="text-amber-900">Needs {money(change.minimum)} budget</span>}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </li>
  );
}

export default function KitPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { cartItems, addKit } = useCart();
  const [catalog, setCatalog] = useState(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [amount, setAmount] = useState(() =>
    readBudget(params.get('budget')) ? params.get('budget') : String(defaultBudget));
  const [categories, setCategories] = useState([]);
  const [pins, setPins] = useState(new Map());
  const [expanded, setExpanded] = useState(null);
  const [notice, setNotice] = useState('');
  const [checking, setChecking] = useState(false);
  const active = useRef(false);
  const busy = useRef(false);
  const summary = useRef(null);

  useEffect(() => {
    let cancelled = false;
    active.current = true;
    setLoadFailed(false);
    productService.getKitCatalog().then(products => {
      if (cancelled) return;
      setCatalog(products);
      const available = [...new Set(products.filter(p => p.stock > 0).map(p => p.category))];
      const initial = starterCategories.filter(category => available.includes(category));
      setCategories(initial.length ? initial : available.slice(0, 3));
    }).catch(() => { if (!cancelled) setLoadFailed(true); });
    return () => { cancelled = true; active.current = false; };
  }, [attempt]);

  useFlashRefresh(catalog || [], async () => {
    if (!active.current || busy.current) return;
    try {
      const latest = await productService.getKitCatalog();
      if (active.current && !busy.current) setCatalog(latest);
    } catch {
      // Add-to-cart still requires a successful fresh quote.
    }
  });

  if (loadFailed) return (
    <section role="alert" className="rounded-2xl bg-white text-center p-10 space-y-4">
      <h1 className="text-xl font-bold">We couldn’t load current prices.</h1>
      <button className={linkStyle} onClick={() => setAttempt(n => n + 1)}>Try again</button>
    </section>
  );
  if (!catalog) return <p role="status" className="text-center py-16">Checking prices and stock…</p>;

  const allCategories = [...new Set([...catalog.map(p => p.category), ...categories])].sort();
  const choices = availableProducts(catalog, cartItems);
  const budget = readBudget(amount);
  const kit = buildKit(choices, categories, budget, pins);
  const ready = kit.state === 'ready';

  function resetMessage() {
    setExpanded(null);
    setNotice('');
  }

  function setPin(category, product) {
    const next = new Map(pins);
    if (product) next.set(category, product._id);
    else next.delete(category);
    setPins(next);
    resetMessage();
  }

  function toggleCategory(category) {
    setCategories(categories.includes(category)
      ? categories.filter(c => c !== category)
      : [...categories, category]);
    setPin(category, null);
  }

  function setLimit(value) {
    setAmount(value);
    resetMessage();
  }

  async function handleAdd() {
    if (!ready || busy.current) return;
    busy.current = true;
    setChecking(true);
    setNotice('');
    try {
      const latest = await productService.getKitCatalog();
      if (!active.current) return;
      if (addKit(kit.items, latest)) {
        navigate('/cart');
        window.scrollTo(0, 0);
        return;
      }
      setCatalog(latest);
      setExpanded(null);
      setNotice('Price or stock changed. Your cart is unchanged. Check the updated kit before adding it.');
    } catch {
      setNotice('Couldn’t confirm stock. Your cart is unchanged. Please try again.');
    } finally {
      busy.current = false;
      if (active.current) setChecking(false);
    }
  }

  return (
    <div className="max-w-6xl mx-auto py-1 sm:py-4">
      <div className="flex items-center gap-3">
        <div className="bg-amber-400 rounded-xl p-2.5"><Layers size={24} /></div>
        <h1 className="text-2xl sm:text-4xl tracking-tight font-bold">Build your tech kit</h1>
      </div>
      <p className="mt-3 text-slate-600">Choose a budget and we’ll find the highest-rated set with one item from each category.</p>
      <div className="mt-6 grid lg:grid-cols-[325px_1fr] gap-5 items-start">
        <fieldset disabled={checking} className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 min-w-0">
          <label htmlFor="kitBudget" className="font-semibold">Kit budget</label>
          <div className="mt-2 flex items-center border border-slate-300 rounded-xl px-4 py-2.5 focus-within:ring-2 focus-within:ring-amber-400">
            <span className="text-2xl text-slate-500">₹</span>
            <input id="kitBudget" inputMode="decimal" maxLength={13} value={amount}
              className="ml-2 min-w-0 w-full text-2xl font-bold focus:outline-none"
              onChange={e => setLimit(e.target.value.replaceAll(',', ''))} />
          </div>
          <div className="mt-3 grid grid-cols-3 gap-1.5">
            {budgets.map(n => (
              <button type="button" key={n} onClick={() => setLimit(String(n))} aria-pressed={budget === n * 100}
                className={'rounded-lg text-sm py-2 font-semibold ' + (budget === n * 100
                  ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200')}>
                {money(n * 100)}
              </button>
            ))}
          </div>
          <h2 className="font-semibold mt-6 mb-3">Categories</h2>
          <div className="grid grid-cols-2 lg:grid-cols-1 gap-2">
            {allCategories.map(category => {
              const selected = categories.includes(category);
              const Icon = icons.get(category) || ShoppingBag;
              const count = choices.filter(p => p.category === category).length;
              return (
                <button type="button" key={category} aria-pressed={selected} disabled={!count && !selected}
                  onClick={() => toggleCategory(category)}
                  className={'flex gap-1 sm:gap-3 items-center px-2 sm:px-3 py-3 text-sm font-medium border rounded-xl disabled:text-slate-500 ' +
                    (selected ? 'bg-amber-50 border-amber-400' : 'border-slate-200 hover:border-slate-400')}>
                  <Icon size={18} className="hidden sm:block" /> <span className="truncate">{category}</span>
                  <span className="ml-auto hidden sm:block text-slate-500 text-xs">{count || 'Unavailable'}</span>
                  {selected ? <Check size={18} className="ml-auto sm:ml-0 shrink-0" /> : <Plus size={18} className="ml-auto sm:ml-0 shrink-0" />}
                </button>
              );
            })}
          </div>
          <p className="mt-4 text-sm text-slate-600">Availability includes the quantities already in your cart.</p>
          <button className="lg:hidden mt-4 py-3 w-full rounded-lg bg-amber-400 font-bold" type="button"
            onClick={() => summary.current.scrollIntoView({ block: 'start' })}>
            {ready ? 'See kit · ' + money(kit.total) : 'See options'}
          </button>
        </fieldset>

        <fieldset ref={summary} disabled={checking} className="rounded-2xl min-w-0 bg-white overflow-hidden border border-slate-200 scroll-mt-40">
          <div aria-live="polite" className="text-white bg-slate-900 p-5 sm:px-6 sm:py-5">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h2 className="text-base font-semibold">{ready ? 'Your kit · ' + kit.items.length + (kit.items.length === 1 ? ' item' : ' items') : 'Your kit'}</h2>
              {pins.size > 0 && <button type="button" onClick={() => { setPins(new Map()); resetMessage(); }}
                className="text-sm underline underline-offset-4 text-amber-300">Unlock all</button>}
            </div>
            {ready ? (
              <>
                <div className="flex items-baseline gap-x-2 gap-y-1 mt-2 flex-wrap">
                  <strong className="text-3xl">{money(kit.total)}</strong>
                  <span className="text-slate-300 text-sm">of {money(budget)}</span>
                  <span className="sm:ml-auto text-sm font-semibold text-emerald-300">{money(budget - kit.total)} left</span>
                </div>
                <div className="flex h-2.5 bg-slate-700 rounded-full overflow-hidden mt-4" aria-hidden="true">
                  {kit.items.map((p, i) => <div key={p._id} style={{
                    width: (100 * p.pricePaise / budget) + '%', background: colors[i % colors.length],
                  }} />)}
                </div>
              </>
            ) : (
              <div className="pt-4 space-y-3">
                {kit.state === 'budget' && <p>Enter a positive budget in rupees with up to two decimal places.</p>}
                {kit.state === 'empty' && <p>Select at least one category with available products.</p>}
                {kit.state === 'missing' && <p>No available match for {kit.missing.join(', ')}. Remove that category or unlock your choices.</p>}
                {kit.state === 'short' && <>
                  <p>You need {money(kit.minimum - budget)} more for this selection. Remove a category or raise your budget.</p>
                  <button type="button" className="rounded-lg bg-amber-400 text-slate-950 font-semibold px-4 py-2"
                    onClick={() => setLimit(String(kit.minimum / 100))}>Use minimum · {money(kit.minimum)}</button>
                </>}
              </div>
            )}
          </div>
          {notice && <p role="alert" className="bg-amber-100 text-amber-950 text-sm px-6 py-4">{notice}</p>}
          {ready && (
            <>
              <ul>
                {kit.items.map((product, i) => (
                  <KitRow key={product._id} product={product} color={colors[i % colors.length]}
                    pinned={pins.has(product.category)}
                    expanded={expanded === product.category}
                    onSwap={() => setExpanded(expanded === product.category ? null : product.category)}
                    onPin={p => setPin(product.category, p)}
                    alternatives={choices.filter(p => p.category === product.category && p._id !== product._id)}
                    estimate={p => buildKit(choices, categories, budget, new Map(pins).set(p.category, p._id))}
                  />
                ))}
              </ul>
              <div className="border-t border-slate-200 p-4 sm:px-6 sm:py-5 flex items-center justify-between flex-wrap gap-3">
                <p className="text-sm text-slate-600 flex-1 basis-52">Lock an item to keep it when your budget changes. We’ll recheck prices and stock before adding.</p>
                <button type="button" disabled={checking} onClick={handleAdd}
                  className="flex justify-center gap-2 items-center rounded-xl bg-amber-400 hover:bg-amber-500 font-bold px-5 py-3 w-full sm:w-auto disabled:opacity-60">
                  <ShoppingCart size={19} />{checking ? 'Checking stock…' : 'Add kit to cart'}
                </button>
              </div>
            </>
          )}
        </fieldset>
      </div>
      <p className="text-sm text-slate-600 my-5">
        Ratings count equally. When two kits tie, the cheaper one wins. Your budget covers just the new kit.{' '}
        <Link to="/products" className={linkStyle}>Browse all products</Link>
      </p>
    </div>
  );
}
