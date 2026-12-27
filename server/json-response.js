import {promisify} from 'node:util';
import {constants,gzip} from 'node:zlib';

const compress=promisify(gzip);
const minimumBytes=1024;

export async function sendJson(res,data){
 const req=res.req;
 res.vary('Accept-Encoding');
 // Wildcard-only clients keep the original representation.
 if(!req.acceptsEncodings().some(name=>name.toLowerCase()==='gzip')||
    req.acceptsEncodings('gzip','identity')!=='gzip')return res.json(data);

 const body=Buffer.from(JSON.stringify(data));
 res.type('json');
 if(body.length>=minimumBytes){
  const encoded=await compress(body,{level:constants.Z_BEST_SPEED});
  if(encoded.length<body.length)return res.set('Content-Encoding','gzip').send(encoded);
 }
 return res.send(body);
}
