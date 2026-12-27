// Render only the states the server actually records. Payment and fulfillment
// are independent: a completed demo never becomes a paid order.
export const ORDER_STAGES = ['placed', 'processing', 'shipped', 'delivered'];
const ORDER_LABELS = {placed:'Placed',processing:'Processing',shipped:'Shipped',delivered:'Delivered',cancelled:'Cancelled'};
const DEMO_LABELS = {card:'Card demo',netbanking:'Netbanking demo',wallet:'Wallet demo'};
export const ORDER_FILTERS = [
  {value:'all',label:'All orders'},
  {value:'active',label:'In progress'},
  {value:'payment',label:'Payment pending'},
  {value:'delivered',label:'Delivered'},
  {value:'cancelled',label:'Cancelled'},
];

export function orderPresentation(order) {
  const state = order?.orderStatus;
  const cancelled = state === 'cancelled';
  const step = ORDER_STAGES.indexOf(state);
  const known = step >= 0 || cancelled;
  const demo = order?.paymentMethod === 'demo';
  const razorpay = order?.paymentMethod === 'razorpay';
  const cod = order?.paymentMethod === 'cod';
  const paid = !demo && order?.paymentStatus === 'paid';
  const pending = ['pending','failed'].includes(order?.paymentStatus);
  const demoComplete = demo && order?.demoPaymentStatus === 'completed';
  const payable = known && !cancelled && razorpay && pending;
  const canSimulate = known && !cancelled && demo && pending && order?.demoPaymentStatus === 'not_started' &&
    Object.hasOwn(DEMO_LABELS,order?.demoPaymentMethod);
  const status = {label:Object.hasOwn(ORDER_LABELS,state)?ORDER_LABELS[state]:'Status unavailable',tone:cancelled?'danger':state==='delivered'?'success':step>=0?'brand':'neutral'};
  let payment = {label:'Payment status unavailable',tone:'neutral'};
  if(demo) payment = demoComplete?{label:'Demo completed · Not paid',tone:'brand'}:{label:'Demo · Not paid',tone:'neutral'};
  else if(paid) payment={label:'Paid',tone:'success'};
  else if(order?.paymentStatus==='failed') payment={label:'Payment failed',tone:'danger'};
  else if(order?.paymentStatus==='pending') payment=cod&&!cancelled&&state!=='delivered'?{label:'Pay on delivery',tone:'warning'}:{label:'Payment pending',tone:'warning'};
  let headline='Order details',description='The recorded order and payment details are shown below.';
  if(cancelled){
    headline='Order cancelled';
    description=paid?'Payment is recorded for this cancelled order. Check with support before taking further action.':'This order is cancelled. Do not make a payment.';
  }else if(demo){
    headline=demoComplete?'Demo simulation completed':'Order placed — demo payment';
    description='Simulation only. No money is transferred, and a demo is not a verified payment.';
  }else if(state==='delivered'){
    headline='Order delivered';description='The store has marked your order as delivered.';
  }else if(state==='shipped'){
    headline='Order shipped';description='The store has marked your order as shipped. No carrier tracking or delivery estimate is available here.';
  }else if(paid){
    headline=razorpay?'Payment verified — order confirmed':'Order confirmed';
    description='The server reports that your order is paid.';
  }else if(cod&&known){
    headline='Order placed — cash on delivery';description='Your order is placed. Pay in cash when it is delivered.';
  }else if(payable){
    headline='Order placed — payment pending';description='Use Razorpay Test Checkout to complete the payment, then check the recorded status.';
  }
  return {status,payment,headline,description,step,cancelled,demo,demoComplete,paid,razorpay,cod,payable,canSimulate,
    method:demo?DEMO_LABELS[order?.demoPaymentMethod]||'Demo payment':cod?'Cash on delivery':razorpay?'Razorpay Test Mode':'Payment method unavailable',
    verifiedGateway:razorpay&&paid,
    active:step>=0&&step<3};
}

export function matchesOrderFilter(order, filter) {
  const state=orderPresentation(order);
  switch(filter){
    case 'active':return state.active;
    case 'payment':return state.payable;
    case 'delivered':return order.orderStatus==='delivered';
    case 'cancelled':return state.cancelled;
    default:return true;
  }
}

export function filterOrders(orders, filter='all', query='') {
  const needle=String(query).trim().toLowerCase().replace(/^#\s*/,'');
  return orders.filter(order=>{
    if(!matchesOrderFilter(order,filter))return false;
    if(!needle)return true;
    return String(order._id||'').toLowerCase().includes(needle) ||
      (Array.isArray(order.orderItems)&&order.orderItems.some(item=>String(item.name||'').toLowerCase().includes(needle)));
  });
}

export function orderItemCount(order){
  return (Array.isArray(order?.orderItems)?order.orderItems:[]).reduce((count,item)=>count+(Number.isSafeInteger(item.quantity)&&item.quantity>0?item.quantity:0),0);
}

export function orderDate(value){
  if(!value)return 'Date unavailable';
  const date=new Date(value);
  return Number.isNaN(date.getTime())?'Date unavailable':new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short'}).format(date);
}

export function validateOrderPayload(response,id){
  const isOrder=order=>order&&typeof order._id==='string'&&/^[a-f0-9]{24}$/i.test(order._id)&&Array.isArray(order.orderItems);
  if(response?.success!==true)throw new Error('The order response could not be verified.');
  if(id){
    if(!isOrder(response.order)||response.order._id.toLowerCase()!==id.toLowerCase())throw new Error('The order response could not be verified.');
    return response.order;
  }
  if(!Array.isArray(response.orders)||!response.orders.every(isOrder))throw new Error('The order list could not be verified.');
  return response.orders;
}

// Require a genuine configured TEST checkout with the exact recorded order
// amount, identity and currency. No local placeholder or live key can open it.
export function validateGatewayInitialization(payment, order){
  if(!payment?.isConfigured||typeof payment.keyId!=='string'||!payment.keyId.startsWith('rzp_test_')||payment.keyId.toLowerCase().includes('placeholder'))
    throw new Error('Razorpay Test Mode credentials are not configured. Hosted checkout is unavailable.');
  if(typeof payment.razorpayOrderId!=='string'||!/^order_[a-zA-Z0-9]+$/.test(payment.razorpayOrderId)||payment.razorpayOrderId.startsWith('order_test_'))
    throw new Error('A valid hosted Razorpay Test Mode order was not received.');
  if(payment.orderId!==order._id||!Number.isSafeInteger(payment.amount)||payment.amount<=0||payment.amount!==order.totalAmountPaise||payment.currency!=='INR')
    throw new Error('Payment details do not match the recorded order. Refresh the order before retrying.');
  return payment;
}
