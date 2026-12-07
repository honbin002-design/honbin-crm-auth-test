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
export async function exportPrivateNotes(items,uid){
 const records=normalizePrivateNotes(items,uid),notes=[];
 const total=records.reduce((n,r)=>n+r.attachments.reduce((a,f)=>a+f.blob.size,0),0);
 if(total>96*1024*1024)throw Error('私人記事附件超過單檔備份上限；沒有清除任何資料。');
 for(const n of records){const attachments=[];for(const f of n.attachments)attachments.push({id:f.id,name:f.name,mime:f.mime,size:f.blob.size,sha256:await sha(f.blob),base64:await toB64(f.blob)});notes.push({...n,attachments});}
 return {format:'honbin-crm-private-notes-local',schema:1,ownerUid:uid,createdAt:new Date().toISOString(),noteCount:notes.length,notes};
}
export async function readPrivateNotesBackup(file,uid){
 if(!file||file.size>150*1024*1024)throw Error('備份檔無法讀取或超過安全上限');
 const raw=JSON.parse(await file.text());return readPrivateNotesArchive(raw,uid);
}
export async function readPrivateNotesArchive(raw,uid){
 if(raw?.format==='honbin-crm-migration-backup'&&raw.schema===1&&raw.uid===uid){
  if(raw.localPrivateNotes)return readPrivateNotesArchive(raw.localPrivateNotes,uid);
  if(!Array.isArray(raw.privateNotes)||raw.counts?.privateNotes!==raw.privateNotes.length)throw Error('舊備份私人記事筆數不符');
  return normalizePrivateNotes(raw.privateNotes,uid);
 }
 if(raw?.format!=='honbin-crm-private-notes-local'||raw.schema!==1||raw.ownerUid!==uid||!Array.isArray(raw.notes)||raw.notes.length!==raw.noteCount||raw.notes.length>10000)throw Error('備份格式不支援、帳號不符或內容不完整');
 const notes=[];
 for(const n of raw.notes){if(!Array.isArray(n?.attachments)||n.attachments.length>12)throw Error('附件清單不正確');const attachments=[];for(const f of n.attachments){const blob=fromB64(f);if(!/^[a-f0-9]{64}$/.test(f.sha256)||await sha(blob)!==f.sha256)throw Error('備份附件已損壞');attachments.push({id:f.id,name:f.name,mime:f.mime,blob});}notes.push({...n,attachments});}
 return normalizePrivateNotes(notes,uid);
}
