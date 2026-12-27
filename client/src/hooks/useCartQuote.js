import { useEffect, useRef, useState } from 'react';
import { useFlashRefresh } from "../components/FlashSale";
import orderService from '../services/orderService';
import { cartRequest, parseCartQuote } from '../utils/cartCheckout';

// Quote is tied to cart identity and quantities, not saved price snapshots.
// Cancellation and request keys prevent stale responses after rapid edits.
export default function useCartQuote(items) {
  const request = cartRequest(items);
  const key = JSON.stringify(request);
  const [revision,setRevision] = useState(0);
  const [result,setResult] = useState(null);
  const generation = useRef({ key, number:0 });
  if (generation.current.key !== key) generation.current = { key, number:generation.current.number+1 };
  const currentKey = `${generation.current.number}:${revision}`;
  useEffect(() => {
    const payload = JSON.parse(key);
    if (!payload?.length) return;
    const controller = new AbortController();
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const response = await orderService.validateCart(payload,{signal:controller.signal});
        if (current) setResult({key:currentKey,status:'ready',quote:parseCartQuote(response,payload)});
      } catch {
        if (current && !controller.signal.aborted) setResult({key:currentKey,status:'error',quote:null});
      }
    },180);
    return () => { current=false; clearTimeout(timer); controller.abort(); };
  },[key,currentKey]);
  const state = request === null ? {status:'invalid',quote:null} : !request.length ? {status:'empty',quote:null} :
    result?.key === currentKey ? result : {status:'loading',quote:null};
  useFlashRefresh(result?.quote ? [...result.quote.lines.values()] : [], () => { if (state.status === "ready") setRevision(n=>n+1); });
  return {...state,refresh:()=>setRevision(n=>n+1)};
}
