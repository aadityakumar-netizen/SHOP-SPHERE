import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowLeft, ArrowRight, ChevronRight, CreditCard, Landmark, Loader2, Lock, MapPin, Truck, Wallet } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { Field } from '../design/primitives';
import PurchaseSummary,{QuoteStatus} from '../components/PurchaseSummary';
import useCartQuote from '../hooks/useCartQuote';
import orderService from '../services/orderService';
import { checkoutPayload, checkoutWasAttempted, forgetCheckoutAttempt, markCheckoutAttempt, validateDelivery } from '../utils/cartCheckout';

const fields=[
  {name:'fullName',label:'Full name',placeholder:'Full name',autoComplete:'name'},
  {name:'phone',label:'Mobile number',placeholder:'9876543210',autoComplete:'tel',type:'tel',maxLength:10},
  {name:'street',label:'House number, street and locality',placeholder:'House number, street, locality',autoComplete:'street-address',wide:true},
  {name:'city',label:'City',placeholder:'City',autoComplete:'address-level2'},
  {name:'state',label:'State',placeholder:'State',autoComplete:'address-level1'},
  {name:'postalCode',label:'PIN code',placeholder:'PIN code',autoComplete:'postal-code',inputMode:'numeric',maxLength:6},
];
const paymentOptions=[
  {value:'razorpay',title:'Razorpay Test Checkout',description:'Continue to the gateway after creating your order. Test mode only.',icon:CreditCard},
  {value:'cod',title:'Cash on Delivery (COD)',description:'Pay when your order arrives. No online payment now.',icon:Truck},
  {value:'demo-card',title:'Card demo',description:'Simulate a card payment.',icon:CreditCard,demo:true},
  {value:'demo-netbanking',title:'Netbanking demo',description:'Simulate a bank transfer.',icon:Landmark,demo:true},
  {value:'demo-wallet',title:'Wallet demo',description:'Simulate a wallet payment.',icon:Wallet,demo:true},
];

export default function CheckoutPage(){
  const {user}=useAuth();
  const cart=useCart();
  const {cartItems,checkoutKey,clearCart}=cart;
  const navigate=useNavigate();
  const check=useCartQuote(cartItems);
  const [address,setAddress]=useState(()=>({fullName:user?.name||'',phone:'',street:'',city:'',state:'',postalCode:''}));
  const [method,setMethod]=useState('razorpay');
  const [errors,setErrors]=useState({});
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(false);
  const [retryLocked,setRetryLocked]=useState(false);
  const [attempted,setAttempted]=useState(()=>checkoutWasAttempted(localStorage,checkoutKey));
  const submitting=useRef(false),active=useRef(false),succeeded=useRef(false),retryPayload=useRef(null);
  const currentKey=useRef(checkoutKey);
  currentKey.current=checkoutKey;
  useEffect(()=>{active.current=true;window.scrollTo({top:0,behavior:'instant'});return()=>{active.current=false;};},[]);
  useEffect(()=>{if(!cartItems.length&&!succeeded.current)navigate('/cart',{replace:true});},[cartItems.length,navigate]);
  const previousAttempt=attempted||checkoutWasAttempted(localStorage,checkoutKey);
  const ready=check.status==='ready'&&check.quote.valid;
  const change=(name,value)=>{
    setAddress(old=>({...old,[name]:value}));
    setErrors(old=>({...old,[name]:undefined}));
  };
  async function handleSubmit(event){
    event.preventDefault();
    if(submitting.current||!checkoutKey||(!previousAttempt&&!ready))return;
    const delivery=validateDelivery(address);
    if(!delivery.valid&&!retryPayload.current){
      setErrors(delivery.errors);
      document.getElementById('checkout-'+Object.keys(delivery.errors)[0])?.focus();
      return;
    }
    const payload=retryPayload.current||checkoutPayload(cartItems,address,method,check.quote);
    if(!payload){setError('Review your cart and delivery details before continuing.');return;}
    const key=checkoutKey;
    const wasAttempted=previousAttempt;
    const isCurrent=()=>active.current&&currentKey.current===key;
    setError('');setLoading(true);submitting.current=true;
    markCheckoutAttempt(localStorage,key);setAttempted(true);
    const handleUncertain=()=>{
      retryPayload.current=payload;setRetryLocked(true);
      setError('We could not confirm your order. Retry the same order below or check your order history. Do not submit a different order until you know the result.');
    };
    try{
      const response=await orderService.createOrder(payload,key);
      if(!isCurrent())return;
      if(response.success&&response.order?._id){
        succeeded.current=true;
        forgetCheckoutAttempt(localStorage,key);
        clearCart();
        navigate('/orders/'+response.order._id,{replace:true});
      }else handleUncertain();
    }catch(err){
      if(!isCurrent())return;
      if(!err.status||err.status>=500||err.status===408||err.status===429)handleUncertain();
      else{
        // Only reset a first attempt when the server definitively rejected it.
        const rejectedStock=err.status===409&&['An item is unavailable or has insufficient stock. Please refresh your cart.','The price changed. Return to your cart and review the new price.'].includes(err.message);
        if(!wasAttempted&&([400,401,403,422].includes(err.status)||rejectedStock)){
          forgetCheckoutAttempt(localStorage,key);setAttempted(false);
        }
        setError(rejectedStock?err.message:err.status===409?'The order could not be confirmed with these details. Check your order history before changing the cart or retrying.':err.message||'Could not place the order. Please try again.');
        check.refresh();
      }
    }finally{
      submitting.current=false;
      if(isCurrent())setLoading(false);
    }
  }
  if(!cartItems.length)return null;
  const demo=method.startsWith('demo-');
  const action=previousAttempt?'Retry same order':method==='cod'?'Place COD order':demo?'Create demo order':'Place order & continue to Razorpay';
  return <div className="ss-purchase-page ss-checkout-page">
    <nav className="ss-purchase-crumbs" aria-label="Breadcrumb"><Link to="/">Home</Link><ChevronRight size={15}/><Link to="/cart">Cart</Link><ChevronRight size={15}/><span aria-current="page">Checkout</span></nav>
    <div className="ss-purchase-page-heading"><div><h1>Checkout</h1><p>Confirm your delivery details, payment method and order total.</p></div><Link to="/cart" className="ss-purchase-text-button"><ArrowLeft size={17}/> Back to cart</Link></div>
    <div className="ss-purchase-attempt" role="note"><AlertCircle size={20} aria-hidden="true"/><div><strong>Demo storefront</strong><p>Use sample delivery details and test payment data only. This project does not promise real delivery; orders may still be saved.</p></div></div>
    {previousAttempt&&<div className="ss-purchase-attempt"><AlertCircle size={20}/><div><strong>Retrying an existing checkout</strong><p>{retryLocked?'The delivery and payment details are locked to the previous request.':'Use the same delivery details and payment method as your original attempt.'} Check your orders if you are unsure whether it went through.</p><Link to="/orders" className="ss-purchase-text-button">View my orders <ArrowRight size={15}/></Link></div></div>}
    <div className="ss-purchase-layout">
      <form id="checkout-form" className="ss-checkout-form" noValidate onSubmit={handleSubmit}>
        <section className="ss-purchase-panel" aria-labelledby="delivery-title">
          <div className="ss-checkout-section-title"><MapPin size={23}/><div><h2 id="delivery-title">Delivery address</h2><p>Where should we send your order?</p></div></div>
          <fieldset className="ss-checkout-fields" disabled={loading||retryLocked}>
            <legend className="sr-only">Delivery information</legend>
            {fields.map(({name,label,wide,...props})=><Field key={name} id={'checkout-'+name} label={label} className={wide?'ss-checkout-field-wide':''} required value={address[name]} onChange={e=>change(name,e.target.value)} error={errors[name]} {...props}/>)}
          </fieldset>
        </section>
        <section className="ss-purchase-panel" aria-labelledby="payment-title">
          <div className="ss-checkout-section-title"><Wallet size={23}/><div><h2 id="payment-title">Payment method</h2><p>Choose how you want to pay.</p></div></div>
          {method!=="cod" && check.quote && [...check.quote.lines.values()].some(line=>line.flashSale?.remaining>0) && <p className="text-sm text-brand-800 mb-3">Flash sale orders reserve stock for 15 minutes while payment is pending.</p>}
          <fieldset className="ss-checkout-payment" disabled={loading||retryLocked}>
            <legend className="sr-only">Payment method</legend>
            {paymentOptions.map(({value,title,description,icon:Icon,demo:isDemo},index)=><React.Fragment key={value}>
              {index===2&&<p className="ss-checkout-demo-title">Simulated payment options</p>}
              <label className={`ss-checkout-option ${method===value?'ss-checkout-option--selected':''}`}>
                <input type="radio" name="paymentMethod" value={value} checked={method===value} onChange={()=>setMethod(value)}/>
                <Icon size={22} aria-hidden="true"/><span><strong>{title}</strong><small>{description}</small>{isDemo&&<small className="ss-checkout-demo-label">No money charged</small>}</span>
              </label>
            </React.Fragment>)}
          </fieldset>
          {demo&&<div role="status" className="ss-purchase-attempt ss-checkout-demo-warning"><AlertCircle size={18}/><p>Simulation only. No money is charged, and your order will not be marked as paid.</p></div>}
        </section>
      </form>
      <PurchaseSummary cart={cart} check={check} reviewing>
        <QuoteStatus check={check}/>
        {!ready&&!previousAttempt&&check.status==='ready'&&<p className="ss-purchase-summary-note">Return to your cart to resolve availability issues.</p>}
        {error&&<div className="ss-purchase-submit-error" role="alert"><AlertCircle size={19}/><span>{error}</span></div>}
        <button type="submit" form="checkout-form" disabled={loading||(!previousAttempt&&!ready)||!checkoutKey} className="ss-button ss-button--primary ss-purchase-cta">{loading?<><Loader2 size={19} className="animate-spin"/> Placing order…</>:<><Lock size={17}/>{action}</>}</button>
        <p className="ss-purchase-summary-note">Review the <a href="/privacy.html" className="underline">privacy &amp; data information</a> before submitting an order.</p>
      </PurchaseSummary>
    </div>
  </div>;
}
