// Order service v1: explicit Firestore transactions, immutable per-change history.
// Importing this module performs no network requests or writes.
const DATE=/^\d{4}-\d{2}-\d{2}$/;
const ID=/^[A-Za-z0-9_-]{1,150}$/;
const FIELDS=['productName','specification','quantity','unit','supplierName','requesterUid',
 'orderedByUid','orderDate','dueDate','arrivedQuantity','status','note','lineItems'];
const STATUS=['PENDING','ORDERED','PARTIAL','RECEIVED'];
const str=(v,max=300)=>String(v??'').trim().slice(0,max);
const validId=(v)=>typeof v==='string'&&ID.test(v);
const date=(v)=>{if(v==='')return true;if(!DATE.test(v))return false;
 const d=new Date(v+'T12:00:00Z');return !Number.isNaN(d.valueOf())&&d.toISOString().slice(0,10)===v;};
const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
const same=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
export const orderStatusLabels=Object.freeze({PENDING:'待訂貨',ORDERED:'已訂貨',
 PARTIAL:'部分到貨',RECEIVED:'已完成'});
export const orderExtraLines=details=>Array.isArray(details?.lineItems)?details.lineItems.filter(line=>
 line&&typeof line==='object'&&typeof line.productName==='string'&&typeof line.specification==='string'&&
 typeof line.quantity==='number'&&typeof line.unit==='string'&&typeof line.arrivedQuantity==='number'):[];
export const orderLines=details=>[{productName:details.productName,specification:details.specification,
 quantity:details.quantity,unit:details.unit,arrivedQuantity:details.arrivedQuantity},...orderExtraLines(details)];
export function normalizeOrder(input){
 const d={
  productName:str(input.productName,120),specification:str(input.specification,200),
  quantity:Number(input.quantity),unit:str(input.unit,20),
  supplierName:str(input.supplierName,120),
  requesterUid:str(input.requesterUid,150),
  orderedByUid:str(input.orderedByUid,150),
  orderDate:str(input.orderDate,10),dueDate:str(input.dueDate,10),
  arrivedQuantity:Number(input.arrivedQuantity??0),
  status:str(input.status,20),note:str(input.note,2000)
 };
 if(Object.hasOwn(input,'lineItems')){
  if(!Array.isArray(input.lineItems)||input.lineItems.length>9)throw Error('INVALID_ORDER_LINES');
  d.lineItems=input.lineItems.map(line=>({productName:str(line?.productName,120),
   specification:str(line?.specification,200),quantity:Number(line?.quantity),
   unit:str(line?.unit,20),arrivedQuantity:Number(line?.arrivedQuantity??0)}));
  if(d.lineItems.some(line=>!line.productName||!line.unit||!Number.isFinite(line.quantity)||
   line.quantity<=0||!Number.isFinite(line.arrivedQuantity)||line.arrivedQuantity<0||
   line.arrivedQuantity>line.quantity))throw Error('INVALID_ORDER_LINES');
 }
 if(!d.productName||!d.unit||!d.supplierName||!Number.isFinite(d.quantity)||
  d.quantity<=0||!Number.isFinite(d.arrivedQuantity)||d.arrivedQuantity<0||
  d.arrivedQuantity>d.quantity||!STATUS.includes(d.status)||
  !date(d.orderDate)||!date(d.dueDate)||
  (d.requesterUid&&!validId(d.requesterUid))||
  (d.orderedByUid&&!validId(d.orderedByUid)))throw Error('INVALID_ORDER_FIELDS');
 const lines=orderLines(d),anyArrived=lines.some(line=>line.arrivedQuantity>0),
  allReceived=lines.every(line=>line.arrivedQuantity===line.quantity);
 if(d.status==='RECEIVED'&&!allReceived)throw Error('RECEIVED_REQUIRES_FULL_QUANTITY');
 if(d.status==='PARTIAL'&&(!anyArrived||allReceived))throw Error('PARTIAL_REQUIRES_PARTIAL_QUANTITY');
 if((d.status==='PENDING'||d.status==='ORDERED')&&anyArrived)
  throw Error('ARRIVED_QUANTITY_REQUIRES_PARTIAL_OR_RECEIVED');
 if(d.status!=='PENDING'&&(!d.orderDate||!d.orderedByUid))
  throw Error('ORDERED_REQUIRES_DATE_AND_ACTOR');
 if(d.status==='PENDING'&&(d.orderDate||d.orderedByUid))
  throw Error('PENDING_CANNOT_BE_ORDERED');
 return d;
}
export function orderChangeSummary(before,after){
 return FIELDS.filter(k=>!same(before?.[k],after?.[k]))
  .map(field=>({field,before:before?.[field]??null,after:after[field]}));
}
export function orderService({db,sdk,currentUid}){
 const {collection,doc,runTransaction,serverTimestamp,getDocsFromServer,
  query,orderBy,limit,startAfter,where}=sdk||{};
 if(!db||typeof currentUid!=='function'||
  ![collection,doc,runTransaction,serverTimestamp,getDocsFromServer,query,orderBy,limit,startAfter,where]
   .every(x=>typeof x==='function'))throw Error('ORDER_SDK_REQUIRED');
 const actor=()=>{const uid=currentUid();if(!validId(uid))throw Error('AUTH_REQUIRED');return uid};
 const orders=groupId=>{if(!validId(groupId))throw Error('INVALID_GROUP');return collection(db,'groups',groupId,'orders')};
 const orderRef=(groupId,orderId)=>{if(!validId(orderId))throw Error('INVALID_ORDER_ID');return doc(orders(groupId),orderId)};
 const history=(groupId,orderId)=>collection(orderRef(groupId,orderId),'history');
 function newId(groupId){actor();return doc(orders(groupId)).id;}
 async function create(groupId,input,{createId=null,retry=false}={}){
  const uid=actor(),details=normalizeOrder({...input,requesterUid:uid,
   orderedByUid:input?.status==='PENDING'?'':(input?.orderedByUid?uid:'')}),ref=createId?orderRef(groupId,createId):doc(orders(groupId));
  if(retry&&createId){
   if(typeof sdk.getDocFromServer!=='function')throw Error('ORDER_CONFIRMATION_REQUIRED');
   const previous=await sdk.getDocFromServer(ref);
   if(actor()!==uid)throw Error('ACCOUNT_CHANGED');
   if(previous?.metadata?.fromCache)throw Error('ORDER_CONFIRMATION_REQUIRED');
   if(previous.exists()){
    const prior=previous.data();
    if(prior.createdBy===uid&&prior.revision===1&&same(prior.details,details))return ref.id;
    if(prior.createdBy!==uid)throw Error('ORDER_RECEIPT_MISMATCH');
    const original=await getDocsFromServer(query(history(groupId,ref.id),where('revision','==',1),limit(2)));
    if(actor()!==uid)throw Error('ACCOUNT_CHANGED');
    const matching=original?.docs?.length===1&&original.docs[0].data();
    if(original?.metadata?.fromCache||matching?.kind!=='CREATE'||matching.actorUid!==uid||matching.orderId!==ref.id||!same(matching.after,details))throw Error('ORDER_RECEIPT_MISMATCH');
    return ref.id;
   }
  }
  const audit=doc(history(groupId,ref.id));
  const notice=doc(db,'groups',groupId,'notificationEvents',audit.id);
  try{await runTransaction(db,async tx=>{
   if(actor()!==uid)throw Error('ACCOUNT_CHANGED');
   tx.set(ref,{details,isCompleted:details.status==='RECEIVED',revision:1,createdBy:uid,createdAt:serverTimestamp(),
    updatedBy:uid,updatedAt:serverTimestamp(),lastAuditId:audit.id});
   tx.set(audit,{orderId:ref.id,revision:1,actorUid:uid,changedAt:serverTimestamp(),
    kind:'CREATE',before:{},after:details});
   tx.set(notice,{kind:'ORDER_CREATED',itemId:ref.id,revision:1,
    actorUid:uid,changedAt:serverTimestamp()});
  });}catch(error){
   // No extra read on success. For a caller-retained ID, verify a failed
   // retry from the server without overwriting a newer or different order.
   if(!createId||typeof sdk.getDocFromServer!=='function'||currentUid()!==uid)throw error;
   const snap=await sdk.getDocFromServer(ref).catch(()=>null);
   if(currentUid()!==uid)throw Error('ACCOUNT_CHANGED');
   const prior=snap?.exists()?snap.data():null;
   if(prior?.createdBy!==uid||prior.revision!==1||!same(prior.details,details))throw error;
  }
  return ref.id;
 }
 async function update(groupId,orderId,patch,expectedRevision,{withDetails=false}={}){
  const uid=actor(),ref=orderRef(groupId,orderId),audit=doc(history(groupId,orderId));
  const notice=doc(db,'groups',groupId,'notificationEvents',audit.id);
  if(!Number.isSafeInteger(expectedRevision)||expectedRevision<1)throw Error('REVISION_REQUIRED');
  return runTransaction(db,async tx=>{
   const snap=await tx.get(ref);
   if(actor()!==uid)throw Error('ACCOUNT_CHANGED');
   if(!snap.exists())throw Error('ORDER_NOT_FOUND');
   const previous=snap.data();
   if(previous.revision!==expectedRevision)throw Error('ORDER_CHANGED_RELOAD');
   if(!patch||typeof patch!=='object'||Array.isArray(patch)||
    Object.keys(patch).some(k=>!FIELDS.includes(k)))throw Error('INVALID_PATCH');
   const merged={...previous.details,...patch,requesterUid:previous.details.requesterUid};
   // The ordering actor cannot be forged or reassigned by editing a form.
   if(merged.status==='PENDING')merged.orderedByUid='';
   else if(!previous.details.orderedByUid&&merged.orderedByUid)merged.orderedByUid=uid;
   else merged.orderedByUid=previous.details.orderedByUid;
   const next=normalizeOrder(merged);
   if(same(next,previous.details))return {changed:false,revision:expectedRevision,...(withDetails?{details:previous.details,updatedBy:previous.updatedBy}:{})};
   const revision=expectedRevision+1;
   tx.update(ref,{details:next,isCompleted:next.status==='RECEIVED',revision,updatedBy:uid,
    updatedAt:serverTimestamp(),lastAuditId:audit.id});
   tx.set(audit,{orderId,revision,actorUid:uid,changedAt:serverTimestamp(),
    kind:'UPDATE',before:previous.details,after:next});
   tx.set(notice,{kind:'ORDER_UPDATED',itemId:orderId,revision,
    actorUid:uid,changedAt:serverTimestamp()});
   return {changed:true,revision,...(withDetails?{details:next,updatedBy:uid}:{})};
  });
 }
 async function listPage(groupId,{cursor=null,size=30,tab='all'}={}){
  const uid=actor();
  if(!Number.isInteger(size)||size<1||size>30)throw Error('INVALID_PAGE_SIZE');
  if(!['all','done','open'].includes(tab))throw Error('INVALID_TAB');
  const clauses=[];
  if(tab!=='all')clauses.push(where('isCompleted','==',tab==='done'));
  clauses.push(orderBy('updatedAt','desc'));
  if(cursor)clauses.push(startAfter(cursor));
  clauses.push(limit(size+1));
  const snap=await getDocsFromServer(query(orders(groupId),...clauses));
  if(actor()!==uid)throw Error('ACCOUNT_CHANGED');
  const docs=snap.docs.slice(0,size);
  return {items:docs.map(d=>({id:d.id,...d.data()})),
   cursor:docs.at(-1)||null,hasMore:snap.docs.length>size};
 }
 async function listHistory(groupId,orderId){
  const uid=actor();
  const snap=await getDocsFromServer(query(history(groupId,orderId),
   orderBy('revision','desc'),limit(100)));
  if(actor()!==uid)throw Error('ACCOUNT_CHANGED');
  return snap.docs.map(d=>({id:d.id,...d.data(),
   changes:orderChangeSummary(d.data().before,d.data().after)}));
 }
 return {newId,create,update,listPage,listHistory};
}


