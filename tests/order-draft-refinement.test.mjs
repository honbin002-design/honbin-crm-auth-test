import test from 'node:test';
import assert from 'node:assert/strict';
import {orderDrafts,orderDraftFields} from '../crm-order-drafts.mjs';
import {orderService,normalizeOrder} from '../orders-v1-service.mjs';
const input={productName:'SYN-01',specification:'',quantity:5,unit:'KG',supplierName:'合成',status:'PENDING',requesterUid:'MemberA',arrivedQuantity:0};
test('account/group drafts persist; unknown create receipt cannot be overwritten or cleared with another ID',()=>{
 let uid='MemberA';const m=new Map(),storage={getItem:k=>m.get(k),setItem:(k,v)=>m.set(k,v)};
 const client=()=>orderDrafts({storage,currentUid:()=>uid,maxGroups:1});
 const draft=orderDraftFields({productName:'SYN-01',future:'blocked'},[{productName:'P2',quantity:'',somethingElse:'PRIVATE_NOT_STORED'}]);
 assert.equal(client().save('Group1',draft),true);assert.deepEqual(client().read('Group1'),draft);assert.equal(client().save('Group2',draft),false);
 const p={id:'FixedOrder',payload:normalizeOrder(input)};
 assert.equal(client().save('Group1',draft,p),true);assert.deepEqual(client().read('Group1').pending,p);
 assert.equal(client().save('Group1',draft),false);assert.equal(client().remove('Group1'),false);
 assert.equal(client().remove('Group1',{confirmed:true,expectedId:'WrongId'}),false);
 uid='MemberB';assert.equal(client().read('Group1'),null);assert.equal(client().read('Group2'),null);
 uid='MemberA';assert.equal(client().remove('Group1',{confirmed:true,expectedId:'FixedOrder'}),true);
});
test('lost ACK can resolve original create after another member changes the order; never writes a duplicate',async()=>{
 let reads=0,writes=0,same=true,cached=false;
 const saved=normalizeOrder(input),snap=data=>({exists:()=>true,data:()=>data,metadata:{fromCache:cached}});
 const sdk={collection:(...parts)=>parts,doc:(...parts)=>({id:parts.at(-1)}),serverTimestamp:()=>0,
  runTransaction:async()=>{writes++;throw Error('UNEXPECTED_WRITE')},
  getDocFromServer:async()=>{reads++;return snap({revision:2,createdBy:'MemberA',details:{...saved,quantity:6}})},
  getDocsFromServer:async()=>{reads++;return {metadata:{fromCache:false},docs:[snap({kind:'CREATE',actorUid:'MemberA',orderId:'FixedOrder',after:same?saved:{...saved,quantity:10}})]}},
  query:(...args)=>args,orderBy:()=>{},limit:()=>{},startAfter:()=>{},where:()=>{}};
 const service=orderService({db:{},sdk,currentUid:()=> 'MemberA'});
 assert.equal(await service.create('Group1',input,{createId:'FixedOrder',retry:true}),'FixedOrder');
 assert.equal(reads,2);assert.equal(writes,0);
 same=false;await assert.rejects(service.create('Group1',input,{createId:'FixedOrder',retry:true}),/RECEIPT_MISMATCH/);
 cached=true;await assert.rejects(service.create('Group1',input,{createId:'FixedOrder',retry:true}),/CONFIRMATION_REQUIRED/);
 assert.equal(writes,0);
});
