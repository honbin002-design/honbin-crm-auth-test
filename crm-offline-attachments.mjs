// Access is determined by the workspace's live/previously verified membership.
// This layer stores already transferred bytes only. No cloud requests or prompts.
const CACHE='honbin-offline-viewed-attachments-v1',MAX_FILE=20*1024**2,MAX_ACCOUNT=64*1024**2;
const normalizeKey=x=>typeof x==='string'?x:x?.url||'';
function unpack(key){
 try{
  const path=new URL(normalizeKey(key)).pathname,segment=path.split('/_local_preview_/');
  if(segment.length!==2||!segment[1])return null;
  const value=JSON.parse(decodeURIComponent(segment[1]));
  if(!Array.isArray(value)||value.length!==5||value[1]!=='SHARED'||!Number.isSafeInteger(value[4])||value[4]<1||value[4]>MAX_FILE)return null;
  return {account:value[0],group:value[2],id:value[3],size:value[4]};
 }catch{return null}
}
export function offlineAttachments({indexedDB,caches,estimate,lock,accountBudget=MAX_ACCOUNT,countLimit=24}){
 const queue=new Map(),byteTokens=new WeakMap();let dbPromise;
 function blobToken(blob){
  if(byteTokens.has(blob))return byteTokens.get(blob);
  const token=globalThis.crypto?.randomUUID?.()||'';
  const entry={token,written:false};
  if(token)byteTokens.set(blob,entry);
  return entry;
 }
 function openDatabase(){
  if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
   const request=indexedDB.open('honbin-crm-offline-attachments-v2',1);
   request.onupgradeneeded=()=>{
    const db=request.result;db.createObjectStore('bytes').createIndex('account','account');
    db.createObjectStore('metadata',{keyPath:'key'}).createIndex('account','account');
   };
   request.onsuccess=()=>{const db=request.result;db.onversionchange=()=>{db.close();dbPromise=null};resolve(db);};
   request.onerror=()=>reject(request.error);request.onblocked=()=>reject(Error('ATTACHMENT_STORE_BLOCKED'));
  }).catch(err=>{dbPromise=null;throw err});
  return dbPromise;
 }
 async function storageFits(size){
  const info=await estimate?.().catch(()=>null);
  return !Number.isFinite(info?.quota)||!Number.isFinite(info?.usage)||info.quota-info.usage>=size+4*1024**2;
 }
 // Same immutable Blob, exact cache key and recorded token: refresh only
 // the small metadata row instead of reading and writing the entire file.
 async function touchSameBlob({account,key,scope,mime,token,assert}){
  if(!token||!still(assert))return false;
  const db=await openDatabase();if(!still(assert))return false;
  return new Promise((resolve,reject)=>{
   const tx=db.transaction('metadata','readwrite'),meta=tx.objectStore('metadata'),entry=meta.get(key);let matched=false;
   entry.onsuccess=()=>{
    const value=entry.result;
    if(!still(assert)||value?.account!==account||value.mime!==mime||value.size!==scope.size||value.token!==token)return;
    meta.put({...value,at:Date.now()});matched=true;
   };
   tx.oncomplete=()=>resolve(matched&&still(assert));
   tx.onabort=()=>reject(tx.error||Error('ATTACHMENT_TOUCH_ABORTED'));tx.onerror=()=>reject(tx.error);
  });
 }
 async function writeDatabase({account,key,scope,mime,blob,token,canTouch,assert}){
  if(canTouch&&await touchSameBlob({account,key,scope,mime,token,assert}))return true;
  if(!await storageFits(scope.size)||!still(assert))return false;
  const bytes=await blob.arrayBuffer(),db=await openDatabase();
  if(bytes.byteLength!==scope.size||!still(assert))return false;
  await new Promise((resolve,reject)=>{
   const tx=db.transaction(['bytes','metadata'],'readwrite'),files=tx.objectStore('bytes'),meta=tx.objectStore('metadata');
   const own=meta.index('account').getAll(account);
   own.onsuccess=()=>{
    if(!still(assert)){tx.abort();return}
    const rows=own.result.filter(x=>x.key!==key).sort((a,b)=>a.at-b.at);
    let used=rows.reduce((n,x)=>n+x.size,scope.size);
    while((used>accountBudget||rows.length>=countLimit)&&rows.length){
     const old=rows.shift();used-=old.size;files.delete(old.key);meta.delete(old.key);
    }
    files.put({account,bytes},key);meta.put({key,account,mime,size:scope.size,at:Date.now(),token});
   };
   tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||Error('ATTACHMENT_STORE_ABORTED'));
   tx.onerror=()=>reject(tx.error);
  });
  return still(assert);
 }
 async function readDatabase({account,key,scope,mime,assert}){
  const db=await openDatabase();
  if(!still(assert))return null;
  const result=await new Promise((resolve,reject)=>{
   const tx=db.transaction(['bytes','metadata'],'readonly'),file=tx.objectStore('bytes').get(key),info=tx.objectStore('metadata').get(key);
   tx.oncomplete=()=>resolve([file.result,info.result]);tx.onabort=()=>reject(tx.error||Error('ATTACHMENT_STORE_ABORTED'));
   tx.onerror=()=>reject(tx.error);
  });
  const [file,info]=result;
  if(!still(assert)||file?.account!==account||info?.account!==account||info?.mime!==mime||info?.size!==scope.size||file?.bytes?.byteLength!==scope.size)return null;
  return new Blob([file.bytes],{type:mime});
 }
 const still=assert=>{try{return assert()===true}catch{return false}};
 async function put({account,key,blob,mime,assert}){
  const scope=unpack(key);
  if(!indexedDB&&!caches||!scope||scope.account!==account||blob?.size!==scope.size||blob.type!==mime||scope.size>accountBudget||!still(assert))return false;
  const source=blobToken(blob),token=source.token;
  const write=async()=>{
   try{
    if(!still(assert))return false;
    if(indexedDB)return await writeDatabase({account,key,scope,mime,blob,token,canTouch:source.written,assert});
    const cache=await caches.open(CACHE);
    const previous=source.written?await cache.match(key):null;
    if(previous){const size=Number(previous.headers.get('content-length'));if(token&&still(assert)&&size===scope.size&&previous.headers.get('content-type')===mime&&previous.headers.get('x-honbin-blob-token')===token)return true;}
    if(!await storageFits(scope.size))return false;
    const own=(await cache.keys()).flatMap(q=>{
     const candidate=unpack(q);
     return candidate?.account===account&&normalizeKey(q)!==key?[{key:q,size:candidate.size}]:[];
    });
    if(!still(assert))return false;
    // Save first; even a browser quota error must not delete previous good files.
    const bytes=await blob.arrayBuffer();if(!still(assert)||bytes.byteLength!==scope.size)return false;
    await cache.put(key,new Response(bytes,{headers:{'content-type':mime,'content-length':String(scope.size),...(token?{'x-honbin-blob-token':token}:{})}}));
    if(!still(assert))return false;
    let used=own.reduce((n,x)=>n+x.size,scope.size);
    while((used>accountBudget||own.length>=countLimit)&&own.length&&still(assert)){
     const old=own.shift();if(await cache.delete(old.key))used-=old.size;
    }
    return still(assert);
   }catch{return false}
  };
  const previous=queue.get(account)||Promise.resolve();
  const result=previous.then(()=>typeof lock==='function'?lock('honbin-offline-attachments:'+account,write):write()).then(ok=>{if(ok)source.written=true;return ok;}).catch(()=>false);
  queue.set(account,result);result.finally(()=>{if(queue.get(account)===result)queue.delete(account)});
  return result;
 }
 async function read({account,key,mime,assert}){
  const scope=unpack(key);if(!indexedDB&&!caches||scope?.account!==account||!still(assert))return null;
  try{if(indexedDB){const found=await readDatabase({account,key,scope,mime,assert});if(found)return found;}}catch{}
  if(!caches||!still(assert))return null;
  try{
   const response=await (await caches.open(CACHE)).match(key);if(!response||!still(assert))return null;
   const blob=await response.blob();return still(assert)&&blob.size===scope.size&&blob.type===mime?blob:null;
  }catch{return null}
 }
 return Object.freeze({put,read});
}
