import { useCallback, useEffect, useRef, useState } from 'react';
import { projectDeadline } from "../utils/flashSale";
import orderService from '../services/orderService';
import { validateOrderPayload } from '../utils/orderPresentation';

// Each protected order screen is keyed by user and order identity. Cancel
// stale reads on navigation/refresh and never show an old order after a switch.
export default function useOrderResource(id=null){
  const [version,setVersion]=useState(0);
  const generation=useRef(0);
  const [result,setResult]=useState({status:'loading',data:null,error:null});
  const refresh=useCallback(()=>{
    generation.current+=1;
    setResult(previous=>({...previous,status:previous.data?'refreshing':'loading',error:null}));
    setVersion(n=>n+1);
  },[]);
  useEffect(()=>{
    const controller=new AbortController();
    let active=true;
    const epoch=generation.current;
    const load=async()=>{
      try{
        const response=id?await orderService.getOrderById(id,{signal:controller.signal}):await orderService.getMyOrders({signal:controller.signal});
        const data=validateOrderPayload(response,id);
        if(id && data?.reservationExpiresAt) data.reservationDeadline=projectDeadline(data.reservationExpiresAt,response.serverTime);
        if(active&&epoch===generation.current)setResult({status:'ready',data,error:null});
      }catch(err){
        if(active&&epoch===generation.current&&!controller.signal.aborted)setResult(previous=>({
          status:'error',
          // Permission/not-found errors must never leave a protected snapshot visible.
          data:[400,401,403,404].includes(err.status)?null:previous.data,
          error:err.message||'Unable to load order information.',
        }));
      }
    };
    load();
    return()=>{active=false;controller.abort();};
  },[id,version]);
  return {...result,refresh};
}
