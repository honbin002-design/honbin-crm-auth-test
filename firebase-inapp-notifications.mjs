// Zero-server-cost, server-authorized foreground notification reader.
// This module never reads another user's private notes or device subscriptions.
// All queries are scoped to ACTIVE notebook groups returned by the current user.
import {observedLotVersions,observedTaskScopes} from './crm-visible-sync-policy.mjs?v=20261209-lotDeltaCandidate1';
const ID=/^[A-Za-z0-9_-]{1,150}$/;
const permitted=new Set(['TASK_ASSIGNED','TASK_COMPLETED','SHARED_NOTE_CREATED',
 'SHARED_NOTE_UPDATED','SHARED_NOTE_DELETED','ORDER_CREATED','ORDER_UPDATED']);
const timestamp=value=>{
 if(typeof value?.toMillis==='function')return value.toMillis();
 if(value instanceof Date)return value.getTime();
 return 0;
};
const validGroup=group=>group&&ID.test(group.id)&&typeof group.name==='string'&&
 ['ADMIN','EDITOR','VIEWER'].includes(group.role);
export function deriveNotifications({uid,groups,streams,now=Date.now(),ageDays=30}){
 if(!ID.test(uid)||!Array.isArray(groups)||!Array.isArray(streams))
  throw Error('NOTIFICATION_CONTEXT_REQUIRED');
 const allowed=new Map(groups.filter(validGroup).map(g=>[g.id,g]));
 const min=now-Math.min(Math.max(ageDays,1),30)*86400000;
 const result=new Map();
 function append(kind,group,record,id,when,revision=''){
  if(!permitted.has(kind)||!ID.test(id)||kind.startsWith('SHARED_NOTE')&&id.startsWith('crmLotV1_'))return;
  const at=timestamp(when);
  if(at<min||at>now+60000)return;
  const eventId=kind+':'+group.id+':'+id+(revision?':'+revision:'');
  const event=Object.freeze({id:eventId,kind,groupId:group.id,
   groupName:group.name,itemId:id,at,
   tab:kind.startsWith('SHARED_NOTE')?'Notes':kind.startsWith('ORDER_')?'Orders':'Tasks'});
  result.set(eventId,event);
 }
 for(const stream of streams){
  const group=allowed.get(stream.groupId);
  if(!group||!Array.isArray(stream.items))continue;
  for(const entry of stream.items){
   if(!ID.test(entry?.id))continue;
   const record=entry.data;
   if(!record||typeof record!=='object')continue;
   if(stream.kind==='TASK_ASSIGNED'){
    if(record.createdBy===uid||!ID.test(record.createdBy)||
      !['OPEN','DONE'].includes(record.status))continue;
    if(record.assignedUid!==null&&record.assignedUid!==uid)continue;
    append(stream.kind,group,record,entry.id,record.createdAt);
   }else if(stream.kind==='TASK_COMPLETED'){
    if(record.createdBy!==uid||record.completedBy===uid||
      !ID.test(record.completedBy)||record.status!=='DONE')continue;
    append(stream.kind,group,record,entry.id,record.completedAt);
   }else if(stream.kind==='SHARED_NOTE_CREATED'){
    if(record.groupId!==group.id||record.ownerUid===uid||
      !ID.test(record.ownerUid)||record.deleted!==false)continue;
    append(stream.kind,group,record,entry.id,record.createdAt);
   }else if(stream.kind==='SHARED_NOTE_UPDATED'){
    if(record.groupId!==group.id||!ID.test(record.ownerUid)||
       !Number.isSafeInteger(record.version)||record.version<2)continue;
    // Older note documents do not identify the last editor. Show the change
    // to all active members, including the editor, rather than guess an actor.
    append(stream.kind,group,record,entry.id,record.updatedAt,record.version);
   }else if(stream.kind==='CHANGE_EVENTS'){
    if(!permitted.has(record.kind)||!['SHARED_NOTE_CREATED','SHARED_NOTE_UPDATED','SHARED_NOTE_DELETED','ORDER_CREATED','ORDER_UPDATED'].includes(record.kind)||
       !ID.test(record.itemId)||!ID.test(record.actorUid)||record.actorUid===uid||
       !Number.isSafeInteger(record.revision)||record.revision<1)continue;
    append(record.kind,group,record,record.itemId,record.changedAt,
      record.kind==='SHARED_NOTE_CREATED'?'':record.revision);
   }else if(stream.kind==='ORDER_CHANGED'){
    if(!Number.isSafeInteger(record.revision)||record.revision<1||
       !ID.test(record.createdBy)||!ID.test(record.updatedBy)||record.updatedBy===uid)continue;
    append(record.revision===1?'ORDER_CREATED':'ORDER_UPDATED',group,
     record,entry.id,record.updatedAt,record.revision);
   }
  }
 }
 return [...result.values()].sort((a,b)=>b.at-a.at||a.id.localeCompare(b.id))
  .slice(0,120);
}
export function notificationTitle(kind){
 return kind==='TASK_ASSIGNED'?'有新任務指派':
  kind==='TASK_COMPLETED'?'你發布的任務已完成':
  kind==='SHARED_NOTE_CREATED'?'共用記事簿有新記事':
  kind==='SHARED_NOTE_UPDATED'?'共用記事有異動':
  kind==='SHARED_NOTE_DELETED'?'共用記事已刪除':
  kind==='ORDER_CREATED'?'共用群組有新訂貨':
  kind==='ORDER_UPDATED'?'共用訂貨有異動':'共用通知';
}
// An on-screen inbox can work on Safari and inside the existing CRM iframe.
// Apple lock-screen Web Push additionally requires signed subscriptions,
// sender-side credentials, notification permission, and server ACL validation.
export function notificationSource({db,sdk,currentUid,maxGroups=10,size=8}){
 if(!db||typeof currentUid!=='function'||!sdk||
   !Number.isSafeInteger(maxGroups)||maxGroups<1||maxGroups>10||
   !Number.isSafeInteger(size)||size<1||size>10)
  throw Error('NOTIFICATION_SOURCE_REQUIRED');
 const {collection,query,orderBy,limit,getDocsFromServer,where}=sdk;
 if([collection,query,orderBy,limit,getDocsFromServer].some(f=>typeof f!=='function'))
  throw Error('SERVER_ONLY_NOTIFICATIONS_REQUIRED');
 const cached=new Map();let cacheUid='',generation=0;
 async function read(groups,{now=Date.now(),full=false}={}){
  const uid=currentUid();
  if(!ID.test(uid)||!Array.isArray(groups))throw Error('NOT_AUTHENTICATED');
  const eligible=groups.filter(validGroup).slice(0,maxGroups);
  const streams=[],errors=[],gidx=++generation;
  const requireCurrent=()=>{
   if(currentUid()!==uid)throw Error('ACCOUNT_CHANGED');
   if(gidx!==generation)throw Error('NOTIFICATION_SCAN_CANCELLED');
  };
  if(cacheUid!==uid){cached.clear();cacheUid=uid;}
  const currentGroups=new Set(eligible.map(g=>g.id));
  for(const [key,s] of cached)if(!currentGroups.has(s.groupId))cached.delete(key);
  for(const g of eligible){
   requireCurrent();
   const jobs=[
    {kind:'TASK_ASSIGNED',folder:'tasks',field:'createdAt'},
    {kind:'TASK_COMPLETED',folder:'tasks',field:'completedAt'},
    {kind:'SHARED_NOTE_CREATED',folder:'notes',field:'createdAt'},
    {kind:'SHARED_NOTE_UPDATED',folder:'notes',field:'updatedAt'},
    {kind:'ORDER_CHANGED',folder:'orders',field:'updatedAt'},
    {kind:'CHANGE_EVENTS',folder:'notificationEvents',field:'changedAt'}
   ].map(async x=>{
    try{
     requireCurrent();
     const ref=collection(db,'groups',g.id,x.folder),key=JSON.stringify([g.id,x.kind]),existing=cached.get(key),cap=x.kind==='CHANGE_EVENTS'?30:size;
     const delta=!!(!full&&typeof where==='function'&&existing&&now>=existing.lastAt&&now-existing.fullAt<3600000);
     const constraints=delta?[where(x.field,'>=',new Date(existing.lastAt-120000))]:[];
     const docs=await getDocsFromServer(query(ref,...constraints,orderBy(x.field,'desc'),limit(cap)));
     requireCurrent();
     const changed=docs.docs.map(d=>({id:d.id,data:d.data()})),known=new Map(delta?existing.items.map(r=>[r.id,r]):[]);
     for(const row of changed)known.set(row.id,row);
     const items=delta?[...known.values()].sort((a,b)=>timestamp(b.data[x.field])-timestamp(a.data[x.field])).slice(0,cap):changed;
     if(gidx===generation)cached.set(key,{groupId:g.id,items,lastAt:now,fullAt:delta?existing.fullAt:now});
     return {stream:{groupId:g.id,kind:x.kind,items}};
    }catch(error){
     requireCurrent();
     if(gidx===generation)cached.delete(JSON.stringify([g.id,x.kind]));
     // Fail closed on permission or connectivity failure: no stale cached
     // notification names, no cross-account or group fallback.
     return {error:{groupId:g.id,kind:x.kind,code:String(error?.code||'SERVER_READ_FAILED')}};
    }
   });
   // Bound concurrency to the six bounded streams of one authorized group.
   // A single slow Firestore read no longer serializes all the other streams.
   const results=await Promise.all(jobs);
   requireCurrent();
   for(const result of results){
    if(result.stream)streams.push(result.stream);
    else errors.push(result.error);
   }
  }
  return Object.freeze({items:deriveNotifications({uid,groups:eligible,streams,now}),
   lotObserved:observedLotVersions(streams,new Set(eligible.map(g=>g.id))),
   taskScopes:observedTaskScopes(streams,new Set(eligible.map(g=>g.id))),
   partial:errors.length>0,failedQueries:errors.length,
   groupsChecked:eligible.length,limited:groups.length>maxGroups});
 }
 function invalidate(){generation++;cached.clear();cacheUid='';}
 return Object.freeze({read,invalidate});
}

