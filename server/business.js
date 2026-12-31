import {AsyncLocalStorage} from 'node:async_hooks';
export const business=new AsyncLocalStorage();
export const categories=['collection','search','status','profile','room','chatApi','chatLive','video'];
export function classify({origin,path}){
 const host=new URL(origin).hostname;
 if(host.endsWith('.doppiocdn.net')||host.endsWith('.strpst.com'))return 'video';
 if(host!=='stripchat.com'&&host!=='zh.stripchat.com')return 'other';
 const route=path.split('?')[0];
 if(route==='/api/front/v2/models')return 'collection';
 if(route.includes('/models/search/'))return 'search';
 if(route.endsWith('/cam'))return 'status';
 if(route.endsWith('/chat')||route.endsWith('/initial-dynamic'))return 'chatApi';
 return route.startsWith('/api/')?'profile':'room';
}
