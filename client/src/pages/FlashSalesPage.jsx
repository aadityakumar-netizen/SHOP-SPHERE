import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Clock3, RefreshCw, Zap } from 'lucide-react';
import { Countdown, useFlashRefresh } from '../components/FlashSale';
import adminService from '../services/adminService';
import productService from '../services/productService';
import { formatCurrency as money } from '../utils/formatters';
import { readBudget } from '../utils/kit';

import { isPreview as preview } from '../utils/previewMode';
const field = 'block w-full min-w-0 rounded-lg bg-white border border-slate-300 px-3 py-2.5 text-base font-normal focus:outline-teal-600';
const panel = 'bg-white rounded-2xl border border-slate-200 p-5 sm:p-7 shadow-sm';

export default function FlashSalesPage() {
  const [catalog, setCatalog] = useState(null);
  const [selected, setSelected] = useState('');
  const [amount, setAmount] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [minutes, setMinutes] = useState('30');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const version = useRef(0);
  const mutation = useRef(false);

  async function refresh() {
    const current = ++version.current;
    try {
      const products = await productService.getKitCatalog();
      if (current === version.current) { setCatalog(products); }
    } catch {
      if (current === version.current) { setCatalog(null); setError('Could not refresh inventory. Check your connection and try again.'); }
    }
  }
  useEffect(() => {
    refresh();
    return () => { version.current++; };
  }, []);
  useFlashRefresh(catalog || [], refresh, 60000);

  const running = catalog?.filter(p => p.flashSale) || [];
  const choices = catalog?.filter(p => !p.flashSale && p.stock > 0 && p.pricePaise > 100) || [];
  const product = choices.find(p => p._id === selected);
  const pricePaise = readBudget(amount);
  const units = Number(quantity);
  const durationMinutes = Number(minutes);
  const validPrice = pricePaise >= 100 && pricePaise < product?.pricePaise;
  const validUnits = Number.isInteger(units) && units > 0 && units <= product?.stock;
  const validTime = Number.isInteger(durationMinutes) && durationMinutes >= 1 && durationMinutes <= 1440;
  const valid = product && validPrice && validUnits && validTime;

  async function changeSale(item, ending) {
    if (mutation.current || busy || preview || (!ending && !valid)) return;
    const confirmation = ending
      ? 'End the sale on ' + item.name + ' now? Existing orders keep their price.'
      : 'Launch a live sale on ' + item.name + ' for ' + durationMinutes + ' minutes? ' +
        units + ' units will cost ' + money(pricePaise) + ' each.';
    if (!window.confirm(confirmation)) return;
    mutation.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (ending) {
        await adminService.endSale(item._id, item.flashSale._id);
        setNotice('Sale ended. New orders use the regular price.');
      } else {
        await adminService.launchSale(item._id, { pricePaise, units, durationMinutes });
        setNotice('Flash sale launched for ' + item.name + '.');
        setSelected('');
        setAmount('');
        setQuantity('1');
      }
    } catch (err) {
      setError(err.status ? err.message : 'Could not confirm the change. Check running sales before retrying.');
    } finally {
      await refresh();
      mutation.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <Link to="/admin" className="inline-flex items-center gap-1.5 font-semibold text-sm hover:underline">
        <ArrowLeft size={16} /> Admin dashboard
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-black tracking-tight">Flash sales</h1>
          <p className="text-sm mt-1 text-slate-600">Set a limited price for a fixed number of units.</p>
        </div>
        <button disabled={busy} className="bg-white px-4 py-2 rounded-lg inline-flex gap-2 items-center font-semibold text-sm border border-slate-300"
          onClick={() => { setError(''); refresh(); }}><RefreshCw size={15} /> Refresh stock</button>
      </div>
      {preview && <p className="rounded-xl p-4 bg-amber-100 text-sm">Preview only. You can plan a sale here. Launch and end controls are disabled.</p>}
      {notice && <p role="status" className="p-4 bg-emerald-100 text-emerald-950 rounded-xl">{notice}</p>}
      {error && <p role="alert" className="p-4 bg-rose-100 text-rose-950 rounded-xl">{error}</p>}
      {!catalog && !error && <p role="status">Checking current inventory…</p>}
      {catalog && <>
        <div className="grid gap-5 md:grid-cols-2">
          <form className={panel + ' space-y-4 min-w-0'} onSubmit={e => { e.preventDefault(); changeSale(product, false); }}>
            <h2 className="font-bold text-xl">New sale</h2>
            <label className="block text-sm font-semibold space-y-1.5">
              <span>Product</span>
              <select required className={field} value={product ? selected : ''} disabled={busy}
                onChange={e => { setSelected(e.target.value); setAmount(''); setQuantity('1'); setNotice(''); setError(''); }}>
                <option value="">Choose a product</option>
                {choices.map(p => <option key={p._id} value={p._id}>{p.name}</option>)}
              </select>
            </label>
            {!choices.length && <p className="text-sm">No eligible items. You need an in-stock product priced above ₹1 without a running sale.</p>}
            {selected && !product && <p className="text-sm text-rose-800">This item is no longer available for a new sale.</p>}
            <label className="block text-sm font-semibold space-y-1.5">
              <span>Sale price (₹)</span>
              <input required className={field} disabled={!product || busy} inputMode="decimal" value={amount}
                placeholder="Enter discounted price" onChange={e => setAmount(e.target.value)} />
            </label>
            {product && amount && !validPrice && <p className="text-sm text-rose-800">Enter ₹1 or more, below {money(product.pricePaise)}, with up to two decimal places.</p>}
            <div className="grid grid-cols-2 gap-3">
              <label className="text-sm font-semibold space-y-1.5 min-w-0">
                <span>Sale units</span>
                <input type="number" min="1" max={product?.stock} required className={field} disabled={!product || busy}
                  value={quantity} onChange={e => setQuantity(e.target.value)} />
              </label>
              <label className="text-sm font-semibold space-y-1.5 min-w-0">
                <span>Minutes</span>
                <input type="number" min="1" max="1440" required className={field} disabled={busy}
                  value={minutes} onChange={e => setMinutes(e.target.value)} />
              </label>
            </div>
            {product && !validUnits && <p className="text-sm text-rose-800">Choose 1 to {product.stock} whole units.</p>}
            {!validTime && <p className="text-sm text-rose-800">Choose 1 to 1,440 whole minutes.</p>}
            <button disabled={preview || busy || !valid} className="w-full flex justify-center gap-2 items-center rounded-xl bg-brand-700 text-white hover:bg-brand-800 disabled:bg-slate-100 disabled:text-slate-500 font-bold py-3">
              <Zap size={18} /> Launch flash sale
            </button>
            <p className="text-xs leading-relaxed text-slate-600">Starts when you confirm. Regular pricing returns when time runs out or all sale units are claimed.</p>
          </form>
          <aside className="rounded-2xl bg-[#142233] text-white p-5 sm:p-7 flex flex-col gap-5">
            <h2 className="text-teal-300 text-sm uppercase font-bold tracking-widest flex gap-2 items-center"><Zap size={17} fill="currentColor" /> Sale preview</h2>
            {!product ? <div className="flex flex-col items-center text-center gap-4 my-auto py-5">
              <Clock3 size={54} className="text-slate-400" strokeWidth={1.3} />
              <p className="text-lg font-semibold">Choose your deal</p>
              <p className="text-slate-300 max-w-xs text-sm">Select an item to see its regular price, available stock and the discount shoppers will get.</p>
            </div> : <>
              <img src={product.imageUrl} className="w-full h-44 object-cover rounded-xl" alt="" />
              <h3 className="font-bold text-xl">{product.name}</h3>
              <div className="flex flex-wrap items-center gap-2">
                {validPrice && <span className="text-3xl tracking-tight font-black">{money(pricePaise)}</span>}
                <span className={validPrice ? 'line-through text-slate-300' : 'font-bold text-xl'}>{money(product.pricePaise)}</span>
              </div>
              {validPrice && <p className="text-teal-300 font-semibold">Save {money(product.pricePaise - pricePaise)} per unit</p>}
              <p className="text-sm text-slate-200">{validUnits ? units + ' of ' : ''}{product.stock} units in stock{validTime && ' · ' + durationMinutes + ' minutes'}</p>
            </>}
          </aside>
        </div>
        <section className={panel}>
          <h2 className="text-xl font-bold">Running sales ({running.length})</h2>
          {!running.length && <p className="mt-2 text-sm text-slate-600">No sales are running. All products are at regular prices.</p>}
          {running.map(p => <div key={p._id} className="flex flex-wrap items-center gap-4 border-t mt-4 pt-4">
            <img alt="" className="w-14 h-14 object-cover rounded-lg" src={p.imageUrl} />
            <div className="flex-1 min-w-40">
              <h3 className="font-semibold">{p.name}</h3>
              <p className="text-sm text-slate-600">{money(p.flashSale.pricePaise)} · {p.flashSale.remaining} of {p.flashSale.limit} left</p>
            </div>
            <span className="text-sm">Ends in <Countdown deadline={p.flashSale.deadline} /></span>
            <button disabled={preview || busy} className="rounded-lg px-4 py-2 border border-rose-200 text-rose-800 font-semibold text-sm hover:bg-rose-50"
              onClick={() => changeSale(p, true)}>End sale</button>
          </div>)}
        </section>
      </>}
    </div>
  );
}
