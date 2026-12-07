import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {cachedWorkspaceIndex} from '../crm-offline-browser.mjs';
import {readPrivateNotesArchive,exportPrivateNotes} from '../crm-private-notes-transfer.mjs';
const n=(id,groupId,title)=>({id,groupId,title,content:'填寫',version:1});
test('offline index exposes every already read page in verified groups, not stale copies or unapproved groups',()=>{
 const groups=[{id:'allowed',name:'共用'}];
 const rows=[{scope:['notes','SHARED','allowed',1],at:20,value:{items:[n('a','allowed','後讀筆')]}},{scope:['notes','SHARED','allowed',0],at:10,value:{items:[n('a','allowed','舊筆'),n('b','allowed','另一筆')]}},{scope:['notes','SHARED','revoked',0],at:30,value:{items:[n('c','revoked','不可顯示')]}},{scope:['tasks','allowed','DONE',4],at:17,value:{items:[n('d','allowed','已讀歷史任務')]}},{scope:['orders','allowed','PARTIAL'],at:11,value:{items:[{id:'e',details:{productName:'已讀部分到貨',lineItems:[{productName:'第二項'}]}}]}}];
 const out=cachedWorkspaceIndex(rows,groups);
 assert.deepEqual(out.map(x=>x.title),['後讀筆','已讀歷史任務','已讀部分到貨','另一筆']);assert.match(out.find(x=>x.id==='e').info,/第二項/);
});
test('private restoration may merge old and new; private attachment parts preserved and checked',async()=>{
 const uid='memberA',blob=new Blob(['private cleared'],{type:'text/plain'}),bytes=Buffer.from(await blob.arrayBuffer()),id='SYNTH_ATTACHMENT_12',f={id,name:'合成.txt',mime:'text/plain',size:bytes.length};
 const digest=createHash('sha256').update(bytes).digest('hex');
 const data={...f,key:'scope-file-test',scope:{mode:'PRIVATE'},sha256:digest,data:bytes.toString('base64')};
 const local=await exportPrivateNotes([{id:'replace',title:'本機較新',content:'保留',version:3}],uid);
 const old=[{id:'replace',title:'舊版',content:'不能覆蓋',ownerUid:uid,version:1},{id:'legacy',title:'另筆',content:'📎 CRM附件 '+JSON.stringify(f),ownerUid:uid,version:1}];
 const archive={format:'honbin-crm-migration-backup',schema:1,uid,localPrivateNotes:local,privateNotes:old,counts:{privateNotes:2},backupId:'TEST_BACKUP',attachmentParts:[{number:1,files:[{key:data.key,size:data.size,sha256:data.sha256}]}]};
 const part={uid,backupId:'TEST_BACKUP',number:1,files:[data]};
 const all=await readPrivateNotesArchive(archive,uid,new Map([[1,part]]));assert.equal(all.length,2);assert.equal(all[0].title,'本機較新');
 assert.equal(await all[1].attachments[0].blob.text(),'private cleared');
 await assert.rejects(()=>readPrivateNotesArchive(archive,'memberB',new Map([[1,part]])));
 await assert.rejects(()=>readPrivateNotesArchive(archive,uid,new Map([[1,{...part,files:[{...data,data:Buffer.alloc(bytes.length).toString('base64')}]}]])),/校驗/);
});
import {visibleArrivalShortcut,matchesOrderFilter} from '../orders-workspace-ui.mjs';
import {cachedWorkOverview} from '../crm-offline-browser.mjs';
test('waiting/partial orders include dates and completed orders never appear as arrivals',()=>{
 const item=(status,dueDate)=>({details:{status,dueDate}});
 assert.equal(matchesOrderFilter(item('PARTIAL','2026-12-08'),'ORDERED'),true);
 assert.equal(visibleArrivalShortcut(item('PARTIAL','2026-12-08'),'today','2026-12-08'),true);
 assert.equal(visibleArrivalShortcut(item('ORDERED','2026-12-07'),'late','2026-12-08'),true);
 for(const entry of [item('PENDING','2026-12-07'),item('RECEIVED','2026-12-07'),item('ORDERED','')])
  assert.equal(visibleArrivalShortcut(entry,'late','2026-12-08'),false);
});
test('work index respects visible tombstones and overview uses the real assignedUid field',()=>{
 const groups=[{id:'one',name:'Shared'}];
 const rows=[{scope:['notes','SHARED','one',0],at:5,value:{items:[{id:'gone',deleted:true}]}},{scope:['notes','SHARED','one',1],at:1,value:{items:[{id:'gone'}]}},
 {scope:['tasks','one','OPEN',0],at:3,value:{items:[{id:'my',assignedUid:'member',status:'OPEN',dueDate:'2026-12-07'},{id:'other',assignedUid:'other',status:'OPEN',dueDate:'2026-12-07'}]}},
 {scope:['orders','one','all'],at:2,value:{items:[{id:'today',details:{status:'PARTIAL',dueDate:'2026-12-08'}},{id:'late',details:{status:'ORDERED',dueDate:'2026-12-07'}}]}}];
 const index=cachedWorkspaceIndex(rows,groups);
 assert.ok(!index.some(x=>x.id==='gone'));
 assert.deepEqual(cachedWorkOverview(index,'member','2026-12-08'),{overdueTasks:1,dueToday:1,lateOrders:1});
});
import {localCloudHealth} from '../crm-local-health.mjs';
test('client health reports direct operations without retaining values or crossing accounts',async()=>{
 let uid='a';const health=localCloudHealth(()=>uid),sdk=health.wrap({getDocs:async()=>({size:3,metadata:{fromCache:false}}),getDoc:async()=>({metadata:{fromCache:true}}),setDoc:async()=>{throw Error('fixture');}});
 await sdk.getDocs('synthetic path');await sdk.getDoc('synthetic path');await assert.rejects(()=>sdk.setDoc('x',{}));
 assert.equal(health.read().readCalls,2);assert.equal(health.read().notCachedReadDocuments,3);assert.equal(health.read().writeCalls,1);assert.equal(health.read().failures,1);
 uid='b';assert.deepEqual(health.read(),{readCalls:0,writeCalls:0,notCachedReadDocuments:0,unknownReads:0,failures:0,lastAt:0});
 assert.ok(!JSON.stringify(health.read()).includes('synthetic'));
});
test('private archive exports and restores drafts, keeping unsaved version and verifying attachment bytes',async()=>{
 const uid='owner',draft={id:'draft',title:'尚未建檔',content:'草稿',version:0,savedAt:200,attachments:[{id:'file',name:'draft.txt',mime:'text/plain',blob:new Blob(['synthetic bytes'],{type:'text/plain'})}]};
 const backup=await exportPrivateNotes([],uid,[draft]);
 assert.equal(backup.noteCount,0);assert.equal(backup.draftCount,1);
 const output=await readPrivateNotesArchive(backup,uid);assert.equal(output.length,0);assert.equal(output.drafts[0].version,0);assert.equal(await output.drafts[0].attachments[0].blob.text(),'synthetic bytes');
 await assert.rejects(()=>readPrivateNotesArchive({...backup,draftCount:2},uid),/草稿備份筆數/);
 await assert.rejects(()=>readPrivateNotesArchive(backup,'other'),/帳號/);
});
