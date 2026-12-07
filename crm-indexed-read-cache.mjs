// IndexedDB read snapshots; account-scoped, no cloud calls.
export function createIndexedReadCache({indexedDB,currentUid,now=Date.now,maxAge=7*86400000}){
 let opening;
 function open(){if(!opening)opening=new Promise((resolve,reject)=>{const r=indexedDB.open('honbin-crm-read-cache',1);r.onupgradeneeded=()=>{const s=r.result.createObjectStore('snapshots',{keyPath:['uid','scope']});s.createIndex('account','uid')};r.onsuccess=()=>{const db=r.result;db.onversionchange=()=>{db.close();opening=null};resolve(db)};r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('CACHE_DB_BLOCKED'))}).catch(e=>{opening=null;throw e});return opening}
 async function tx(mode,fn){const db=await open();return new Promise((resolve,reject)=>{const t=db.transaction('snapshots',mode);let result;const r=fn(t.objectStore('snapshots'));r.onsuccess=()=>{result=r.result};t.oncomplete=()=>resolve(result);t.onabort=()=>reject(t.error||Error('CACHE_ABORT'));t.onerror=()=>reject(t.error)})}
 async function put(scope,value,at=now()){const uid=currentUid();if(!uid)return false;try{await tx('readwrite',s=>s.put({uid,scope:JSON.stringify(scope),at,value}));return currentUid()===uid}catch{return false}}
 async function get(scope){const uid=currentUid();if(!uid)return null;try{const x=await tx('readonly',s=>s.get([uid,JSON.stringify(scope)]));return currentUid()===uid&&x&&x.uid===uid&&Number.isFinite(x.at)&&now()-x.at<=maxAge&&x.at<=now()?x:null}catch{return null}}
 async function remove(scope){const uid=currentUid();if(!uid)return false;try{await tx('readwrite',s=>s.delete([uid,JSON.stringify(scope)]));return true}catch{return false}}
 return Object.freeze({put,get,remove});
}

 // Preserve legacy data until the new database has been verified.
export function migratingReadCache({primary,legacy,currentUid}){
 async function get(scope){const uid=currentUid();if(!uid)return null;const hit=await primary.get(scope);if(currentUid()!==uid)return null;const old=legacy.get(scope);if(hit&&(!old||old.uid!==uid||hit.at>=old.at))return hit;if(!old||old.uid!==uid)return null;await primary.put(scope,old.value,old.at);return currentUid()===uid?old:null}
 async function put(scope,value){const uid=currentUid();if(!uid)return false;const ok=await primary.put(scope,value);if(currentUid()!==uid)return false;return ok||legacy.put(scope,value)}
 return Object.freeze({get,put});
}
