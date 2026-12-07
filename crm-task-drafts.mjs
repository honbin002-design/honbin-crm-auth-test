// Retain only local publish inputs, never queue a write. Bind a confirmation
// attempt to its original group, actor, and immutable client ID.
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,150}$/.test(x);
const fields={title:120,description:3000,assignedUid:150,executeDate:10,dueDate:10};
const draftData=(o={})=>Object.fromEntries(Object.entries(fields).map(([key,n])=>[key,typeof o?.[key]==='string'?o[key].slice(0,n):'']));
export function scopedTaskDrafts({storage,account,maxGroups=20}){
 const key=()=>{const uid=account();return id(uid)?'honbin-task-drafts-v1:'+uid:null};
 const all=k=>{const raw=storage.getItem(k),v=raw?JSON.parse(raw):{};return v&&Object.getPrototypeOf(v)===Object.prototype?v:{}};
 function read(gid){
  const k=key();if(!k||!id(gid))return null;
  try{const data=all(k),item=Object.hasOwn(data,gid)?data[gid]:null;if(!item?.values)return null;
   return {values:draftData(item.values),pending:id(item.pending)?item.pending:null}
  }catch{return null}
 }
 function save(gid,values,{pending=null}={}){
  const k=key();if(!k||!id(gid)||pending!==null&&!id(pending))return false;
  try{
   const data=all(k),old=Object.hasOwn(data,gid)?data[gid]:null;
   if(old?.pending&&(!pending||old.pending!==pending||JSON.stringify(draftData(old.values))!==JSON.stringify(draftData(values))))return false;
   if(!old&&Object.keys(data).length>=maxGroups)return false;
   if(key()!==k)return false;
   Object.defineProperty(data,gid,{value:{values:draftData(values),pending},configurable:true,enumerable:true,writable:true});
   storage.setItem(k,JSON.stringify(data));return true;
  }catch{return false}
 }
 function remove(gid,expectedId=null){
  const k=key();if(!k||!id(gid))return false;
  try{
   const data=all(k);if(!Object.hasOwn(data,gid))return true;
   if((data[gid].pending||null)!==expectedId||key()!==k)return false;
   delete data[gid];storage.setItem(k,JSON.stringify(data));return true;
  }catch{return false}
 }
 return Object.freeze({read,save,remove});
}
