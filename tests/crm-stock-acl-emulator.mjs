// Synthetic local emulator only; never import live config.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import * as fs from 'firebase/firestore';
import {orderService} from '../orders-v1-service.mjs';
import {noteService} from '../firebase-note-service.mjs';
import {parseNote,serializeNote,setSavedStockCompletion} from '../note-rich-editor.mjs';
const env=await initializeTestEnvironment({projectId:'demo-honbin-orders-v1',firestore:{host:'127.0.0.1',port:8080,rules:readFileSync('.test-rules/firestore.emulator.rules','utf8')}});
const auth=(uid,email)=>env.authenticatedContext(uid,{email,email_verified:true,firebase:{sign_in_provider:'google.com'}}).firestore();
const note=(db,uid)=>noteService({db,sdk:fs,identity:{uid,emailVerified:true,providerId:'google.com'},currentUid:()=>uid});
const t=text=>({text});
const rows=[['客戶名稱','進貨日期','銷貨日期','進貨數量','銷貨數量'].map(t),[{text:'合成客戶',complete:false},t(''),t('12/07'),t(''),t('4')]];
const content='表格上方\n'+serializeNote([{type:'table',rows,opening:'27'}])+'\n不能改的文字';
const next=setSavedStockCompletion(content,1,1,false,true);
const scope={mode:'SHARED',groupId:'fixture-group',noteId:'fixture-note'};
const title='測試進銷存';
const editor=auth('uid_editor','editor@example.com'),viewer=auth('uid_viewer','viewer@example.com'),other=auth('uid_other','other@example.com');
try{
 await env.clearFirestore();
 await env.withSecurityRulesDisabled(async c=>{
  const db=c.firestore(),group=db.doc('groups/fixture-group');
  await group.set({ownerUid:'uid_admin',name:'Synthetic',createdAt:new Date()});
  for(const [uid,email,role] of [['uid_editor','editor@example.com','EDITOR'],['uid_viewer','viewer@example.com','VIEWER'],['uid_other','other@example.com',null]]){
   await db.doc('approvedAccounts/'+email).set({email,status:'ACTIVE'});
   if(role)await group.collection('members').doc(uid).set({uid,role,status:'ACTIVE'});
  }
  await group.collection('notes').doc(scope.noteId).set({ownerUid:'uid_admin',groupId:scope.groupId,title,content,version:1,deleted:false,createdAt:new Date(),updatedAt:new Date()});
 });
 const applied=await note(editor,'uid_editor').update({...scope,title,content:next,expectedVersion:1});
 assert.equal(applied.version,2);
 const ref=viewer.doc('groups/fixture-group/notes/fixture-note');
 const read=(await ref.get({source:'server'})).data();
 assert.equal(read.version,2);assert.equal(read.content,next);
 assert.equal(parseNote(read.content)[1].rows[1][0].complete,true);
 assert.ok(read.content.endsWith('不能改的文字'));
 await assert.rejects(()=>note(editor,'uid_editor').update({...scope,title,content:next,expectedVersion:1}),{code:'NOTE_VERSION_CONFLICT'});
 await assertFails(note(viewer,'uid_viewer').update({...scope,title,content,expectedVersion:2}));
 await assertFails(other.doc(ref.path).get({source:'server'}));
 const events=await viewer.collection('groups/fixture-group/notificationEvents').get({source:'server'});
 assert.equal(events.size,1);assert.equal(events.docs[0].data().kind,'SHARED_NOTE_UPDATED');assert.equal(events.docs[0].data().revision,2);
 const order={productName:'SYNTH-011',specification:'20 kg',quantity:20,unit:'KG',supplierName:'SYNTH',orderedByUid:'',orderDate:'',dueDate:'',arrivedQuantity:0,status:'PENDING',note:'test'};
 // The backend committed but the user saw a lost response. The same ID must
 // read back as saved, without a second order, history entry or event.
 const ackLost={...fs,runTransaction:async(...args)=>{await fs.runTransaction(...args);throw Object.assign(Error('LOST'),{code:'unavailable'});}};
 const orderSvc=orderService({db:viewer,sdk:ackLost,currentUid:()=> 'uid_viewer'}),group=scope.groupId,createId=orderSvc.newId(group);
 assert.equal(await orderSvc.create(group,order,{createId}),createId);
 assert.equal(await orderSvc.create(group,order,{createId}),createId);
 await assertFails(orderSvc.create(group,{...order,quantity:30},{createId}));
 const orderCollection=viewer.collection('groups/fixture-group/orders');
 assert.equal((await orderCollection.get({source:'server'})).size,1);
 assert.equal((await orderCollection.doc(createId).collection('history').get({source:'server'})).size,1);
 assert.equal((await viewer.collection('groups/fixture-group/notificationEvents').get({source:'server'})).size,2);
 console.log('CRM_ORDER_ACK_RECOVERY_NO_DOUBLE_WRITE_OR_NOTIFICATION_PASS');
 console.log('CRM_QUICK_STOCK_COMPLETION_ACTUAL_TRANSACTION_VIEWER_OUTSIDER_VERSION_EVENT_PASS');
}finally{await env.cleanup();}
