// The old notification feeds are scoped and bounded. Their positive events are
// a hint, NOT a complete replica or proof that an unrelated page is current.
export const SYNCABLE_WORKSPACE=new Set(['Notes','Tasks','Orders']);
export function newlyObservedWorkspaceChanges(events,previous){
 if(!previous)return [];
 return events.filter(event=>SYNCABLE_WORKSPACE.has(event.tab)&&!previous.has(event.id))
   .map(({id,tab,groupId,itemId})=>({id,tab,groupId,itemId}));
}
export function matchesVisibleWorkspaceChange(hints,{tab,groupId,visible=true,editing=false}={}){
 if(!visible||editing||!groupId||!SYNCABLE_WORKSPACE.has(tab))return false;
 return hints.some(hint=>hint.tab===tab&&hint.groupId===groupId);
}
