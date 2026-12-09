import {saveDeliveryUnit,savePartLink} from './crm-part-links-model.mjs';

// A separate namespaced note per selected customer; ordinary notes and Lot documents
// do not share a key. This candidate is not loaded by production.
const PREFIX='crmLotV1_partmap_';
const FLAG='HONBIN_SHARED_PART_LINKS_V1\n';
const reader=new Set(['VIEWER','EDITOR','ADMIN']), writer=new Set(['EDITOR','ADMIN']);
const identifier=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,90}$/.test(x);
const bad=()=>Error('品號對照格式不符，未覆蓋原資料');
export const isPartLinksDoc=id=>typeof id==='string'&&id.startsWith(PREFIX);
export function partLinksDocId(customerId){
 if(!identifier(customerId))throw Error('未確認客戶編號');
 return PREFIX+customerId;
}
const empty=()=>({units:[],parts:[]});
const unitKeys=new Set(['id','rev','customerId','parentId','name','contact','address']);
const partKeys=new Set(['id','rev','customerId','unitId','itemId','internalCode','customerPart','vendorPart']);
const knownFields=(obj,keys)=>!!obj&&Object.keys(obj).every(k=>keys.has(k));
const visibleText=(x,max,optional=false)=>typeof x==='string'&&x.length<=max&&(optional||!!x.trim())&&!/[\x00-\x1f\x7f\u2028\u2029]/u.test(x);
export function dataRead(c,customerId,snap){
 if(snap.metadata?.fromCache)throw Error('目前無法核對已授權的伺服器資料');
 if(!snap.exists())return {rev:0,state:empty()};
 const n=snap.data();
 if(n?.groupId!==c.groupId||!Number.isSafeInteger(n.version)||n.version<1||n.deleted||typeof n.content!=='string'||!n.content.startsWith(FLAG))throw bad();
 let d;try{d=JSON.parse(n.content.slice(FLAG.length));}catch{throw bad();}
 if(d?.customerId!==customerId||!Array.isArray(d.units)||!Array.isArray(d.parts))throw bad();
 const uids=new Set(),pids=new Set();
 for(const row of d.units){
  if(!knownFields(row,unitKeys)||row.customerId!==customerId||!identifier(row.id)||uids.has(row.id)||!Number.isSafeInteger(row.rev)||row.rev<1||!visibleText(row.name,120)||!visibleText(row.contact,120,true)||!visibleText(row.address,240,true))throw bad();
  uids.add(row.id);
 }
 for(const row of d.units)if(row.parentId&&!d.units.some(parent=>parent.id===row.parentId&&!parent.parentId&&parent.id!==row.id))throw bad();
 for(const row of d.parts){
  if(!knownFields(row,partKeys)||row.customerId!==customerId||!identifier(row.id)||pids.has(row.id)||!identifier(row.itemId)||!Number.isSafeInteger(row.rev)||row.rev<1||row.unitId&&!uids.has(row.unitId)||!visibleText(row.internalCode,120)||!visibleText(row.customerPart,120)||!visibleText(row.vendorPart,120,true))throw bad();
  pids.add(row.id);
 }
 return {rev:n.version,state:{units:d.units,parts:d.parts}};
}
function dataPack(customerId,state){
 const payload=FLAG+JSON.stringify({customerId,units:state.units,parts:state.parts});
 if(payload.length>29000)throw Error('此客戶的對照已達容量上限，原本資料未變更');
 return payload;
}
export function partLinksStore({db,sdk,access,stillValid}){
 function guard(c,write){
  if(!c||!reader.has(c.role)||write&&!writer.has(c.role)||!identifier(c.groupId)||!identifier(c.uid)||!stillValid(c))throw Error('沒有目前記事簿的操作權限');
 }
 function ref(c,customerId){
  return sdk.doc(db,'groups',c.groupId,'notes',partLinksDocId(customerId));
 }
 async function read(customerId){
  const c=await access();guard(c,false);
  const snap=await sdk.getDocFromServer(ref(c,customerId));guard(c,false);
  return dataRead(c,customerId,snap);
 }
 async function save(kind,fields,expected=null){
  const c=await access();guard(c,true);
  if(kind!=='unit'&&kind!=='part')throw Error('無法辨識資料種類');
  const customerId=fields?.customerId,target=ref(c,customerId);
  return sdk.runTransaction(db,async tx=>{
   guard(c,true);const beforeSnap=await tx.get(target);guard(c,true);
   const before=dataRead(c,customerId,beforeSnap);
   const after=kind==='unit'?saveDeliveryUnit(before.state,fields,expected):savePartLink(before.state,fields,expected);
   const body=dataPack(customerId,after);
   const now=sdk.Timestamp.now(),title='共用品號對照與出貨單位';
   if(before.rev)tx.update(target,{title,content:body,updatedAt:now,version:before.rev+1});
   else tx.set(target,{ownerUid:c.uid,groupId:c.groupId,title,content:body,createdAt:now,updatedAt:now,version:1,deleted:false});
   return {rev:before.rev+1,state:after};
  });
 }
 async function addMissing(customerId,rows,{respectUnitAliases=false,adminOnly=false}={}){
  if(!Array.isArray(rows)||!rows.length||rows.length>100)throw Error('每批最多核對 100 筆。');
  const c=await access();guard(c,true);
  if(adminOnly&&c.role!=='ADMIN')throw Error('沒有批次帶入權限');
  const target=ref(c,customerId);
  const aliasKey=v=>String(v??'').normalize('NFKC').trim().toLocaleUpperCase('zh-TW');
  return sdk.runTransaction(db,async tx=>{
   guard(c,true);const snap=await tx.get(target);guard(c,true);
   const before=dataRead(c,customerId,snap);let after=before.state,added=0,skipped=0;
   for(const row of rows){
    if(row?.customerId!==customerId||row.unitId!==null)throw Error('只可帶入本客戶的共用對照。');
    if(after.parts.some(r=>r.id===row.id||(respectUnitAliases||r.unitId===null)&&aliasKey(r.customerPart)===aliasKey(row.customerPart))){skipped++;continue;}
    after=savePartLink(after,row,null);added++;
   }
   if(!added)return {rev:before.rev,state:after,added,skipped};
   const now=sdk.Timestamp.now(),title='共用品號對照與出貨單位',content=dataPack(customerId,after);
   if(before.rev)tx.update(target,{title,content,updatedAt:now,version:before.rev+1});
   else tx.set(target,{ownerUid:c.uid,groupId:c.groupId,title,content,createdAt:now,updatedAt:now,version:1,deleted:false});
   return {rev:before.rev+1,state:after,added,skipped};
  });
 }
 return Object.freeze({read,save,addMissing});
}
