// Local snapshot merging only. No network, transactions, or company writes.
export const ARCHIVE_SCOPE='archive-v1';
const MAX_AGE=7*86400000, LIMIT=220, MAX_CHARS=460*1024;
const scopeItem=(x,group)=>x&&typeof x.id==='string'&&x.id&&(!x.groupId||x.groupId===group);
const revision=x=>Number.isSafeInteger(x?.revision)?x.revision:0;
const time=(x,at)=>Number.isFinite(x?._offlineSeenAt)?x._offlineSeenAt:at;
const recent=(at,now)=>Number.isFinite(at)&&at<=now&&now-at<=MAX_AGE;
export function orderSnapshotItems(snapshots,group,now=Date.now()){
 const items=new Map();
 for(const row of snapshots||[]){
  if(!recent(row?.at,now))continue;
  for(const item of Array.isArray(row.value?.items)?row.value.items:[]){
   const seen=time(item,row.at);
   if(!scopeItem(item,group)||!recent(seen,now))continue;
   const prior=items.get(item.id);
   if(prior&&(revision(prior)>revision(item)||revision(prior)===revision(item)&&prior._offlineSeenAt>=seen))continue;
   items.set(item.id,{...item,_offlineSeenAt:seen});
  }
 }
 return [...items.values()].sort((a,b)=>b._offlineSeenAt-a._offlineSeenAt);
}
export function mergeOrderArchive(previous,batch,group,now=Date.now()){
 const old=Array.isArray(previous?.items)?previous.items.filter(x=>Number.isFinite(x?._offlineSeenAt)):[];
 const merged=orderSnapshotItems([{at:now,value:{items:batch}},{at:now,value:{items:old}}],group,now);
 const items=[];let chars=32;
 for(const row of merged){
  const size=JSON.stringify(row).length+1;
  if(chars+size>MAX_CHARS)continue;
  items.push(row);chars+=size;if(items.length===LIMIT)break;
 }
 return {items};
}
