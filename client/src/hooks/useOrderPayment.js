import { useEffect, useRef, useState } from 'react';
import paymentService from '../services/paymentService';
import { loadRazorpay } from '../utils/loadRazorpay';
import { orderPresentation,validateGatewayInitialization } from '../utils/orderPresentation';

// A gateway operation belongs to the exact order and signed-in session that
// started it. UI callbacks are invalidated on unmount; verification may finish
// offscreen for the same account, but cannot use a switched account's token.
export default function useOrderPayment(order, ready, refresh){
  const active=useRef(false), operation=useRef(null);
  const [busy,setBusy]=useState('');
  const [notice,setNotice]=useState(null);
  useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
  const sessionMatches=op=>localStorage.getItem('shopsphere_token')===op.token;
  const current=op=>operation.current===op&&!op.settled;
  const show=(op,tone,title,message)=>{
    if(active.current&&current(op)&&sessionMatches(op))setNotice({tone,title,message});
  };
  function finish(op,tone,title,message){
    if(!current(op))return;
    show(op,tone,title,message);
    op.settled=true;
    operation.current=null;
    if(active.current&&sessionMatches(op)){
      setBusy('');
      refresh();
    }
  }
  function start(kind){
    if(!active.current||!ready||operation.current||!order)return null;
    const view=orderPresentation(order);
    if(kind==='demo'?!view.canSimulate:!view.payable)return null;
    const token=localStorage.getItem('shopsphere_token');
    if(!token)return null;
    const op={token,id:order._id,phase:'starting',settled:false};
    operation.current=op;
    setNotice(null);
    setBusy(kind==='demo'?'Completing simulation…':'Connecting to Razorpay…');
    return op;
  }
  async function completeDemo(){
    const op=start('demo');
    if(!op)return;
    try{
      const result=await paymentService.completeDemoPayment(op.id,order.demoPaymentMethod);
      if(!result.success||!result.demo)throw new Error('The simulation could not be confirmed.');
      finish(op,'success','Simulation request completed','No money was charged. The latest recorded order status is being refreshed.');
    }catch(error){
      finish(op,'warning','Simulation not confirmed',error.message||'Refresh your order before retrying.');
    }
  }
  async function openGateway(){
    const op=start('razorpay');
    if(!op)return;
    try{
      const payment=validateGatewayInitialization(await paymentService.createRazorpayOrder(op.id),order);
      if(!current(op)||!active.current||!sessionMatches(op)){op.settled=true;operation.current=null;return;}
      const Gateway=await loadRazorpay();
      if(!current(op)||!active.current||!sessionMatches(op)){op.settled=true;operation.current=null;return;}
      op.phase='modal';
      const gateway=new Gateway({
        key:payment.keyId,amount:payment.amount,currency:payment.currency,
        name:'ShopSphere',description:'Order #'+op.id.slice(-8),order_id:payment.razorpayOrderId,
        config:{display:{hide:[{method:'upi'}],preferences:{show_default_blocks:false},
          blocks:{other:{name:'Other Payment Methods',instruments:[{method:'card'},{method:'netbanking'},{method:'wallet'}]}},sequence:['block.other']}},
        prefill:{name:payment.customer?.name||'',email:payment.customer?.email||'',contact:payment.customer?.phone||''},
        theme:{color:'#0f766e'},
        handler:async response=>{
          // A genuine success callback may arrive immediately after dismissal.
          // Verify it once for the original session even if the modal has closed.
          if(op.verificationStarted||!sessionMatches(op))return;
          op.verificationStarted=true;
          op.phase='verifying';
          if(active.current&&current(op)){setBusy('Verifying payment…');setNotice(null);}
          try{
            const result=await paymentService.verifyPayment({orderId:op.id,razorpayOrderId:response.razorpay_order_id,razorpayPaymentId:response.razorpay_payment_id,razorpaySignature:response.razorpay_signature});
            if(!result.success)throw new Error(result.message||'The server could not verify your payment.');
            if(current(op))finish(op,'success','Verification accepted','The server accepted verification. Check the refreshed order status for the recorded payment.');
            else if(active.current&&sessionMatches(op))refresh();
          }catch(error){
            if(current(op))finish(op,'warning','Payment verification not confirmed',(error.message||'The server could not verify your payment.')+' Check your order and gateway status before retrying.');
            else if(active.current&&sessionMatches(op))refresh();
          }
        },
        modal:{ondismiss:()=>{
          if(!current(op)||op.phase==='verifying')return;
          finish(op,'warning','Checkout closed','The gateway was closed. Payment may still be confirmed later; check your order status before retrying.');
        }},
      });
      gateway.on('payment.failed',async response=>{
        if(!current(op)||op.phase!=='modal'||!sessionMatches(op))return;
        const error=response?.error||{};
        show(op,'warning','Payment attempt failed','The gateway reported a failed attempt. Close the checkout or retry inside the gateway.');
        try{
          const result=await paymentService.logPaymentFailure({orderId:op.id,razorpayOrderId:payment.razorpayOrderId,errorCode:error.code,errorDescription:error.description,errorSource:error.source,errorStep:error.step,errorReason:error.reason,razorpayPaymentId:error.metadata?.payment_id});
          if(op.phase==='modal'&&result?.sanitizedMessage)show(op,'warning','Payment attempt failed',result.sanitizedMessage);
        }catch{ /* Diagnostics must not block the checkout or expose raw details. */ }
      });
      setBusy('Checkout open…');
      gateway.open();
    }catch(error){
      finish(op,'warning','Unable to open payment',error.message||'Refresh your order before retrying.');
    }
  }
  return {busy,notice,completeDemo,openGateway};
}
