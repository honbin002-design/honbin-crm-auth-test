// The old notification feeds are scoped and bounded. Their positive events are
// a hint, NOT a complete replica or proof that an unrelated page is current.
export const SYNCABLE_WORKSPACE=new Set(['Notes','Tasks','Orders','Lot']);
export function newlyObservedWorkspaceChanges(events,previous){
 if(!previous)return [];
 return events.filter(event=>SYNCABLE_WORKSPACE.has(event.tab)&&!previous.has(event.id))
   .map(({id,tab,groupId,itemId})=>({id,tab,groupId,itemId}));
}
export function matchesVisibleWorkspaceChange(hints,{tab,groupId,visible=true,editing=false}={}){
 if(!visible||editing||!groupId||!SYNCABLE_WORKSPACE.has(tab))return false;
 return hints.some(hint=>hint.tab===tab&&hint.groupId===groupId);
}

// Separate from on-screen notifications and push; only use an already read,
// authorized shared-notes snapshot. Never return the content or a role.
export function observedLotVersions(streams,allowedGroups) {
 const seen=new Map();
 for(const stream of streams||[]){
  if(stream?.kind!=='SHARED_NOTE_UPDATED'||!allowedGroups.has(stream.groupId))continue;
  for(const item of stream.items||[]){
   if(!/^crmLotV1_(?:in|out|pendingout)_[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(item?.id||''))continue;
   const row=item.data;
   if(!row||row.groupId!==stream.groupId||!Number.isSafeInteger(row.version)||row.version<1)continue;
   const id='LOT_VERSION:'+stream.groupId+':'+item.id+':'+row.version;
   seen.set(id,{id,tab:'Lot',groupId:stream.groupId,itemId:item.id});
  }
 }
 return [...seen.values()];
}

// Reuse bounded, already-authorized task snapshots. Dates/request IDs are
// public-to-this-group task state, not user notification objects.
export function observedTaskScopes(streams,allowedGroups){
 const scopes=new Map(),identity=/^[A-Za-z0-9_-]{1,150}$/,date=/^\d{4}-\d{2}-\d{2}$/;
 for(const stream of streams||[]){
  if(stream?.kind!=='TASK_ASSIGNED'||!allowedGroups.has(stream.groupId))continue;
  for(const item of stream.items||[]){
   const record=item?.data;
   if(!identity.test(item?.id||'')||!record||!['OPEN','DONE'].includes(record.status))continue;
   const d=date.test(record.dueDate||'')?record.dueDate:'';
   const request=identity.test(record.extensionPendingId||'')?record.extensionPendingId:'';
   const id='TASK_SCOPE:'+stream.groupId+':'+item.id;
   scopes.set(id,{id,tab:'Tasks',groupId:stream.groupId,itemId:item.id,state:JSON.stringify([d,request,record.status])});
  }
 }
 return scopes;
}
export function changedObservedTaskScopes(previous,current){
 if(!previous)return [];
 return [...current.values()].filter(e=>previous.has(e.id)&&previous.get(e.id).state!==e.state)
  .map(({id,tab,groupId,itemId})=>({id,tab,groupId,itemId}));
}

// A fallback for task changes that do not have a change-log entry or updatedAt.
// This runs only on a real return to a stale, foreground task list. It never
// starts its own interval, and never refreshes a form, detail, or finished list.
export function shouldRevalidateReturnedTasks({hiddenSince=0,pageAt=0,now=Date.now(),eligible=false}={}){
 const stale=5*60*1000;
 return eligible&&Number.isFinite(now)&&Number.isFinite(hiddenSince)&&Number.isFinite(pageAt)&&
   hiddenSince>0&&pageAt>0&&now-hiddenSince>=stale&&now-pageAt>=stale;
}
