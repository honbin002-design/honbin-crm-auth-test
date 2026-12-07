import test from 'node:test';
import assert from 'node:assert/strict';
import {offlineAttachments} from '../crm-offline-attachments.mjs';
const mib=1024**2,makeCache=()=>{const data=new Map();return {data,
 match:async key=>data.get(typeof key==='string'?key:key.url)?.clone(),
 keys:async()=>[...data.keys()].map(url=>({url})),put:async(k,r)=>{data.set(k,r.clone())},
 delete:async k=>data.delete(typeof k==='string'?k:k.url)}};
const link=(account,group,file,size)=>'https://crm.invalid/honbin/_local_preview_/'+encodeURIComponent(JSON.stringify([account,'SHARED',group,file,size]));
const args=(account,group,file,size,assertFn=()=>true)=>({account,key:link(account,group,file,size),mime:'application/pdf',blob:new Blob([new Uint8Array(size)],{type:'application/pdf'}),assert:assertFn});
test('save original 20 MB file with no extra fetch; wrong account, mode, blob bytes, and type rejected',async()=>{
 const cache=makeCache(),store=offlineAttachments({caches:{open:async()=>cache}});
 const input=args('A','Group1','FileOriginal',20*mib);assert.equal(await store.put(input),true);
 assert.equal((await store.read(input)).size,20*mib);
 assert.equal(await store.read({...input,account:'B'}),null);
 assert.equal(await store.read({...input,assert:()=>false}),null);
 assert.equal(await store.put({...input,key:input.key.replace('SHARED','PRIVATE')}),false);
 assert.equal(await store.put({...input,blob:new Blob(['different'],{type:'application/pdf'})}),false);
 assert.equal(await store.put({...input,mime:'text/plain'}),false);
});
test('low quota and failed writes leave older files; budget evicts only matching account',async()=>{
 const cache=makeCache(),api={open:async()=>cache},estimate=async()=>({usage:93*mib,quota:100*mib});
 const a=args('A','Group1','OldA',4*mib),b=args('B','Group1','OldB',4*mib),next=args('A','Group2','Fresh',5*mib);
 const store=offlineAttachments({caches:api,accountBudget:8*mib});await store.put(a);await store.put(b);
 assert.equal(await offlineAttachments({caches:api,estimate}).put(next),false);
 assert.equal(cache.data.size,2);
 const bad={...cache,put:async()=>{throw Error('QuotaExceeded')}};
 assert.equal(await offlineAttachments({caches:{open:async()=>bad},accountBudget:8*mib}).put(next),false);
 assert.equal(cache.data.size,2);
 assert.equal(await store.put(next),true);
 assert.equal(await store.read(a),null);assert.equal((await store.read(b)).size,4*mib);assert.equal((await store.read(next)).size,5*mib);
});
test('delayed cache result cannot cross account switch',async()=>{
 const cache=makeCache(),base=offlineAttachments({caches:{open:async()=>cache}}),input=args('A','Group1','Foo',1);
 assert.equal(await base.put(input),true);
 let active=true;const interrupted={...cache,match:async k=>{const value=await cache.match(k);active=false;return value}};
 assert.equal(await offlineAttachments({caches:{open:async()=>interrupted}}).read({...input,assert:()=>active}),null);
});
