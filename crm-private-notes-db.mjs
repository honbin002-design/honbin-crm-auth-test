// Durable local private notes, independent of expiring read caches.
export function durablePrivateNotes({factory,currentUid}){
 let connection;
 function open(){if(!connection)connection=new Promise((resolve,reject)=>{const r=factory.open('honbin-private-notes-v1',1);r.onupgradeneeded=()=>r.result.createObjectStore('accounts',{keyPath:'uid'});r.onsuccess=()=>{const db=r.result;db.onversionchange=()=>{db.close();connection=null};resolve(db)};r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('DB_BLOCKED'))}).catch(e=>{connection=null;throw e});return connection}
 async function transact(change){const uid=currentUid();if(!uid)throw Error('ACCOUNT_REQUIRED');const db=await open();if(currentUid()!==uid)throw Error('ACCOUNT_CHANGED');return new Promise((resolve,reject)=>{const t=db.transaction('accounts',change?'readwrite':'readonly'),s=t.objectStore('accounts'),r=s.get(uid);let result;r.onsuccess=()=>{try{if(currentUid()!==uid)throw Error('ACCOUNT_CHANGED');const items=r.result?.items||[];result=change?change(items):items;if(change)s.put({uid,items:result})}catch(e){t.abort();reject(e)}};t.oncomplete=()=>currentUid()===uid?resolve(result):reject(Error('ACCOUNT_CHANGED'));t.onabort=()=>reject(t.error||Error('ABORT'));t.onerror=()=>reject(t.error)})}
 function list(){return transact()}
 function importNotes(items){return transact(old=>{const map=new Map(old.map(x=>[x.id,x]));for(const x of items){if(typeof x.id!=='string'||!x.id)throw Error('INVALID_NOTE_ID');if(!map.has(x.id))map.set(x.id,x)}return [...map.values()]})}
 return Object.freeze({list,importNotes});
}
