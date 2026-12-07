import {attachmentLine} from './crm-drive-client.mjs?v=20261103-central-v1';
// Imports only the signed-in member's private notes, never groups, tasks or orders.
const ID=/^[A-Za-z0-9_-]{1,150}$/;
const toTime=x=>{
 if(Number.isFinite(x))return x;
 if(typeof x?.toMillis==='function')return x.toMillis();
 if(Number.isFinite(x?.seconds))return x.seconds*1000;
 if(typeof x==='string'){const n=Date.parse(x);if(Number.isFinite(n))return n}
 return 0;
};
export function normalizePrivateNotes(items,uid,{ownerRequired=false}={}){
 if(!ID.test(String(uid||''))||!Array.isArray(items)||items.length>10000)throw Error('備份帳號或記事格式不正確');
 const ids=new Set();
 return items.map(n=>{
  if(!n||!ID.test(String(n.id||''))||ids.has(n.id)||typeof n.title!=='string'||n.title.length>120||typeof n.content!=='string'||n.content.length>30000)throw Error('記事內容或識別碼不正確');
  if((ownerRequired&&!n.ownerUid)||(n.ownerUid&&n.ownerUid!==uid)||(n.groupId!=null&&n.groupId!==''))throw Error('無法匯入其他帳號或共用資料');
  ids.add(n.id);
  let attachments=[];
  if(n.attachments!==undefined){
   if(!Array.isArray(n.attachments)||n.attachments.length>12)throw Error('附件清單不正確');
   const attachmentIds=new Set();
   attachments=n.attachments.map(f=>{
    if(!f||!ID.test(String(f.id||''))||attachmentIds.has(f.id)||typeof f.name!=='string'||f.name.length>255||typeof f.mime!=='string'||f.mime.length>100||!(f.blob instanceof Blob)||f.blob.size>20*1024*1024)throw Error('附件格式或大小不正確');
    attachmentIds.add(f.id);return {id:f.id,name:f.name,mime:f.mime,blob:f.blob};
   });
   if(attachments.reduce((a,f)=>a+f.blob.size,0)>35*1024*1024)throw Error('單篇附件超過本機安全上限');
  }
  return {id:String(n.id),title:n.title,content:n.content,version:Number.isSafeInteger(n.version)&&n.version>0?n.version:1,createdAt:toTime(n.createdAt),updatedAt:toTime(n.updatedAt),deleted:n.deleted===true,deletedAt:toTime(n.deletedAt)||null,attachments};
 });
}
const toB64=async blob=>{
 const u=new Uint8Array(await blob.arrayBuffer());let b='';for(let i=0;i<u.length;i+=32768)b+=String.fromCharCode(...u.subarray(i,i+32768));return btoa(b);
};
const fromB64=f=>{
 if(typeof f.base64!=='string'||f.base64.length>28*1024*1024||!Number.isSafeInteger(f.size)||f.size<0||f.size>20*1024*1024)throw Error('備份附件格式不正確');
 const bytes=Uint8Array.from(atob(f.base64),c=>c.charCodeAt(0));if(bytes.length!==f.size)throw Error('附件大小校驗失敗');
 return new Blob([bytes],{type:(typeof f.mime==='string'?f.mime:'')});
};
const sha=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');
function draftRecords(raw,uid){
 if(!Array.isArray(raw)||raw.length>100)throw Error('草稿清單不正確或超過 100 筆');
 return normalizePrivateNotes(raw,uid).map((n,i)=>{
  const o=raw[i],version=o.version;if(!Number.isSafeInteger(version)||version<0||!Number.isFinite(o.savedAt))throw Error('草稿版本或時間不正確');
  return {id:n.id,title:n.title,content:n.content,attachments:n.attachments,version,savedAt:o.savedAt};
 });
}
const withDrafts=(notes,drafts=[])=>Object.defineProperty(notes,'drafts',{value:drafts,enumerable:false});
async function encodeRecords(records){
 const all=[];
 for(const n of records){const attachments=[];for(const f of n.attachments)attachments.push({id:f.id,name:f.name,mime:f.mime,size:f.blob.size,sha256:await sha(f.blob),base64:await toB64(f.blob)});all.push({...n,attachments});}
 return all;
}
export async function exportPrivateNotes(items,uid,drafts=[]){
 const records=normalizePrivateNotes(items,uid),queued=draftRecords(drafts,uid);
 const total=[...records,...queued].reduce((n,r)=>n+r.attachments.reduce((a,f)=>a+f.blob.size,0),0);
 if(total>96*1024*1024)throw Error('私人記事及草稿附件超過單檔備份上限；沒有清除任何資料。');
 const notes=await encodeRecords(records),draftNotes=await encodeRecords(queued);
 return {format:'honbin-crm-private-notes-local',schema:1,ownerUid:uid,createdAt:new Date().toISOString(),noteCount:notes.length,notes,draftCount:draftNotes.length,drafts:draftNotes};
}
export async function readPrivateNotesBackup(fileOrFiles,uid){
 const selected=fileOrFiles&&typeof fileOrFiles.text==='function'?[fileOrFiles]:Array.from(fileOrFiles||[]);
 if(!selected.length||selected.length>32||selected.some(f=>!f||f.size>150*1024*1024)||selected.reduce((a,f)=>a+f.size,0)>230*1024*1024)throw Error('備份檔無法讀取或超過安全上限');
 const main=[],parts=new Map();
 for(const f of selected){
  const raw=JSON.parse(await f.text());
  if(raw.format==='honbin-crm-attachment-part'){
   if(raw.uid!==uid||!Number.isSafeInteger(raw.number)||raw.number<1||parts.has(raw.number))throw Error('附件分檔帳號或編號不符');
   parts.set(raw.number,raw);
  }else main.push(raw);
 }
 if(main.length!==1)throw Error('請選取一份主備份及其附件分檔。');
 return readPrivateNotesArchive(main[0],uid,parts);
}
async function readLegacyAttachments(raw,parts,notes,localIds,uid){
 const referenced=new Map();
 for(const note of notes){
  if(localIds.has(note.id))continue; // newer local copy already wins, never overwrite
  for(const line of String(note.content||'').split('\n')){
   const f=attachmentLine(line);if(!f)continue;
   if(!referenced.has(f.id))referenced.set(f.id,[]);
   referenced.get(f.id).push({note,ref:f});
  }
 }
 if(!referenced.size)return notes;
 const collected=[...(Array.isArray(raw.attachments)?raw.attachments:[])];
 for(const [number,part] of parts){
  const expected=raw.attachmentParts?.find(x=>x.number===number);
  if(part.uid!==uid||part.backupId!==raw.backupId||!expected||!Array.isArray(part.files)||!Array.isArray(expected.files)||part.files.length!==expected.files.length)throw Error('附件分檔不屬於這份主檔。');
  for(const f of part.files){
   const item=expected.files.find(x=>x.key===f.key);
   if(!item||item.sha256!==f.sha256||item.size!==f.size)throw Error('附件分檔清單不符。');
   collected.push(f);
  }
 }
 const done=new Set();
 for(const f of collected){
  if(f?.scope?.mode!=='PRIVATE'||f.scope.groupId||!referenced.has(f.id))continue;
  if(done.has(f.id))throw Error('私人附件分檔重複。');
  done.add(f.id);
  const matching=referenced.get(f.id);
  if(matching.some(x=>x.ref.size!==f.size))throw Error('舊私人附件大小不符。');
  const sample=matching[0].ref, blob=fromB64({base64:f.data,size:f.size,mime:sample.mime});
  if(!/^[a-f0-9]{64}$/.test(f.sha256)||await sha(blob)!==f.sha256)throw Error('舊私人附件校驗失敗。');
  for(const {note} of matching)if(!note.attachments.some(x=>x.id===f.id))note.attachments.push({id:f.id,name:sample.name,mime:sample.mime,blob});
 }
 return normalizePrivateNotes(notes,uid);
}
export async function readPrivateNotesArchive(raw,uid,parts=new Map()){
 if(raw?.format==='honbin-crm-migration-backup'&&raw.schema===1&&raw.uid===uid){
  if(!Array.isArray(raw.privateNotes)||raw.counts?.privateNotes!==raw.privateNotes.length)throw Error('舊備份私人記事筆數不符');
  const local=raw.localPrivateNotes?await readPrivateNotesArchive(raw.localPrivateNotes,uid):[];
  const old=normalizePrivateNotes(raw.privateNotes,uid);
  const ids=new Set(local.map(x=>x.id));
  return withDrafts(await readLegacyAttachments(raw,parts,[...local,...old.filter(x=>!ids.has(x.id))],ids,uid),local.drafts||[]);
 }
 if(raw?.format!=='honbin-crm-private-notes-local'||raw.schema!==1||raw.ownerUid!==uid||!Array.isArray(raw.notes)||raw.notes.length!==raw.noteCount||raw.notes.length>10000)throw Error('備份格式不支援、帳號不符或內容不完整');
 const decode=async records=>{const notes=[];
 for(const n of records){if(!Array.isArray(n?.attachments)||n.attachments.length>12)throw Error('附件清單不正確');const attachments=[];for(const f of n.attachments){const blob=fromB64(f);if(!/^[a-f0-9]{64}$/.test(f.sha256)||await sha(blob)!==f.sha256)throw Error('備份附件已損壞');attachments.push({id:f.id,name:f.name,mime:f.mime,blob});}notes.push({...n,attachments});}
 return notes;};
 const draft=raw.drafts===undefined?[]:raw.drafts;if(!Array.isArray(draft)||draft.length>100||(raw.drafts!==undefined&&raw.draftCount!==draft.length))throw Error('草稿備份筆數不符');
 return withDrafts(normalizePrivateNotes(await decode(raw.notes),uid),draftRecords(await decode(draft),uid));
}
