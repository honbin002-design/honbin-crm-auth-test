// Durable local private notes, independent of expiring read caches.
export function durablePrivateNotes({factory,currentUid}){
 let connection;
 // Some WebKit storage contexts cannot clone picker-backed Blob/File values
 // into IndexedDB. Persist owned bytes, reconstruct Blob only for the caller,
 // and continue reading earlier Blob-shaped records without migration writes.
 async function encode(record){
  if(!record.attachments?.length)return record;
  const attachments=[];
  for(const f of record.attachments){const {blob,...meta}=f;const bytes=blob instanceof Blob?await blob.arrayBuffer():f.bytes;if(!(bytes instanceof ArrayBuffer))throw Error('PRIVATE_ATTACHMENT_BYTES_UNAVAILABLE');attachments.push({...meta,bytes});}
  return {...record,attachments};
 }
 function decode(record){return record.attachments?.length?{...record,attachments:record.attachments.map(f=>{const {bytes,...meta}=f;return bytes instanceof ArrayBuffer?{...meta,blob:new Blob([bytes],{type:f.mime||''})}:meta;})}:record;}
 async function encodedForAccount(records,uid){if(!uid||currentUid()!==uid)throw Error('ACCOUNT_REQUIRED');const out=[];for(const record of records){out.push(await encode(record));if(currentUid()!==uid)throw Error('ACCOUNT_CHANGED');}return out;}

 function open(){if(!connection)connection=new Promise((resolve,reject)=>{const r=factory.open('honbin-private-notes-v1',2);r.onupgradeneeded=()=>{const db=r.result;if(!db.objectStoreNames.contains('accounts'))db.createObjectStore('accounts',{keyPath:'uid'});if(!db.objectStoreNames.contains('drafts')){const d=db.createObjectStore('drafts',{keyPath:'key'});d.createIndex('uid','uid',{unique:false});}};r.onsuccess=()=>{const db=r.result;db.onversionchange=()=>{db.close();connection=null};resolve(db)};r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('DB_BLOCKED'))}).catch(e=>{connection=null;throw e});return connection}
 async function transact(change){const uid=currentUid();if(!uid)throw Error('ACCOUNT_REQUIRED');const db=await open();if(currentUid()!==uid)throw Error('ACCOUNT_CHANGED');return new Promise((resolve,reject)=>{const t=db.transaction('accounts',change?'readwrite':'readonly'),s=t.objectStore('accounts'),r=s.get(uid);let result;r.onsuccess=()=>{try{if(currentUid()!==uid)throw Error('ACCOUNT_CHANGED');const items=r.result?.items||[];result=change?change(items):items;if(change)s.put({uid,items:result})}catch(e){t.abort();reject(e)}};t.oncomplete=()=>currentUid()===uid?resolve(result):reject(Error('ACCOUNT_CHANGED'));t.onabort=()=>reject(t.error||Error('ABORT'));t.onerror=e=>reject(e.target?.error||t.error||Error('PRIVATE_STORAGE_WRITE_FAILED'))})}
 async function list(){return (await transact()).map(decode)}
 async function importNotes(items){const uid=currentUid(),encoded=await encodedForAccount(items,uid);if(currentUid()!==uid)throw Error('ACCOUNT_CHANGED');return transact(old=>{const map=new Map(old.map(x=>[x.id,x]));for(const x of encoded){if(typeof x.id!=='string'||!x.id)throw Error('INVALID_NOTE_ID');if(!map.has(x.id))map.set(x.id,x)}return [...map.values()]})}
 async function save({id,title,content,attachments,expectedVersion=0}){const uid=currentUid(),[encoded]=await encodedForAccount([{attachments}],uid);if(currentUid()!==uid)throw Error('ACCOUNT_CHANGED');if(typeof id!=='string'||!id||typeof title!=='string'||typeof content!=='string')throw Error('INVALID_NOTE');return transact(items=>{const old=items.find(x=>x.id===id);if(old?.deleted||(old?.version||0)!==expectedVersion)throw Error('VERSION_CONFLICT');const now=Date.now();const next={...old,id,title,content,attachments:encoded.attachments??old?.attachments??[],version:expectedVersion+1,createdAt:old?.createdAt||now,updatedAt:now};return [...items.filter(x=>x.id!==id),next]})}
 function remove(id,expectedVersion){return transact(items=>{const old=items.find(x=>x.id===id);if(!old||old.deleted||old.version!==expectedVersion)throw Error('VERSION_CONFLICT');return items.map(x=>x.id===id?{...x,deleted:true,deletedAt:Date.now(),version:x.version+1}:x)})}
 function restore(id,expectedVersion){return transact(items=>{const old=items.find(x=>x.id===id);if(!old||!old.deleted||old.version!==expectedVersion)throw Error('VERSION_CONFLICT');return items.map(x=>x.id===id?{...x,deleted:false,deletedAt:null,updatedAt:Date.now(),version:x.version+1}:x)})}
 async function search(query='',{deleted=false}={}){const q=String(query).normalize('NFKC').toLocaleLowerCase('zh-TW').trim();return (await list()).filter(x=>Boolean(x.deleted)===deleted&&(!q||[x.title,x.content].some(v=>String(v||'').normalize('NFKC').toLocaleLowerCase('zh-TW').includes(q))))}
 async function getOne(id){const item=(await transact()).find(x=>x.id===id);return item&&!item.deleted?decode(item):null;}
 async function searchTitles(query=''){
  const q=String(query).normalize('NFKC').toLocaleLowerCase('zh-TW').trim();
  if(!q)return [];
  const items=await transact(),out=[];
  for(const item of items){
   if(item.deleted||typeof item.id!=='string'||!/^[A-Za-z0-9_-]{1,150}$/.test(item.id))continue;
   if([item.title,item.content].some(v=>String(v||'').normalize('NFKC').toLocaleLowerCase('zh-TW').includes(q)))
    out.push({id:item.id,title:String(item.title||'未命名記事').slice(0,160)});
   if(out.length>=15)break;
  }
  return out;
 }
 async function draftTx(request,write=false){
  const uid=currentUid();if(!uid)throw Error('ACCOUNT_REQUIRED');
  const db=await open();if(currentUid()!==uid)throw Error('ACCOUNT_CHANGED');
  return new Promise((resolve,reject)=>{
   const tx=db.transaction('drafts',write?'readwrite':'readonly'),store=tx.objectStore('drafts');let r;
   try{r=request(store,uid)}catch(e){tx.abort();reject(e);return}
   tx.oncomplete=()=>currentUid()===uid?resolve(r.result):reject(Error('ACCOUNT_CHANGED'));
   tx.onabort=()=>reject(tx.error||Error('ABORT'));tx.onerror=e=>reject(e.target?.error||tx.error||Error('PRIVATE_DRAFT_WRITE_FAILED'));
  });
 }
 function draftKey(uid,id){if(!/^[A-Za-z0-9_-]{1,150}$/.test(id))throw Error('INVALID_NOTE_ID');return uid+':'+id;}
 async function saveDraft(d){const uid=currentUid(),[draft]=await encodedForAccount([d],uid);if(currentUid()!==uid)throw Error('ACCOUNT_CHANGED');return draftTx((store,uid)=>store.put({key:draftKey(uid,d.id),uid,draft}),true)}
 function dropDraft(id){return draftTx((store,uid)=>store.delete(draftKey(uid,id)),true)}
 async function importDrafts(drafts){
  const uid=currentUid();if(!uid)throw Error('ACCOUNT_REQUIRED');
  const encoded=await encodedForAccount(drafts,uid);const db=await open();if(currentUid()!==uid)throw Error('ACCOUNT_CHANGED');
  return new Promise((resolve,reject)=>{
   const tx=db.transaction('drafts','readwrite'),store=tx.objectStore('drafts');let count=0;
   for(const draft of encoded){
    const key=draftKey(uid,draft.id),get=store.getKey(key);
    get.onsuccess=()=>{if(currentUid()!==uid){tx.abort();return;}if(get.result===undefined){store.add({key,uid,draft});count++;}};
   }
   tx.oncomplete=()=>currentUid()===uid?resolve(count):reject(Error('ACCOUNT_CHANGED'));
   tx.onabort=()=>reject(tx.error||Error('ABORT'));tx.onerror=e=>reject(e.target?.error||tx.error||Error('PRIVATE_DRAFT_WRITE_FAILED'));
  });
 }
 async function listDrafts(){const rows=await draftTx((store,uid)=>store.index('uid').getAll(uid));return rows.map(r=>decode(r.draft)).sort((a,b)=>b.savedAt-a.savedAt);}
 return Object.freeze({getOne,searchTitles,list,importNotes,save,remove,restore,search,saveDraft,dropDraft,listDrafts,importDrafts});
}
