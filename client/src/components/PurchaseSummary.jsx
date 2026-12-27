import '../design/purchase.css';
import React,{useState} from 'react';
import { AlertCircle, ImageOff, Loader2, RefreshCw, ShieldCheck, Truck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatCurrency } from '../utils/formatters';
import { reviewCartLine } from '../utils/cartCheckout';

export function PurchaseImage({ product, className='' }) {
  const [failed,setFailed]=useState(null);
  return <div className={`ss-purchase-image ${className}`}>
    {product.imageUrl && failed !== product.imageUrl ? <img src={product.imageUrl} alt="" loading="lazy" decoding="async" onError={()=>setFailed(product.imageUrl)}/> : <ImageOff size={25} aria-hidden="true"/>}
  </div>;
}
export function QuoteStatus({ check }) {
  const {status,quote,refresh}=check;
  return <div className={`ss-purchase-quote ss-purchase-quote--${status === 'ready' && !quote.valid ? 'warning' : status}`} role="status">
    <div>{status === 'loading' ? <Loader2 size={18} className="animate-spin"/> : status === 'ready' && quote.valid ? <ShieldCheck size={19}/> : <AlertCircle size={19}/>}
      <span>{status === 'loading' ? 'Checking current prices and availability…' : status === 'ready' ? quote.valid ? 'Prices and availability checked' : 'Some items need your attention' : status === 'invalid' ? 'This cart contains invalid items. Remove them or clear the cart.' : 'Could not verify current prices and stock. Try again.'}</span>
    </div>
    {status !== 'invalid' && <button type="button" disabled={status === 'loading'} className="ss-purchase-text-button" onClick={refresh}><RefreshCw size={15}/> {status === 'error' ? 'Retry' : 'Refresh'}</button>}
  </div>;
}

export default function PurchaseSummary({ cart, check, reviewing=false, heading='Order summary', children }) {
  const {quote,status}=check;
  const complete = quote?.complete;
  const totals = complete ? quote : cart;
  const totalUnavailable = Boolean(quote && !quote.complete);
  const money = n => Number.isSafeInteger(n) && n >= 0 ? formatCurrency(n) : 'Unavailable';
  return <aside className="ss-purchase-summary" aria-labelledby="purchase-summary-title">
    <h2 id="purchase-summary-title">{heading}</h2>
    {reviewing && <div className="ss-purchase-review-items">
      {cart.cartItems.map(item=>{
        const line=reviewCartLine(item,quote);
        return <div className="ss-purchase-review-item" key={item.product._id}>
          <PurchaseImage product={item.product}/>
          <div><p>{item.product.name}</p><small>Qty: {item.quantity}{line.missing ? ' · Unavailable' : line.insufficient ? ' · Insufficient stock' : ''}</small></div>
          <strong>{line.lineTotalPaise == null ? '—' : money(line.lineTotalPaise)}</strong>
        </div>;
      })}
    </div>}
    <dl className="ss-purchase-totals" aria-live="polite">
      <div><dt>Items ({cart.totalItemsCount})</dt><dd>{totalUnavailable ? '—' : money(totals.subtotalPaise)}</dd></div>
      <div><dt>Delivery</dt><dd className={!totalUnavailable && totals.shippingPaise === 0 ? 'ss-purchase-free' : ''}>{totalUnavailable ? '—' : totals.shippingPaise === 0 ? 'Free' : money(totals.shippingPaise)}</dd></div>
      <div className="ss-purchase-total"><dt>{status === 'ready' && complete && quote.valid ? 'Order total' : 'Estimated total'}</dt><dd>{totalUnavailable ? 'Unavailable' : money(totals.totalAmountPaise)}</dd></div>
    </dl>
    {totalUnavailable ? <p className="ss-purchase-summary-note">Remove unavailable products before calculating a complete total.</p> :
      <p className="ss-purchase-summary-note">{status === 'ready' && complete ? 'Final price and stock are confirmed when the order is created.' : 'Based on saved cart details. Live prices and delivery may differ.'}</p>}
    {children}
    {status === 'ready' && complete && quote.shippingPaise === 0 && <div className="ss-purchase-delivery"><Truck size={19}/> No delivery charge for this cart</div>}
    <div className="ss-purchase-security"><ShieldCheck size={18}/> Server-side checkout validation</div>
    {reviewing && <Link className="ss-purchase-text-button ss-purchase-summary-edit" to="/cart">Edit cart</Link>}
  </aside>;
}
