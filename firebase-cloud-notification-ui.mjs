import {newlyObservedWorkspaceChanges,changedObservedTaskScopes} from './crm-visible-sync-policy.mjs?v=20261209-lotDeltaCandidate1';
import {notificationSource,notificationTitle} from './firebase-inapp-notifications.mjs?v=20261209-lotDeltaCandidate1';
import {notificationReadMarkers} from './notification-read-markers.mjs';
// All data flows through signed-in Firestore's server-authorized group queries.
// This is a foreground inbox, NOT a claim of lock-screen background delivery.
const refreshControlOwners=new WeakMap();
export function cloudNotificationController({uid,db,sdk,currentUid,getGroups,refreshViews,openItem,storage,onStatus,getCurrentTab,restoreTab,openNotifications,closeNotifications,returnAnchor,onObservedChanges}){
 const $=id=>document.getElementById(id);
 if(!uid||!db||!sdk||typeof currentUid!=='function'||typeof getGroups!=='function'||
  typeof refreshViews!=='function'||typeof openItem!=='function'||!storage)
  throw Error('NOTIFICATION_CONTROLLER_CONTEXT_REQUIRED');
 const source=notificationSource({db,sdk,currentUid,maxGroups:10,size:8});
 const markers=notificationReadMarkers({storage,uid}),refreshOwner={};
 const ownsControl=b=>refreshControlOwners.get(b)===refreshOwner;
 const resetButton=b=>{b.removeAttribute('aria-busy');b.textContent='↻';};
 let entries=[],last=0,refreshFlight=null,manualRefresh=false,stopped=false,started=false,timer=null,onlyUnread=false;
 let renderedKey=null,chosenGroup='',groupChoiceKey='';
 const visibleGroups=()=>chosenGroup?entries.filter(item=>item.groupId===chosenGroup):entries;
 function setGroupChoices(groups){
  const select=$('notificationGroupScope');if(!select)return;
  const available=groups.filter(g=>g&&typeof g.id==='string');
  if(!available.some(g=>g.id===chosenGroup))chosenGroup='';
  const key=JSON.stringify(available.map(g=>[g.id,g.name]));
  if(groupChoiceKey!==key){
   groupChoiceKey=key;const all=document.createElement('option');all.value='';all.textContent='全部群組';
   select.replaceChildren(all);
   for(const g of available){const opt=document.createElement('option');opt.value=g.id;opt.textContent=safeText(g.name)||g.id;select.append(opt);}
  }
  select.value=chosenGroup;
  $('markNotificationsRead').textContent=chosenGroup?'本群組全標已讀':'全部標示已讀';
 }
 let returnContext=null,returnElement=null;
 const scroller=()=>{
  if(typeof window==='undefined')return null;
  try{
   if(document.documentElement?.classList?.contains('embedded')&&window.parent!==window&&
      window.parent?.location?.origin===window.location.origin)
     return window.parent;
  }catch{}
  return window;
 };
 const clearReturn=()=>{
  if(returnElement?.parentNode)returnElement.parentNode.removeChild(returnElement);
  returnElement=null;returnContext=null;
 };
 function returnToNotifications(){
  if(!identity()||!returnContext)return false;
  const context=returnContext;
  clearReturn();
  if(typeof openNotifications==='function')openNotifications();
  else if(typeof restoreTab==='function')restoreTab('Notifications');
  $('notificationCenter').hidden=false;
  render();
  const scroll=()=>{
   if(!identity())return;
   const host=scroller();
   if(host?.scrollTo)host.scrollTo({top:context.scrollY,behavior:'instant'});
   else $('notificationOverview').scrollIntoView?.({block:'start'});
  };
  if(typeof requestAnimationFrame==='function')
   requestAnimationFrame(()=>requestAnimationFrame(scroll));
  else scroll();
  return true;
 }
 function showReturnFor(item){
  const attr=item.tab==='Notes'?'noteId':'taskId';
  const listId=item.tab==='Notes'?'notesList':'tasksList';
  const row=typeof returnAnchor==='function'?returnAnchor(item):item.tab==='Orders'?$('ordersPanel'):
   [...($ (listId).querySelectorAll?.(item.tab==='Notes'?'[data-note-id]':'[data-task-id]')||[])]
    .find(element=>element.dataset?.[attr]===item.itemId);
  if(!row)return false;
  const holder=document.createElement('div');
  holder.className='notification-return-action';
  const button=document.createElement('button');
  button.type='button';button.className='alt';
  button.textContent='← 返回通知';
  button.setAttribute('aria-label','返回訊息通知清單');
  button.onclick=returnToNotifications;
  holder.append(button);
  row.prepend(holder);
  returnElement=holder;
  return true;
 }
 const identity=()=>!stopped&&currentUid()===uid;
 const safeText=value=>String(value??'');
 const setStatus=message=>{const node=$('notificationStatus');node.className=message.startsWith('已於 ')?'notification-update-sr':'hint';if(node.textContent!==message)node.textContent=message};
 function render(){
  const unread=markers.countUnread(entries);
  const badge=$('notificationCount'),count=String(unread);
  if(badge.hidden!==(unread===0))badge.hidden=unread===0;
  if(badge.textContent!==count)badge.textContent=count;
  const scoped=visibleGroups(),shown=onlyUnread?scoped.filter(item=>!markers.isRead(item.id)):scoped;
  const key=JSON.stringify([chosenGroup,onlyUnread,shown.map(item=>[item.id,item.kind,item.groupId,item.groupName,item.itemId,item.at,item.tab,markers.isRead(item.id)])]);
  if(renderedKey===key)return;renderedKey=key;
  const root=$('notificationList');root.replaceChildren();
  if(!shown.length){root.append(document.createTextNode(onlyUnread?'目前沒有未讀通知。':'最近沒有新記事、任務或訂貨通知。'));return}
  for(const item of shown){
   const row=document.createElement('div');row.className='notice-row';
   row.dataset.unread=String(!markers.isRead(item.id));
   const content=document.createElement('div');
   const name=document.createElement('strong');
   name.textContent=notificationTitle(item.kind);
   name.setAttribute('aria-label',(markers.isRead(item.id)?'已讀：':'未讀：')+notificationTitle(item.kind));
   if(!markers.isRead(item.id)){
    const dot=document.createElement('span');dot.className='notice-unread-dot';
    dot.textContent='●';dot.setAttribute('aria-hidden','true');name.prepend(dot);
   }
   const meta=document.createElement('p');meta.textContent=safeText(item.groupName)+'｜'+
    new Date(item.at).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',
     month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
   content.append(name,meta);
   const button=document.createElement('button');button.type='button';
   button.className='alt';button.textContent='查看';
   button.setAttribute('aria-label','查看'+notificationTitle(item.kind));
   if(item.kind==='SHARED_NOTE_DELETED'){
    button.textContent=markers.isRead(item.id)?'已確認':'確認';
    button.setAttribute('aria-label','確認記事已刪除的通知');
    button.disabled=markers.isRead(item.id);
    button.onclick=()=>{if(identity()){markers.mark(item.id);render();onStatus('已標示為已讀。',{transient:true});}};
    row.append(content,button);root.append(row);continue;
   }
   button.onclick=async()=>{
    if(!identity())return;
    const host=scroller();
    const previousTab=typeof getCurrentTab==='function'?getCurrentTab():null;
    const returnPoint={previousTab,scrollY:Math.max(0,Number(host?.scrollY)||0)};
    button.disabled=true;
    try{
     const ok=await openItem(item);
     if(!identity())return;
     if(ok){
      clearReturn();
      returnContext=returnPoint;
      if(!showReturnFor(item)){
       // If the target vanished while opening, do not leave the user trapped.
       returnToNotifications();
       onStatus('通知內容已變更，已返回通知清單。',{transient:true});
       return;
      }
      markers.mark(item.id);render();
      $('notificationCenter').hidden=true;
     }
     if(!ok){
      // A missing or revoked item must never strand the member on a
      // half-open detail page without notification navigation.
      if(typeof openNotifications==='function')openNotifications();
      onStatus('這則通知的資料已不存在或無法開啟，已返回通知清單。',{transient:true});
     }
    }catch(error){
     if(identity()){
      if(typeof openNotifications==='function')openNotifications();
      onStatus('通知開啟失敗：'+safeText(error?.code||error?.message||error));
     }
    }finally{button.disabled=false}
   };
   row.append(content,button);root.append(row);
  }
 }
 let membershipGeneration=0,verifiedGroupIds=null;
 let eventBaseline=null,hintFlight=null,queuedHints=new Map();
 function invalidateHints(){eventBaseline=null;queuedHints.clear();}
 function submitHints(hints,generation){
  if(typeof onObservedChanges!=='function'||!identity()||generation!==membershipGeneration)return;
  for(const hint of hints)queuedHints.set(hint.id,hint);
  if(hintFlight||!queuedHints.size)return;
  const current=()=>identity()&&generation===membershipGeneration&&!document.hidden;
  const job=Promise.resolve().then(async()=>{
   // Coalesce bursts and evaluate fresh view scope just before starting work.
   if(!current()){if(generation===membershipGeneration)queuedHints.clear();return;}
   const changed=[...queuedHints.values()];queuedHints.clear();
   await onObservedChanges(changed,current);
  }).catch(()=>{}).finally(()=>{
   if(hintFlight===job)hintFlight=null;
   if(identity()&&queuedHints.size)submitHints([],membershipGeneration);
  });
  hintFlight=job;
 }
 function applyVerifiedGroups(groups){
  membershipGeneration++;invalidateHints();source.invalidate();verifiedGroupIds=new Set(groups.map(g=>g.id));setGroupChoices(groups);
  clearReturn();entries=entries.filter(item=>verifiedGroupIds.has(item.groupId));render();
 }
 function refresh({groups=null,quiet=false,full=false}={}){
  if(!identity()||refreshFlight||manualRefresh&&!full)return Promise.resolve();
  const generation=membershipGeneration;
  const work=(async()=>{
   const allowed=groups||await getGroups();
   if(!identity()||generation!==membershipGeneration)return;
   let result;
   try{result=await source.read(allowed,{full});}
   catch(error){if(!identity()||generation!==membershipGeneration)return;throw error;}
   if(!identity())return;
   if(generation!==membershipGeneration)return;
   const allowedNow=new Set(allowed.map(g=>g.id));
   entries=result.items.filter(item=>allowedNow.has(item.groupId));setGroupChoices(allowed);last=Date.now();render();
   if(!result.partial){
    const scopeKey=JSON.stringify([...allowedNow].sort());
    const seen=eventBaseline?.scopeKey===scopeKey?eventBaseline.seen:null;
    const observed=[...entries,...(result.lotObserved||[]).filter(event=>allowedNow.has(event.groupId))];
    const currentTasks=result.taskScopes||new Map();
    const priorTasks=seen?eventBaseline.tasks:null;
    const hints=[...newlyObservedWorkspaceChanges(observed,seen),...changedObservedTaskScopes(priorTasks,currentTasks)];
    // Keep a small seen ring so the 120-row notification window changing does
    // not promote a known older event into a new refresh request.
    const stable=new Set([...(seen||[]),...observed.map(event=>event.id)]);
    eventBaseline={scopeKey,seen:new Set([...stable].slice(-360)),tasks:currentTasks};
    if(!full)submitHints(hints,generation);
   }
   setStatus(result.partial
    ?'部分群組通知無法從伺服器讀取（'+result.failedQueries+' 項）。請按重新整理重試。'
    :'已於 '+new Date(last).toLocaleTimeString('zh-TW',{timeZone:'Asia/Taipei',
      hour:'2-digit',minute:'2-digit'})+' 更新通知。'+
       (result.limited?'只檢查前 10 個群組。':''));
   if(!quiet&&markers.countUnread(entries))onStatus('有 '+markers.countUnread(entries)+' 則未讀通知。');
   return {partial:!!result.partial,limited:!!result.limited};
  })();
  refreshFlight=work;
  return work.finally(()=>{if(refreshFlight===work)refreshFlight=null;});
 }
 async function refreshAll(){
  const b=$('refreshCloud');if(!identity()||!ownsControl(b)||b.disabled)return;
  b.disabled=true;b.setAttribute('aria-busy','true');b.textContent='↻ 更新中';manualRefresh=true;
  try{
   // Finish a refresh already in progress before the user's explicit full refresh.
   // Foreground timers cannot start a competing refresh while the button is busy.
   if(refreshFlight)try{await refreshFlight;}catch{}
   if(!identity()||!ownsControl(b))return;
   const generation=membershipGeneration,groups=await getGroups();
   if(!identity()||!ownsControl(b)||generation!==membershipGeneration)return;
   let page;
   try{page=await refreshViews();}catch{page={state:'failed'};}
   if(!identity()||!ownsControl(b)||generation!==membershipGeneration)return;
   const inbox=await refresh({groups,quiet:true,full:true});if(!identity()||!ownsControl(b))return;
   const notice=inbox?inbox.partial?'部分通知未更新。':inbox.limited?'已更新前 10 個群組的通知。':'通知已更新。':'本次未更新通知，請稍後再試。';
   const view=page?.state==='updated'?'已更新'+safeText(page.view)+'。':page?.state==='preserved'?'保留目前的畫面與輸入，未重新載入這頁。':page?.state==='failed'?'目前頁面未能重新整理，請稍後再試。':'本次未重新載入目前頁面。';
   onStatus(notice+view,{transient:!!inbox&&!inbox.partial&&page?.state!=='failed'});
  }catch(error){if(identity()&&ownsControl(b))onStatus('重新整理失敗：'+safeText(error?.code||error?.message||error))}
  finally{
   manualRefresh=false;
   if(identity()&&ownsControl(b)){b.disabled=false;resetButton(b);}
  }
 }
 const visibility=()=>{
  if(!identity()||document.hidden||refreshFlight||manualRefresh||Date.now()-last<300000||
   !$('app').getClientRects().length)return;
  void refresh({quiet:true}).catch(error=>{if(identity())setStatus(
   '通知更新失敗：'+safeText(error?.code||error?.message||error))});
 };
 function releaseTimer(){if(timer!==null){clearInterval(timer);timer=null;}}
 function syncVisibleTimer(initial=false){
  if(!identity()||document.hidden){releaseTimer();return;}
  if(timer===null)timer=setInterval(visibility,300000);
  if(initial!==true)visibility();
 }
 function start(){
  if(!identity()||started)return;
  started=true;
  $('notificationOverview').hidden=true;
  $('notificationCenter').hidden=true;
  const button=$('refreshCloud');refreshControlOwners.set(button,refreshOwner);resetButton(button);
  button.disabled=false;button.onclick=refreshAll;
  $('toggleNotifications').onclick=()=>{
   if(!identity())return;
   clearReturn();
   if(typeof closeNotifications==='function')closeNotifications();
   else if(typeof restoreTab==='function')restoreTab('Notes');
  };
  function filter(unread){if(!identity())return;onlyUnread=unread;for(const [id,on] of [['showAllNotifications',!unread],['showUnreadNotifications',unread]])$(id)?.setAttribute('aria-pressed',String(on));render();}
  if($('showAllNotifications'))$('showAllNotifications').onclick=()=>filter(false);
  if($('showUnreadNotifications'))$('showUnreadNotifications').onclick=()=>filter(true);
  const groupPick=$('notificationGroupScope');
  if(groupPick)groupPick.onchange=()=>{
   if(!identity())return;
   chosenGroup=[...groupPick.options].some(o=>o.value===groupPick.value)?groupPick.value:'';
   $('markNotificationsRead').textContent=chosenGroup?'本群組全標已讀':'全部標示已讀';render();
  };
  $('markNotificationsRead').onclick=()=>{
   if(!identity())return;
   const saved=markers.markAll(visibleGroups().map(x=>x.id));
   render();
   onStatus(saved?(chosenGroup?'已將本群組目前通知全部標示已讀。':'已將目前通知全部標示已讀。'):
    '目前已標示已讀，但本機儲存不可用，重新開啟後可能重置。',{transient:saved});
  };
  document.addEventListener('visibilitychange',syncVisibleTimer);
  syncVisibleTimer(true);
  if(!document.hidden)void refresh({quiet:true}).catch(error=>{
   if(identity())setStatus('暫時無法讀取通知：'+safeText(error?.code||error?.message||error));
  });
 }
 function stop(){
  if(stopped)return;
  stopped=true;invalidateHints();source.invalidate();clearReturn();releaseTimer();
  document.removeEventListener('visibilitychange',syncVisibleTimer);
  const button=$('refreshCloud');
  if(!ownsControl(button))return;
  refreshControlOwners.delete(button);resetButton(button);button.onclick=null;button.disabled=true;
  for(const id of ['toggleNotifications','showAllNotifications','showUnreadNotifications','markNotificationsRead']){
   const control=$(id);if(control)control.onclick=null;
  }
  const groupPick=$('notificationGroupScope');if(groupPick)groupPick.onchange=null;
  chosenGroup='';groupChoiceKey='';setGroupChoices([]);
  entries=[];renderedKey=null;
  $('notificationOverview').hidden=true;
  $('notificationList').replaceChildren();
  $('notificationCount').hidden=true;
 }
 return Object.freeze({start,stop,refresh,refreshAll,returnToNotifications,applyVerifiedGroups,
  onTabChange:()=>{if(returnContext)clearReturn()}
 });
}

