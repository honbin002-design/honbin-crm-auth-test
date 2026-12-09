// Push and public static shell cache. Never cache authenticated API responses.
// Only the future authenticated sender may address this subscription.
const APP_PATH='/honbin-crm-auth-test/workspace-v2.html';
const SAME_SCOPE='/honbin-crm-auth-test/';
const idOkay=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,150}$/.test(id);
const parse=data=>{
 if(!data)return null;
 try{
  const p=data.json(),kind=p?.kind;
  const noteKinds=['SHARED_NOTE_CREATED','SHARED_NOTE_UPDATED','SHARED_NOTE_DELETED'];
  const orderKinds=['ORDER_CREATED','ORDER_UPDATED'];
  if(!['TASK_ASSIGNED','TASK_COMPLETED',...noteKinds,...orderKinds].includes(kind)
     ||!idOkay(p.groupId))return null;
  const isNote=noteKinds.includes(kind),isOrder=orderKinds.includes(kind);
  const item=isNote?p.noteId:isOrder?p.orderId:p.taskId;
  if(!idOkay(item))return null;
  // The owner enabled bounded content previews for authorized recipients.
  const params=new URLSearchParams({tab:isNote?'Notes':isOrder?'Orders':'Tasks',
     groupId:p.groupId});
  params.set(isNote?'noteId':isOrder?'orderId':'taskId',item);
  const url=APP_PATH+'?'+params.toString();
  const titles={TASK_ASSIGNED:'有新任務指派',TASK_COMPLETED:'指定任務已完成',
   SHARED_NOTE_CREATED:'新增共用記事',SHARED_NOTE_UPDATED:'共用記事已修改',
   SHARED_NOTE_DELETED:'共用記事已刪除',ORDER_CREATED:'新增訂貨',
   ORDER_UPDATED:'訂貨資料已修改'};
  const title=titles[kind];
  const body=isOrder?'點擊查看訂貨內容與異動紀錄':
   isNote?'點擊查看共用記事與異動紀錄':
   kind==='TASK_COMPLETED'?'點擊查看完成紀錄':'點擊開啟鴻繽記事與任務';
  const tag=p.eventDocId&&idOkay(p.eventDocId)
   ?kind+':'+p.groupId+':'+p.eventDocId:kind+':'+p.groupId+':'+item;
  return {title,body:typeof p.preview==='string'&&p.preview.trim()?p.preview.slice(0,160):body,url,tag};
 }catch{return null}
};
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const c=await caches.open(SHELL_CACHE);
 const paths=["workspace-v2.html","./crm-visible-sync-policy.mjs?v=20261209-lotDeltaCandidate1","./crm-visible-sync-policy.mjs?v=20261209-taskReturnCandidate1","./firebase-cloud-notification-ui.mjs?v=20261209-lotDeltaCandidate1","./firebase-inapp-notifications.mjs?v=20261209-lotDeltaCandidate1","./crm-lot-journal.mjs?v=20261209-lotDeltaCandidate1","./crm-lot-journal.mjs?v=20261209-repeatProduct1","./crm-lot-journal.mjs?v=20261209-multiLot1","./crm-lot-journal.mjs?v=20261209-lotFloat1","./crm-related-candidates.mjs?v=20261209-lotFloat1","./crm-visible-sync-policy.mjs?v=20261208-visibleDelta1","./firebase-cloud-notification-ui.mjs?v=20261208-visibleDelta1","./orders-workspace-ui.mjs?v=20261208-visibleDelta1","./orders-workspace-ui.mjs?v=20261209-repeatProduct1","./crm-offline-browser.mjs?v=20261208-orderCustomers1","./orders-workspace-ui.mjs?v=20261208-orderCustomers1","./crm-order-drafts.mjs?v=20261208-orderCustomers1","./crm-lot-journal.mjs?v=20261208-uiFeedback1","./orders-workspace-ui.mjs?v=20261208-uiFeedback1","./firebase-inapp-notifications.mjs?v=20261208-uiFeedback1","./firebase-cloud-notification-ui.mjs?v=20261208-uiFeedback1","./crm-record-links.mjs?v=20261208-recordLinks1","./crm-task-attachments.mjs?v=20261208-taskFiles1","./crm-part-links-store.mjs?v=20261208-partLinks1","./crm-part-links-ui.mjs?v=20261208-partLinks1","./crm-part-links-ui.mjs?v=20261209-partPicker1","./crm-part-links-ui.mjs?v=20261209-partBulk1","./crm-part-links-ui.mjs?v=20261209-partBulkFold1","./crm-part-links-ui.mjs?v=20261209-partCustomerReset1","./crm-part-links-bulk.mjs?v=20261209-partBulk1","./crm-part-links-store.mjs?v=20261209-partBulk1","./crm-part-links-model.mjs","./crm-lot-part-snapshot.mjs","./crm-lot-journal.mjs?v=20261208-partLinks1","./crm-manual-note-search.mjs?v=20261208-manualnote1","./crm-lot-journal.mjs?v=20261208-lotPicker2","./crm-lot-journal.mjs?v=20261208-lotLookupKey1","./crm-lot-journal.mjs?v=20261208-lotTouchSafe1","./crm-lot-journal.mjs?v=20261208-lotNextBalance1","./crm-lot-journal.mjs?v=20261208-lotOpeningGaps1","./crm-lot-journal.mjs?v=20261208-fastPath1","./crm-lot-journal.mjs?v=20261208-lotOneTxn1","./crm-related-candidates.mjs?v=20261208-lotPicker2","./crm-related-candidates.mjs?v=20261208-lotTouchSafe1","./crm-related-candidates.mjs?v=20261208-lotNextBalance1","./crm-related-candidates.mjs?v=20261208-partLinks1","./lot-drive-export.mjs?v=20261208-lotmarks1","./lot-drive-contract.mjs?v=20261208-lotdrive1","./workspace-manifest.webmanifest","./pwa-icon.svg","./note-rich-editor.css?v=20261208-frozentables1","./orders-v1-service.mjs?v=20261102-multi-v1","./crm-offline-browser.mjs?v=20261208-lotPicker2","./crm-offline-browser.mjs?v=20261208-taskFiles1","./crm-offline-browser.mjs?v=20261208-recordLinks1","./crm-offline-browser.mjs?v=20261208-offlineMerge1","./crm-order-read-archive.mjs?v=20261208-orderarchive1","./crm-local-preferences.mjs?v=20261208-daily7","./crm-local-health.mjs","./crm-private-notes-ui.mjs?v=20261208-privateflush1","./crm-private-notes-ui.mjs?v=20261208-recordLinks1","./crm-private-notes-db.mjs?v=20261208-audit3","./crm-private-notes-transfer.mjs","./crm-offline-read-cache.mjs?v=20261208-localpick1","./crm-offline-read-cache.mjs?v=20261208-offlineMerge1","./crm-indexed-read-cache.mjs","./crm-indexed-read-cache.mjs?v=20261208-localpick1","./crm-indexed-read-cache.mjs?v=20261208-offlineMerge1","./note-rich-editor.mjs?v=20261209-productStock1","./crm-product-stock.mjs?v=20261209-productStock1","./notes-preview-config.mjs","./firebase-note-service.mjs?v=20261029-immutable-events-v1","./firebase-note-service.mjs?v=20261209-noteBrowse2","./firebase-note-service.mjs?v=20261209-noteFull7","./firebase-drive-photo-links.mjs?v=20261103-v1","./notebook-default.mjs?v=20261113-sections","./crm-drive-client.mjs?v=20261208-lotmarks1","./crm-drive-config.mjs?v=20261103-central-v1","./firebase-group-service.mjs?v=20261116-deleted-invites-20261022-server-verified-invite-v3","./firebase-offline-drafts.mjs","./firebase-notebook-scope.mjs","./firebase-task-service.mjs?v=20261021-paging","./firebase-task-extension-service.mjs","./firebase-task-extension-service.mjs?v=20261208-taskdetail1","./firebase-owner-member-service.mjs","./firebase-cloud-notification-ui.mjs?v=20261208-notifycancel1","./firebase-cloud-notification-ui.mjs?v=20261208-compactGroup1","./firebase-installed-crm-push-bridge.mjs","./firestore-live-denial-probes.mjs","./firestore-push-write-probe.mjs","./orders-workspace-ui.mjs?v=20261208-lotPicker2","./orders-workspace-ui.mjs?v=20261208-compactGroup1","./orders-workspace-ui.mjs?v=20261208-fastPath1","./orders-workspace-ui.mjs?v=20261208-partLinks1","./crm-order-drafts.mjs?v=20261208-refine1","./crm-task-drafts.mjs?v=20261208-refine2","./crm-durable-drafts.mjs?v=20261208-draftguard1","./crm-local-preferences.mjs","./crm-offline-attachments.mjs?v=20261208-attachmentreuse1","./orders-v1-service.mjs?v=20261208-refine1","./orders-v1-service.mjs?v=20261208-fastPath1","https://www.gstatic.com/firebasejs/11.9.1/firebase-app.js","https://www.gstatic.com/firebasejs/11.9.1/firebase-auth.js","https://www.gstatic.com/firebasejs/11.9.1/firebase-firestore.js","./firebase-web-config.mjs","./firebase-inapp-notifications.mjs?v=20261208-notifycancel1","./notification-read-markers.mjs"];
 await Promise.allSettled(paths.map(p=>c.add(new Request(new URL(p,self.registration.scope),{cache:'reload'}))));
 await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 await Promise.all((await caches.keys()).filter(k=>k.startsWith('honbin-workspace-static-')&&k!==SHELL_CACHE).map(k=>caches.delete(k)));
 await self.clients.claim();
})()));
self.addEventListener('push',event=>{
 // Apple requires every delivered push to show a user-visible notification.
 const payload=parse(event.data);
 event.waitUntil(self.registration.showNotification(
  payload?.title||'鴻繽記事與任務有新通知',
  {body:payload?.body||'點擊開啟 App 查看最新訊息',
   tag:payload?.tag||'honbin-test-update',
   data:{url:payload?.url||APP_PATH},
   icon:SAME_SCOPE+'pwa-icon.svg',badge:SAME_SCOPE+'pwa-icon.svg'}
 ));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 const candidate=event.notification.data?.url;
 const target=(typeof candidate==='string'&&candidate.startsWith(APP_PATH)
   &&(candidate.length===APP_PATH.length||candidate[APP_PATH.length]==='?'))
  ?candidate:APP_PATH;
 event.waitUntil((async()=>{
  const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  for(const client of windows){
   const url=new URL(client.url);
   if(url.origin===self.location.origin&&url.pathname===APP_PATH){
    if('navigate' in client)await client.navigate(target);
    await client.focus();return;
   }
  }
  if(self.clients.openWindow)await self.clients.openWindow(target);
 })());
});

const SHELL_CACHE='honbin-workspace-static-20261209-productStock1';
self.addEventListener('fetch',event=>{
 const req=event.request;if(req.method!=='GET')return;
 const u=new URL(req.url);
 const local=u.origin===self.location.origin&&u.pathname.startsWith(SAME_SCOPE)&&
  (u.pathname===APP_PATH||/\.(?:mjs|js|css|svg|png)$/.test(u.pathname));
 const sdk=u.origin==='https://www.gstatic.com'&&u.pathname.startsWith('/firebasejs/11.9.1/')&&u.pathname.endsWith('.js');
 if(!local&&!sdk)return;
 event.respondWith((async()=>{const c=await caches.open(SHELL_CACHE);try{const response=await fetch(req);if(response.ok&&response.type!=='opaque'){try{await c.put(req,response.clone())}catch{}}return response}catch{ return await c.match(req)||(u.origin===self.location.origin&&u.pathname===APP_PATH?await c.match(new URL('workspace-v2.html',self.registration.scope)):null)||Response.error()}})());
});
