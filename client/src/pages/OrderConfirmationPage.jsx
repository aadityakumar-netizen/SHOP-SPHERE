import { Countdown } from "../components/FlashSale";
import React from 'react';
import { Link,useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CheckCircle2, Clock, CreditCard, Loader2, MapPin, Package, Printer, RefreshCw, ShieldCheck, ShoppingBag, Truck, Wallet, XCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import useOrderResource from '../hooks/useOrderResource';
import useOrderPayment from '../hooks/useOrderPayment';
import { orderDate,orderItemCount,orderPresentation } from '../utils/orderPresentation';
import { formatCurrency } from '../utils/formatters';
import { PurchaseImage } from '../components/PurchaseSummary';
import { OrderBadges,OrderError,OrderLoading,OrderMessage,OrdersBreadcrumb,OrderTimeline } from '../components/OrderUI';

const money=amount=>Number.isSafeInteger(amount)&&amount>=0?formatCurrency(amount):'Unavailable';

function OrderOverview({order,view}){
  const Icon=view.cancelled?XCircle:view.paid||view.demoComplete||view.cod||order.orderStatus==='delivered'?CheckCircle2:Package;
  return <section className={'ss-order-overview '+(view.cancelled?'ss-order-overview--cancelled':'')}>
    <div className="ss-order-overview-icon"><Icon size={32}/></div>
    <div className="ss-order-overview-copy">
      <OrderBadges view={view}/>
      <h1>{view.headline}</h1><p>{view.description}</p>
      <div className="ss-order-overview-meta"><span>Order <strong>#{order._id}</strong></span><span>Placed {orderDate(order.createdAt)}</span></div>
    </div>
  </section>;
}
function OrderedItems({order}){
  const count=orderItemCount(order);
  return <section className="ss-purchase-panel ss-ordered-items" aria-labelledby="ordered-items-title">
    <div className="ss-order-section-title"><Package size={23}/><h2 id="ordered-items-title">Items ordered <span>({count})</span></h2></div>
    {order.orderItems.map((item,index)=><div className="ss-ordered-line" key={index}>
      <PurchaseImage product={item}/>
      <div><h3>{item.name}</h3><p>{item.quantity} × {money(item.pricePaise)}</p></div>
      <strong>{money(item.lineTotalPaise)}</strong>
    </div>)}
    <p className="ss-order-caption">Prices and quantities reflect the saved order, not today’s catalogue.</p>
  </section>;
}
function DeliveryAddress({address}){
  return <section className="ss-purchase-panel ss-order-address" aria-labelledby="delivery-address-title">
    <div className="ss-order-section-title"><MapPin size={23}/><h2 id="delivery-address-title">Delivery address</h2></div>
    {address?<address><strong>{address.fullName}</strong><p>{address.street}</p><p>{[address.city,address.state,address.postalCode].filter(Boolean).join(', ')}</p><p>{address.country||'India'}</p>{address.phone&&<p className="ss-order-caption">Phone: {address.phone}</p>}</address>:<p>Delivery address unavailable.</p>}
  </section>;
}
function VerifiedPayment({order}){
  return <section className="ss-purchase-panel ss-order-payment-record" aria-labelledby="payment-record-title">
    <div className="ss-order-section-title"><ShieldCheck size={23}/><h2 id="payment-record-title">Verified payment record</h2></div>
    <dl><div><dt>Payment ID</dt><dd>{order.razorpayPaymentId||'Unavailable'}</dd></div>
      <div><dt>Gateway order ID</dt><dd>{order.razorpayOrderId||'Unavailable'}</dd></div>
      <div><dt>Verified on</dt><dd>{order.paidAt?orderDate(order.paidAt):'Date unavailable'}</dd></div></dl>
    <p className="ss-order-caption">This record reflects the server's payment status.</p>
  </section>;
}

function OrderSummary({order,view,status,refresh,payment}){
  const busy=Boolean(payment.busy);
  const ready=status==='ready';
  const buttonDisabled=busy||!ready;
  return <aside className="ss-purchase-summary ss-order-summary" aria-labelledby="order-summary-title">
    <h2 id="order-summary-title">Order summary</h2>
    <dl className="ss-purchase-totals">
      <div><dt>Items ({orderItemCount(order)})</dt><dd>{money(order.subtotalPaise)}</dd></div>
      <div><dt>Delivery</dt><dd className={order.shippingPaise===0?'ss-purchase-free':''}>{order.shippingPaise===0?'Free':money(order.shippingPaise)}</dd></div>
      <div className="ss-purchase-total"><dt>Order total</dt><dd>{money(order.totalAmountPaise)}</dd></div>
    </dl>
    <div className="ss-order-payment-method">
      {view.cod?<Truck size={22}/>:view.demo?<Wallet size={22}/>:<CreditCard size={22}/>}
      <div><span>Payment method</span><strong>{view.method}</strong></div>
    </div>
    {view.cancelled?<OrderMessage tone="danger">No further payment is needed for a cancelled order.</OrderMessage>:
      view.demo?<>
        <OrderMessage tone={view.demoComplete?'success':'warning'}><strong>{view.demoComplete?'Simulation completed':'Simulation only'}</strong><p>No money was charged, and the order is not marked as paid.</p></OrderMessage>
        {view.canSimulate&&<button type="button" className="ss-button ss-button--primary ss-purchase-cta" disabled={buttonDisabled} onClick={payment.completeDemo}>{busy?<Loader2 size={18} className="animate-spin"/>:<Wallet size={18}/>} {payment.busy||'Complete demo simulation'}</button>}
      </>:view.paid?<OrderMessage tone="success"><strong>Payment complete</strong><p>The server reports this order as paid.</p></OrderMessage>:
      view.payable?<>
        <OrderMessage tone="neutral"><strong>Razorpay Test Mode</strong><p>Use official test payment details only. Payment is recorded only after server verification.</p></OrderMessage>
        <button type="button" className="ss-button ss-button--primary ss-purchase-cta" disabled={buttonDisabled} onClick={payment.openGateway}>{busy?<Loader2 size={18} className="animate-spin"/>:<CreditCard size={18}/>} {payment.busy||'Pay '+money(order.totalAmountPaise)}</button>
      </>:view.cod?<OrderMessage tone="neutral"><strong>Cash on delivery</strong><p>{order.orderStatus==='delivered'?'Your order is recorded as delivered. Check the recorded payment status.':'Pay '+money(order.totalAmountPaise)+' in cash when your order arrives. No online payment is required.'}</p></OrderMessage>:
        <OrderMessage tone="neutral">Payment details are unavailable. Refresh your order before taking action.</OrderMessage>}
    {payment.notice&&<OrderMessage tone={payment.notice.tone} role="status"><strong>{payment.notice.title}</strong><p>{payment.notice.message}</p></OrderMessage>}
    {!ready&&<p className="ss-order-caption" role="status">{status==='refreshing'?'Refreshing the recorded order status…':'Current status unavailable. Refresh before continuing with payment.'}</p>}
    <div className="ss-order-summary-actions">
      <button type="button" className="ss-button ss-button--secondary" disabled={status==='refreshing'||busy} onClick={refresh}><RefreshCw size={17} className={status==='refreshing'?'animate-spin':''}/> Refresh order status</button>
      <Link className="ss-button ss-button--secondary" to="/products"><ShoppingBag size={17}/> Continue shopping</Link>
    </div>
  </aside>;
}

function OrderDetails({id}){
  const resource=useOrderResource(id);
  const {data:order,status,error,refresh}=resource;
  const payment=useOrderPayment(order,status==='ready',refresh);
  const view=order?orderPresentation(order):null;
  return <div className="ss-purchase-page ss-order-detail">
    <OrdersBreadcrumb detail/>
    <div className="ss-order-detail-actions ss-order-no-print">
      <Link to="/orders" className="ss-purchase-text-button"><ArrowLeft size={18}/> Back to orders</Link>
      {order&&<button className="ss-button ss-button--secondary" type="button" disabled={status!=='ready'||Boolean(payment.busy)} onClick={()=>window.print()}><Printer size={17}/> Print order details</button>}
    </div>
    {!order?(status==='error'?<OrderError detail error={error} refresh={refresh}/>:<OrderLoading label="Loading your order…"/>):<>
      {status==='error'&&<OrderMessage tone="warning" role="alert"><strong>Couldn't refresh order</strong><p>Showing the last loaded details. Payment and printing are disabled until the status is refreshed.</p></OrderMessage>}
      <OrderOverview order={order} view={view}/>
      {order.reservationDeadline && !view.cancelled && !view.paid && !view.demoComplete && <OrderMessage tone="warning"><strong>Flash sale reservation: <Countdown deadline={order.reservationDeadline} onEnd={refresh}/></strong><p>Complete payment before the reservation expires. Expired unpaid stock can be released automatically on the next request.</p></OrderMessage>}
      <div className="ss-purchase-layout ss-order-detail-layout">
        <div className="ss-order-detail-main">
          <section className="ss-purchase-panel ss-order-progress" aria-labelledby="order-progress-title">
            <div className="ss-order-section-title"><Truck size={23}/><h2 id="order-progress-title">Order progress</h2></div>
            <OrderTimeline order={order}/>
          </section>
          <OrderedItems order={order}/>
          <DeliveryAddress address={order.shippingAddress}/>
          {view.verifiedGateway&&<VerifiedPayment order={order}/>}
        </div>
        <OrderSummary order={order} view={view} status={status} refresh={refresh} payment={payment}/>
      </div>
      <div className="ss-order-detail-footer ss-order-no-print"><Link to="/orders" className="ss-purchase-text-button">View all orders <ArrowRight size={18}/></Link></div>
    </>}
  </div>;
}

export default function OrderConfirmationPage(){
  const {id}=useParams(),{user}=useAuth();
  return <OrderDetails key={(user?._id||user?.id||'unknown')+':'+id} id={id}/>;
}
