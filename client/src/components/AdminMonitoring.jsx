import React from 'react';
import { Activity, AlertCircle, Clock3, Database, Layers3, Server, ShieldCheck, Zap } from 'lucide-react';
import { Badge, Surface } from '../design/primitives';
import { errorRate, groupLabel, monitorTime } from '../utils/monitoringPresentation';

const statusText = {reachable:'Reachable', unavailable:'Unavailable', disabled:'Not configured here', needs_setup:'Needs setup'};
const statusTone = {reachable:'success', unavailable:'danger', disabled:'neutral', needs_setup:'warning'};
const number = n => n.toLocaleString('en-IN');
const latency = n => n===null?'—':number(n)+' ms';
function Health({title,Icon,check,note}){
  return <Surface className="ss-admin-metric ss-monitor-health"><div className="ss-admin-metric-title"><span>{title}</span><span className="ss-admin-metric-icon"><Icon size={20}/></span></div>
    <Badge tone={statusTone[check.status]}>{statusText[check.status]}</Badge><p>{note}</p></Surface>;
}
function Stat({label,value,note,Icon}){
  return <Surface className="ss-admin-metric"><div className="ss-admin-metric-title"><span>{label}</span><span className="ss-admin-metric-icon"><Icon size={20}/></span></div><strong>{value}</strong><p>{note}</p></Surface>;
}
export default function AdminMonitoring({data}){
  const m=data.metrics;
  const peak=Math.max(1,...(m?.trend||[]).map(x=>x.requests));
  return <div className="ss-monitor">
    <div className="ss-monitor-meta"><span><ShieldCheck size={17}/> Administrator-only operational data</span><span>Checked {monitorTime(data.generatedAt,true)} IST</span></div>
    <div className="ss-monitor-health-grid">
      <Health title="MongoDB" Icon={Database} check={data.database} note={data.database.status==='reachable'?'Database ping · '+latency(data.database.latencyMs):'Database ping unavailable'}/>
      <Health title="Redis" Icon={Layers3} check={data.redis} note={data.redis.status==='reachable'?'Telemetry read succeeded':data.redis.status==='disabled'?'Production telemetry is isolated from previews and local development.':'Telemetry could not be retrieved'}/>
      <Health title="Background jobs" Icon={Server} check={data.queue} note={data.queue.status==='reachable'?'Recovery schedule verified · every 15 min':data.queue.status==='disabled'?'Queue disabled in this environment':data.queue.status==='needs_setup'?'Recovery schedule needs attention':'Schedule status could not be verified'}/>
    </div>
    {m===null?<Surface className="ss-admin-state"><Activity size={30}/><h2>{data.redis.status==='disabled'?'Telemetry is disabled here':'Telemetry temporarily unavailable'}</h2><p>{data.redis.status==='disabled'?'Live traffic metrics are collected only on the production backend.':'Store operations continue independently of monitoring. Refresh to try again.'}</p></Surface>:<>
      <div className="ss-monitor-section-heading"><div><h2>API activity</h2><p>Recorded requests · last 24 hours</p></div>{m.cappedHours>0&&<Badge tone="warning">{m.cappedHours} capped hour{m.cappedHours!==1?'s':''}</Badge>}</div>
      <div className="ss-admin-metrics">
        <Stat label="Recorded requests" value={number(m.requests)} note="Completed API responses" Icon={Activity}/>
        <Stat label="Server error rate" value={errorRate(m)} note={number(m.serverErrors)+' recorded HTTP 5xx responses'} Icon={AlertCircle}/>
        <Stat label="95th percentile latency" value={latency(m.p95Ms)} note={'Average · '+latency(m.avgMs)} Icon={Clock3}/>
        <Stat label="Payment failure reports" value={number(m.paymentFailureReports)} note="Authorized client reports · not unique failed orders" Icon={Zap}/>
      </div>
      <Surface className="ss-admin-chart ss-monitor-chart"><header><div><h2>Request activity by hour</h2><p>Recorded responses and server errors · IST</p></div><div className="ss-monitor-legend"><span><i/> Requests</span><span><i/> 5xx</span></div></header>
        {m.requests===0?<p className="ss-admin-state">No completed requests have been recorded yet. Browse the store and refresh in a moment.</p>:<div className="ss-monitor-scroll"><div className="ss-monitor-bars" aria-label="Hourly recorded request and server error counts">{m.trend.map((hour,i)=><div key={hour.hour} className="ss-monitor-hour" title={monitorTime(hour.hour,true)+': '+hour.requests+' requests, '+hour.serverErrors+' errors'+(hour.capped?' (capped)':'')}><div className="ss-monitor-bar-track"><div className="ss-monitor-bar" style={{height:(hour.requests/peak*100)+'%'}}><span style={{height:(hour.requests?hour.serverErrors/hour.requests*100:0)+'%'}}/></div></div><small>{i%6===0?monitorTime(hour.hour):''}</small></div>)}</div></div>}
        <p className="ss-admin-footnote">Last recorded {m.lastRecordedAt===null?'—':monitorTime(m.lastRecordedAt,true)+' IST'}. First 60 qualifying responses per UTC hour are retained; rates and percentiles describe recorded requests only, not total traffic. Monitoring reads are excluded.</p>
      </Surface>
      <Surface className="ss-admin-chart"><header><div><h2>API route groups</h2><p>Latency and HTTP outcomes</p></div></header><div className="ss-admin-table-scroll"><table className="ss-admin-table ss-monitor-table" aria-label="API group metrics"><thead><tr><th>Route group</th><th>Requests</th><th>4xx</th><th>5xx</th><th>p95</th></tr></thead><tbody>{m.routes.map(row=><tr key={row.group}><td>{groupLabel(row.group)}</td><td>{number(row.requests)}</td><td>{number(row.clientErrors)}</td><td>{number(row.serverErrors)}</td><td>{latency(row.p95Ms)}</td></tr>)}</tbody></table></div></Surface>
      <Surface className="ss-admin-chart"><header><div><h2>Recent recorded incidents</h2><p>HTTP server errors and authorized payment failure reports</p></div></header>
        {m.incidents.length===0?<p className="ss-monitor-empty">No incidents in the recorded window.</p>:<div className="ss-admin-breakdown">{m.incidents.map((event,i)=><div className="ss-monitor-incident" key={event.at+'-'+i}><Badge tone={event.paymentFailureReported?'warning':'danger'}>{event.paymentFailureReported?'Payment report':'HTTP '+event.status}</Badge><span>{groupLabel(event.group)}</span><small>{monitorTime(event.at,true)} IST · {latency(event.durationMs)}</small></div>)}</div>}
        <p className="ss-admin-footnote">This is best-effort operational telemetry, not an audit trail, payment settlement record or external uptime monitor. Vercel-level failures outside Express are not captured.</p>
      </Surface>
    </>}
  </div>;
}
