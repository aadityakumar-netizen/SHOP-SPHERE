import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Zap } from 'lucide-react';
import { countdown } from '../utils/flashSale';
import { formatCurrency } from '../utils/formatters';
import productService from '../services/productService';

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
    const timer = Number.isFinite(deadline)
      ? setTimeout(reload, Math.max(100, deadline - Date.now() + 100)) : null;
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
      if (time >= deadline) {
        clearInterval(timer);
        callback.current?.();
      }
    };
    const timer = setInterval(tick, 1000);
    tick();
    return () => clearInterval(timer);
  }, [deadline]);
  return <span role="timer" className="font-mono tabular-nums font-bold">{countdown(deadline - now)}</span>;
}

export function SaleLabel({ sale }) {
  if (!sale?.remaining) return null;
  return (
    <div className="flex flex-wrap gap-x-2 gap-y-1 items-center text-xs">
      <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-1 text-amber-950 font-bold">
        <Zap size={13} fill="currentColor" /> Flash sale <Countdown deadline={sale.deadline} />
      </span>
      <s className="text-slate-600">{formatCurrency(sale.regularPricePaise)}</s>
    </div>
  );
}

export function FlashShelf({ onChange }) {
  const [items, setItems] = useState([]);
  const last = useRef('');
  const version = useRef(0);
  async function refresh() {
    const pending = ++version.current;
    try {
      const data = await productService.getProducts({ flashOnly: true, limit: 50 });
      if (version.current !== pending) return;
      const deals = data.products.filter(p => p.flashSale?.remaining > 0);
      const key = deals.map(p => p.flashSale._id + '/' + p.stock).join(',');
      if (key !== last.current) onChange();
      last.current = key;
      setItems(deals);
    } catch {
      if (version.current === pending) setItems([]);
    }
  }
  useEffect(() => {
    refresh();
    return () => { version.current++; };
  }, []);
  useFlashRefresh(items, refresh, 60000);
  if (!items.length) return null;
  return (
    <section aria-label="Flash sales" className="rounded-2xl bg-[#142233] p-4 sm:p-6 text-white">
      <h2 className="text-2xl font-black tracking-tight flex gap-2 items-center">
        <Zap className="text-amber-400 fill-amber-400" /> Flash sale
      </h2>
      <div className="mt-4 grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr))]">
        {items.map(p => (
          <Link key={p._id} to={'/products/' + p.slug} className="group flex items-center gap-4 rounded-xl bg-white text-slate-950 p-3 sm:p-4 hover:ring-2 hover:ring-amber-400">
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
                <div className="h-full bg-amber-400" style={{ width: p.stock / p.flashSale.limit * 100 + '%' }} />
              </div>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
