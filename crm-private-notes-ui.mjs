import {getRecordLinks,withRecordLinks} from './crm-record-links.mjs?v=20261208-recordLinks1';
import {localPreferences} from './crm-local-preferences.mjs';
import {durablePrivateNotes} from './crm-private-notes-db.mjs?v=20261208-audit3';
import {createRichEditor,richNotePlainText,parseNote,renderRichBlock} from './note-rich-editor.mjs?v=20261208-refine1';
import {normalizePrivateNotes,exportPrivateNotes,readPrivateNotesBackup} from './crm-private-notes-transfer.mjs';
import {attachmentLine} from './crm-drive-client.mjs?v=20261103-central-v1';
import {photoLine} from './firebase-drive-photo-links.mjs?v=20261103-v1';
const MAX_FILE=20*1024*1024,MAX_NOTE=35*1024*1024;
const isOldAttachment=s=>Boolean(attachmentLine(s)||photoLine(s));
export function mountPrivateNotes({root,currentUid,connected,readLegacy,notify=()=>{},shortName=(kind,v)=>v,onLinkedRecord=null}){
 const $=id=>root.querySelector('#'+id),status=$('localNoteStatus'),list=$('localNoteList'),form=$('localNoteForm'),query=$('localNoteSearch'),title=$('localNoteTitle'),source=$('localNoteContent');
 const db=durablePrivateNotes({factory:globalThis.indexedDB,currentUid}),prefs=localPreferences({storage:localStorage,currentUid});
 let related=null,note=null,attachmentList=[],showTrash=false,working=false,viewEpoch=0,queryEpoch=0,enabled=false,changed=false,clues=[],draftTimer=0,draftOps=Promise.resolve(),quiet=false,draftChange=0,draftQueued=0;
 const queuedDrafts=new Map();let draftPumpActive=false;
 const say=s=>{status.textContent=s;};
 let afterQuick=null,pinnedOnly=false;
 const alive=()=>{const uid=currentUid();if(!enabled||!uid)throw Error('請先登入自己的帳號');return {uid,epoch:viewEpoch};};
 const check=t=>{if(!enabled||t.epoch!==viewEpoch||t.uid!==currentUid())throw Error('帳號或畫面已切換');};
 const make=(tag,label)=>{const el=document.createElement(tag);el.textContent=label;return el;};
 const btn=(label,fn)=>{const b=make('button',label);b.type='button';b.className='alt';b.onclick=fn;return b;};
 function packed(){return related?withRecordLinks(source.value,related,30000):source.value;}
 function currentDraft(){
  if(!note||form.hidden)return null;
  try{return {id:note.id,version:note.version,title:title.value,content:packed(),attachments:[...attachmentList],savedAt:Date.now()};}
  catch(error){say(error.message||'本機草稿尚未保存。');return null;}
 }
 function persistDraft(){
  clearTimeout(draftTimer);draftTimer=0;
  if(!changed||quiet||!enabled||draftChange===draftQueued)return;
  const uid=currentUid(),value=currentDraft(),generation=viewEpoch,change=draftChange;
  if(!uid||!value)return;
  draftQueued=change;
  queuedDrafts.set(JSON.stringify([uid,value.id]),{uid,value,generation,change});
  if(draftPumpActive)return;
  draftPumpActive=true;
  draftOps=(async()=>{
   try{
    while(queuedDrafts.size){
     const [key,next]=queuedDrafts.entries().next().value;queuedDrafts.delete(key);
     if(currentUid()!==next.uid)continue;
     try{await db.saveDraft(next.value);}catch{
      // Permit a later lifecycle flush to retry only the failed latest snapshot.
      if(draftQueued===next.change)draftQueued=0;
      if(enabled&&next.generation===viewEpoch&&currentUid()===next.uid)
       say('草稿未能保存在本機，請儘快儲存或複製目前內容。');
     }
    }
   }finally{draftPumpActive=false;}
  })();
 }
 const flag=()=>{
  if(quiet||!enabled)return;
  changed=true;draftChange++;
  if(draftTimer)return;
  // Begin the first IndexedDB write immediately; a burst only needs one trailing write.
  persistDraft();draftTimer=setTimeout(persistDraft,160);
 };
 const editor=createRichEditor({root:$('localNoteRich'),source,onChange:flag,isAttachment:isOldAttachment,attachmentLabel:l=>attachmentLine(l)?.name||'舊版 Drive 照片',canPaste:()=>enabled&&!working,onPasteFiles:files=>{try{addFiles(files)}catch(e){say(e.message)}}});
 function editorValue(value,keep=false){
  const decoded=getRecordLinks(value);
  if(!keep)related=decoded.links;
  quiet=true;try{source.value=decoded.body;editor.load(decoded.body);changed=false;}finally{quiet=false;}
  const notice=$('localNoteRelated');if(notice){notice.hidden=!related;notice.textContent=[related?.customer?'關聯客戶：'+shortName('customer',related.customer.name):'',related?.product?'關聯產品：'+related.product.code:''].filter(Boolean).join('｜');}
 }
 function wipe(){
  note=null;attachmentList=[];clues=[];title.value='';editorValue('');form.hidden=true;$('localNoteAttachments').replaceChildren();$('localLegacyAttachmentInfo').textContent='';
 }
 function showAttachments(){
  const box=$('localNoteAttachments');box.replaceChildren();
  for(const f of attachmentList){
   const a=make('p',f.name+'（'+Math.ceil(f.blob.size/1024)+' KB）');
   a.append(' ',btn('開啟附件',()=>{
    if(!enabled||!currentUid())return;
    // Always download stored bytes rather than execute imported content.
    const u=URL.createObjectURL(f.blob),link=document.createElement('a');link.href=u;link.download=f.name;link.rel='noopener';link.click();setTimeout(()=>URL.revokeObjectURL(u),30_000);
   }),btn('移除',()=>{attachmentList=attachmentList.filter(x=>x.id!==f.id);flag();showAttachments()}));box.append(a);
  }
  $('localLegacyAttachmentInfo').textContent=clues.length?'此記事有 '+clues.length+' 個舊 Drive 附件線索。原連結仍保留，未下載的舊檔不保證離線可開。':'';
 }
 function addFiles(files){
  if(!enabled||working||form.hidden)return;
  const next=[...attachmentList];for(const file of files){if(file.size>MAX_FILE)throw Error('每個本機附件最多 20 MB。');next.push({id:crypto.randomUUID(),name:String(file.name||'貼上附件').slice(0,255),mime:String(file.type||'application/octet-stream'),blob:file});}
  if(next.length>12||next.reduce((a,f)=>a+f.blob.size,0)>MAX_NOTE)throw Error('單篇最多 12 個附件、合計 35 MB。');
  attachmentList=next;flag();showAttachments();
 }
 async function refresh(){
  const t=alive(),n=++queryEpoch;
  const draft=await db.search(query.value,{deleted:showTrash});check(t);if(n!==queryEpoch)return;
  list.hidden=false;$('localPrivateNoteView').hidden=true;
  const mine=id=>(prefs.read().pins||[]).includes(JSON.stringify(['private-notes',String(id)]));
  list.replaceChildren();const vals=draft.filter(item=>!pinnedOnly||showTrash||mine(item.id)).sort((a,b)=>Number(mine(b.id))-Number(mine(a.id))||(b.updatedAt||0)-(a.updatedAt||0));
  if(!vals.length)list.append(make('p',showTrash?'回收筒沒有記事。':'沒有符合的本機記事。'));
  for(const item of vals){
   const row=make('article','');row.className='note-card';
   const label=btn((mine(item.id)?'📌 ':'')+(item.title||'未命名記事'),()=>showDetail(item));
   label.className='note-title-button';
   const brief=richNotePlainText(getRecordLinks(item.content).body,isOldAttachment).slice(0,70);
   const changedAt=item.updatedAt?new Date(item.updatedAt).toLocaleString('zh-TW'):'';
   const count=item.attachments?.length||0;
   row.append(label,make('small',[changedAt,count?'附件 '+count:'',brief].filter(Boolean).join('｜')));
   if(showTrash){label.disabled=true;row.append(btn('復原',()=>void run(async t=>{await db.restore(item.id,item.version);check(t);await refresh();say('已復原。')})));}
   list.append(row);
  }
 }
 function showDetail(item){
  if(!enabled||!currentUid())return;
  const root=$('localPrivateNoteView');root.replaceChildren();
  root.append(btn('〈 返回列表',()=>{root.hidden=true;list.hidden=false;}),make('h3',item.title||'未命名記事'));
  const decoded=getRecordLinks(item.content);
  if(decoded.links){
   const scope=make('div','');scope.className='crm-linked-summary';
   for(const [kind,value] of Object.entries(decoded.links))if(value){
    const label=kind==='customer'?'關聯客戶：'+shortName('customer',value.name):'關聯產品：'+value.code;
    scope.append(onLinkedRecord?btn(label,()=>void onLinkedRecord(kind,value.id)):make('small',label));
   }
   root.append(scope);
  }
  const body=make('div','');for(const block of parseNote(decoded.body,isOldAttachment))if(block.type!=='attachment')renderRichBlock(body,block);
  root.append(body);
  for(const file of item.attachments||[])root.append(btn('附件：'+file.name,()=>{
   if(!enabled||!currentUid())return;
   const u=URL.createObjectURL(file.blob),link=document.createElement('a');link.href=u;link.download=file.name;link.click();setTimeout(()=>URL.revokeObjectURL(u),30_000);
  }));
  root.append(btn('編輯',()=>{root.hidden=true;begin(item);}),btn('複製為新記事',()=>{
   if(!enabled||!currentUid()||working)return;
   const original=String(item.title||'未命名記事').slice(0,112);
   begin({id:crypto.randomUUID(),version:0,title:original+'（副本）',content:item.content||'',
    attachments:(item.attachments||[]).map(f=>({...f,id:crypto.randomUUID()}))});
   flag();say('已開啟未儲存的副本，原記事不會變更。');
  }),btn('切換置頂',()=>{
   prefs.pin('private-notes',String(item.id));say('已更新本機置頂。');root.hidden=true;void refresh();
  }),btn('刪除',()=>void run(async t=>{
   if(!confirm('將這則記事移到本機回收筒？'))return;
   await db.remove(item.id,item.version);check(t);if(note?.id===item.id)wipe();await refresh();say('已移到本機回收筒。');
  })));
  root.hidden=false;list.hidden=true;root.querySelector('button')?.focus({preventScroll:true});
 }
 function begin(item){
  if(!enabled||working)return;
  if(changed)persistDraft();
  note=item??{id:crypto.randomUUID(),title:'',content:'',version:0,attachments:[]};
  $('localPrivateNoteView').hidden=true;list.hidden=true;
  title.value=note.title;attachmentList=[...(note.attachments||[])];clues=String(note.content||'').split('\n').filter(isOldAttachment);
  editorValue(note.content||'');showAttachments();form.hidden=false;title.focus();
 }
 async function run(fn){
  if(working)return;
  let t;try{t=alive();working=true;await fn(t)}
  catch(e){if(enabled&&t?.epoch===viewEpoch)say(e?.name==='QuotaExceededError'?'本機空間不足，原記事仍保留。請先備份。':e?.message==='VERSION_CONFLICT'?'其他頁面已修改此記事，原資料與你的輸入都保留。請先複製輸入再重新開啟。':String(e?.message||e))}
  finally{working=false}
 }
 $('localNoteSaveTemplate').onclick=()=>{
  if(!note||!enabled||!currentUid())return;
  const content=String(source.value||'').split('\n').filter(line=>!isOldAttachment(line)).join('\n');
  if(!title.value.trim()&&!content.trim()){say('先輸入要保存的範本文字。');return;}
  if(prefs.getTemplate('notes')&&!confirm('將這份文字取代裝置上的原記事範本？'))return;
  say(prefs.template('notes',{title:title.value,content})?'記事範本已保存在本機，不包含附件。':'無法保存本機範本。');
 };
 $('localNoteApplyTemplate').onclick=()=>{
  if(!enabled||!note||!currentUid())return;
  if(note.version>0){say('請新建記事後再套用範本，避免覆蓋原文。');return;}
  const saved=prefs.getTemplate('notes');if(!saved){say('還沒有本機的記事範本。');return;}
  if((title.value||source.value)&&!confirm('用範本更換未儲存的標題與文字？附件保留。'))return;
  title.value=String(saved.title||'').slice(0,120);editorValue(String(saved.content||'').slice(0,30000),true);flag();
  say('已套用範本，尚未儲存。');
 };
 title.oninput=flag;
 $('localNoteNew').onclick=()=>begin(null);
 $('localNoteTrash').onclick=()=>void run(async()=>{showTrash=!showTrash;$('localNoteTrash').textContent=showTrash?'返回記事':'回收筒';await refresh()});
 $('localNotePinned').onclick=()=>{pinnedOnly=!pinnedOnly;showTrash=false;$('localNoteTrash').textContent='回收筒';$('localNotePinned').setAttribute('aria-pressed',String(pinnedOnly));void refresh();};
 query.oninput=()=>{if(enabled)void refresh().catch(()=>{});};
 $('localNoteCancel').onclick=()=>{persistDraft();const done=afterQuick;afterQuick=null;wipe();if(done)done('cancelled');else void refresh();};
 $('localNoteRestoreDraft').onclick=()=>void run(async t=>{
  persistDraft();await draftOps;check(t);const files=await db.listDrafts();check(t);
  if(!files.length){say('目前沒有本機草稿。');return;}
  const d=files[0];working=false;begin({...d,version:d.version||0});flag();say('已恢復最新草稿；如原記事已變更，儲存會提示。');
 });
 $('localNoteFile').onchange=event=>{try{addFiles(event.target.files)}catch(e){say(e.message)}finally{event.target.value=''}};
 form.onsubmit=e=>{e.preventDefault();void run(async t=>{
  if(!note)return;
  const raw=String(source.value||'');
  const v=normalizePrivateNotes([{id:note.id,title:title.value.trim()||richNotePlainText(raw,isOldAttachment).split('\n').find(x=>x.trim())?.trim()?.slice(0,120)||new Date().toLocaleDateString('zh-TW')+' 記事',content:packed(),version:note.version,attachments:attachmentList}],t.uid)[0];
  if(!v.title.trim()||!raw.trim()&&!attachmentList.length)throw Error('請輸入記事內容或附加檔案。');
  await db.save({id:v.id,title:v.title,content:v.content,expectedVersion:note.version,attachments:v.attachments});
  check(t);clearTimeout(draftTimer);await draftOps;check(t);const cleaned=await db.dropDraft(v.id).then(()=>true,()=>false);check(t);const done=afterQuick;afterQuick=null;wipe();if(done){done('saved');return;}await refresh();say(cleaned?'已存於本機，不寫入雲端。':'記事已存於本機；舊草稿尚未清除。');
 })};
 $('localNoteLegacy').onclick=()=>void run(async t=>{
  if(!connected())throw Error('從舊雲端讀取需要連線；離線可改匯入原備份。');
  if(!confirm('只讀取本人舊私人記事，匯入後不刪除雲端原件、不蓋掉已有本機記事。繼續嗎？'))return;
  const incoming=normalizePrivateNotes(await readLegacy(),t.uid,{ownerRequired:true});check(t);
  const before=(await db.list()).length;check(t);
  const total=(await db.importNotes(incoming)).length;check(t);await refresh();say('已匯入 '+(total-before)+' 筆；舊版 Drive 附件線索保留，原雲端資料未動。');
 });
 $('localNoteImport').onchange=e=>{const f=Array.from(e.target.files||[]);e.target.value='';if(!f.length)return;void run(async t=>{
  const incoming=await readPrivateNotesBackup(f,t.uid);check(t);
  if(!confirm('匯入 '+incoming.length+' 筆本帳號記事及 '+incoming.drafts.length+' 筆草稿？現有資料不覆蓋。'))return;
  check(t);const old=(await db.list()).length;const all=await db.importNotes(incoming);check(t);const restored=await db.importDrafts(incoming.drafts);check(t);await refresh();say('已匯入 '+(all.length-old)+' 筆私人記事及 '+restored+' 筆草稿。');
 })};
 $('localNoteBackup').onclick=()=>void run(async t=>{
  persistDraft();await draftOps;check(t);const notes=await db.list(),drafts=await db.listDrafts();check(t);const backup=await exportPrivateNotes(notes,t.uid,drafts);check(t);
  const url=URL.createObjectURL(new Blob([JSON.stringify(backup)],{type:'application/json'})),link=document.createElement('a');
  link.href=url;link.download='鴻繽CRM私人記事_'+new Date().toISOString().slice(0,10)+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),60_000);say('本機私人記事備份已產生，請存到「檔案」。');
 });
 document.addEventListener('visibilitychange',()=>{if(document.hidden)persistDraft();});
 window.addEventListener('pagehide',persistDraft);
 return {async searchTitles(phrase,uid){
  if(!uid||uid!==currentUid())return [];
  const rows=await db.searchTitles(phrase);
  return currentUid()===uid?rows:[];
 },async openFromSearch(id,uid){
  if(!enabled||!uid||uid!==currentUid())return false;
  const t=alive();queryEpoch++;
  const item=await db.getOne(id);check(t);
  if(!item||item.deleted)return false;
  showDetail(item);return true;
 },quickStart(callback,seed=''){if(!enabled||!currentUid())return false;afterQuick=callback;begin(null);if(seed){editorValue(seed);flag()}return true;},show(){
  root.hidden=false;enabled=true;
  const logged=!!currentUid();$('localNoteControls').hidden=!logged;
  if(!logged){wipe();list.replaceChildren();say('請先在雲端設定登入本人的 Google 帳號。已登入並驗證後才會顯示本人記事。');return;}
  say(connected()?'私人記事只保存於本機。':'離線：可使用本機私人記事，不會連線。');
  void refresh().catch(e=>{if(enabled&&currentUid())say(e.message);});
  notify();
 },hide(){persistDraft();afterQuick=null;enabled=false;viewEpoch++;queryEpoch++;root.hidden=true;list.replaceChildren();wipe();},
 resetAccount(){afterQuick=null;clearTimeout(draftTimer);draftTimer=0;queuedDrafts.clear();enabled=false;viewEpoch++;queryEpoch++;showTrash=false;pinnedOnly=false;query.value='';list.replaceChildren();wipe();root.hidden=true;},
 async exportForArchive(uid){if(uid!==currentUid())throw Error('ACCOUNT_CHANGED');persistDraft();await draftOps;const notes=await db.list(),drafts=await db.listDrafts();if(uid!==currentUid())throw Error('ACCOUNT_CHANGED');return exportPrivateNotes(notes,uid,drafts);}};
}
