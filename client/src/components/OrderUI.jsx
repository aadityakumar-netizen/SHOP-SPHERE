import '../design/orders.css';
import React from 'react';
import { AlertCircle, Check, ChevronRight, Clock, Package, RefreshCw, ShoppingBag, XCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge } from '../design/primitives';
import { ORDER_STAGES,orderDate,orderPresentation } from '../utils/orderPresentation';

export function OrdersBreadcrumb({detail=false}){
  return <nav aria-label="Breadcrumb" className="ss-purchase-crumbs"><Link to="/">Home</Link><ChevronRight size={15}/>
    {detail?<><Link to="/orders">Your orders</Link><ChevronRight size={15}/><span aria-current="page">Order details</span></>:<span aria-current="page">Your orders</span>}
  </nav>;
}

export function OrderBadges({view}){
  return <div className="ss-order-badges">
    <Badge tone={view.status.tone}>{view.cancelled?<XCircle size={14}/>:<Package size={14}/>} {view.status.label}</Badge>
    <Badge tone={view.payment.tone}>{view.paid||view.demoComplete?<Check size={14}/>:<Clock size={14}/>} {view.payment.label}</Badge>
  </div>;
}
export function OrderLoading({label='Loading your orders…'}){
  return <div className="ss-order-loading" role="status" aria-busy="true">
    <p><RefreshCw size={19} className="animate-spin"/> {label}</p>
    {[0,1,2].map(i=><div key={i} className="ss-order-skeleton" aria-hidden="true"><i/><span><i/><i/></span></div>)}
  </div>;
}
export function OrderMessage({tone='neutral',children,role='status'}){
  return <div role={role} className={'ss-order-message ss-order-message--'+tone}>
    {tone==='success'?<Check size={20}/>:tone==='neutral'?<Clock size={20}/>:<AlertCircle size={20}/>}<div>{children}</div>
  </div>;
}
export function OrderError({error,refresh,detail=false}){
  return <section className="ss-purchase-empty">
    <div className="ss-purchase-empty-icon"><AlertCircle size={34}/></div>
    <h2>{detail?'Unable to load this order':'Unable to load your orders'}</h2>
    <p role="alert">{error}</p>
    <div><button type="button" className="ss-button ss-button--primary" onClick={refresh}><RefreshCw size={17}/> Try again</button>
      <Link className="ss-button ss-button--secondary" to={detail?'/orders':'/products'}>{detail?'Back to orders':'Browse products'}</Link></div>
  </section>;
}
export function OrderEmpty(){
  return <section className="ss-purchase-empty">
    <div className="ss-purchase-empty-icon"><ShoppingBag size={38}/></div>
    <h2>You have no orders yet</h2><p>Your purchases and their status will appear here once you place an order.</p>
    <div><Link className="ss-button ss-button--primary" to="/products">Explore products <ChevronRight size={20}/></Link><Link className="ss-button ss-button--secondary" to="/kit">Build a kit</Link></div>
  </section>;
}
export function OrderTimeline({order}){
  const view=orderPresentation(order);
  if(view.cancelled)return <OrderMessage tone="danger"><strong>Order cancelled</strong><p>Fulfillment has stopped. No further fulfillment progress is available.</p></OrderMessage>;
  if(view.step<0)return <OrderMessage tone="neutral">The fulfillment status is unavailable.</OrderMessage>;
  const labels=['Order placed','Processing','Shipped','Delivered'];
  return <div>
    <ol className="ss-order-timeline" aria-label="Recorded order progress">
      {ORDER_STAGES.map((step,index)=>{
        const current=index===view.step, done=index<view.step;
        return <li key={step} aria-current={current?'step':undefined} className={done?'is-done':current?'is-current':'is-upcoming'}>
          <span className="ss-order-step-mark">{done?<Check size={19}/>:current?<Package size={19}/>:<span/>}</span>
          <div><strong>{labels[index]}</strong><small>{index===0?orderDate(order.createdAt):done?'Completed':current?'Current status':'Not yet recorded'}</small>{index===0&&current&&<small>Current status</small>}</div>
        </li>;
      })}
    </ol>
    <p className="ss-order-caption">Based on the store’s recorded status. Live courier tracking and estimated delivery dates are not available.</p>
  </div>;
}
