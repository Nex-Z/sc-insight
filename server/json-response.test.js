import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {get} from 'node:http';
import {gunzipSync} from 'node:zlib';
import express from 'express';
import {sendJson} from './json-response.js';

const state={models:Array.from({length:100},(_,id)=>({id,name:'主播'+id,online:true,viewers:id*17}))};
const expected=Buffer.from(JSON.stringify(state));
async function serve(t){
 const app=express();
 app.get('/state',(req,res)=>sendJson(res.vary('Origin'),state));
 app.get('/dashboard',(req,res)=>sendJson(res,{history:[]}));
 const server=app.listen(0,'127.0.0.1');
 await once(server,'listening');
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 return async(path,headers={},method='GET')=>{
  const request=get({hostname:'127.0.0.1',port:server.address().port,path,headers,method});
  const [response]=await once(request,'response');
  const chunks=[];
  for await(const chunk of response)chunks.push(chunk);
  return {status:response.statusCode,headers:response.headers,body:Buffer.concat(chunks)};
 };
}

test('large JSON uses fewer bytes and keeps conditional GET and HEAD semantics',async t=>{
 const read=await serve(t),accept={'Accept-Encoding':'br, gzip, deflate'};
 const {headers,body}=await read('/state',accept);
 assert.equal(headers['content-encoding'],'gzip');
 assert.match(headers['content-type'],/^application\/json; charset=utf-8$/i);
 assert.equal(headers.vary,'Origin, Accept-Encoding');
 assert.equal(Number(headers['content-length']),body.length);
 assert.ok(body.length<expected.length/2);
 assert.deepEqual(gunzipSync(body),expected);
 assert.ok(headers.etag);
 const unchanged=await read('/state',{...accept,'If-None-Match':headers.etag});
 assert.equal(unchanged.status,304);
 assert.equal(unchanged.body.length,0);
 assert.equal(unchanged.headers.vary,headers.vary);
 const head=await read('/state',accept,'HEAD');
 assert.equal(head.headers.etag,headers.etag);
 assert.equal(head.headers['content-length'],headers['content-length']);
 assert.equal(head.body.length,0);
});

test('small JSON and requests without an explicit preference for gzip stay uncompressed',async t=>{
 const read=await serve(t);
 for(const encoding of [null,'br','*','gzip;q=0, *;q=1','gzip;q=0.3, identity;q=1']){
  const {headers,body}=await read('/state',encoding?{'Accept-Encoding':encoding}:{});
  assert.equal(headers['content-encoding'],undefined);
  assert.equal(headers.vary,'Origin, Accept-Encoding');
  assert.deepEqual(body,expected);
 }
 const small=await read('/dashboard',{'Accept-Encoding':'gzip'});
 assert.equal(small.headers['content-encoding'],undefined);
 assert.deepEqual(JSON.parse(small.body),{history:[]});
});
