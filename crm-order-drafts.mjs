// The draft and ambiguous creation receipt share one account and group key.
// These local operations never contact the server.
const safeId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,150}$/.test(x);
const allowed={productName:120,specification:200,quantity:32,unit:20,supplierName:120,note:3000,customerInput:130,linkedNote:3500,status:16,orderDate:10,dueDate:10,arrivedQuantity:32};
const clean=(src,fields)=>Object.fromEntries(Object.entries(fields).flatMap(([name,size])=>typeof src?.[name]==='string'?[[name,src[name].slice(0,size)]]:[]));
const lineFields=Object.fromEntries(Object.entries(allowed).filter(([n])=>['productName','specification','quantity','unit','arrivedQuantity'].includes(n)));
export function orderDraftFields(fields,lines){
 return {fields:clean(fields,allowed),lines:(Array.isArray(lines)?lines:[]).slice(0,9).map(line=>clean(line,lineFields))};
}
export function orderDrafts({storage,currentUid,maxGroups=20}){
 const key=()=>{const uid=currentUid();return safeId(uid)?'honbin-order-drafts-v1:'+uid:null;};
 const data=k=>{try{const parsed=JSON.parse(storage.getItem(k)||'{}');return parsed&&Object.getPrototypeOf(parsed)===Object.prototype?parsed:{};}catch{return {}}};
 function read(group) {
  const k=key();if(!k||!safeId(group))return null;
  const all=data(k),item=Object.hasOwn(all,group)?all[group]:null;
  if(!item?.fields||!Array.isArray(item.lines))return null;
  const draft=orderDraftFields(item.fields,item.lines),p=item.pending;
  return {...draft,...(safeId(p?.id)&&p?.payload&&typeof p.payload==='object'&&JSON.stringify(p.payload).length<=24000?{pending:p}:{})};
 }
 function save(group,draft,pending=null) {
  const k=key();if(!k||!safeId(group))return false;
  try{
   const all=data(k);
   if(Object.hasOwn(all,group)&&all[group]?.pending&&!pending)return false;
   if(!Object.hasOwn(all,group)&&Object.keys(all).length>=maxGroups)return false;
   const clean=orderDraftFields(draft.fields,draft.lines);
   if(pending){
    if(!safeId(pending.id)||!pending.payload||JSON.stringify(pending.payload).length>24000)return false;
    clean.pending={id:pending.id,payload:pending.payload};
   }
   if(key()!==k)return false;
   Object.defineProperty(all,group,{value:clean,writable:true,enumerable:true,configurable:true});
   storage.setItem(k,JSON.stringify(all));return true;
  }catch{return false;}
 }
 function remove(group,{confirmed=false,expectedId=null}={}){
  const k=key();if(!k||!safeId(group))return false;
  try{const all=data(k);if(!Object.hasOwn(all,group))return true;if(all[group]?.pending&&(!confirmed||expectedId!==all[group].pending.id))return false;
   delete all[group];if(key()!==k)return false;storage.setItem(k,JSON.stringify(all));return true;
  }catch{return false;}
 }
 return {read,save,remove};
}
