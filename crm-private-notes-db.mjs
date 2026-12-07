// Durable local private notes, independent of expiring read caches.
export function durablePrivateNotes({factory,currentUid}){
 let connection;
 function open(){if(!connection)connection=new Promise((resolve,reject)=>{const r=factory.open('honbin-private-notes-v1',2);r.onupgradeneeded=()=>{const db=r.result;if(!db.objectStoreNames.contains('accounts'))db.createObjectStore('accounts',{keyPath:'uid'});if(!db.objectStoreNames.contains('drafts')){const d=db.createObjectStore('drafts',{keyPath:'key'});d.createIndex('uid','uid',{unique:false});}};r.onsuccess=()=>{const db=r.result;db.onversionchange=()=>{db.close();connection=null};resolve(db)};r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('DB_BLOCKED'))}).catch(e=>{connection=null;throw e});return connection}
 async function transact(change){const uid=currentUid();if(!uid)throw Error('ACCOUNT_REQUIRED');const db=await open();if(currentUid()!==uid)throw Error('ACCOUNT_CHANGED');return new Promise((resolve,reject)=>{const t=db.transaction('accounts',change?'readwrite':'readonly'),s=t.objectStore('accounts'),r=s.get(uid);let result;r.onsuccess=()=>{try{if(currentUid()!==uid)throw Error('ACCOUNT_CHANGED');const items=r.result?.items||[];result=change?change(items):items;if(change)s.put({uid,items:result})}catch(e){t.abort();reject(e)}};t.oncomplete=()=>currentUid()===uid?resolve(result):reject(Error('ACCOUNT_CHANGED'));t.onabort=()=>reject(t.error||Error('ABORT'));t.onerror=()=>reject(t.error)})}
 function list(){return transact()}
 function importNotes(items){return transact(old=>{const map=new Map(old.map(x=>[x.id,x]));for(const x of items){if(typeof x.id!=='string'||!x.id)throw Error('INVALID_NOTE_ID');if(!map.has(x.id))map.set(x.id,x)}return [...map.values()]})}
 function save({id,title,content,attachments,expectedVersion=0}){if(typeof id!=='string'||!id||typeof title!=='string'||typeof content!=='string')throw Error('INVALID_NOTE');return transact(items=>{const old=items.find(x=>x.id===id);if(old?.deleted||(old?.version||0)!==expectedVersion)throw Error('VERSION_CONFLICT');const now=Date.now();const next={...old,id,title,content,attachments:attachments??old?.attachments??[],version:expectedVersion+1,createdAt:old?.createdAt||now,updatedAt:now};return [...items.filter(x=>x.id!==id),next]})}
 function remove(id,expectedVersion){return transact(items=>{const old=items.find(x=>x.id===id);if(!old||old.deleted||old.version!==expectedVersion)throw Error('VERSION_CONFLICT');return items.map(x=>x.id===id?{...x,deleted:true,deletedAt:Date.now(),version:x.version+1}:x)})}
 function restore(id,expectedVersion){return transact(items=>{const old=items.find(x=>x.id===id);if(!old||!old.deleted||old.version!==expectedVersion)throw Error('VERSION_CONFLICT');return items.map(x=>x.id===id?{...x,deleted:false,deletedAt:null,updatedAt:Date.now(),version:x.version+1}:x)})}
 async function search(query='',{deleted=false}={}){const q=String(query).normalize('NFKC').toLocaleLowerCase('zh-TW').trim();return (await list()).filter(x=>Boolean(x.deleted)===deleted&&(!q||[x.title,x.content].some(v=>String(v||'').normalize('NFKC').toLocaleLowerCase('zh-TW').includes(q))))}
 async function draftTx(request,write=false){
  const uid=currentUid();if(!uid)throw Error('ACCOUNT_REQUIRED');
  const db=await open();if(currentUid()!==uid)throw Error('ACCOUNT_CHANGED');
  return new Promise((resolve,reject)=>{
   const tx=db.transaction('drafts',write?'readwrite':'readonly'),store=tx.objectStore('drafts');let r;
   try{r=request(store,uid)}catch(e){tx.abort();reject(e);return}
   tx.oncomplete=()=>currentUid()===uid?resolve(r.result):reject(Error('ACCOUNT_CHANGED'));
   tx.onabort=()=>reject(tx.error||Error('ABORT'));tx.onerror=()=>reject(tx.error);
  });
 }
 function draftKey(uid,id){if(!/^[A-Za-z0-9_-]{1,150}$/.test(id))throw Error('INVALID_NOTE_ID');return uid+':'+id;}
 function saveDraft(d){return draftTx((store,uid)=>store.put({key:draftKey(uid,d.id),uid,...{draft:d}}),true)}
 function dropDraft(id){return draftTx((store,uid)=>store.delete(draftKey(uid,id)),true)}
 async function importDrafts(drafts){
  const uid=currentUid();if(!uid)throw Error('ACCOUNT_REQUIRED');
  const db=await open();if(currentUid()!==uid)throw Error('ACCOUNT_CHANGED');
  return new Promise((resolve,reject)=>{
   const tx=db.transaction('drafts','readwrite'),store=tx.objectStore('drafts');let count=0;
   for(const draft of drafts){
    const key=draftKey(uid,draft.id),get=store.getKey(key);
    get.onsuccess=()=>{if(currentUid()!==uid){tx.abort();return;}if(get.result===undefined){store.add({key,uid,draft});count++;}};
   }
   tx.oncomplete=()=>currentUid()===uid?resolve(count):reject(Error('ACCOUNT_CHANGED'));
   tx.onabort=()=>reject(tx.error||Error('ABORT'));tx.onerror=()=>reject(tx.error);
  });
 }
 async function listDrafts(){const rows=await draftTx((store,uid)=>store.index('uid').getAll(uid));return rows.map(r=>r.draft).sort((a,b)=>b.savedAt-a.savedAt);}
 return Object.freeze({list,importNotes,save,remove,restore,search,saveDraft,dropDraft,listDrafts,importDrafts});
}
