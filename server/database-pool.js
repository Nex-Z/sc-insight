import pg from 'pg';
export function concurrencyLimit(max){
 let active=0;const waiting=[];
 const run=async work=>{if(active>=max)await new Promise(resolve=>waiting.push(resolve));else active++;
  try{return await work();}finally{const next=waiting.shift();if(next)next();else active--;}};
 run.state=()=>({active,waiting:waiting.length,max});return run;
}
export function acquisitionTransient(e){return /timeout exceeded when trying to connect|Connection terminated due to connection timeout/.test(e.message)||['ECONNRESET','ECONNREFUSED','ETIMEDOUT','57P03','53300'].includes(e.code);}
export function createDatabasePool({max=16,connectionTimeoutMillis=5000,slowMs=1000,retryDelay=150,log=entry=>console.warn('数据库:',JSON.stringify(entry)),...options}={}){
 const native=new pg.Pool({...options,max,connectionTimeoutMillis});
 const stats={acquireRetries:0,acquireFailures:0,slowAcquires:0,slowQueries:0,queryFailures:0};
 const state=()=>({max,total:native.totalCount,idle:native.idleCount,waiting:native.waitingCount,...stats});
 // Log operation names and SQLSTATE only; never SQL values, credentials or raw server errors.
 const report=(event,extra={})=>log({event,...extra,pool:state()});
 native.on('error',e=>report('idle_connection_error',{code:e.code||e.name}));
 async function connect(){
  const started=Date.now();let client;
  for(let attempt=0;attempt<2;attempt++)try{client=await native.connect();break;}catch(e){
   if(attempt===0&&acquisitionTransient(e)){stats.acquireRetries++;report('acquire_retry',{code:e.code||'POOL_TIMEOUT'});await new Promise(r=>setTimeout(r,retryDelay));continue;}
   stats.acquireFailures++;report('acquire_failed',{ms:Date.now()-started,code:e.code||e.name});e.databaseStage='acquire';throw e;
  }
  const ms=Date.now()-started;if(ms>=slowMs){stats.slowAcquires++;report('slow_acquire',{ms});}
  // Preserve the native release method and transaction affinity.
  return new Proxy(client,{get(target,key){
   if(key==='query')return async(...args)=>{const at=Date.now(),operation=String(typeof args[0]==='string'?args[0]:args[0]?.text||'').trim().split(/\s/)[0].toUpperCase();
    try{return await target.query(...args);}catch(e){stats.queryFailures++;report('query_failed',{operation,code:e.code||e.name,ms:Date.now()-at});e.databaseStage='query';throw e;}
    finally{const duration=Date.now()-at;if(duration>=slowMs){stats.slowQueries++;report('slow_query',{operation,ms:duration});}}
   };
   const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;
  }});
 }
 return {connect,async query(...args){const client=await connect();try{return await client.query(...args);}finally{client.release();}},end:()=>native.end(),options:native.options,state};
}
