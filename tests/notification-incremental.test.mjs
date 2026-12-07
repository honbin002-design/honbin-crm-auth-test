import test from 'node:test';
import assert from 'node:assert/strict';
import {notificationSource} from '../firebase-inapp-notifications.mjs';
const base=Date.UTC(2026,11,8,1),uid='member',t=n=>({toMillis:()=>n});
const group={id:'fixtureGroup',name:'測試群組',role:'EDITOR'};
const event=(id,at,revision)=>({id,data:()=>({kind:'ORDER_UPDATED',actorUid:'other',itemId:'order_'+id,changedAt:t(at),revision})});
test('periodic reads use a bounded overlap, retaining older items but replacing matching known data',async()=>{
 let calls=[],docs=[event('previous',base-900000,1)],fail=false;
 const mock={
  collection:(_,...path)=>path.at(-1),orderBy:(field,dir)=>({field,dir}),where:(field,op,value)=>({field,op,value}),
  limit:size=>({size}),query:(ref,...args)=>({ref,args}),
  getDocsFromServer:async({ref,args})=>{calls.push({ref,args});if(fail&&ref==='notificationEvents')throw Error('denied');return {docs:ref==='notificationEvents'?docs:[]};}
 };
 const api=notificationSource({db:{},sdk:mock,currentUid:()=>uid});
 assert.equal((await api.read([group],{now:base})).items.length,1);
 assert.equal(calls.filter(x=>x.args.some(a=>a.op==='>=')).length,0);
 docs=[event('new',base+290000,1)];calls=[];
 let r=await api.read([group],{now:base+300000});
 assert.deepEqual(r.items.map(x=>x.itemId),['order_new','order_previous']);assert.equal(calls.length,6);
 assert.equal(calls.filter(x=>x.args.some(a=>a.op==='>='&&a.value.getTime()===base-120000)).length,6);
 fail=true;r=await api.read([group],{now:base+600000});
 assert.equal(r.partial,true);assert.equal(r.items.length,0,'server-denied stream cannot reveal previous results');
 fail=false;calls=[];
 r=await api.read([group],{now:base+900000,full:true});
 assert.equal(r.items.length,1);assert.equal(calls.filter(x=>x.args.some(a=>a.op==='>=')).length,0);
 calls=[];r=await api.read([],{now:base+1000000});assert.equal(r.items.length,0);assert.equal(calls.length,0);
});
