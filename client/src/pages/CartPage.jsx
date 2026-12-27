import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useCart } from '../context/CartContext';
import { formatCurrency } from '../utils/formatters';
import { buildCartExclusionIds } from '../utils/recommendationHelpers';
import { checkoutWasAttempted, forgetCheckoutAttempt, reviewCartLine } from '../utils/cartCheckout';
import { SaleLabel } from "../components/FlashSale";
import useCartQuote from '../hooks/useCartQuote';
import PurchaseSummary,{PurchaseImage,QuoteStatus} from '../components/PurchaseSummary';
import RecommendationSection from '../components/RecommendationSection';
import recommendationService from '../services/recommendationService';
import { useRecommendations } from '../context/RecommendationContext';
import { ShoppingBag, Trash2, Plus, Minus, ArrowRight, ArrowLeft, AlertCircle, ChevronRight, Layers } from 'lucide-react';

export default function CartPage() {
  const cart=useCart();
  const {cartItems,checkoutKey,totalItemsCount,updateQuantity,removeFromCart,clearCart}=cart;
  const check=useCartQuote(cartItems);
  const {quote,status}=check;
  const attempted=checkoutWasAttempted(localStorage,checkoutKey);
  const {revision,getActorContext}=useRecommendations();
  const [suggestedItems,setSuggestedItems]=useState([]);
  const [recLoading,setRecLoading]=useState(false);
  const exclusionKey=buildCartExclusionIds(cartItems).join(',');
  const dialog=useRef(null);
  const clearTrigger=useRef(null);
  useEffect(()=>{window.scrollTo({top:0,behavior:'instant'});},[]);
  useEffect(()=>{
    if (!cartItems.length) {setSuggestedItems([]);setRecLoading(false);return;}
    let cancelled=false;
    setRecLoading(true);
    recommendationService.getPersonalized({limit:4,exclude:exclusionKey?exclusionKey.split(','):[],context:'cart',actor:getActorContext()})
      .then(res=>{if(!cancelled)setSuggestedItems(Array.isArray(res?.items)?res.items:[]);})
      .catch(()=>{if(!cancelled)setSuggestedItems([]);})
      .finally(()=>{if(!cancelled)setRecLoading(false);});
    return ()=>{cancelled=true;};
  },[cartItems.length,exclusionKey,revision,getActorContext]);

  const clear = ()=>{
    dialog.current?.close();
    forgetCheckoutAttempt(localStorage,checkoutKey);
    clearCart();
  };
  const canContinue = attempted || (status === 'ready' && quote.valid) || status === 'error';
  return <div className="ss-purchase-page">
    <nav className="ss-purchase-crumbs" aria-label="Breadcrumb"><Link to="/">Home</Link><ChevronRight size={15}/><Link to="/products">Shop</Link><ChevronRight size={15}/><span aria-current="page">Cart</span></nav>
    <div className="ss-purchase-page-heading">
      <div><h1>Shopping cart</h1><p>{totalItemsCount} {totalItemsCount === 1 ? 'item' : 'items'} in your cart</p></div>
      <Link to="/products" className="ss-purchase-text-button"><ArrowLeft size={17}/> Continue shopping</Link>
    </div>
    {!cartItems.length ? <section className="ss-purchase-empty">
      <div className="ss-purchase-empty-icon"><ShoppingBag size={39}/></div>
      <h2>Your cart is empty</h2><p>Find products for your next upgrade or build a kit around your budget.</p>
      <div><Link to="/products" className="ss-button ss-button--primary">Explore products <ArrowRight size={18}/></Link><Link to="/kit" className="ss-button ss-button--secondary"><Layers size={18}/> Build a kit</Link></div>
    </section> : <>
      {attempted && <div className="ss-purchase-attempt"><AlertCircle size={19}/><div><strong>Previous checkout attempt</strong><p>If you already submitted this cart, verify your order history before editing or clearing it. To retry, use the same delivery details and payment method.</p><Link to="/orders" className="ss-purchase-text-button">View my orders <ArrowRight size={15}/></Link></div></div>}
      <div className="ss-purchase-layout">
        <section className="ss-purchase-panel ss-cart-lines" aria-label="Cart items">
          <div className="ss-purchase-panel-title"><h2>Your items</h2><button ref={clearTrigger} type="button" className="ss-purchase-text-button ss-purchase-danger" onClick={()=>dialog.current?.showModal()}><Trash2 size={16}/> Clear cart</button></div>
          <QuoteStatus check={check}/>
          {cartItems.map(item=>{
            const {product,quantity}=item;
            const line=reviewCartLine(item,quote);
            const url=`/products/${product.slug||product._id}`;
            const stockText=line.missing?'No longer available':line.stockConfirmed?line.stock===0?'Out of stock':line.insufficient?`Only ${line.stock} available — adjust quantity`:quantity===line.stock?`All ${line.stock} available selected`:line.stock<=5?`Only ${line.stock} available`:'In stock':status==='loading'?'Checking availability…':'Availability unverified';
            return <article className="ss-cart-line" key={product._id}>
              <Link className="ss-cart-image-link" to={url} aria-label={`View ${product.name}`}><PurchaseImage product={product}/></Link>
              <div className="ss-cart-line-body">
                <div className="ss-cart-line-head">
                  <div><p className="ss-cart-category">{product.category}</p><Link to={url} className="ss-cart-name">{product.name}</Link></div>
                  <div className="ss-cart-line-price"><strong>{line.lineTotalPaise === null?'Unavailable':formatCurrency(line.lineTotalPaise)}</strong>{!line.missing&&<small>{formatCurrency(line.pricePaise)} each</small>}</div>
                </div>
                <div className={`ss-cart-stock ${line.missing||line.insufficient||line.stockConfirmed&&line.stock===0?'ss-cart-stock--error':line.stockConfirmed?'ss-cart-stock--verified':''}`}><i/>{stockText}</div>
                <SaleLabel sale={line.live?.flashSale}/>
                {line.priceChanged && <p className="ss-cart-price-change">Price updated from {formatCurrency(product.pricePaise)} to {formatCurrency(line.pricePaise)}.</p>}
                <div className="ss-cart-controls">
                  <div className="ss-purchase-stepper" role="group" aria-label={`Quantity for ${product.name}`}>
                    <button type="button" disabled={quantity<=1} aria-label={`Decrease quantity: ${product.name}`} onClick={()=>updateQuantity(product._id,quantity-1,line.live)}><Minus size={18}/></button>
                    <output aria-live="polite" aria-label={`Quantity: ${product.name}`}>{quantity}</output>
                    <button type="button" disabled={!line.canIncrease||line.missing} aria-label={`Increase quantity: ${product.name}`} onClick={()=>updateQuantity(product._id,quantity+1,line.live)}><Plus size={18}/></button>
                  </div>
                  {line.insufficient && line.stock>0 && <button type="button" className="ss-purchase-text-button" onClick={()=>updateQuantity(product._id,line.stock,line.live)}>Set to {line.stock}</button>}
                  <button type="button" className="ss-purchase-text-button ss-purchase-danger" aria-label={`Remove ${product.name}`} onClick={()=>removeFromCart(product._id,{track:!line.missing})}><Trash2 size={16}/> Remove</button>
                </div>
              </div>
            </article>;
          })}
        </section>
        <PurchaseSummary cart={cart} check={check}>
          {canContinue ? <Link to="/checkout" className="ss-button ss-button--primary ss-purchase-cta">{attempted?'Review or retry checkout':'Proceed to checkout'} <ArrowRight size={19}/></Link> :
            <button type="button" disabled className="ss-button ss-button--primary ss-purchase-cta">{status==='loading'?'Checking cart…':'Resolve cart issues'}</button>}
          {status==='error'&&!attempted&&<p className="ss-purchase-summary-note">Availability will be checked again on the checkout page.</p>}
        </PurchaseSummary>
      </div>
      <RecommendationSection id="cart-you-may-like" title="You may also like" subtitle="Complementary picks outside your cart" items={suggestedItems} loading={recLoading} skeletonCount={4} editorial/>
      <dialog ref={dialog} className="ss-purchase-dialog" aria-labelledby="clear-cart-title" onClose={()=>clearTrigger.current?.focus()} onClick={e=>{if(e.target===e.currentTarget)dialog.current?.close();}}>
        <div><h2 id="clear-cart-title">Clear your cart?</h2><p>All {totalItemsCount} items will be removed.{attempted?' Check your orders first: clearing the cart discards the existing checkout reference.':''}</p>
        <div className="ss-purchase-dialog-actions"><button type="button" className="ss-button ss-button--secondary" autoFocus onClick={()=>dialog.current?.close()}>Keep items</button><button type="button" className="ss-button ss-button--danger" onClick={clear}>Clear cart</button></div></div>
      </dialog>
    </>}
  </div>;
}
