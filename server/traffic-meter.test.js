import {EventEmitter,once} from 'node:events';
import {createConnection,createServer} from 'node:net';
import assert from 'node:assert/strict';
import test from 'node:test';
import {createTrafficMeter} from './traffic-meter.js';
import {trafficWriter,startTraffic} from './traffic.js';

const empty={directRx:0,directTx:0,proxyRx:0,proxyTx:0};
function fixture(env={}){
 const bus=new EventEmitter();
 const meter=createTrafficMeter({env,source:{
  subscribe:fn=>bus.on('client',fn),unsubscribe:fn=>bus.off('client',fn)
 }});
 function open(host,port=443,address='192.0.2.1',extra={}){
  const socket=Object.assign(new EventEmitter(),{remotePort:port,remoteAddress:address,bytesRead:0,bytesWritten:0},extra);
  bus.emit('client',{socket});
  if(host)socket.emit('lookup',null,address,4,host);
  socket.emit('connect');
  return socket;
 }
 return {open,meter,bus};
}

test('local services, unrelated domains and lookalikes do not count',()=>{
 const {open,meter}=fixture();
 for(const socket of [open('db',5432),open(null,3010,'127.0.0.1'),open('fake-stripchat.com'),
  open('stripchat.com.example.org'),open('cdn.example.org')]){
  socket.bytesRead=400;
  socket.emit('close');
 }
 assert.deepEqual(meter.stop(),empty);
});

test('real outgoing TCP socket reports exactly its own bytes after close',async t=>{
 const server=createServer(socket=>socket.on('data',()=>socket.end('pong!')));
 server.listen(0,'127.0.0.1');
 t.after(()=>server.close());
 await once(server,'listening');
 const {port}=server.address();
 const meter=createTrafficMeter({env:{HTTP_PROXY:'http://127.0.0.1:'+port}});
 t.after(()=>meter.stop());
 const socket=createConnection(port,'127.0.0.1');
 socket.resume();
 socket.write('ping');
 await once(socket,'close');
 assert.deepEqual(meter.sample(),{...empty,proxyTx:4,proxyRx:5});
 assert.deepEqual(meter.sample(),empty);
});

test('midnight flush closes the old Beijing day before starting the new one',async t=>{
 const midnight=Date.parse('2026-12-31T16:00:00Z');
 t.mock.timers.enable({apis:['Date','setTimeout'],now:midnight-5000});
 const saved=[];
 const stop=await startTraffic({query:async(_,args)=>{if(args)saved.push(args);}});
 t.mock.timers.tick(5000);
 await stop();
 assert.deepEqual(saved.map(args=>args[0]),['2026-12-31','2026-12-31','2027-01-01']);
 assert.equal(saved[1][3],'2026-12-31T15:59:59.999Z');
 assert.equal(saved[2][3],'2026-12-31T16:00:00.000Z');
});

test('live connections only add deltas and the final close counts once',()=>{
 const {open,meter,bus}=fixture();
 const tls={bytesRead:4050,bytesWritten:800};
 const cdn=open('media.doppiocdn.net',443,undefined,{_handle:{_parent:tls},bytesRead:3900});
 const ws=open(null,443,undefined,{servername:'ws.stripchat.com',bytesRead:20});
 assert.deepEqual(meter.sample(),{...empty,directRx:4070,directTx:800});
 assert.deepEqual(meter.sample(),empty);
 tls.bytesWritten+=10;
 cdn.emit('close');
 ws.bytesRead+=400;
 const img=open('static-proxy.strpst.com');
 img.bytesRead=8300;
 img.emit('close');
 assert.deepEqual(meter.stop(),{...empty,directRx:8700,directTx:10});
 assert.equal(bus.listenerCount('client'),0);
 ws.emit('close');
 assert.deepEqual(meter.sample(),empty);
});

test('only the outer proxy connection counts, including local and IPv6 proxies, even after settings change',()=>{
 const env={HTTPS_PROXY:'http://my-proxy:7890'};
 const {open,meter}=fixture(env);
 const first=open('my-proxy',7890,undefined,{servername:'stripchat.com'});
 env.HTTPS_PROXY='https://[::1]';
 const second=open(null,443,'::1');
 delete env.HTTPS_PROXY;
 for(const socket of [first,second]){
  socket.bytesRead=210;
  socket.bytesWritten=90;
  socket.emit('close');
 }
 open('my-proxy',7890).bytesRead=300;
 open('stripchat.com').bytesRead=500;
 assert.deepEqual(meter.stop(),{...empty,directRx:500,proxyRx:420,proxyTx:180});
});

test('failed flush retries the same delta and keeps new bytes split by local day',async()=>{
 const calls=[];
 const write=trafficWriter(async entry=>{
  calls.push({...entry});
  if(calls.length<4)throw Error('lost reply');
 });
 const submit=(second,proxyRx)=>write(new Date(Date.parse('2026-12-31T16:00:00Z')+second*1000),{...empty,proxyRx});
 await assert.rejects(submit(-45,3));
 await assert.rejects(submit(-30,5));
 await assert.rejects(submit(-15,7));
 await submit(0,9);
 for(const call of calls.slice(1,4))assert.deepEqual(call,calls[0]);
 assert.deepEqual(calls.slice(3).map(e=>[e.sequence,e.proxyRx]),[[1,3],[2,12],[3,9]]);
 assert.equal(new Set(calls.map(c=>c.runId)).size,1);
});

test('slow writes are serialized and coalesce only unsent samples',async()=>{
 let resume;
 const hold=new Promise(resolve=>resume=resolve),saved=[];
 const write=trafficWriter(async entry=>{saved.push(entry);await hold;});
 const pending=[10,20,30].map(directTx=>write(new Date('2026-12-01T00:00:00Z'),{...empty,directTx}));
 assert.equal(saved.length,1);
 resume();
 await Promise.all(pending);
 assert.deepEqual(saved.map(e=>e.directTx),[10,50]);
});
