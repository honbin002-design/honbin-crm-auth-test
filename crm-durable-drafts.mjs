// Adapter for the existing draft validators. Transactions never contact the server.
const valid=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,150}$/.test(id);
const prefixes={task:'honbin-task-drafts-v1:',order:'honbin-order-drafts-v1:'};
export function durableDrafts({kind,account,factory,indexedDB=globalThis.indexedDB,legacy=globalThis.localStorage}){
 const prefix=prefixes[kind];if(!prefix)throw Error('UNKNOWN_DRAFT_KIND');
 let connection;
 const cache=new Map(),opened=new Map();
 const slot=(u,g)=>u+':'+g;
 const snapshot=(raw,reducer,group)=>JSON.stringify(reducer(raw).read(group));

 function open(){
  if(!connection)connection=new Promise((ok,bad)=>{
   if(!indexedDB){bad(Error('DRAFT_DB_UNAVAILABLE'));return;}
   const q=indexedDB.open('honbin-crm-durable-drafts-v1',1);
   q.onupgradeneeded=()=>q.result.createObjectStore('scoped');
   q.onerror=()=>bad(q.error);q.onblocked=()=>bad(Error('DRAFT_DB_BLOCKED'));
   q.onsuccess=()=>{q.result.onversionchange=()=>{q.result.close();connection=null;};ok(q.result)};
  }).catch(e=>{connection=null;throw e});
  return connection;
 }
 const make=(uid,get,set)=>factory({storage:{getItem:k=>k===prefix+uid?get():null,setItem:(k,v)=>{if(k!==prefix+uid)throw Error('DRAFT_SCOPE');set(v);}},account:()=>account()===uid?uid:null,currentUid:()=>account()===uid?uid:null});
 async function run(op,args=[]){
  const uid=account();if(!valid(uid))throw Error('DRAFT_ACCOUNT_UNVERIFIED');
  const key=prefix+uid,group=args[0],guard=op&&opened.get(slot(uid,group));
  const cached=cache.get(uid)??'{}';
  const readRaw=value=>make(uid,()=>value,()=>{});
  const fallback=op?snapshot(cached,readRaw,group):null;
  // A server-confirmed order/task must still remove exactly its own pending ID.
  // The original reducer verifies that ID in the same IndexedDB transaction.
  const confirming=op==='remove'&&(kind==='task'?typeof args[1]==='string':args[1]?.confirmed===true);
  const db=await open();if(account()!==uid)throw Error('DRAFT_ACCOUNT_CHANGED');
  return new Promise((ok,bad)=>{
   const tx=db.transaction('scoped','readwrite'),store=tx.objectStore('scoped'),r=store.get(key);
   let outcome,raw,failure;
   tx.onabort=()=>bad(failure||tx.error||Error('DRAFT_WRITE_ABORTED'));
   tx.oncomplete=()=>{if(account()!==uid){cache.delete(uid);bad(Error('DRAFT_ACCOUNT_CHANGED'));return;}
    cache.set(uid,raw);
    if(outcome&&guard&&opened.get(slot(uid,group))===guard){
     guard.expected=snapshot(raw,readRaw,group);guard.conflict=false;
    }
    ok(outcome);
   };
   r.onsuccess=()=>{try{
    if(account()!==uid)throw Error('DRAFT_ACCOUNT_CHANGED');
    const original=legacy.getItem(key);
    if(r.result&&r.result.original!==original)throw Error('DRAFT_LEGACY_CHANGED');
    raw=r.result?.raw??original??'{}';
    const parsed=JSON.parse(raw);if(!parsed||Object.getPrototypeOf(parsed)!==Object.prototype)throw Error('DRAFT_LEGACY_FORMAT');
    const reducer=make(uid,()=>raw,v=>{raw=v;});
    if(confirming){
     const found=reducer.read(group),expected=kind==='task'?args[1]:args[1]?.expectedId;
     const actual=kind==='task'?found?.pending:found?.pending?.id;
     if(found&&(!valid(expected)||actual!==expected)){outcome=false;return;}
    }
    if(op&&!confirming){
     if(guard&&opened.get(slot(uid,group))!==guard){outcome=false;return;}
     if(JSON.stringify(reducer.read(group))!==(guard?guard.expected:fallback)){
      if(guard)guard.conflict=true;
      outcome=false;return;
     }
    }
    if(op==='save'&&kind==='order'){
     const old=reducer.read(args[0])?.pending, proposed=args[2];
     if(old&&(!proposed||JSON.stringify(old)!==JSON.stringify(proposed))){outcome=false;return;}
    }
    outcome=op?reducer[op](...args):true;
    if(outcome&&(!r.result||r.result.raw!==raw))store.put({original,raw},key);
   }catch(e){failure=e;cache.delete(uid);tx.abort();}};
  });
 }
 return {
  refresh:()=>run(null),
  anchor(group){
   const uid=account();if(!valid(uid)||!valid(group)||!cache.has(uid))return false;
   const saved=make(uid,()=>cache.get(uid),()=>{}).read(group);
   opened.set(slot(uid,group),{expected:JSON.stringify(saved),conflict:false});return true;
  },
  conflicted(group){const uid=account();return valid(uid)&&valid(group)&&opened.get(slot(uid,group))?.conflict===true;},
  read(group){const uid=account();if(!valid(uid)||!cache.has(uid))return null;return make(uid,()=>cache.get(uid),()=>{}).read(group);},
  save:(...args)=>run('save',args).catch(()=>false),
  remove:(...args)=>run('remove',args).catch(()=>false),
 };
}
