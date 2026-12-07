import test from 'node:test';
import assert from 'node:assert/strict';
import {scopedTaskDrafts} from '../crm-task-drafts.mjs';
test('task drafts stay in actor and group, across reopen; confirmation needs original identity and task ID',()=>{
 let uid='Owner1';const values=new Map(),storage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)},client=()=>scopedTaskDrafts({storage,account:()=>uid,maxGroups:2});
 const draft={title:'合成未送任務',description:'預定內容',assignedUid:'Owner1',executeDate:'2026-12-10',dueDate:'2026-12-12'};
 assert.equal(client().save('Group1',draft),true);
 assert.equal(client().save('Group2',{...draft,title:'其他群組'}),true);
 assert.equal(client().save('Group3',draft),false);
 assert.deepEqual(client().read('Group1'),{values:draft,pending:null});
 assert.equal(client().save('Group1',draft,{pending:'SameTask'}),true);
 assert.equal(client().save('Group1',{...draft,title:'變更內容'},{pending:'SameTask'}),false);
 assert.equal(client().save('Group1',draft,{pending:'NewTask'}),false);
 assert.equal(client().remove('Group1','WrongTask'),false);
 uid='Owner2';assert.equal(client().read('Group1'),null);
 uid='Owner1';assert.equal(client().remove('Group1','SameTask'),true);assert.equal(client().read('Group1'),null);
 assert.equal(client().read('Group2').values.title,'其他群組');
});
