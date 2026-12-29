import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Zap } from 'lucide-react';
import { countdown } from '../utils/flashSale';
import { formatCurrency } from '../utils/formatters';
import productService from '../services/productService';
import WishlistButton from './WishlistButton';

// One timer per list. Refresh on focus and at the closest deadline. Keep
// polling while sold out because a cancelled reservation can free a unit.
export function useFlashRefresh(products, refresh, idleMs = 0) {
  const latest = useRef(refresh);
  latest.current = refresh;
  const deadline = Math.min(...products.map(p => p?.flashSale?.deadline ?? Infinity));
  useEffect(() => {
    const delay = Number.isFinite(deadline) ? 12000 : idleMs;
    if (!delay) return;
    const reload = () => { if (!document.hidden) latest.current(); };
    const interval = setInterval(reload, delay);
    const timer = Number.isFinite(deadline) && deadline > Date.now()
      ? setTimeout(reload, Math.max(1000, deadline - Date.now() + 100)) : null;
    document.addEventListener('visibilitychange', reload);
    return () => {
      clearInterval(interval);
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', reload);
    };
  }, [deadline, idleMs]);
}

export function Countdown({ deadline, onEnd }) {
  const [now, setNow] = useState(Date.now);
  const callback = useRef(onEnd);
  callback.current = onEnd;
  useEffect(() => {
    const tick = () => {
      const time = Date.now();
      setNow(time);
      if (!Number.isFinite(deadline) || time >= deadline) {
        clearInterval(timer);
        callback.current?.();
      }
    };
    const timer = setInterval(tick, 1000);
    tick();
    return () => clearInterval(timer);
  }, [deadline]);
  return <span role="timer" className="font-mono tabular-nums font-bold">{deadline <= now ? "Ended" : countdown(deadline - now)}</span>;
}

export function SaleLabel({ sale }) {
  if (!sale?.remaining) return null;
  return (
    <div className="flex flex-wrap gap-x-2 gap-y-1 items-center text-xs">
      <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-1 text-amber-950 font-bold">
        <Zap size={13} fill="currentColor" /> Flash sale <Countdown deadline={sale.deadline} />
      </span>
      <s className="text-slate-600">{formatCurrency(sale.regularPricePaise)}</s><span className="font-semibold text-slate-700">{sale.remaining} left at this price</span>
    </div>
  );
}

export function FlashShelf({ onChange = () => {}, compact = false }) {
  const [status, setStatus] = useState("loading");
  const busy = useRef(false);
  const [items, setItems] = useState([]);
  const last = useRef('');
  const version = useRef(0);
  async function refresh() {
    if (busy.current) return;
    busy.current = true;
    const pending = ++version.current;
    try {
      const data = await productService.getProducts({ flashOnly: true, limit: 50 });
      if (version.current !== pending) return;
      const deals = data.products.filter(p => p.flashSale?.remaining > 0);
      const key = deals.map(p => [p.flashSale._id,p.stock,p.pricePaise,p.flashSale.endsAt].join("/")).join(",");
      if (key !== last.current) onChange();
      last.current = key;
      setItems(deals);
      setStatus("ready");
    } catch {
      if (version.current === pending) { setItems([]); setStatus("error"); }
    } finally { if (version.current === pending) busy.current = false; }
  }
  useEffect(() => {
    refresh();
    return () => { version.current++; busy.current = false; };
  }, []);
  useFlashRefresh(items, refresh, 60000);
  if (!items.length) return (
    <section aria-label="Flash sales" className="flex flex-wrap items-center justify-between gap-4 bg-white border border-slate-200 rounded-2xl px-5 py-5 sm:px-7">
      <div><h2 className="flex items-center gap-2 text-xl font-bold"><Zap size={21} className="text-brand-700" /> Flash sales</h2>
        <p className="text-sm text-slate-600 mt-1" role="status">{status === "loading" ? "Checking for offers…" : status === "error" ? "Offers are temporarily unavailable." : "No active offers right now. Check back soon."}</p></div>
      {compact ? <Link to="/flash-sales" className="ss-button ss-button--secondary">View flash sales <ArrowUpRight size={17}/></Link> : status === "error" ? <button type="button" onClick={refresh} className="ss-button ss-button--secondary">Try again</button> : <Link to="/products" className="ss-button ss-button--primary">Browse all products <ArrowUpRight size={17}/></Link>}
    </section>
  );
  return (
    <section aria-label="Flash sales" className="rounded-2xl bg-[#142233] p-4 sm:p-6 text-white">
      <h2 className="text-2xl font-bold tracking-tight flex gap-2 items-center">
        <Zap className="text-teal-300 fill-teal-300" /> Flash sales
      </h2>
      {compact && <Link to="/flash-sales" className="inline-flex mt-2 items-center gap-1 text-teal-200 font-semibold text-sm">See all deals <ArrowUpRight size={15}/></Link>}
      <div className="mt-4 grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr))]">
        {items.map(p => (
          <article key={p._id} className="flex items-center gap-2 rounded-xl bg-white text-slate-950 p-3 sm:p-4">
          <Link to={'/products/' + (p.slug || p._id)} className="group flex min-w-0 flex-1 items-center gap-3 rounded-lg hover:ring-2 hover:ring-amber-400">
            <img className="w-20 sm:w-32 aspect-square object-cover rounded-lg" alt="" src={p.imageUrl} />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <h3 className="font-semibold text-sm sm:text-base">{p.name}</h3>
                <ArrowUpRight size={19} className="shrink-0 group-hover:text-amber-700" />
              </div>
              <div className="flex flex-wrap items-center gap-x-2">
                <b className="text-xl">{formatCurrency(p.pricePaise)}</b>
                <s className="text-slate-500 text-sm">{formatCurrency(p.flashSale.regularPricePaise)}</s>
              </div>
              <div className="flex flex-wrap gap-x-4 justify-between text-xs">
                <span className="font-semibold">{p.stock} left at this price</span>
                <span>Ends in <Countdown deadline={p.flashSale.deadline} /></span>
              </div>
              <div className="rounded-full bg-slate-100 h-1.5 overflow-hidden">
                <div className="h-full bg-amber-400" style={{ width: Math.min(100, Math.max(0, p.stock / p.flashSale.limit * 100)) + '%' }} />
              </div>
            </div>
          </Link>
          <WishlistButton product={p}/>
          </article>
        ))}
      </div>
    </section>
  );
}
