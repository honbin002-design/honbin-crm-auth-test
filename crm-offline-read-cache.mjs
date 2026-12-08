// Local-only, account-scoped read snapshots. No network or writes to Firestore.
export function createReadCache({storage,currentUid,now=Date.now,maxAge=86400000,maxChars=1000000}){
 const prefix='honbin_read_cache_v1:';
 const key=(uid,scope)=>prefix+encodeURIComponent(uid)+':'+encodeURIComponent(JSON.stringify(scope));
 const protectedScope=encoded=>{
  try{
   const [kind,visibility,,type]=JSON.parse(decodeURIComponent(encoded));
   return kind==='verified-session'||kind==='verified-session-v2'||kind==='notes'&&visibility==='SHARED'&&type==='read-removals-v1';
  }catch{return false;}
 };
 function prune(uid){const p=prefix+encodeURIComponent(uid)+':';for(let i=storage.length-1;i>=0;i--){const k=storage.key(i);if(!k?.startsWith(p))continue;try{const x=JSON.parse(storage.getItem(k));if(x.uid!==uid||!Number.isFinite(x.at)||now()-x.at>maxAge||x.at>now())storage.removeItem(k)}catch{storage.removeItem(k)}}}
 function put(scope,value){const uid=currentUid();if(!uid)return false;try{const raw=JSON.stringify({uid,at:now(),value});if(raw.length>maxChars)return false;prune(uid);const target=key(uid,scope);try{storage.setItem(target,raw)}catch(error){if(error?.name!=='QuotaExceededError')throw error;const candidates=[];const p=prefix+encodeURIComponent(uid)+':';for(let i=0;i<storage.length;i++){const k=storage.key(i);if(k?.startsWith(p)&&k!==target&&!protectedScope(k.slice(p.length))){try{candidates.push({k,at:JSON.parse(storage.getItem(k)).at||0})}catch{}}}candidates.sort((a,b)=>a.at-b.at);let saved=false;for(const c of candidates){storage.removeItem(c.k);try{storage.setItem(target,raw);saved=true;break}catch(e){if(e?.name!=='QuotaExceededError')throw e}}if(!saved)return false;}return true}catch{return false}}
 function get(scope){const uid=currentUid();if(!uid)return null;try{const raw=storage.getItem(key(uid,scope));if(!raw)return null;const x=JSON.parse(raw);if(x.uid!==uid||!Number.isFinite(x.at)||now()-x.at>maxAge||x.at>now())return null;return x}catch{return null}}
 function clear(uid){if(!uid)return;const p=prefix+encodeURIComponent(uid)+':';for(let i=storage.length-1;i>=0;i--){const k=storage.key(i);if(k?.startsWith(p))storage.removeItem(k)}}
 function list(kinds=null){
  const chosen=Array.isArray(kinds)?new Set(kinds):null;
  const uid=currentUid();if(!uid)return [];
  const accountPrefix=prefix+encodeURIComponent(uid)+':',rows=[];
  try{for(let i=0;i<storage.length;i++){const k=storage.key(i);if(!k?.startsWith(accountPrefix))continue;try{const scope=JSON.parse(decodeURIComponent(k.slice(accountPrefix.length)));if(!Array.isArray(scope)||chosen&&!chosen.has(scope[0]))continue;const x=get(scope);if(x)rows.push({...x,scope});}catch{}}}catch{}
  return currentUid()===uid?rows:[];
 }
 return Object.freeze({put,get,clear,list});
}
