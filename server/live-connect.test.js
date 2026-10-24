import test from 'node:test';
import assert from 'node:assert/strict';
import {connectLive} from '../src/live-connect.js';
import {liveFailure} from './live-errors.js';
test('initial connection retries transient failures and succeeds without extra sessions',async()=>{
 let calls=0;const waits=[];
 const session=await connectLive(1,{wait:async ms=>waits.push(ms),fetcher:async()=>{calls++;if(calls===1)throw new TypeError('fetch failed');return calls===2?Response.json({error:'upstream',retryable:true},{status:502}):Response.json({id:'ready'},{status:201});}});
 assert.equal(session.id,'ready');assert.equal(calls,3);assert.deepEqual(waits,[1000,2000]);
});
test('initial connection stops after five attempts or a confirmed terminal response',async()=>{
 for(const [status,retryable,expected] of [[502,true,5],[409,false,1],[429,undefined,1]]){
  let calls=0;await assert.rejects(connectLive(1,{wait:async()=>{},fetcher:async()=>{calls++;return Response.json({error:'failure',retryable},{status});}}),/failure/);assert.equal(calls,expected);
 }
});
test('leaving the player cancels pending connection retries',async()=>{
 const abort=new AbortController();let calls=0;
 await assert.rejects(connectLive(1,{signal:abort.signal,onStatus:s=>{if(s.includes('即将'))abort.abort();},fetcher:async()=>{calls++;return Response.json({retryable:true},{status:502});}}),{name:'AbortError'});assert.equal(calls,1);
});
test('network and media errors are not mislabeled as offline',()=>{
 assert.equal(liveFailure(new Error('fetch failed'),'source').retryable,true);
 assert.equal(liveFailure({stage:'probe'},'source').code,'LIVE_PROBE_FAILED');
 assert.equal(liveFailure({code:'ROOM_NOT_PUBLIC'},'source').retryable,false);
 assert.equal(liveFailure({code:'SOURCE_IDENTITY'},'source').retryable,false);
 assert.equal(liveFailure(new Error(),'database').status,503);
});
