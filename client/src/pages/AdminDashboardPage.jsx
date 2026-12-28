import '../design/admin.css';
import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Activity, AlertCircle, Archive, ArrowLeft, ArrowRight, BarChart3, CheckCircle2,
  ChevronRight, IndianRupee, LayoutDashboard, Package, PackageCheck, Pencil,
  Plus, RefreshCw, RotateCcw, Search, ShieldCheck, ShoppingBag, Trash2, Users,
} from 'lucide-react';
import { Button, Surface, Badge, BrandLogo } from '../design/primitives';
import { PurchaseImage } from '../components/PurchaseSummary';
import Pagination from '../components/Pagination';
import AdminProductModal from '../components/AdminProductModal';
import AdminMonitoring from '../components/AdminMonitoring';
import { parseMonitoring } from '../utils/monitoringPresentation';
import adminService from '../services/adminService';
import { useAuth } from '../context/AuthContext';
import useAdminResource from '../hooks/useAdminResource';
import { formatCurrency } from '../utils/formatters';
import { orderDate, orderItemCount } from '../utils/orderPresentation';
import {
  ADMIN_ORDER_LABELS, ORDER_STATES, STOCK_FILTERS, adminBreakdown, adminError,
  adminOrderPresentation, matchesAdminOrder, matchesInventory, permittedOrderTransitions,
  readAdminList, readAdminStats, readRecentOrderActivity, stockPresentation,
} from '../utils/adminPresentation';

const tabs=[{key:'overview',label:'Overview',Icon:LayoutDashboard},{key:'products',label:'Inventory',Icon:Package},{key:'orders',label:'Orders',Icon:ShoppingBag},{key:'monitoring',label:'Monitoring',Icon:Activity}];
const orderColors={placed:'#60a5fa',processing:'#818cf8',shipped:'#0d9488',delivered:'#059669',cancelled:'#94a3b8'};
const stockColors={healthy:'#0d9488',low:'#d97706',out:'#be123c'};
const num=n=>Number.isSafeInteger(n)&&n>=0?n.toLocaleString('en-IN'):'—';
const money=n=>Number.isSafeInteger(n)&&n>=0?formatCurrency(n):'Unavailable';

function Message({type='error',children,onDismiss}) {
  const Icon=type==='success'?CheckCircle2:AlertCircle;
  return <div className={'ss-admin-message ss-admin-message--'+type} role={type==='error'?'alert':'status'}><Icon size={20}/><div>{children}</div>{onDismiss&&<button type="button" onClick={onDismiss} aria-label="Dismiss message">Dismiss</button>}</div>;
}
function ResourcePanel({resource,label,children}){
  if(resource.status==='loading')return <Surface className="ss-admin-state" role="status"><RefreshCw size={26} className="animate-spin"/><h2>Loading {label}…</h2></Surface>;
  if(resource.status==='error')return <Surface className="ss-admin-state" role="alert"><AlertCircle size={32}/><h2>Unable to load {label}</h2><p>{adminError(resource.error,'Refresh to try again. No unverified data is displayed.')}</p><Button onClick={resource.refresh}><RefreshCw size={16}/> Try again</Button></Surface>;
  return children(resource.data);
}

function Metric({icon:Icon,label,value,note,tone='default'}) {
  return <Surface className={'ss-admin-metric ss-admin-metric--'+tone}><div className="ss-admin-metric-title"><span>{label}</span><span className="ss-admin-metric-icon"><Icon size={21}/></span></div><strong>{value}</strong><p>{note}</p></Surface>;
}
function Breakdown({rows,total,colors,onSelect}) {
  return <div className="ss-admin-breakdown">
    <div className="ss-admin-stacked" aria-hidden="true">{total>0&&rows.map(row=><span key={row.key} style={{width:(100*row.count/total)+'%',background:colors[row.key]}}/>)}</div>
    {rows.map(row=><button key={row.key} type="button" onClick={()=>onSelect(row.key)} className="ss-admin-breakdown-row"><i style={{background:colors[row.key]}}/><span>{row.label}</span><strong>{num(row.count)}</strong><ChevronRight size={16}/></button>)}
  </div>;
}
function ActivityChart({buckets}){
  const max=Math.max(1,...buckets.map(day=>day.orders));
  const total=buckets.reduce((sum,day)=>sum+day.orders,0);
  const paid=buckets.reduce((sum,day)=>sum+day.paidPaise,0);
  return <Surface className="ss-admin-activity"><header><div><h2>Last 7 days</h2><p>Orders created · India time</p></div><div><strong>{num(total)} orders</strong><small>{money(paid)} recorded paid total</small></div></header>
    <div className="ss-admin-days" aria-label="Seven day order activity">{buckets.map(day=><div key={day.key} className="ss-admin-day"><div className="ss-admin-day-chart"><strong>{day.orders}</strong><div style={{'--ss-day-share':(100*day.orders/max)+'%'}} className="ss-admin-day-bar"/></div><span>{day.label}</span><small title={money(day.paidPaise)}>{money(day.paidPaise)}</small></div>)}</div>
    <p className="ss-admin-footnote">Paid total is the current paid amount for orders created on each date, including Test Mode. It is not a settlement or payment-date chart.</p>
  </Surface>;
}
function BackgroundJobs(){
  const resource=useAdminResource('background-jobs',signal=>adminService.getBackgroundJobs({signal}));
  const [busy,setBusy]=useState(false),[failure,setFailure]=useState('');
  async function enable(){
    if(busy)return;
    setBusy(true);setFailure('');
    try{await adminService.enableJobRecovery();resource.refresh();}
    catch(e){setFailure(adminError(e,'Recovery setup failed. Try again.'));}
    finally{setBusy(false);}
  }
  const data=resource.data;
  return <Surface className="ss-admin-chart"><header><div><h2>Background jobs</h2><p>Order confirmation emails</p></div><Button variant="secondary" size="sm" disabled={busy||resource.status==='loading'} onClick={resource.refresh}><RefreshCw size={16}/> Refresh jobs</Button></header>
    {resource.status==='loading'?<p role="status">Checking queue configuration…</p>:
      resource.status==='error'?<Message>Background job status unavailable. Refresh to retry.</Message>:
      data?.configured===false?<p>Background queue disabled in this environment. The existing confirmation workflow remains available.</p>:
      data?.configured===true?<><div className="ss-admin-chart-total"><Badge tone={data.recovery==='scheduled'?'success':'warning'}>{data.recovery==='scheduled'?'Recovery scheduled':data.recovery==='needs_setup'?'Recovery needs setup':'Recovery status unavailable'}</Badge></div>
        <div className="ss-admin-breakdown"><div className="ss-admin-breakdown-row"><span>Awaiting confirmation / retry</span><strong>{num(data.active)}</strong></div><div className="ss-admin-breakdown-row"><span>Accepted by email provider</span><strong>{num(data.accepted)}</strong></div><div className="ss-admin-breakdown-row"><span>Closed without acceptance</span><strong>{num(data.closed)}</strong></div></div>
        <p className="ss-admin-footnote">Counts cover queue-enabled orders only. Provider acceptance does not guarantee inbox delivery. Recovery checks for unfinished jobs every 15 minutes.</p>
        {data.recovery!=='scheduled'&&<Button size="sm" disabled={busy} onClick={enable}>{busy?'Setting up recovery…':'Enable automatic recovery'}</Button>}
        {failure&&<Message>{failure}</Message>}</>:<p>Queue status unavailable.</p>}
  </Surface>;
}

function Overview({stats,activity,openOrders,openInventory}){
  const b=adminBreakdown(stats);
  return <>
    <div className="ss-admin-metrics">
      <Metric icon={IndianRupee} label="Recorded paid revenue" value={money(stats.revenuePaise)} note="All-time paid order totals · includes test-mode payments" tone="primary"/>
      <Metric icon={ShoppingBag} label="Total orders" value={num(stats.totalOrders)} note={num(b.openOrders)+' awaiting processing or shipment'}/>
      <Metric icon={Package} label="Active products" value={num(stats.inventory.totalProducts)} note={num(stats.inventory.lowStockProducts)+' low stock · '+num(stats.inventory.outOfStockProducts)+' unavailable'}/>
      <Metric icon={Users} label="Customers" value={num(stats.totalCustomers)} note="Registered customer accounts" />
    </div>
    <div className="ss-admin-overview-grid">
      <Surface className="ss-admin-chart"><header><div><h2>Order fulfillment</h2><p>All recorded orders by current status</p></div><span className="ss-admin-chart-icon"><BarChart3 size={23}/></span></header>
        {b.orderTotal!==stats.totalOrders&&<p className="ss-admin-form-note">Order counts may have changed during loading. Refresh for current totals.</p>}
        <div className="ss-admin-chart-total"><strong>{num(b.orderTotal)}</strong><span>orders in known states</span></div>
        <Breakdown rows={b.orderRows} total={b.orderTotal} colors={orderColors} onSelect={openOrders}/>
      </Surface>
      <Surface className="ss-admin-chart"><header><div><h2>Inventory health</h2><p>Active products by available stock</p></div><span className="ss-admin-chart-icon"><PackageCheck size={23}/></span></header>
        <div className="ss-admin-chart-total"><strong>{num(stats.inventory.totalProducts)}</strong><span>active products</span></div>
        {b.inventoryConsistent?<Breakdown rows={b.stockRows} total={stats.inventory.totalProducts} colors={stockColors} onSelect={openInventory}/>:<Message>Inventory counts changed while loading. Refresh before relying on the breakdown.</Message>}
        <div className="ss-admin-chart-note"><AlertCircle size={17}/><span>{stats.inventory.lowStockProducts+stats.inventory.outOfStockProducts>0?'Review products with five or fewer units available.':'No active products are currently low or out of stock.'}</span></div>
      </Surface>
    </div>
    <ResourcePanel resource={activity} label="seven-day activity">{buckets=><ActivityChart buckets={buckets}/>}</ResourcePanel>
    <BackgroundJobs/>
    <Surface className="ss-admin-shortcuts"><div><h2>Manage the store</h2><p>Jump directly to the records that need your attention.</p></div><Button variant="secondary" onClick={()=>openInventory('low')}><Package size={17}/> Low-stock products <ArrowRight size={16}/></Button><Button variant="secondary" onClick={()=>openOrders('placed')}><ShoppingBag size={17}/> New orders <ArrowRight size={16}/></Button></Surface>
    <p className="ss-admin-footnote">Totals reflect existing server records, not bank settlement, profit, or revenue forecasts. Payment and fulfillment are tracked independently.</p>
  </>;
}

function SearchForm({value,setValue,onSubmit,label,placeholder,disabled}){
  return <form className="ss-admin-search" onSubmit={e=>{e.preventDefault();onSubmit();}}>
    <label className="sr-only" htmlFor="admin-list-search">{label}</label>
    <div><Search size={18}/><input id="admin-list-search" type="search" maxLength={120} value={value} disabled={disabled} onChange={e=>setValue(e.target.value)} placeholder={placeholder}/></div>
    <Button type="submit" variant="secondary" disabled={disabled}>Search</Button>
  </form>;
}
function ResultFooter({data,setPage}){
  return <div className="ss-admin-page-footer"><span role="status">{num(data.total)} {data.total===1?'match':'matches'}{data.total>0?' · Page '+data.page+' of '+data.totalPages:''}</span><Pagination currentPage={data.page} totalPages={data.totalPages} onPageChange={setPage}/></div>;
}
function Empty({text}){
  return <div className="ss-admin-state"><Package size={33}/><h2>{text}</h2></div>;
}
function InventoryTable({data,busy,onEdit,onArchive,onDelete,setPage}){
  return <Surface className="ss-admin-table-panel"><div className="ss-admin-table-scroll">
    {data.items.length?<table className="ss-admin-table ss-admin-products" aria-label="Inventory products"><thead><tr><th scope="col">Product</th><th scope="col">Category</th><th scope="col">Price</th><th scope="col">Stock</th><th scope="col">Actions</th></tr></thead>
      <tbody>{data.items.map(p=>{const stock=stockPresentation(p);return <tr key={p._id}>
        <td data-label="Product"><div className="ss-admin-product"><PurchaseImage product={p}/><div><strong>{p.name}</strong><small>#{p._id.slice(-8).toUpperCase()}</small></div></div></td>
        <td data-label="Category">{p.category}</td><td data-label="Price" className="ss-admin-price">{money(p.pricePaise)}</td>
        <td data-label="Stock"><div className="ss-admin-cell-stack"><Badge tone={stock.tone}>{stock.label}</Badge><small>{num(p.stock)} units</small></div></td>
        <td data-label="Actions"><div className="ss-admin-row-actions"><button type="button" className="ss-admin-icon" disabled={busy} onClick={()=>onEdit(p)} aria-label={'Edit '+p.name} title="Edit"><Pencil size={17}/></button>
          <button type="button" className="ss-admin-icon" disabled={busy} onClick={()=>onArchive(p)} aria-label={(p.isActive===false?'Restore ':'Archive ')+p.name} title={p.isActive===false?'Restore product':'Archive product'}>{p.isActive===false?<RotateCcw size={17}/>:<Archive size={17}/>}</button>
          <button type="button" className="ss-admin-icon ss-admin-danger" disabled={busy} onClick={()=>onDelete(p)} aria-label={'Delete '+p.name} title="Delete permanently"><Trash2 size={17}/></button></div></td>
      </tr>;})}</tbody></table>:<Empty text="No matching products"/>}
    </div><ResultFooter data={data} setPage={setPage}/></Surface>;
}

function OrderTable({data,busy,onUpdate,setPage}){
  return <Surface className="ss-admin-table-panel"><div className="ss-admin-table-scroll">
    {data.items.length?<table className="ss-admin-table ss-admin-orders" aria-label="Customer orders"><thead><tr><th scope="col">Order</th><th scope="col">Customer</th><th scope="col">Amount & payment</th><th scope="col">Fulfillment</th><th scope="col">Action</th></tr></thead>
      <tbody>{data.items.map(order=>{
        const v=adminOrderPresentation(order),next=permittedOrderTransitions(order),count=orderItemCount(order);
        return <tr key={order._id}>
          <td data-label="Order"><div className="ss-admin-cell-stack"><strong>#{order._id.slice(-8).toUpperCase()}</strong><small>{orderDate(order.createdAt)}</small>
            <details className="ss-admin-order-details"><summary>{count} {count===1?'item':'items'} · Details</summary><div><p className="ss-admin-order-full-id">{order._id}</p>{order.orderItems.map((item,i)=><p key={i}>{item.name} × {item.quantity} · {money(item.lineTotalPaise)}</p>)}
              {order.shippingAddress&&<><strong>Delivery address</strong><p>{[order.shippingAddress.fullName,order.shippingAddress.street,order.shippingAddress.city,order.shippingAddress.state,order.shippingAddress.postalCode,order.shippingAddress.country].filter(Boolean).join(', ')}</p><p>{order.shippingAddress.phone}</p></>}</div></details>
          </div></td>
          <td data-label="Customer"><div className="ss-admin-cell-stack"><strong>{order.user?.name||order.shippingAddress?.fullName||'Customer unavailable'}</strong>{order.user?.email&&<small>{order.user.email}</small>}</div></td>
          <td data-label="Amount & payment"><div className="ss-admin-cell-stack"><strong className="ss-admin-price">{money(order.totalAmountPaise)}</strong><Badge tone={v.payment.tone}>{v.payment.label}</Badge><small>{v.method}</small></div></td>
          <td data-label="Fulfillment"><Badge tone={v.status.tone}>{v.status.label}</Badge></td>
          <td data-label="Action"><div className="ss-admin-order-actions">{next.length?next.map(status=><button key={status} className={'ss-button ss-button--sm ss-button--secondary'+(status==='cancelled'?' ss-admin-danger':'')} type="button" disabled={busy}
            onClick={()=>onUpdate(order,status)} aria-label={(status==='cancelled'?'Cancel order':'Mark '+status)+' '+order._id.slice(-8).toUpperCase()}>{status==='cancelled'?'Cancel order':'Mark '+status}</button>):<span className="ss-admin-muted">{v.status.label==='Status unavailable'?'Refresh required':'No further actions'}</span>}</div></td>
        </tr>;
      })}</tbody></table>:<Empty text="No matching orders"/>}
    </div><ResultFooter data={data} setPage={setPage}/></Surface>;
}

function AdminDashboard(){
  const {user}=useAuth();
  const [params,setParams]=useSearchParams();
  const tab=tabs.some(t=>t.key===params.get('tab'))?params.get('tab'):'overview';
  const [searchDraft,setSearchDraft]=useState(''),[search,setSearch]=useState(''),[stock,setStock]=useState('all'),[productPage,setProductPage]=useState(1);
  const [orderDraft,setOrderDraft]=useState(''),[orderSearch,setOrderSearch]=useState(''),[orderStatus,setOrderStatus]=useState('all'),[paymentStatus,setPaymentStatus]=useState('all'),[orderPage,setOrderPage]=useState(1);
  const [modal,setModal]=useState(null),[feedback,setFeedback]=useState(null),[busy,setBusy]=useState(false);
  const active=useRef(false),mutation=useRef(false);
  useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
  const stats=useAdminResource('stats',async signal=>readAdminStats(await adminService.getStats({signal})));
  const activity=useAdminResource('activity',signal=>readRecentOrderActivity((page,limit,signal)=>adminService.getAllOrders({page,limit},{signal}),signal),tab==='overview');
  const inventory=useAdminResource(JSON.stringify([search,stock,productPage]),signal=>readAdminList({
    type:'products',page:productPage,signal,fetchPage:(page,limit,signal)=>adminService.getInventory({page,limit,sort:'name-asc'},{signal}),
    filter:search||stock!=='all'?p=>matchesInventory(p,{search,stock}):null,
  }),tab==='products');
  const orders=useAdminResource(JSON.stringify([orderSearch,orderStatus,paymentStatus,orderPage]),signal=>readAdminList({
    type:'orders',page:orderPage,signal,fetchPage:(page,limit,signal)=>adminService.getAllOrders({page,limit,orderStatus,paymentStatus},{signal}),
    filter:orderSearch?o=>matchesAdminOrder(o,orderSearch):null,
  }),tab==='orders');
  const monitoring=useAdminResource('monitoring',async signal=>parseMonitoring(await adminService.getMonitoring({signal})),tab==='monitoring');
  const resource=tab==='monitoring'?monitoring:tab==='products'?inventory:tab==='orders'?orders:stats;
  function changeTab(value){if(mutation.current)return;setParams(value==='overview'?{}:{tab:value});setFeedback(null);}
  function resetProducts(){setSearchDraft('');setSearch('');setStock('all');setProductPage(1);}
  function resetOrders(){setOrderDraft('');setOrderSearch('');setOrderStatus('all');setPaymentStatus('all');setOrderPage(1);}
  function openInventory(value){resetProducts();setStock(value);changeTab('products');}
  function openOrders(value){resetOrders();setOrderStatus(value);changeTab('orders');}
  function refresh(){if(tab==='monitoring'){monitoring.refresh();return;}stats.refresh();activity.refresh();if(tab!=='overview')resource.refresh();}
  async function perform(task,message,{rethrow=false}={}){
    if(mutation.current)return;
    mutation.current=true;setBusy(true);setFeedback(null);
    try{
      const response=await task();
      if(response?.success!==true)throw new Error('Unconfirmed change');
      if(active.current){setFeedback({type:'success',message});refresh();}
    }catch(error){
      if(active.current){
        setFeedback({type:'error',message:adminError(error,'The change could not be confirmed. Refresh the current record before retrying.')});
        refresh();
      }
      if(rethrow)throw error;
    }finally{mutation.current=false;if(active.current)setBusy(false);}
  }
  const save=(payload,id)=>perform(()=>id?adminService.updateProduct(id,payload):adminService.createProduct(payload),id?'Product updated.':'Product created.',{rethrow:true});
  function archive(product){
    const restore=product.isActive===false;
    if(mutation.current||!window.confirm((restore?'Restore ':'Archive ')+product.name+'? '+(restore?'It will return to the storefront.':'It will be hidden from the storefront while its record is retained.')))return;
    perform(()=>adminService.updateProduct(product._id,{isActive:restore}),restore?'Product restored.':'Product archived.');
  }
  function remove(product){
    if(mutation.current||!window.confirm('Permanently delete '+product.name+'? Archiving is safer. Deleting can prevent stock restoration for existing orders referencing this product. This cannot be undone.'))return;
    perform(()=>adminService.deleteProduct(product._id),'Product deleted.');
  }
  function updateOrder(order,status){
    if(mutation.current||!permittedOrderTransitions(order).includes(status))return;
    const action=status==='cancelled'?'Cancel this order and restore its reserved stock?':'Mark this order as '+status+'?';
    if(!window.confirm(action))return;
    perform(()=>adminService.updateOrderStatus(order._id,status),'Order updated to '+ADMIN_ORDER_LABELS[status]+'.');
  }

  return <div className="ss-admin">
    <nav aria-label="Breadcrumb" className="ss-admin-breadcrumb"><Link to="/">Home</Link><ChevronRight size={15}/><span>Admin workspace</span></nav>
    <div className="ss-admin-layout">
      <aside className="ss-admin-sidebar"><BrandLogo size="sm" tone="dark"/><div className="ss-admin-side-divider"/><div className="ss-admin-side-title">Store management</div>
        <nav aria-label="Admin navigation">{tabs.map(({key,label,Icon})=><button type="button" key={key} disabled={busy} aria-current={key===tab?'page':undefined} onClick={()=>changeTab(key)}><Icon size={20}/><span>{label}</span>{key===tab&&<ChevronRight size={16}/>}</button>)}</nav>
        <div className="ss-admin-side-account"><ShieldCheck size={19}/><span><strong>{user?.name||'Administrator'}</strong><small>Administrator</small></span></div>
        <Link to="/" className="ss-admin-back"><ArrowLeft size={16}/> Storefront</Link>
      </aside>
      <div className="ss-admin-content">
        <header className="ss-admin-page-heading"><div><h1>{tab==='overview'?'Store overview':tab==='products'?'Inventory & products':tab==='monitoring'?'System monitoring':'Customer orders'}</h1><p>{tab==='overview'?'Monitor store operations and recorded business performance.':tab==='products'?'Manage catalogue visibility, prices and stock.':tab==='monitoring'?'Inspect API performance, dependencies and recent failures.':'Review purchases and manage fulfillment.'}</p></div>
          <div className="flex flex-wrap items-center gap-2"><Link className="ss-button ss-button--primary" to="/admin/flash-sales">Flash sales</Link><Button variant="secondary" disabled={busy||resource.status==='loading'} onClick={refresh}><RefreshCw size={17} className={resource.status==='loading'?'animate-spin':''}/> Refresh</Button></div></header>
        {feedback&&<Message type={feedback.type} onDismiss={()=>setFeedback(null)}>{feedback.message}</Message>}
        {tab==='overview'&&<ResourcePanel resource={stats} label="dashboard metrics">{data=><Overview stats={data} activity={activity} openOrders={openOrders} openInventory={openInventory}/>}</ResourcePanel>}
        {tab==='monitoring'&&<ResourcePanel resource={monitoring} label="system monitoring">{data=><AdminMonitoring data={data}/>}</ResourcePanel>}
        {tab==='products'&&<>
          <Surface className="ss-admin-toolbar"><SearchForm value={searchDraft} setValue={setSearchDraft} disabled={busy} label="Search inventory" placeholder="Search name, category or ID" onSubmit={()=>{setSearch(searchDraft.trim());setProductPage(1);}}/>
            <div className="ss-admin-toolbar-actions"><div className="ss-admin-select"><label htmlFor="admin-stock">Stock</label><select id="admin-stock" value={stock} disabled={busy} onChange={e=>{setStock(e.target.value);setProductPage(1);}}>{STOCK_FILTERS.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></div><Button disabled={busy||inventory.status!=='ready'} onClick={()=>setModal({product:null})}><Plus size={19}/> Add product</Button></div>
          </Surface>
          {(search||stock!=='all')&&<div className="ss-admin-filter-note"><span>{search?'Search: '+search+' · ':''}{STOCK_FILTERS.find(([key])=>key===stock)?.[1]}</span><Button variant="ghost" size="sm" disabled={busy} onClick={resetProducts}>Clear filters</Button></div>}
          <ResourcePanel resource={inventory} label="inventory">{data=><InventoryTable data={data} busy={busy} setPage={setProductPage} onEdit={product=>setModal({product})} onArchive={archive} onDelete={remove}/>}</ResourcePanel>
          <p className="ss-admin-footnote">Archive products to hide them without losing their record. Use permanent deletion only when no outstanding order depends on the product.</p>
        </>}
        {tab==='orders'&&<>
          <Surface className="ss-admin-toolbar"><SearchForm value={orderDraft} setValue={setOrderDraft} disabled={busy} label="Search orders" placeholder="Search order, customer or item" onSubmit={()=>{setOrderSearch(orderDraft.trim());setOrderPage(1);}}/>
            <div className="ss-admin-toolbar-actions"><div className="ss-admin-select"><label htmlFor="admin-fulfillment">Fulfillment</label><select id="admin-fulfillment" value={orderStatus} disabled={busy} onChange={e=>{setOrderStatus(e.target.value);setOrderPage(1);}}><option value="all">All statuses</option>{ORDER_STATES.map(key=><option key={key} value={key}>{ADMIN_ORDER_LABELS[key]}</option>)}</select></div>
            <div className="ss-admin-select"><label htmlFor="admin-payment">Payment</label><select id="admin-payment" value={paymentStatus} disabled={busy} onChange={e=>{setPaymentStatus(e.target.value);setOrderPage(1);}}><option value="all">All payments</option><option value="paid">Paid</option><option value="pending">Pending</option><option value="failed">Failed</option></select></div></div>
          </Surface>
          {(orderSearch||orderStatus!=='all'||paymentStatus!=='all')&&<div className="ss-admin-filter-note"><span>{orderSearch?'Search: '+orderSearch+' · ':''}Filtered orders</span><Button size="sm" variant="ghost" disabled={busy} onClick={resetOrders}>Clear filters</Button></div>}
          <ResourcePanel resource={orders} label="orders">{data=><OrderTable data={data} busy={busy} setPage={setOrderPage} onUpdate={updateOrder}/>}</ResourcePanel>
          <p className="ss-admin-footnote">Only permitted next fulfillment states are shown. Paid orders require a refund before cancellation; this dashboard does not issue refunds or mark payments as paid.</p>
        </>}
      </div>
    </div>
    {modal&&<AdminProductModal product={modal.product} categories={[...new Set((inventory.data?.items||[]).map(p=>p.category))].sort()} onSave={save} onClose={()=>{setModal(null);inventory.refresh();}}/>}
  </div>;
}
export default function AdminDashboardPage(){
  const {user}=useAuth();
  return <AdminDashboard key={user?._id||user?.id||'admin'}/>;
}
