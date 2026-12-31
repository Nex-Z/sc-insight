import {categories} from './business.js';
const columns=categories.map(k=>'biz_'+k.toLowerCase());
import express from 'express';

const localDate=new Intl.DateTimeFormat('sv-SE',{
 timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'
});
const validMonth=value=>typeof value==='string'&&/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(value);

export async function initTraffic(db){
 await db.query(`CREATE TABLE IF NOT EXISTS traffic_daily (
  traffic_day DATE NOT NULL, run_id UUID NOT NULL,
  last_sequence BIGINT NOT NULL CHECK(last_sequence>0),
  first_seen TIMESTAMPTZ NOT NULL, as_of TIMESTAMPTZ NOT NULL,
  direct_rx BIGINT NOT NULL CHECK(direct_rx>=0), direct_tx BIGINT NOT NULL CHECK(direct_tx>=0),
  proxy_rx BIGINT NOT NULL CHECK(proxy_rx>=0), proxy_tx BIGINT NOT NULL CHECK(proxy_tx>=0),
  PRIMARY KEY(traffic_day,run_id)
 )`);
 await db.query(`ALTER TABLE traffic_daily ${columns.map(c=>`ADD COLUMN IF NOT EXISTS ${c} BIGINT NOT NULL DEFAULT 0`).join(",")}`);
}

// A run submits deltas in order. A retry uses the original timestamp and
// sequence even if the previous write finished across a local day boundary.
export async function addTraffic(db,{runId,sequence,at,directRx,directTx,proxyRx,proxyTx,...detail}){
 const bytes=[directRx,directTx,proxyRx,proxyTx,...categories.map(k=>detail[k]??0)];
 if(!(at instanceof Date)||!Number.isFinite(at.getTime())||
    !Number.isSafeInteger(sequence)||sequence<1||bytes.some(n=>!Number.isSafeInteger(n)||n<0))
  throw new RangeError('无效的流量采样');
 await db.query(`INSERT INTO traffic_daily
  (traffic_day,run_id,last_sequence,first_seen,as_of,direct_rx,direct_tx,proxy_rx,proxy_tx,${columns.join(",")})
  VALUES ($1,$2,$3,$4,$4,$5,$6,$7,$8,${columns.map((_,i)=>"$"+(9+i)).join(",")})
  ON CONFLICT (traffic_day,run_id) DO UPDATE SET
   last_sequence=excluded.last_sequence,
   first_seen=least(traffic_daily.first_seen,excluded.first_seen),
   as_of=greatest(traffic_daily.as_of,excluded.as_of),
   direct_rx=traffic_daily.direct_rx+excluded.direct_rx,
   direct_tx=traffic_daily.direct_tx+excluded.direct_tx,
   proxy_rx=traffic_daily.proxy_rx+excluded.proxy_rx,
   proxy_tx=traffic_daily.proxy_tx+excluded.proxy_tx,
   ${columns.map(c=>c+"=traffic_daily."+c+"+excluded."+c).join(",")}
  WHERE excluded.last_sequence>traffic_daily.last_sequence`,
  [localDate.format(at),runId,sequence,at.toISOString(),...bytes]);
}

const totals=`min(first_seen) AS first_seen,max(as_of) AS as_of,
 sum(direct_rx) AS direct_rx,sum(direct_tx) AS direct_tx,
 sum(proxy_rx) AS proxy_rx,sum(proxy_tx) AS proxy_tx,
 ${columns.map(c=>"sum("+c+") AS "+c).join(",")}`;

export async function readTraffic(db,month,now=new Date()){
 const today=localDate.format(now);
 if(month===undefined)month=today.slice(0,7);
 if(!validMonth(month))throw new RangeError('月份格式应为 YYYY-MM');
 const first=month+'-01';
 const last=new Date(first+'T00:00:00Z');
 last.setUTCMonth(last.getUTCMonth()+1,0);
 // A single statement gives both series the same snapshot during a write.
 const {rows}=await db.query(`
  SELECT to_char(traffic_day,'YYYY-MM') AS period,${totals}
   FROM traffic_daily GROUP BY 1
  UNION ALL
  SELECT to_char(traffic_day,'YYYY-MM-DD') AS period,${totals}
   FROM traffic_daily WHERE traffic_day BETWEEN $1 AND $2 GROUP BY 1
  ORDER BY 1`,[first,last.toISOString().slice(0,10)]);
 let firstSeen=null,asOf=null;
 const days=[],months=[];
 for(const row of rows){
  const bytes={
   directRx:Number(row.direct_rx),directTx:Number(row.direct_tx),
   proxyRx:Number(row.proxy_rx),proxyTx:Number(row.proxy_tx)
  };
  const breakdown={};
  columns.forEach((c,i)=>{if(Number(row[c]))breakdown[categories[i]]=Number(row[c]);});
  if(Object.keys(breakdown).length)bytes.breakdown=breakdown;
  if(row.period.length===7){
   months.push({month:row.period,...bytes});
   const start=new Date(row.first_seen).toISOString(),end=new Date(row.as_of).toISOString();
   if(!firstSeen||start<firstSeen)firstSeen=start;
   if(!asOf||end>asOf)asOf=end;
  }else days.push({date:row.period,...bytes});
 }
 return {today,month,firstSeen,asOf,days,months};
}

export function makeTrafficRoutes(db){
 const router=express.Router();
 router.get('/traffic',async(req,res)=>{
  res.set('Cache-Control','no-store');
  const {month}=req.query;
  if(month!==undefined&&!validMonth(month))return res.status(400).json({error:'月份格式应为 YYYY-MM'});
  try{res.json(await readTraffic(db,month));}
  catch{res.status(503).json({error:'流量记录暂时无法读取，请稍后重试'});}
 });
 return router;
}
