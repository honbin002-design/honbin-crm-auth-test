// Local-only, account-scoped read snapshots. No network or writes to Firestore.
export function createReadCache({storage,currentUid,now=Date.now,maxAge=86400000,maxChars=1000000}){
 const prefix='honbin_read_cache_v1:';
 const key=(uid,scope)=>prefix+encodeURIComponent(uid)+':'+encodeURIComponent(JSON.stringify(scope));
 function prune(uid){const p=prefix+encodeURIComponent(uid)+':';for(let i=storage.length-1;i>=0;i--){const k=storage.key(i);if(!k?.startsWith(p))continue;try{const x=JSON.parse(storage.getItem(k));if(x.uid!==uid||!Number.isFinite(x.at)||now()-x.at>maxAge||x.at>now())storage.removeItem(k)}catch{storage.removeItem(k)}}}
 function put(scope,value){const uid=currentUid();if(!uid)return false;try{const raw=JSON.stringify({uid,at:now(),value});if(raw.length>maxChars)return false;prune(uid);storage.setItem(key(uid,scope),raw);return true}catch{return false}}
 function get(scope){const uid=currentUid();if(!uid)return null;try{const raw=storage.getItem(key(uid,scope));if(!raw)return null;const x=JSON.parse(raw);if(x.uid!==uid||!Number.isFinite(x.at)||now()-x.at>maxAge||x.at>now())return null;return x}catch{return null}}
 function clear(uid){if(!uid)return;const p=prefix+encodeURIComponent(uid)+':';for(let i=storage.length-1;i>=0;i--){const k=storage.key(i);if(k?.startsWith(p))storage.removeItem(k)}}
 return Object.freeze({put,get,clear});
}
