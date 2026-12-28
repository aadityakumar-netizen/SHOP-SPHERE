import mongoose from 'mongoose';
import { monitoring } from '../services/monitoring.service.js';
import { jobConfig } from '../services/orderJobConfig.js';
import { createJobTransport } from '../services/orderJobs.service.js';

export function createMonitoringController({ store=monitoring, db=mongoose.connection, queueConfig=jobConfig,
  queueTransport=createJobTransport, clock=Date.now }={}) {
  return async (req,res) => {
    res.set('Cache-Control','private, no-store');
    const checkDatabase = async () => {
      const start = clock();
      try {
        if (db.readyState!==1) throw new Error('Disconnected');
        await db.db.command({ping:1},{timeoutMS:1500});
        return {status:'reachable', latencyMs:Math.max(0,clock()-start)};
      } catch { return {status:'unavailable', latencyMs:null}; }
    };
    const checkQueue = async () => {
      try {
        const config=queueConfig();
        if(!config)return {status:'disabled',recovery:'disabled'};
        const recovery=await queueTransport({config}).scheduleStatus();
        return {status:recovery==='unavailable'?'unavailable':recovery==='scheduled'?'reachable':'needs_setup',recovery};
      } catch { return {status:'unavailable',recovery:'unavailable'}; }
    };
    const [database, queue, redis] = await Promise.all([checkDatabase(),checkQueue(),Promise.resolve().then(()=>store.snapshot())
      .catch(()=>({status:'unavailable',metrics:null}))]);
    return res.json({ success:true, generatedAt:clock(), database, queue,
      redis:{status:redis.status}, metrics:redis.metrics });
  };
}
export const getMonitoring = createMonitoringController();
