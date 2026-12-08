// Candidate: attach the selected alias and delivery unit to the source Lot row,
// without changing the original day document body or the ERP v1 export schema.
const PREFIX='crmLotV1_partsnap_',MAGIC='HONBIN_LOT_PART_SNAPSHOT_V1\n';
const ID=/^[A-Za-z0-9_-]{1,100}$/;
const STRING=/^[^\x00-\x1f\x7f\u2028\u2029]*$/u;
function safeText(v,max){return typeof v==='string'&&v.length<=max&&STRING.test(v);}
function validId(v){return typeof v==='string'&&ID.test(v);}
function validNullable(v){return v===null||validId(v);}
function date(d){return typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d);}
function guards(row,snap){
 if(!validId(row?.id)||!date(row.date)||!safeText(row.customer,120)||!row.customer.trim()||
  !safeText(row.product,120)||!row.product.trim()||!snap||
  !validId(snap.customerId)||!validNullable(snap.itemId)||!validNullable(snap.linkId)||
  !validNullable(snap.unitId)||!validNullable(snap.locationId)||
  (snap.linkId===null?snap.linkRev!==null||!snap.unitId||snap.customerPart!=='':!Number.isSafeInteger(snap.linkRev)||snap.linkRev<1||!snap.itemId||typeof snap.customerPart!=='string'||!snap.customerPart.trim())||
  !safeText(snap.customerName,120)||snap.customerName!==row.customer||
  !safeText(snap.internalCode,120)||snap.internalCode!==row.product||
  !safeText(snap.customerPart,120)||!safeText(snap.deliveryUnit,120)||
  !safeText(snap.vendorPart,120))throw Error('品號對照與原銷貨列不符，未儲存');
}
export const snapshotDocId=rowId=>{
 if(!validId(rowId))throw Error('銷貨來源編號不符');
 return PREFIX+rowId;
};
export function packSaleSnapshot(row,snap){
 guards(row,snap);
 const value={sourceRowId:row.id,sourceDate:row.date};
 for(const k of ['customerId','customerName','unitId','deliveryUnit','locationId','itemId','internalCode','customerPart','vendorPart','linkId','linkRev'])value[k]=snap[k];
 return MAGIC+JSON.stringify(value);
}
export function matchSaleSnapshot(row,{id,content}={}){
 if(typeof content!=='string'||!content.startsWith(MAGIC)||!validId(row?.id)||id!==snapshotDocId(row.id))return null;
 try{
  const parsed=JSON.parse(content.slice(MAGIC.length));
  if(parsed.sourceRowId!==row.id||parsed.sourceDate!==row.date)return null;
  return Object.freeze(JSON.parse(packSaleSnapshot(row,parsed).slice(MAGIC.length)));
 }catch{return null;}
}
// Called by a *single existing* Firestore transaction after all both-document
// reads have succeeded, rather than independently after a stock change.
export function stageSaleSnapshotWrite({tx,ref,reader,c,row,snapshot,timestamp}){
 if(!['ADMIN','EDITOR'].includes(c?.role))throw Error('沒有銷貨編輯權限');
 if(!validId(c.uid)||!validId(c.groupId)||ref.id!==snapshotDocId(row.id)||reader.metadata?.fromCache)throw Error('無法確認原銷貨對照');
 const title='銷貨品號與課別快照',content=packSaleSnapshot(row,snapshot);
 if(!reader.exists()){
  tx.set(ref,{ownerUid:c.uid,groupId:c.groupId,title,content,createdAt:timestamp,updatedAt:timestamp,version:1,deleted:false});
  return;
 }
 const original=reader.data();
 if(original.deleted||original.groupId!==c.groupId||!Number.isSafeInteger(original.version)||original.version<1)throw Error('既有銷貨對照無法核對');
 // This row's first recorded snapshot is deliberately immutable. An ordinary
 // Lot edit or a later change to the shared mapping never overwrites it.
 if(!matchSaleSnapshot(row,{id:ref.id,content:original.content}))throw Error('既有銷貨對照與原銷貨列不同，請先核對');
}

export function verifySelectedLink(state,snapshot){
 const issue=()=>Error('品號對照或課別已更新，請重新選取；原輸入仍保留。');
 if(snapshot.unitId){
  const u=state.units.find(x=>x.id===snapshot.unitId);
  if(!u||u.name!==snapshot.deliveryUnit||u.parentId!==snapshot.locationId)throw issue();
 }
 if(snapshot.linkId){
  const l=state.parts.find(x=>x.id===snapshot.linkId);
  if(!l||l.rev!==snapshot.linkRev||l.itemId!==snapshot.itemId||l.internalCode!==snapshot.internalCode||
   l.customerPart!==snapshot.customerPart||l.vendorPart!==snapshot.vendorPart||
   (l.unitId!==null&&l.unitId!==snapshot.unitId&&l.unitId!==snapshot.locationId))throw issue();
 }
 return true;
}
