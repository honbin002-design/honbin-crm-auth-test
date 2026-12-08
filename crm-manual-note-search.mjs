const suitable=q=>typeof q==='string'&&q.trim().length>=2&&q.length<=100;
export const MANUAL_NOTE_PAGE_SIZE=10,MANUAL_NOTE_PAGE_MAX=3;
export function manualNoteSearch({getScope,verify,read,remember,clock=Date.now}){
 let state=null,active=false,lastStarted=-Infinity,serial=0;const recent=[];
 function reset(){state=null;serial++;}
 async function next({query,sessionId}){
  if(!suitable(query)||!Number.isSafeInteger(sessionId)||sessionId<1)return {status:'SEARCH_TOO_SHORT'};
  if(active)return {status:'SEARCH_BUSY'};
  const selected=getScope();
  if(!selected)return {status:'SEARCH_UNAVAILABLE'};
  const now=clock();while(recent.length&&now-recent[0]>=15*60000)recent.shift();
  if(recent.length>=12)return {status:'SEARCH_BUDGET'};
  if(now-lastStarted<1700)return {status:'SEARCH_WAIT'};
  const token=serial;
  const live=()=>token===serial&&verify(selected);
  if(!state||state.sessionId!==sessionId||state.groupId!==selected.groupId||state.key!==selected.key)
   state={sessionId,groupId:selected.groupId,key:selected.key,index:selected.index,cursor:selected.cursor,hasMore:selected.hasMore,count:0};
  if(!state.hasMore||state.count>=MANUAL_NOTE_PAGE_MAX)return {status:state.hasMore?'SEARCH_LIMIT':'SEARCH_END',groupName:selected.groupName};
  active=true;lastStarted=now;recent.push(now);const job=state;
  try{
   const result=await read(selected,job.cursor,MANUAL_NOTE_PAGE_SIZE);
   if(!live()||job!==state)return {status:'SEARCH_CHANGED'};
   if(!Array.isArray(result.items)||result.items.length>MANUAL_NOTE_PAGE_SIZE)throw Error('SEARCH_INVALID_PAGE');
   await remember(selected,job.index,result.items);
   if(!live()||job!==state)return {status:'SEARCH_CHANGED'};
   job.index++;job.count++;job.cursor=result.cursor;
   job.hasMore=result.hasMore===true&&!!result.cursor;
   return {status:'SEARCH_OK',count:result.items.length,pages:job.count,groupName:selected.groupName,canContinue:job.hasMore&&job.count<MANUAL_NOTE_PAGE_MAX};
  }catch{return {status:live()?'SEARCH_FAILED':'SEARCH_CHANGED'};}
  finally{active=false;}
 }
 return {reset,next};
}
