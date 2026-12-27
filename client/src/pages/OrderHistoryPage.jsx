import React,{useMemo,useState} from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CreditCard, Package, Search, RefreshCw, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import useOrderResource from '../hooks/useOrderResource';
import { filterOrders, ORDER_FILTERS, orderDate, orderItemCount, orderPresentation } from '../utils/orderPresentation';
import { formatCurrency } from '../utils/formatters';
import { PurchaseImage } from '../components/PurchaseSummary';
import { OrderBadges, OrderEmpty, OrderError, OrderLoading, OrderMessage, OrdersBreadcrumb } from '../components/OrderUI';

function OrderCard({order}){
  const view=orderPresentation(order);
  const itemCount=orderItemCount(order);
  const items=order.orderItems;
  const details='/orders/'+order._id;
  return <article className="ss-order-card" aria-label={'Order #'+order._id.slice(-8)}>
    <div className="ss-order-card-top">
      <div><Link className="ss-order-ref" to={details}>Order #{order._id.slice(-8).toUpperCase()}</Link><p>{orderDate(order.createdAt)}</p></div>
      <OrderBadges view={view}/>
    </div>
    <div className="ss-order-card-body">
      <div className="ss-order-preview">
        {items.slice(0,3).map((item,index)=><div key={index} className="ss-order-preview-line">
          <PurchaseImage product={item}/>
          <div><strong>{item.name}</strong><small>Qty: {item.quantity} · {formatCurrency(item.pricePaise)} each</small></div>
        </div>)}
        {items.length>3&&<Link to={details} className="ss-purchase-text-button">View {items.length-3} more product{items.length===4?'':'s'} <ArrowRight size={15}/></Link>}
      </div>
      <div className="ss-order-card-summary">
        <div><span>{itemCount} {itemCount===1?'item':'items'} · {view.method}</span><strong>{formatCurrency(order.totalAmountPaise)}</strong></div>
        {order.shippingAddress?.city&&<p>Delivery to {order.shippingAddress.city}{order.shippingAddress.state?', '+order.shippingAddress.state:''}</p>}
        {view.payable&&<Link to={details} className="ss-button ss-button--primary"><CreditCard size={17}/> Continue to payment</Link>}
        {view.canSimulate&&<Link to={details} className="ss-button ss-button--primary">Complete demo <ArrowRight size={17}/></Link>}
        <Link to={details} className="ss-button ss-button--secondary ss-order-details-link">View order details <ArrowRight size={17}/></Link>
      </div>
    </div>
  </article>;
}

function OrderHistory(){
  const { status,data,error,refresh }=useOrderResource();
  const [query,setQuery]=useState('');
  const [filter,setFilter]=useState('all');
  const orders=data||[];
  const filtered=useMemo(()=>filterOrders(orders,filter,query),[orders,filter,query]);
  const counts=useMemo(()=>Object.fromEntries(ORDER_FILTERS.map(({value})=>[value,filterOrders(orders,value).length])),[orders]);
  const refreshing=status==='refreshing'||status==='loading';
  return <div className="ss-purchase-page ss-orders-page">
    <OrdersBreadcrumb/>
    <div className="ss-purchase-page-heading">
      <div><h1>Your orders</h1><p>View purchases, follow fulfillment, and manage pending payments.</p></div>
      <button type="button" className="ss-button ss-button--secondary" disabled={refreshing} onClick={refresh}><RefreshCw size={17} className={refreshing?'animate-spin':''}/> Refresh orders</button>
    </div>
    {status==='loading'&&!data?<OrderLoading/>:status==='error'&&!data?<OrderError error={error} refresh={refresh}/>:<>
      {status==='error'&&<OrderMessage tone="warning" role="alert"><strong>Couldn't refresh your orders</strong><p>Showing the last loaded list. Refresh before relying on a current status.</p></OrderMessage>}
      {status==='refreshing'&&<p className="ss-order-caption" role="status">Refreshing order statuses…</p>}
      {!orders.length?<OrderEmpty/>:<>
        <div className="ss-order-toolbar" aria-label="Filter orders">
          <div className="ss-order-search">
            <Search size={20} aria-hidden="true"/>
            <label className="sr-only" htmlFor="order-search">Search orders by product name or order number</label>
            <input id="order-search" type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search product or order number"/>
            {query&&<button type="button" aria-label="Clear order search" onClick={()=>setQuery('')}><X size={19}/></button>}
          </div>
          <div className="ss-order-filters" role="group" aria-label="Order status filters">
            {ORDER_FILTERS.map(({value,label})=><button type="button" key={value} aria-pressed={filter===value} onClick={()=>setFilter(value)}>{label} <span>{counts[value]}</span></button>)}
          </div>
        </div>
        <div className="ss-order-result-line" role="status"><strong>{filtered.length} {filtered.length===1?'order':'orders'}{filter!=='all'||query?' found':''}</strong>{(filter!=='all'||query)&&<button type="button" className="ss-purchase-text-button" onClick={()=>{setQuery('');setFilter('all');}}>Clear filters</button>}</div>
        {filtered.length?<div className="ss-order-list">{filtered.map(order=><OrderCard key={order._id} order={order}/>)}</div>:
          <section className="ss-purchase-empty"><div className="ss-purchase-empty-icon"><Package size={35}/></div><h2>No matching orders</h2><p>Try a different product name, order number or status.</p><button type="button" className="ss-button ss-button--secondary" onClick={()=>{setQuery('');setFilter('all');}}>Show all orders</button></section>}
      </>}
    </>}
  </div>;
}

export default function OrderHistoryPage(){
  const {user}=useAuth();
  return <OrderHistory key={user?._id||user?.id||'unknown'}/>;
}
