// HONBIN CRM isolated Firebase note engine. No Firebase initialization,
// deployment, storage migration, or live network calls on import.
// Firestore Security Rules remain the final authority for all access.
const ID=/^[A-Za-z0-9_-]{1,150}$/;
function validId(value,code='INVALID_ID'){
  if(typeof value!=='string'||!ID.test(value))throw Error(code);
  return value;
}
const conflict=(current)=>{
  const e=Error('NOTE_VERSION_CONFLICT');
  e.code='NOTE_VERSION_CONFLICT';
  e.remote=current?Object.freeze({
    title:current.title,content:current.content,version:current.version,
    updatedAt:current.updatedAt,deleted:current.deleted
  }):null;
  return e;
};
function textBody(title,content){
  if(typeof title!=='string'||typeof content!=='string')throw Error('INVALID_NOTE_TEXT');
  const name=title.trim()||'未命名記事';
  // Rules enforce length too; no HTML is ever interpreted.
  if(name.length>120||content.length<1||content.length>30000)throw Error('INVALID_NOTE_LENGTH');
  return {title:name,content};
}
export function noteService({db,sdk,identity,currentUid}){
  if(!db||!sdk||!identity||identity.emailVerified!==true||
    identity.providerId!=='google.com')throw Error('VERIFIED_GOOGLE_IDENTITY_REQUIRED');
  const uid=validId(identity.uid,'INVALID_UID');
  if(typeof currentUid!=='function')throw Error('LIVE_IDENTITY_CHECK_REQUIRED');
  const {collection,doc,getDocs,runTransaction,Timestamp}=sdk;
  if(![collection,doc,getDocs,runTransaction].every(f=>typeof f==='function')||
     typeof Timestamp?.now!=='function')throw Error('FIRESTORE_SDK_UNAVAILABLE');
  function verifySession(){
    if(currentUid()!==uid)throw Error('GOOGLE_ACCOUNT_CHANGED');
  }
  function scope(mode,groupId){
    verifySession();
    if(mode==='PRIVATE')return {mode,groupId:null,base:['users',uid,'notes']};
    if(mode==='SHARED')return {mode,groupId:validId(groupId,'INVALID_GROUP_ID'),
      base:['groups',groupId,'notes']};
    throw Error('INVALID_NOTE_SCOPE');
  }
  function collectionRef(target){return collection(db,...target.base)}
  function noteRef(target,noteId){return doc(db,...target.base,validId(noteId,'INVALID_NOTE_ID'))}
  function serialize(snapshot){
    return {id:snapshot.id,...snapshot.data()};
  }
  // Clients must keep this ID in their pending form while an ACK is unknown.
  // A second create on the same ID can never produce a duplicate document.
  function newId({mode,groupId}){
    const target=scope(mode,groupId);return doc(collectionRef(target)).id;
  }
  async function list({mode,groupId,search=''}) {
    const target=scope(mode,groupId);
    const query=String(search||'').toLocaleLowerCase('zh-Hant');
    const result=await getDocs(collectionRef(target));
    verifySession();
    return result.docs.map(serialize)
      .filter(n=>!n.deleted&&(!query||`${n.title}\n${n.content}`.toLocaleLowerCase('zh-Hant').includes(query)))
      .sort((a,b)=>(b.updatedAt?.toMillis?.()||0)-(a.updatedAt?.toMillis?.()||0));
  }
  async function listPage({mode,groupId,cursor=null,size=10,direction='desc',scanSize=size,accept=null}){
    if(!Number.isSafeInteger(size)||size<1||size>25)throw Error('INVALID_NOTE_PAGE');
    const target=scope(mode,groupId);
    const {query,orderBy,limit,startAfter}=sdk;
    if(![query,orderBy,limit,startAfter].every(f=>typeof f==='function'))
      throw Error('NOTE_PAGING_SDK_REQUIRED');
    if(direction!=='asc'&&direction!=='desc')throw Error('INVALID_NOTE_ORDER');
    const clauses=[orderBy('updatedAt',direction)];
    if(cursor)clauses.push(startAfter(cursor));
    if(!Number.isSafeInteger(scanSize)||scanSize<size||scanSize>25||accept!==null&&typeof accept!=='function')throw Error('INVALID_NOTE_SCAN');
    clauses.push(limit(scanSize+1));
    const result=await getDocs(query(collectionRef(target),...clauses));
    verifySession();
    const items=[];let last=null,consumed=0;
    for(const snapshot of result.docs.slice(0,scanSize)){
      last=snapshot;consumed++;
      const note=serialize(snapshot);
      if(!note.deleted&&(!accept||accept(note)))items.push(note);
      if(items.length===size)break;
    }
    // Continue after the last consumed raw record, not the current query's
    // last row: visible records after the tenth match belong to the next page.
    return {items,cursor:last,hasMore:result.docs.length>consumed};
  }
  async function listOrdinarySnapshot({mode,groupId}){
    const target=scope(mode,groupId);
    const {query,orderBy,documentId,startAt,endBefore,limit}=sdk;
    if(target.mode!=='SHARED'||![query,orderBy,documentId,startAt,endBefore,limit].every(f=>typeof f==='function'))return null;
    const base=collectionRef(target), byId=orderBy(documentId()), cap=61, read=sdk.getDocsFromServer??getDocs;
    // '_' is immediately followed by '`' in the ASCII document ID space.
    // These two single-field queries exclude every reserved Lot document.
    const [left,right]=await Promise.all([
      read(query(base,byId,endBefore('crmLotV1_'),limit(cap))),
      read(query(base,byId,startAt('crmLotV1`'),limit(cap)))
    ]);
    verifySession();
    if(left.metadata?.fromCache||right.metadata?.fromCache||left.docs.length>=cap||right.docs.length>=cap)return null;
    return [...left.docs,...right.docs].map(serialize).filter(n=>!n.deleted&&!n.id.startsWith('crmLotV1_'))
      .sort((a,b)=>(b.updatedAt?.toMillis?.()??b.createdAt?.toMillis?.()??0)-(a.updatedAt?.toMillis?.()??a.createdAt?.toMillis?.()??0)||
       (a.id===b.id?0:a.id>b.id?-1:1));
  }
  async function create({mode,groupId,noteId,title,content}){
    const target=scope(mode,groupId),ref=noteRef(target,noteId);
    const payload=textBody(title,content);
    const event=target.mode==='SHARED'
      ?doc(collection(db,'groups',target.groupId,'notificationEvents')):null;
    return runTransaction(db,async tx=>{
      verifySession();
      const previous=await tx.get(ref);
      verifySession();
      if(previous.exists()){
        const prior=previous.data();
        // ACK recovery is allowed only while the initial V1 content
        // still matches exactly. Never overwrite a newer note.
        if(prior.ownerUid===uid&&prior.version===1&&!prior.deleted&&
           prior.title===payload.title&&prior.content===payload.content)
          return {id:ref.id,version:1,alreadyCreated:true};
        throw conflict(prior);
      }
      const now=Timestamp.now();
      tx.set(ref,{ownerUid:uid,groupId:target.groupId,...payload,
        createdAt:now,updatedAt:now,version:1,deleted:false,
        ...(event?{lastNotificationEventId:event.id}:{})});
      if(event)tx.set(event,{kind:'SHARED_NOTE_CREATED',itemId:ref.id,
        revision:1,actorUid:uid,changedAt:now});
      return {id:ref.id,version:1,alreadyCreated:false};
    });
  }
  async function write({mode,groupId,noteId,expectedVersion,title,content,remove=false}){
    const target=scope(mode,groupId),ref=noteRef(target,noteId);
    const event=target.mode==='SHARED'
      ?doc(collection(db,'groups',target.groupId,'notificationEvents')):null;
    if(!Number.isSafeInteger(expectedVersion)||expectedVersion<1)throw Error('INVALID_EXPECTED_VERSION');
    const payload=remove?null:textBody(title,content);
    return runTransaction(db,async tx=>{
      verifySession();
      const prev=await tx.get(ref);
      verifySession();
      if(!prev.exists())throw conflict(null);
      const before=prev.data();
      if(before.deleted||before.version!==expectedVersion)throw conflict(before);
      if((target.mode==='PRIVATE'&&before.ownerUid!==uid)||
         before.groupId!==target.groupId)throw Error('NOTE_SCOPE_CHANGED');
      const changes=remove?
        {deleted:true,updatedAt:Timestamp.now(),version:expectedVersion+1}:
        {...payload,updatedAt:Timestamp.now(),version:expectedVersion+1};
      if(event)changes.lastNotificationEventId=event.id;
      tx.update(ref,changes);
      if(event)tx.set(event,{kind:remove?'SHARED_NOTE_DELETED':'SHARED_NOTE_UPDATED',
        itemId:ref.id,revision:expectedVersion+1,actorUid:uid,
        changedAt:changes.updatedAt});
      return {id:ref.id,version:expectedVersion+1,deleted:!!remove};
    });
  }
  const update=options=>write({...options,remove:false});
  const softDelete=options=>write({...options,remove:true});
  return Object.freeze({newId,list,listPage,listOrdinarySnapshot,create,update,softDelete});
}

