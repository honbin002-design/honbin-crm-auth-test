// Local read snapshots (never Firestore writes); scope and retention are per account.
const SESS=JSON.stringify(['verified-session-v2']);
const scopeOK=s=>Array.isArray(s)&&s.length>0&&s.length<=6&&s.every(x=>typeof x==='string'||Number.isSafeInteger(x));
export function createIndexedReadCache({indexedDB,currentUid,now=Date.now,maxAge=7*86400000,maxEntries=160,maxChars=512*1024,maxTotalChars=6*1024*1024}){
 let opening;
 function open(){
  if(!opening)opening=new Promise((resolve,reject)=>{
   const r=indexedDB.open('honbin-crm-read-cache',1);
   r.onupgradeneeded=()=>{const s=r.result.createObjectStore('snapshots',{keyPath:['uid','scope']});s.createIndex('account','uid')};
   r.onsuccess=()=>{const db=r.result;db.onversionchange=()=>{db.close();opening=null};resolve(db)};
   r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('CACHE_DB_BLOCKED'));
  }).catch(e=>{opening=null;throw e});
  return opening;
 }
 async function tx(mode,fn){
  const db=await open();
  return new Promise((resolve,reject)=>{
   const t=db.transaction('snapshots',mode);let result;
   try{const r=fn(t.objectStore('snapshots'));r.onsuccess=()=>{result=r.result};}
   catch(e){t.abort();reject(e);return}
   t.oncomplete=()=>resolve(result);t.onabort=()=>reject(t.error||Error('CACHE_ABORT'));t.onerror=()=>reject(t.error);
  });
 }
 const fresh=(x,uid)=>x&&x.uid===uid&&Number.isFinite(x.at)&&now()-x.at<=maxAge&&x.at<=now();
 async function selectedRows(uid,kinds){
  const db=await open();if(currentUid()!==uid)return [];
  return new Promise((resolve,reject)=>{
   const t=db.transaction('snapshots','readonly'),store=t.objectStore('snapshots'),index=store.index('account'),rows=[];
   const keys=typeof index.getAllKeys==='function'?index.getAllKeys(uid):null;
   if(!keys){
    const r=index.getAll(uid);r.onsuccess=()=>{rows.push(...r.result);};
   }else keys.onsuccess=()=>{
    if(currentUid()!==uid)return;
    for(const key of keys.result){
     if(!Array.isArray(key)||key[0]!==uid)continue;
     try{
      const scope=JSON.parse(key[1]);if(!scopeOK(scope)||!kinds.has(scope[0]))continue;
      const r=store.get(key);r.onsuccess=()=>{if(r.result)rows.push(r.result);};
     }catch{}
    }
   };
   t.oncomplete=()=>resolve(rows);t.onabort=()=>reject(t.error||Error('CACHE_ABORT'));t.onerror=()=>reject(t.error);
  });
 }
 async function list(kinds=null){
  const uid=currentUid();if(!uid)return [];
  const chosen=Array.isArray(kinds)?new Set(kinds):null;
  if(chosen&&!chosen.size)return [];
  try{
   const rows=chosen?await selectedRows(uid,chosen):await tx('readonly',s=>s.index('account').getAll(uid));
   if(currentUid()!==uid)return [];
   return rows.filter(x=>fresh(x,uid)).flatMap(x=>{try{const scope=JSON.parse(x.scope);return scopeOK(scope)&&(!chosen||chosen.has(scope[0]))?[{...x,scope}]:[];}catch{return [];}})
    .sort((a,b)=>b.at-a.at);
  }catch{return []}
 }
 async function put(scope,value,at=now(),merge=null,validate=null){
  const uid=currentUid();if(!uid||!scopeOK(scope)||!Number.isFinite(at)||at>now())return false;
  try{
   const incomingSize=JSON.stringify(value).length;if(incomingSize>maxChars||incomingSize>maxTotalChars)return false;
   const db=await open();if(currentUid()!==uid)return false;
   const key=JSON.stringify(scope);
   await new Promise((resolve,reject)=>{
    const t=db.transaction('snapshots','readwrite'),store=t.objectStore('snapshots'),r=store.index('account').getAll(uid);
    r.onsuccess=()=>{
     if(currentUid()!==uid){t.abort();return;}
     let next=value,size=incomingSize;
     if(merge){
      try{
       if(validate&&!validate()){t.abort();return;}
       const old=r.result.find(x=>x.scope===key&&fresh(x,uid));
       next=merge(old?.value,old?.at);size=JSON.stringify(next).length;
       if(size>maxChars||size>maxTotalChars){t.abort();return;}
      }catch{t.abort();return;}
     }
     const rows=r.result.filter(x=>x.scope!==key);
     const active=rows.filter(x=>fresh(x,uid)&&x.scope!==SESS).sort((a,b)=>b.at-a.at);
     const protectedRows=[],ordinaryRows=[];
     for(const row of active){
      let protectedRow=false;try{protectedRow=isReadRemovals(JSON.parse(row.scope));}catch{}
      (protectedRow?protectedRows:ordinaryRows).push(row);
     }
     const rowSize=row=>Number.isSafeInteger(row.size)?row.size:JSON.stringify(row.value).length;
     const allowance=maxEntries-(key===SESS?0:1)-protectedRows.length;
     const dropped=new Set();let remaining=maxTotalChars-size-protectedRows.reduce((n,row)=>n+rowSize(row),0);
     // Refuse more ordinary data rather than reviving previously deleted items.
     if(allowance<0||remaining<0){t.abort();return;}
     for(const [i,row] of ordinaryRows.entries()){
      const chars=rowSize(row);
      if(i>=allowance||chars>remaining)dropped.add(row.scope);else remaining-=chars;
     }
     for(const x of rows)if(!fresh(x,uid)||dropped.has(x.scope))store.delete([uid,x.scope]);
     store.put({uid,scope:key,at,size,value:next});
    };
    t.oncomplete=()=>resolve();t.onabort=()=>reject(t.error||Error('CACHE_ABORT'));t.onerror=()=>reject(t.error);
   });
   return currentUid()===uid;
  }catch{return false}
 }
 async function get(scope){const uid=currentUid();if(!uid||!scopeOK(scope))return null;try{const x=await tx('readonly',s=>s.get([uid,JSON.stringify(scope)]));return currentUid()===uid&&fresh(x,uid)?x:null}catch{return null}}
 async function remove(scope){const uid=currentUid();if(!uid||!scopeOK(scope))return false;try{await tx('readwrite',s=>s.delete([uid,JSON.stringify(scope)]));return currentUid()===uid}catch{return false}}
 const update=(scope,merge,validate)=>typeof merge==='function'?put(scope,null,now(),merge,validate):Promise.resolve(false);
 return Object.freeze({put,update,get,remove,list});
}
function isReadRemovals(scope){return scope?.length===4&&scope[0]==='notes'&&scope[1]==='SHARED'&&scope[3]==='read-removals-v1';}
function combineReadRemovals(a,b){
 const byId=new Map();
 for(const v of [a,b])for(const row of (Array.isArray(v?.removed)?v.removed:[])){
  if(typeof row?.id!=='string'||!row.id||!Number.isFinite(row.at))continue;
  const prior=byId.get(row.id);
  if(!prior||row.at>prior.at)byId.set(row.id,{id:row.id,at:row.at});
 }
 return {removed:[...byId.values()].sort((l,r)=>r.at-l.at).slice(0,220)};
}
function takeKnownValue(scope,primaryValue,primaryAt,legacyRow,uid){
 if(legacyRow?.uid!==uid)return primaryValue;
 if(isReadRemovals(scope)&&primaryValue&&legacyRow.value)return combineReadRemovals(primaryValue,legacyRow.value);
 if(primaryValue==null||Number.isFinite(primaryAt)&&legacyRow.at>primaryAt)return legacyRow.value;
 return primaryValue;
}
export function migratingReadCache({primary,legacy,currentUid}){
 async function get(scope){
  const uid=currentUid();if(!uid)return null;
  const hit=await primary.get(scope);if(currentUid()!==uid)return null;
  const old=legacy.get(scope);
  if(isReadRemovals(scope)&&hit?.uid===uid&&old?.uid===uid){
   const preferred=hit.at>=old.at?hit:old;
   return {...preferred,value:combineReadRemovals(hit.value,old.value)};
  }
  if(hit&&(!old||old.uid!==uid||hit.at>=old.at))return hit;
  if(!old||old.uid!==uid)return null;
  await primary.put(scope,old.value,old.at);return currentUid()===uid?old:null;
 }
 async function put(scope,value){const uid=currentUid();if(!uid)return false;const ok=await primary.put(scope,value);if(currentUid()!==uid)return false;return ok||legacy.put(scope,value)}
 async function list(kinds=null){
  const uid=currentUid();if(!uid)return [];
  const p=await primary.list(kinds);if(currentUid()!==uid)return [];
  const chosen=Array.isArray(kinds)?new Set(kinds):null;
  const rows=new Map(p.map(x=>[JSON.stringify(x.scope),x]));
  for(const x of legacy.list(kinds)){
   if(x.uid!==uid||!scopeOK(x.scope)||chosen&&!chosen.has(x.scope[0]))continue;
   const key=JSON.stringify(x.scope),old=rows.get(key);
   if(old&&isReadRemovals(x.scope))rows.set(key,{...(x.at>old.at?x:old),value:combineReadRemovals(old.value,x.value)});
   else if(!old||x.at>old.at)rows.set(key,x);
  }
  return [...rows.values()].sort((a,b)=>b.at-a.at);
 }
 async function update(scope,merge,validate){
  const uid=currentUid();if(!uid||!scopeOK(scope)||typeof merge!=='function')return false;
  const current=()=>currentUid()===uid&&(!validate||validate());
  const old=legacy.get(scope);
  try{
   if(!current())return false;
   let ok=false;
   try{ok=await primary.update(scope,(value,at)=>merge(takeKnownValue(scope,value,at,old,uid)),current);}catch{}
   if(!current())return false;
   if(ok)return true;
   // A failed write does not always mean a read is unavailable. Preserve
   // the newest known state, and recheck scope after every async boundary.
   let prior=null;try{prior=await primary.get(scope);}catch{}
   if(!current())return false;
   const latest=legacy.get(scope);
   const next=merge(takeKnownValue(scope,prior?.uid===uid?prior.value:undefined,prior?.at,latest,uid));
   if(next===undefined||!current())return false;
   return legacy.put(scope,next);
  }catch{return false;}
 }
 return Object.freeze({get,put,update,list});
}
