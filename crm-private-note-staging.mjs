// Local private notes staging store; no cloud operations.
export function privateNoteStore({cache,currentUid}){
 const scope=['private-notes-v1'];let queue=Promise.resolve();
 function serial(fn){const uid=currentUid();const p=queue.catch(()=>{}).then(()=>{if(!uid||currentUid()!==uid)throw Error('ACCOUNT_CHANGED');return fn(uid)});queue=p;return p}
 async function read(uid){const x=await cache.get(scope);if(currentUid()!==uid)throw Error('ACCOUNT_CHANGED');return x?.value?.items||[]}
 function list(){return serial(read)}
 function importNotes(items){return serial(async uid=>{const existing=await read(uid);const map=new Map(existing.map(x=>[x.id,x]));for(const x of items){if(typeof x.id!=='string'||!x.id)throw Error('INVALID_NOTE_ID');if(!map.has(x.id))map.set(x.id,x)}const merged=[...map.values()];if(!await cache.put(scope,{items:merged}))throw Error('LOCAL_WRITE_FAILED');if(currentUid()!==uid)throw Error('ACCOUNT_CHANGED');return merged.length})}
 return Object.freeze({list,importNotes});
}
