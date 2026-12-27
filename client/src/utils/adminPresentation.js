import { orderPresentation } from './orderPresentation.js';

export const ADMIN_PAGE_SIZE = 20;
export const ADMIN_SCAN_LIMIT = 500;
export const ORDER_STATES = ['placed', 'processing', 'shipped', 'delivered', 'cancelled'];
export const ADMIN_ORDER_LABELS = {placed:'Placed',processing:'Processing',shipped:'Shipped',delivered:'Delivered',cancelled:'Cancelled'};
export const STOCK_FILTERS = [['all','All inventory'],['healthy','In stock (6+)'],['low','Low stock (1–5)'],['out','Out of stock'],['archived','Archived']];
const idValid = id => typeof id === 'string' && /^[a-f0-9]{24}$/i.test(id);
const countValid = n => Number.isSafeInteger(n) && n >= 0;
const moneyValid = countValid;
const nextStates = {placed:['processing','cancelled'],processing:['shipped','cancelled'],shipped:['delivered'],delivered:[],cancelled:[]};

export function permittedOrderTransitions(order) {
  return (nextStates[order?.orderStatus] || []).filter(status => status !== 'cancelled' || order.paymentStatus !== 'paid');
}

export function stockPresentation(product) {
  if (product.isActive === false) return {key:'archived',label:'Archived',tone:'neutral'};
  if (!countValid(product.stock)) return {key:'unknown',label:'Stock unavailable',tone:'neutral'};
  if (product.stock === 0) return {key:'out',label:'Out of stock',tone:'danger'};
  if (product.stock <= 5) return {key:'low',label:'Low stock',tone:'warning'};
  return {key:'healthy',label:'In stock',tone:'success'};
}

const normalized = text => String(text ?? '').trim().toLowerCase();
export function matchesInventory(product, { search='', stock='all' } = {}) {
  const term = normalized(search);
  return (stock === 'all' || stockPresentation(product).key === stock) &&
    (!term || [product.name,product.category,product.description,product._id].some(value=>normalized(value).includes(term)));
}

export function matchesAdminOrder(order, search='') {
  const term = normalized(search).replace(/^#\s*/,'');
  return !term || [order._id,order.user?.name,order.user?.email,order.shippingAddress?.fullName,
    ...(order.orderItems || []).map(item=>item.name)].some(value=>normalized(value).includes(term));
}

export function readAdminStats(response) {
  const s = response?.stats;
  if (response?.success !== true || !s || !moneyValid(s.revenuePaise) || !countValid(s.totalOrders) ||
      !countValid(s.totalCustomers) || !ORDER_STATES.every(state=>countValid(s.statusCounts?.[state])) ||
      !['totalProducts','lowStockProducts','outOfStockProducts'].every(key=>countValid(s.inventory?.[key]))) {
    throw new Error('Dashboard totals could not be verified.');
  }
  return s;
}

export function adminBreakdown(stats) {
  const inventory = stats.inventory;
  const known = inventory.lowStockProducts + inventory.outOfStockProducts;
  // Independent server aggregates can briefly disagree during concurrent writes.
  const stockTotal = inventory.totalProducts;
  const orderTotal = ORDER_STATES.reduce((sum,state)=>sum+stats.statusCounts[state],0);
  return {
    orderTotal,
    orderRows: ORDER_STATES.map(key=>({key,label:ADMIN_ORDER_LABELS[key],count:stats.statusCounts[key]})),
    inventoryConsistent: known <= stockTotal,
    stockRows: [
      {key:'healthy',label:'In stock (6+)',count:Math.max(0,stockTotal-known)},
      {key:'low',label:'Low stock (1–5)',count:inventory.lowStockProducts},
      {key:'out',label:'Out of stock',count:inventory.outOfStockProducts},
    ],
    openOrders: stats.statusCounts.placed + stats.statusCounts.processing,
  };
}

export function readAdminPage(response, type, requestedPage, pageSize) {
  const orders = type === 'orders';
  const items = orders ? response?.orders : response?.products;
  const total = orders ? response?.totalOrders : response?.totalProducts;
  const totalPages = response?.totalPages;
  if (response?.success !== true || !Array.isArray(items) || !countValid(total) ||
      (totalPages !== Math.max(1,Math.ceil(total/pageSize)) && !(total===0&&totalPages===0)) ||
      response.currentPage !== requestedPage || items.length > pageSize ||
      items.length !== Math.min(pageSize,Math.max(0,total-(requestedPage-1)*pageSize)) ||
      !items.every(item=>idValid(item?._id) && (orders ? Array.isArray(item.orderItems) : typeof item.name === 'string')) ||
      new Set(items.map(item=>item._id)).size !== items.length) {
    throw new Error('The list changed while loading. Refresh to try again.');
  }
  return {items,total,totalPages:Math.max(1,totalPages),page:requestedPage};
}

// Unfiltered views always use server pagination. A literal search/stock filter
// scans the complete matching source only if it fits the bounded scan budget.
// Never silently count or return a truncated match set.
export async function readAdminList({fetchPage,type,page=1,filter=null,pageSize=ADMIN_PAGE_SIZE,signal}) {
  const load=async (p,size)=>{
    if(signal?.aborted) throw new Error('Request cancelled');
    return readAdminPage(await fetchPage(p,size,signal),type,p,size);
  };
  if (!filter) {
    const result=await load(page,pageSize);
    return page>result.totalPages ? load(result.totalPages,pageSize) : result;
  }
  const scanSize=50;
  const first=await load(1,scanSize);
  if(first.total>ADMIN_SCAN_LIMIT) throw Object.assign(new Error('Too many records for a complete search. Clear the search or filters and browse pages instead.'),{code:'SCAN_LIMIT'});
  const items=[...first.items];
  const ids=new Set(items.map(item=>item._id));
  for(let p=2;p<=first.totalPages;p++){
    const result=await load(p,scanSize);
    if(result.total!==first.total||result.totalPages!==first.totalPages||result.items.some(item=>ids.has(item._id))) throw new Error('The list changed while loading. Refresh to try again.');
    result.items.forEach(item=>ids.add(item._id));items.push(...result.items);
  }
  if(items.length!==first.total)throw new Error('The list changed while loading. Refresh to try again.');
  const matches=items.filter(filter), total=matches.length,totalPages=Math.max(1,Math.ceil(total/pageSize));
  const current=Math.min(page,totalPages);
  return {items:matches.slice((current-1)*pageSize,current*pageSize),total,totalPages,page:current};
}

export function productDraft(product) {
  return { name:product?.name??'',category:product?.category??'',priceRupees:product?.pricePaise!=null?String(product.pricePaise/100):'',
    stock:product?.stock!=null?String(product.stock):'0',imageUrl:product?.imageUrl??'',description:product?.description??'' };
}

export function validateProductDraft(draft, existing) {
  const fields={name:draft.name.trim(),category:draft.category.trim(),description:draft.description.trim(),imageUrl:draft.imageUrl.trim()};
  if (!fields.name||fields.name.length>200||!fields.category||fields.category.length>120||!fields.description||fields.description.length>2000)
    return {error:'Enter a product name, category and description within the displayed limits.'};
  if (!/^\d{1,13}(?:\.\d{1,2})?$/.test(draft.priceRupees))return {error:'Enter a price in rupees with at most two decimal places.'};
  const [whole,fraction='']=draft.priceRupees.split('.');
  const pricePaise=Number(whole)*100+Number(fraction.padEnd(2,'0'));
  if(!moneyValid(pricePaise)||pricePaise<100)return {error:'Price must be at least ₹1.00 and within the supported range.'};
  const stock=Number(draft.stock);
  if(!/^\d+$/.test(draft.stock)||!countValid(stock))return {error:'Stock must be a non-negative whole number.'};
  try{if(fields.imageUrl!==existing?.imageUrl){const url=new URL(fields.imageUrl);if(!['https:','http:'].includes(url.protocol)||url.username||url.password)throw new Error();}}
  catch{return {error:'Enter a valid HTTP or HTTPS product image URL.'};}
  const payload={...fields,pricePaise,stock};
  // Avoid inadvertently rewriting stock or other untouched fields.
  return {payload:existing?Object.fromEntries(Object.entries(payload).filter(([key,value])=>existing[key]!==value)):payload};
}

export function adminError(error, fallback='The request could not be completed. Try again.') {
  if(error?.code==='SCAN_LIMIT')return error.message;
  switch(error?.status){
    case 401:return 'Your session expired. Sign in again.';
    case 403:return 'Administrator access is required.';
    case 404:return 'This record is no longer available. Refresh the list.';
    case 400:case 409:case 422:return 'The server rejected this change. Check the current record and try again.';
    default:return fallback;
  }
}
export const adminOrderPresentation = orderPresentation;

// Group by Indian store calendar days, using order creation rather than an
// unavailable payment-settlement timestamp. No speculative dates or values.
const dayFormatter=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'});
const dayLabelFormatter=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short'});
function dayKey(value){
  const date=new Date(value);
  if(Number.isNaN(date.getTime()))throw new Error('Invalid order date');
  const parts=Object.fromEntries(dayFormatter.formatToParts(date).map(part=>[part.type,part.value]));
  return parts.year+'-'+parts.month+'-'+parts.day;
}
export function recentOrderBuckets(now=new Date()){
  const dates=Array.from({length:7},(_,i)=>new Date(now.getTime()-(6-i)*86400000));
  return dates.map(date=>({key:dayKey(date),label:dayLabelFormatter.format(date),orders:0,paidPaise:0}));
}
export async function readRecentOrderActivity(fetchPage,signal,now=new Date()){
  const buckets=recentOrderBuckets(now);
  const byDay=new Map(buckets.map(b=>[b.key,b]));
  let expectedTotal,seen=new Set(),complete=false,lastDay=null;
  for(let page=1;page<=ADMIN_SCAN_LIMIT/50;page++){
    if(signal?.aborted)throw new Error('Cancelled');
    const result=readAdminPage(await fetchPage(page,50,signal),'orders',page,50);
    if(expectedTotal!==undefined && result.total!==expectedTotal)throw new Error('Order list changed');
    expectedTotal=result.total;
    let older=false;
    for(const order of result.items){
      if(seen.has(order._id))throw new Error('Order list changed');
      seen.add(order._id);
      const key=dayKey(order.createdAt);
      if(lastDay && key>lastDay)throw new Error('Order list changed');
      lastDay=key;
      if(key<buckets[0].key){older=true;continue;}
      const bucket=byDay.get(key);
      if(!bucket)continue;
      bucket.orders++;
      if(order.paymentStatus==='paid'&&order.paymentMethod!=='demo'){
        if(!moneyValid(order.totalAmountPaise)||!moneyValid(bucket.paidPaise+order.totalAmountPaise))throw new Error('Order totals unavailable');
        bucket.paidPaise+=order.totalAmountPaise;
      }
    }
    if(older||page===result.totalPages){complete=true;break;}
  }
  if(!complete)throw Object.assign(new Error('Too many recent orders to compute a complete seven-day summary.'),{code:'SCAN_LIMIT'});
  return buckets;
}
