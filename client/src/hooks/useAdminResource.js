import { useEffect, useRef, useState } from 'react';

// One coherent result per query and refresh revision. Changes immediately
// invalidate stale rows and abort superseded reads.
export default function useAdminResource(key, loader, enabled=true) {
  const loadRef=useRef(loader);loadRef.current=loader;
  const [revision,setRevision]=useState(0);
  const [result,setResult]=useState({key:null,revision:-1,status:'loading'});
  useEffect(()=>{
    if(!enabled){setResult({key:null,revision:-1,status:'loading'});return;}
    const controller=new AbortController();
    const load=loadRef.current;
    setResult({key,revision,status:'loading'});
    Promise.resolve().then(()=>load(controller.signal)).then(data=>{
      if(!controller.signal.aborted)setResult({key,revision,status:'ready',data});
    }).catch(error=>{
      if(!controller.signal.aborted)setResult({key,revision,status:'error',error});
    });
    return ()=>controller.abort();
  },[key,revision,enabled]);
  return {...(enabled&&result.key===key&&result.revision===revision?result:{status:'loading'}),refresh:()=>setRevision(n=>n+1)};
}
