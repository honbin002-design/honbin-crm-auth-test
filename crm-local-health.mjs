// Client call diagnostics, not billing usage. Stores no record fields.
const READ=new Set(['getDoc','getDocFromServer','getDocs','getDocsFromServer']);
const WRITE=new Set(['addDoc','setDoc','updateDoc','deleteDoc','runTransaction']);
export function localCloudHealth(currentUid){
 const counters=new Map();
 const empty=()=>({readCalls:0,writeCalls:0,notCachedReadDocuments:0,unknownReads:0,failures:0,lastAt:0});
 const validAccount=()=>String(currentUid()||'');
 function wrap(source){
  const sdk={...source};
  for(const method of [...READ,...WRITE])if(typeof sdk[method]==='function'){
   const original=sdk[method];
   sdk[method]=function(...args){
    const uid=validAccount(),isRead=READ.has(method);
    if(!uid)return original.apply(this,args);
    const d=counters.get(uid)||empty();counters.set(uid,d);while(counters.size>5)counters.delete(counters.keys().next().value);
    d[isRead?'readCalls':'writeCalls']++;d.lastAt=Date.now();
    const failed=error=>{d.failures++;throw error;};
    try{return Promise.resolve(original.apply(this,args)).then(result=>{
     if(isRead){
      if(result?.metadata?.fromCache===false){const docs=Number.isSafeInteger(result.size)?result.size:typeof result.exists==='function'&&result.exists()?1:0;d.notCachedReadDocuments+=docs;}
      else if(result?.metadata?.fromCache!==true)d.unknownReads++;
     }
     return result;
    },failed);}catch(error){return failed(error);}
   };
  }
  return sdk;
 }
 return {wrap,read:()=>({...counters.get(validAccount())||empty()}),reset:()=>counters.delete(validAccount())};
}
