import {richNotePlainText} from './note-rich-editor.mjs';
// Zero-fee, fail-closed CRM task/note background notification sender.
// Enabled only by the owner-authorized GitHub scheduled workflow AND the
// matching published CRM public sender switch. No credentials or private
// customer content is stored in repo or URLs. Push previews are permission-checked.
import {createHash} from 'node:crypto';
import {routeNotification} from './notification-recipient-router.mjs';
import {notificationEventStillRelevant} from './notification-event-freshness.mjs';
import {confirmedLivePublicPushConfig} from './push-live-free-activation.mjs';
const PROJECT='honbin-crm-notes-spark';
const required=[
 'TEST_FIREBASE_SERVICE_ACCOUNT_JSON','TEST_VAPID_PUBLIC_KEY',
 'TEST_VAPID_PRIVATE_KEY','TEST_PUSH_CONTACT','TEST_PUSH_START_ISO'
];
const now=()=>Date.now();
const taipeiClock=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
const bedtimeMs=23*60*60*1000;
// Apple request timeout stays 12 seconds. Reserve 15 seconds, conservatively,
// for the request and processing before the provider starts counting its TTL.
const dispatchMarginMs=15000;
const eventMaxAgeMs=15*60*1000;
const budgetYield=Symbol('CRM_PHONE_PUSH_BUDGET_YIELD');
const quietStop=Symbol('CRM_PHONE_PUSH_QUIET_STOP');
function openingMs(value='11:00'){
 if(!/^(?:[01]\d|2[0-2]):[0-5]\d$/.test(value))throw Error('INVALID_TAIPEI_PUSH_OPENING_STOP');
 const [h,m]=value.split(':').map(Number);
 return (h*60+m)*60*1000;
}
function taipeiMoment(time){
 if(!Number.isSafeInteger(time)||time<0)throw Error('INVALID_TAIPEI_PUSH_CLOCK_STOP');
 const parts=Object.fromEntries(taipeiClock.formatToParts(time).map(({type,value})=>[type,value]));
 const ms=(Number(parts.hour)*3600+Number(parts.minute)*60+Number(parts.second))*1000+time%1000;
 return {date:parts.year+'-'+parts.month+'-'+parts.day,ms};
}
function phoneTiming(time,open){
 const {ms}=taipeiMoment(time);
 const ttl=Math.min(3600,Math.floor((bedtimeMs-ms-dispatchMarginMs)/1000));
 return ms>=open&&ttl>=1?{ttl}:null;
}
function withinPhoneDay(eventTime,runTime,open){
 const event=taipeiMoment(eventTime),current=taipeiMoment(runTime);
 if(eventTime>runTime)throw Error('INVALID_FUTURE_PUSH_EVENT_TIME_STOP');
 return runTime-eventTime<=eventMaxAgeMs&&event.date===current.date&&event.ms>=open&&event.ms<bedtimeMs;
}
function requirePhoneWindow(time,open){
 const timing=phoneTiming(time,open);
 if(!timing)throw Object.assign(Error('CRM_PHONE_PUSH_QUIET_STOP'),{[quietStop]:true});
 return timing;
}
// The public CRM sender switch is a second, independently deployable kill
// switch. Any fetch failure or key/config mismatch must STOP before Firebase.
async function verifiedPublicActivation(publicVapidKey){
 const ctrl=new AbortController(),timeout=setTimeout(()=>ctrl.abort(),12000);
 try{
  const url='https://honbin002-design.github.io/-hongbin-personal-crm-beta/push-public-config.json?readback='+now();
  const response=await fetch(url,{headers:{Accept:'application/json'},signal:ctrl.signal,cache:'no-store'});
  if(!response.ok)throw Error('PUBLIC_CONFIG_HTTP_STOP');
  const data=await response.json();
  if(!confirmedLivePublicPushConfig(data,publicVapidKey))
   throw Error('PUBLIC_PUSH_LIVE_SWITCH_NOT_CONFIRMED');
  return true;
 }finally{clearTimeout(timeout)}
}
const appleEndpoint=value=>{
 try{const u=new URL(value);return u.protocol==='https:'&&
  u.hostname==='web.push.apple.com'&&!u.username&&!u.password&&!u.port}
 catch{return false}
};
const digest=value=>createHash('sha256').update(value).digest('hex');
const tsMillis=value=>typeof value?.toMillis==='function'?value.toMillis():0;
async function main(){
 if(process.env.TEST_PUSH_SEND_ENABLED!=='EXPLICITLY_APPROVED'){
  console.log('SAFE_HOLD: push sender disabled; no Firebase connection or delivery');
  return;
 }
 const open=openingMs();
 requirePhoneWindow(now(),open); // no Firebase or public config fetch after cutoff
 for(const key of required)if(!process.env[key])throw Error('MISSING_SECRET_OR_CONFIG_'+key);
 const activation=Date.parse(process.env.TEST_PUSH_START_ISO);
 if(!Number.isFinite(activation)||activation>now())throw Error('INVALID_ACTIVATION_TIME');
 if(!/^[A-Za-z0-9_-]{87}$/.test(process.env.TEST_VAPID_PUBLIC_KEY||''))
  throw Error('INVALID_PUBLIC_VAPID_KEY');
 await verifiedPublicActivation(process.env.TEST_VAPID_PUBLIC_KEY);
 const credential=JSON.parse(process.env.TEST_FIREBASE_SERVICE_ACCOUNT_JSON);
 if(credential.project_id!==PROJECT)throw Error('WRONG_FIREBASE_PROJECT_STOP');
 // Never silently use the project's default broad-scope Firebase Admin key.
 // The existing dedicated read-only-verified sender identity is authoritative.
 if(credential.type!=='service_account'||
    credential.client_email!==`honbin-test-push-sender@${PROJECT}.iam.gserviceaccount.com`||
    typeof credential.private_key!=='string'||
    !credential.private_key.includes('-----BEGIN PRIVATE KEY-----'))
  throw Error('DEDICATED_TEST_SENDER_IDENTITY_REQUIRED_STOP');
 const [{initializeApp,cert},{getAuth},{getFirestore,Timestamp,FieldPath,FieldValue},{default:webpush}]=await Promise.all([
  import('firebase-admin/app'),import('firebase-admin/auth'),
  import('firebase-admin/firestore'),import('web-push')
 ]);
 const app=initializeApp({credential:cert(credential),projectId:PROJECT});
 const db=getFirestore(app),auth=getAuth(app);
 webpush.setVapidDetails(process.env.TEST_PUSH_CONTACT,
  process.env.TEST_VAPID_PUBLIC_KEY,process.env.TEST_VAPID_PRIVATE_KEY);
 const accountCache=new Map();
 // Stop before an unexpectedly large group/device set can consume the Spark
 // daily quota. The cursor is only advanced after a whole event completes.
 let deliveriesThisRun=0;
 async function approved(uid,forceServerRead=false){
  if(!forceServerRead&&accountCache.has(uid))return accountCache.get(uid);
  let ok=false;
  try{
   const u=await auth.getUser(uid),email=u.email?.toLowerCase();
   if(u.emailVerified&&email&&u.providerData.some(p=>p.providerId==='google.com')){
    if(email==='honbin002@gmail.com')ok=true;
    else{
     const a=await db.doc('approvedAccounts/'+email).get();
     ok=a.exists&&a.data().email===email&&a.data().status==='ACTIVE';
    }
   }
  }catch{/* Fail closed if auth/approval lookup fails. */}
  accountCache.set(uid,ok);return ok;
 }
 async function stillMember(groupId,uid){
  const groupRef=db.collection('groups').doc(groupId);
  const live=await groupRef.get();
  if(!live.exists||live.data().deleteState)return false;
  if(live.data().ownerUid===uid)return true;
  const member=await groupRef.collection('members').doc(uid).get();
  return member.exists&&member.data().status==='ACTIVE'&&
    ['ADMIN','EDITOR','VIEWER'].includes(member.data().role);
 }
 async function stillRelevant(event,uid){
  const {kind,groupId,taskId,noteId,orderId,eventDocId,revision}=event.payload;
  const base=db.collection('groups').doc(groupId);
  if(eventDocId){
   const notice=await base.collection('notificationEvents').doc(eventDocId).get();
   if(!notice.exists||notice.data().kind!==kind||
      notice.data().actorUid!==event.actorUid||
      notice.data().itemId!==(noteId||orderId)||
      notice.data().revision!==revision)return false;
  }
  const ref=orderId?base.collection('orders').doc(orderId)
   :noteId?base.collection('notes').doc(noteId)
   :base.collection('tasks').doc(taskId);
  const fresh=await ref.get();
  return fresh.exists&&notificationEventStillRelevant(event,fresh.data(),uid);
 }
 async function sendEvent(event,eventTime){
  for(const uid of event.recipients){
   // Revoking the author or completer must stop an old event from
   // notifying any former group relationship as well as the recipient.
   if(!await approved(uid)||!await approved(event.actorUid)||
      !await stillMember(event.payload.groupId,uid)||
      !await stillMember(event.payload.groupId,event.actorUid)||
      !await stillRelevant(event,uid))continue;
   const devices=await db.collection('pushSubscriptions').doc(uid)
    .collection('devices').limit(21).get();
   if(devices.size>20)throw Error('PUSH_DEVICE_LIMIT_STOP');
   for(const device of devices.docs){
    // A live ACL probe is a synthetic, never-deliverable entry. Do not send to
    // it even if a network failure prevented the owner-only cleanup.
    if(device.id.startsWith('probe_'))continue;
    if(!withinPhoneDay(eventTime,now(),open))return;
    // Membership can be revoked while this job is processing other devices.
    if(!await approved(uid)||!await approved(event.actorUid)||
      !await stillMember(event.payload.groupId,uid)||
      !await stillMember(event.payload.groupId,event.actorUid)||
      !await stillRelevant(event,uid))break;
    const subscription=device.data();
    if(!appleEndpoint(subscription.endpoint)||!subscription.p256dh||
      !subscription.auth)continue;
    requirePhoneWindow(now(),open); // avoid making an unnecessary delivery claim
    const id=digest(event.eventId+':'+uid+':'+device.id);
    const receipt=db.collection('notificationDeliveryLedger').doc(id);
    const claimed=await db.runTransaction(async tx=>{
     const prior=await tx.get(receipt);
     const data=prior.exists?prior.data():null;
     if(data?.status==='SENT'||data?.status==='SKIPPED_QUIET'||data?.status==='SKIPPED_STALE')return false;
     if(deliveriesThisRun>=30)throw Object.assign(Error('PUSH_RUN_DELIVERY_BUDGET_YIELD'),{[budgetYield]:true});
     if(data?.status==='SENDING'&&now()-(tsMillis(data.claimedAt))<20*60*1000)
      throw Error('PUSH_DELIVERY_IN_PROGRESS_STOP');
     if((data?.attempts||0)>=3)throw Error('PUSH_DELIVERY_RETRIES_EXHAUSTED');
     tx.set(receipt,{status:'SENDING',eventId:event.eventId,
      recipientUid:uid,deviceId:device.id,claimedAt:Timestamp.now(),
      attempts:(data?.attempts||0)+1});
     return true;
    });
    if(!claimed)continue;
    deliveriesThisRun++;
    try{
     // Recheck instantly before Apple's request, after the idempotent claim.
     // If permissions were revoked between claim and delivery, drop the claim
     // as SKIPPED (never SENT) and do not transmit.
     if(!await approved(uid,true)||!await approved(event.actorUid,true)||
       !await stillMember(event.payload.groupId,uid)||
       !await stillMember(event.payload.groupId,event.actorUid)||
       !await stillRelevant(event,uid)){
      await receipt.update({status:'SKIPPED',skippedAt:FieldValue.serverTimestamp()});
      continue;
     }
     const payload={...event.payload};
     const base=db.collection('groups').doc(payload.groupId);
     const item=payload.orderId?base.collection('orders').doc(payload.orderId):
      payload.noteId?base.collection('notes').doc(payload.noteId):base.collection('tasks').doc(payload.taskId);
     const snapshot=await item.get(),record=snapshot.exists?snapshot.data():null;
     if(!record||!notificationEventStillRelevant(event,record,uid)){
      await receipt.update({status:'SKIPPED',skippedAt:FieldValue.serverTimestamp()});continue;
     }
     const previewContent=payload.noteId?richNotePlainText(record.content,line=>line.startsWith('📎 CRM附件 ')||line.startsWith('📷')):record.content||record.description;
     const summary=[record.title,previewContent].filter(x=>typeof x==='string')
      .join(' · ').split('\n').filter(line=>!line.startsWith('📎 CRM附件 ')&&!line.startsWith('📷')).join(' ');
     payload.preview=summary.replace(/[\u0000-\u001f]/g,' ').slice(0,160);
     // Compute immediately before issuing the provider request, with no awaits in between.
     const dispatchAt=now();
     const timing=phoneTiming(dispatchAt,open);
     if(!timing){
      await receipt.update({status:'SKIPPED_QUIET',skippedAt:FieldValue.serverTimestamp()});
      throw Object.assign(Error('CRM_PHONE_PUSH_QUIET_STOP'),{[quietStop]:true});
     }
     const freshTtl=Math.floor((eventMaxAgeMs-(dispatchAt-eventTime)-dispatchMarginMs)/1000);
     if(!withinPhoneDay(eventTime,dispatchAt,open)||freshTtl<1){
      await receipt.update({status:'SKIPPED_STALE',skippedAt:FieldValue.serverTimestamp()});
      continue;
     }
     const response=await webpush.sendNotification({
      endpoint:subscription.endpoint,
      keys:{p256dh:subscription.p256dh,auth:subscription.auth}
     },JSON.stringify(payload),{TTL:Math.min(timing.ttl,freshTtl),urgency:'high',timeout:12000});
     if(response?.statusCode!==201&&response?.statusCode!==202)
      throw Object.assign(Error('APPLE_PUSH_NOT_ACCEPTED'),{statusCode:Number(response?.statusCode)||0});
     await receipt.update({status:'SENT',sentAt:FieldValue.serverTimestamp()});
    }catch(err){
     if(err?.[quietStop])throw err;
     const status=Number(err.statusCode)||0;
     await receipt.update({status:'FAILED',failedAt:FieldValue.serverTimestamp(),
      httpStatus:status});
     if(status===404||status===410){
      const latest=await device.ref.get();
      if(latest.exists&&latest.data().endpoint===subscription.endpoint)
       await device.ref.delete();
     }
     // Do not log endpoint, keys, user email, private message or response body.
     console.error('TEST_PUSH_DELIVERY_FAILED',status||'network');
     if(status!==404&&status!==410)throw Error('RETRYABLE_PUSH_DELIVERY_FAILED');
    }
   }
  }
 }
 // Three indexed global streams read only new records. The saved document cursor
 // prevents every scheduled run from rereading all historical notes/tasks.
 // At most 40 events per stream are processed in a run; backlog rolls forward
 // on the next run.
 const streams=[
  {kind:'TASK_ASSIGNED',collection:'tasks',field:'createdAt'},
  {kind:'TASK_COMPLETED',collection:'tasks',field:'completedAt'},
  {kind:'SHARED_NOTE_CREATED',collection:'notes',field:'createdAt'}
 ];
 for(const stream of streams){
  requirePhoneWindow(now(),open);
  const checkpoint=db.collection('notificationSenderCursors').doc(stream.kind);
  const last=await checkpoint.get();
  if(last.exists&&last.data().activation!==process.env.TEST_PUSH_START_ISO)
   throw Error('PUSH_CURSOR_ACTIVATION_CHANGED_STOP');
  let query=db.collectionGroup(stream.collection)
   .where(stream.field,'>=',Timestamp.fromMillis(activation))
   .orderBy(stream.field,'asc')
   .orderBy(FieldPath.documentId(),'asc').limit(40);
  if(last.exists){
   const {path,time}=last.data();
   if(typeof path!=='string'||!/^groups\/[A-Za-z0-9_-]+\/(tasks|notes|notificationEvents)\/[A-Za-z0-9_-]+$/.test(path)||
      typeof time?.toMillis!=='function'||time.toMillis()<activation)
    throw Error('INVALID_PUSH_CURSOR_STOP');
   // Store the ordered values. A later deletion of the processed document
   // must not strand the cursor or force a scan of the historical backlog.
   query=query.startAfter(time,db.doc(path));
  }
  const batch=await query.get();
  for(const doc of batch.docs){
   const at=now();requirePhoneWindow(at,open);
   const time=doc.get(stream.field);
   if(typeof time?.toMillis!=='function'||time.toMillis()<activation)throw Error('INVALID_EVENT_TIME_STOP');
   const groupRef=doc.ref.parent.parent;
   if(!groupRef||groupRef.parent.id!=='groups')throw Error('INVALID_EVENT_PATH');
   const live=withinPhoneDay(time.toMillis(),at,open)?await groupRef.get():null;
   if(live?.exists){
    const group={id:groupRef.id,...live.data()};
    const memberBatch=await groupRef.collection('members').limit(31).get();
    if(memberBatch.size>30)throw Error('PUSH_GROUP_MEMBER_LIMIT_STOP');
    const members=memberBatch.docs.map(d=>({uid:d.id,...d.data()}));
    let event;
    try{event=stream.kind==='SHARED_NOTE_CREATED'&&doc.data().lastNotificationEventId
      ?null:routeNotification({kind:stream.kind,group,members,
      itemId:doc.id,record:doc.data()})}catch{
     // Invalid/deleted state has no recipient; retain no private payload.
     console.error('TEST_PUSH_EVENT_SKIPPED',stream.kind);
    }
    if(event)await sendEvent(event,time.toMillis());
   }
   await checkpoint.set({activation:process.env.TEST_PUSH_START_ISO,
    path:doc.ref.path,time,scannedAt:FieldValue.serverTimestamp()});
  }
 }
 // Changed notes and orders use collection-scoped automatic indexing. A
 // bounded group list and one durable cursor per group avoid requiring a new
 // production collection-group index or re-reading old change events.
 requirePhoneWindow(now(),open);
 const groupBatch=await db.collection('groups').orderBy(FieldPath.documentId()).limit(11).get();
 if(groupBatch.size>10)throw Error('PUSH_GROUP_COUNT_LIMIT_STOP');
 const legacy=await db.collection('notificationSenderCursors').doc('CHANGE_EVENT').get();
 if(legacy.exists)throw Error('LEGACY_CHANGE_CURSOR_MIGRATION_REQUIRED_STOP');
 for(const groupDoc of groupBatch.docs){
  requirePhoneWindow(now(),open);
  if(!/^[A-Za-z0-9_-]+$/.test(groupDoc.id))throw Error('INVALID_PUSH_GROUP_ID_STOP');
  const checkpoint=db.collection('notificationSenderCursors').doc('CHANGE_EVENT_'+groupDoc.id);
  const last=await checkpoint.get();
  if(last.exists&&last.data().activation!==process.env.TEST_PUSH_START_ISO)
   throw Error('PUSH_CURSOR_ACTIVATION_CHANGED_STOP');
  let query=groupDoc.ref.collection('notificationEvents')
   .where('changedAt','>=',Timestamp.fromMillis(activation))
   .orderBy('changedAt','asc').orderBy(FieldPath.documentId(),'asc').limit(40);
  if(last.exists){
   const {path,time}=last.data();
   if(typeof path!=='string'||!new RegExp('^groups/'+groupDoc.id+'/notificationEvents/[A-Za-z0-9_-]+$').test(path)||
      typeof time?.toMillis!=='function'||time.toMillis()<activation)
    throw Error('INVALID_PUSH_CURSOR_STOP');
   query=query.startAfter(time,db.doc(path));
  }
  const batch=await query.get();
  for(const doc of batch.docs){
   const at=now();requirePhoneWindow(at,open);
   const time=doc.get('changedAt');
   if(typeof time?.toMillis!=='function'||time.toMillis()<activation)throw Error('INVALID_EVENT_TIME_STOP');
   const live=withinPhoneDay(time.toMillis(),at,open)?await groupDoc.ref.get():null;
   if(live?.exists){
    const group={id:groupDoc.id,...live.data()};
    const memberBatch=await groupDoc.ref.collection('members').limit(31).get();
    if(memberBatch.size>30)throw Error('PUSH_GROUP_MEMBER_LIMIT_STOP');
    const members=memberBatch.docs.map(d=>({uid:d.id,...d.data()}));
    let event;
    try{event=routeNotification({kind:'CHANGE_EVENT',group,members,
     itemId:doc.id,record:doc.data()})}catch{
     console.error('TEST_PUSH_EVENT_SKIPPED','CHANGE_EVENT');
    }
    if(event)await sendEvent(event,time.toMillis());
   }
   await checkpoint.set({activation:process.env.TEST_PUSH_START_ISO,
    path:doc.ref.path,time,scannedAt:FieldValue.serverTimestamp()});
  }
 }
 console.log('TEST_PUSH_SENDER_FINISHED_WITHOUT_EXPOSING_RECIPIENT_DATA');
}
main().catch(e=>{
 if(e?.[quietStop]){console.log('SAFE_HOLD: outside Taipei phone notification window or cutoff reached');return;}
 if(e?.[budgetYield]){console.log('SAFE_YIELD: delivery cap reached; last fully processed cursor preserved');return;}
 console.error('TEST_PUSH_SENDER_SAFE_STOP',String(e.message||'unknown'));
 process.exitCode=1;
});

