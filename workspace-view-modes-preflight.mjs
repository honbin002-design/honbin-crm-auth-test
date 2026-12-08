// Exercise the actual view/edit helpers with synthetic DOM and draft records.
// No Firebase SDK, network, credentials or production writes.
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { getRecordLinks,withRecordLinks } from './crm-record-links.mjs';
import {photoLine,addDrivePhoto} from './firebase-drive-photo-links.mjs';
import {attachmentLine} from './crm-drive-client.mjs';
import {offlineAttachments} from './crm-offline-attachments.mjs';
import {readFileSync} from 'node:fs';
const html=readFileSync('workspace-v2.html','utf8');
const fragment=(start,end)=>{const a=html.indexOf(start),b=html.indexOf(end,a);assert(a>=0&&b>a);return html.slice(a,b)};
class Element{
 constructor(tag='div'){this.tagName=tag.toUpperCase();this.children=[];this.hidden=false;this.dataset={};this.value='';this.checked=false;this.textContent='';this.parentNode=null;this.classes=new Set();this.classList={add:x=>this.classes.add(x),remove:x=>this.classes.delete(x),contains:x=>this.classes.has(x),toggle:(x,on)=>on?this.classes.add(x):this.classes.delete(x)}}
 append(...children){for(const c of children){if(c.parentNode)c.parentNode.children=c.parentNode.children.filter(x=>x!==c);c.parentNode=this;this.children.push(c)}}
 replaceChildren(...children){for(const c of this.children)c.parentNode=null;this.children=[];this.append(...children)}
 get isConnected(){return this.root||!!this.parentNode?.isConnected}
 querySelectorAll(selector){const tags=selector.toUpperCase().split(',');return this.children.flatMap(c=>[...(tags.includes(c.tagName)?[c]:[]),...c.querySelectorAll(selector)])}
 setAttribute(k,v){this[k]=v}
 remove(){if(this.parentNode){this.parentNode.children=this.parentNode.children.filter(n=>n!==this);this.parentNode=null;}}
 insertBefore(node,before){const i=this.children.indexOf(before);assert(i>=0);for(const c of node.children){c.parentNode=this;}this.children.splice(i,0,...node.children);node.children=[];}
 focus(){} scrollIntoView(){}
}
const nodes=new Map(),$=id=>{if(!nodes.has(id)){const e=new Element();e.root=true;e.id=id;nodes.set(id,e)}return nodes.get(id)};
const window={scrollTo(){}};window.parent=window;
let writable=true,draft=null;
const messages=[];
const frames=new Map();let nextFrame=0;
const flushPaint=()=>{for(let i=0;frames.size&&i<24;i++){const pending=[...frames];for(const [id,f] of pending){if(frames.delete(id))f();}}assert.equal(frames.size,0)};
const sandbox={$,window,getRecordLinks,withRecordLinks,crmShortName:(_kind,name)=>name,uid:'synthetic',epoch:1,auth:{currentUser:{uid:'synthetic'}},performance:{now:()=>0},closeNotebookMenus:()=>{},noteEditOrigin:null,photoLine,attachmentLine,offlineAttachments,globalRecordOrigin:false,authenticated:true,navigator:{onLine:true},scope:()=>({mode:'PRIVATE'}),document:{createElement:tag=>new Element(tag),createDocumentFragment:()=>new Element('fragment'),documentElement:{classList:{contains:()=>false}}},location:{origin:'https://synthetic.test'},
 requestAnimationFrame:f=>{frames.set(++nextFrame,f);return nextFrame;},cancelAnimationFrame:id=>frames.delete(id),mk:(tag,text='')=>Object.assign(new Element(tag),{textContent:text}),
 mayWrite:()=>writable,say:m=>messages.push(m),context:()=>({uid:'synthetic'}),session:()=>({uid:'synthetic',epoch:1}),check:()=>{},drafts:{read:async()=>draft},items:[],current:null,pendingId:null,selected:{name:'合成記事群組'},taskSelected:{name:'合成任務群組'}};
const ctx=vm.createContext(sandbox);
vm.runInContext(readFileSync('note-rich-editor.mjs','utf8').replaceAll('export function ','function '),ctx);
vm.runInContext("const isNoteAttachment=line=>!!(attachmentLine(line)||photoLine(line)); const richEditor={load(){},focus(){}};",ctx);
vm.runInContext(fragment('async function openLinkedMaster(','async function launchQueuedQuick(')+fragment('let noteRelated=null;','function draftSnap()')+fragment('let availableNoteDraft=null','async function loadNotes('),ctx);
const run=code=>vm.runInContext(code,ctx);
$('noteEditor').hidden=true;
ctx.note={id:'note-1',version:7,title:'檢視測試',content:'安全的合成內容'};
run('openNoteView(note)');flushPaint();
assert.equal($('cloudRecordView').hidden,false);
assert.equal($('cloudRecordView').dataset.mode,'view');
assert.equal($('cloudRecordGroup').textContent,'群組：合成記事群組');
assert.equal($('noteEditor').hidden,true,'title opens read-only view');
assert.equal($('cloudRecordBody').querySelectorAll('input,textarea,select').length,0);
assert.equal(ctx.current,null,'view does not establish edit version');
ctx.photoNote={...ctx.note,content:addDrivePhoto('現場紀錄','https://drive.google.com/file/d/A12345678901234567890123456789012/view')};
run('openNoteView(photoNote)');flushPaint();
assert.equal($('cloudRecordBody').querySelectorAll('figure').length,1,'shared photo renders in read-only note');
const linked={customer:{id:'C_'+'a'.repeat(64),name:'合成客戶'},product:null};
ctx.noteWithLink={...ctx.note,content:withRecordLinks(ctx.note.content,linked,30000)};
run('openNoteView(noteWithLink)');flushPaint();
assert.deepEqual($('cloudRecordBody').querySelectorAll('button').map(x=>x.textContent),['關聯客戶：合成客戶']);
run('editCloudRecord()');
assert.deepEqual(getRecordLinks(run('packedNoteContent()')).links,linked);
assert.equal($('noteEditor').hidden,false,'explicit edit opens editor');
assert.equal(ctx.current.id,'note-1');assert.equal(ctx.current.version,7,'optimistic version retained');
assert.equal($('noteContent').value,'安全的合成內容');
run('clearEditor();openNoteView(note)');
writable=false;run('openNoteView(note);editCloudRecord()');
assert.equal($('cloudRecordEdit').hidden,true,'VIEWER has no edit action');
assert.equal($('noteEditor').hidden,true);
writable=true;
const home=new Element();home.root=true;
const body=new Element(),reply=new Element('textarea');reply.value='';
body.append(reply);home.append(body);ctx.body=body;
ctx.task={id:'task-1',title:'指派任務'};
run("showCloudRecord({kind:'task',item:task,body,canEdit:true})");
assert.equal(run('taskEditAllowed(task)'),false,'view cannot submit task changes');
assert.equal($('cloudRecordGroup').textContent,'群組：合成任務群組');
run('editCloudRecord()');reply.value='尚未送出的回覆';
const lazy=new Element('input');lazy.value='2026-11-01';ctx.lazy=lazy;run('body.append(taskEditControls(lazy))');lazy.value='2026-12-01';
assert.equal(run('taskEditAllowed(task)'),true);
run('backCloudRecord()');
assert.equal(reply.value,'','cancel restores unsaved input');
assert.equal(lazy.value,'2026-11-01','cancel restores late-loaded review date too');
assert.equal(run('taskEditAllowed(task)'),false);
run('backCloudRecord()');
assert.equal(body.parentNode,home,'return preserves original task list');
assert.equal($('tasksPanel').hidden,false);
draft={title:'草稿',content:'未上傳的合成草稿',active:{id:'note-1',version:7}};
await run('restoreDraft()');
assert.equal($('noteEditor').hidden,true,'restoring draft never automatically opens editor');
assert.equal($('resumeNoteDraft').hidden,false);
run('resumeNoteDraft()');
assert.equal($('noteEditor').hidden,false);
assert.equal($('noteContent').value,'未上傳的合成草稿');
assert.equal(ctx.current.version,7);
assert.equal((html.match(/if\(!taskEditAllowed\(item\)\)/g)||[]).length,3,'completion, extension and review require edit mode');
console.log('CLOUD_NOTE_TASK_READONLY_EDIT_PERMISSION_CANCEL_AND_DRAFT_PASS');
