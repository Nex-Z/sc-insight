import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {connectLiveChat} from './live-chat.js';
import {business} from './business.js';

async function setup(proxy){
 const sockets=[],states=[];
 class Socket extends EventEmitter{
  constructor(url,options){
   super();assert.equal(business.getStore(),'chatLive');
   this.agent=options.agent.constructor.name;sockets.push(this);
  }
  send(){}
  terminate(){this.emit('close');}
 }
 const fetcher=async()=>Response.json({initialDynamic:{websocket:{url:'wss://example.stripchat.com',token:'test'}}});
 const stop=await connectLiveChat({name:'example',source_id:1},(k,d)=>{if(k==='connection')states.push(d.state);},{Socket,proxy,fetcher});
 return {stop,sockets,states};
}
test('failed direct handshake retries once without reporting a disconnect',async()=>{
 const {sockets,states,stop}=await setup('http://localhost:7890');
 sockets[0].emit('error',Error('offline'));
 sockets[0].emit('close');
 assert.deepEqual(sockets.map(s=>s.agent),['Agent','HttpsProxyAgent']);
 sockets[1].emit('message','{"id":2,"subscribe":{}}');
 stop();assert.deepEqual(states,['connected']);
});
test('no proxy on manual stop, disabled proxy or established stream close',async()=>{
 for(const action of ['stop','disabled','connected']){
  const {sockets,states,stop}=await setup(action==='disabled'?'':'http://localhost:7890');
  if(action==='connected')sockets[0].emit('message','{"id":2,"subscribe":{}}');
  if(action==='stop')stop();
  sockets[0].emit('close');
  assert.equal(sockets.length,1);
  assert.deepEqual(states,action==='stop'?[]:action==='disabled'?['error']:['connected','disconnected']);
 }
});
