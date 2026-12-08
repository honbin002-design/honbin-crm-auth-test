'use strict';
const a=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path'), http=require('node:http'), {chromium,webkit,devices}=require('playwright');
const old=path.resolve(process.env.CRM_CLOUD_TREE||'cloud-tree'), next=__dirname;
const afterPath=f=>fs.existsSync(path.join(next,f))?path.join(next,f):path.join(old,f);
const scope='/honbin-crm-auth-test/', prior='honbin-workspace-static-20261209-lotDeltaCandidate1', after='honbin-workspace-static-20261209-taskReturnCandidate1';
const required=["crm-part-links-store.mjs?v=20261208-partLinks1","crm-part-links-ui.mjs?v=20261208-partLinks1","crm-part-links-model.mjs","crm-lot-part-snapshot.mjs","crm-lot-journal.mjs?v=20261208-partLinks1"];
const stagedAliases=['orders-workspace-ui.mjs?v=20261208-partLinks1','crm-related-candidates.mjs?v=20261208-partLinks1'];
const candidates=[...required,...stagedAliases,'crm-offline-read-cache.mjs?v=20261208-offlineMerge1','crm-indexed-read-cache.mjs?v=20261208-offlineMerge1','crm-offline-browser.mjs?v=20261208-offlineMerge1','firebase-task-extension-service.mjs?v=20261208-taskdetail1','workspace-v2.html','crm-lot-journal.mjs?v=20261208-lotPicker2','crm-lot-journal.mjs?v=20261208-lotLookupKey1','crm-lot-journal.mjs?v=20261208-lotTouchSafe1','crm-related-candidates.mjs?v=20261208-lotTouchSafe1','crm-lot-journal.mjs?v=20261208-lotNextBalance1','crm-related-candidates.mjs?v=20261208-lotNextBalance1','crm-lot-journal.mjs?v=20261208-lotOpeningGaps1','orders-workspace-ui.mjs?v=20261208-compactGroup1','firebase-cloud-notification-ui.mjs?v=20261208-compactGroup1','orders-workspace-ui.mjs?v=20261208-fastPath1','orders-v1-service.mjs?v=20261208-fastPath1','crm-lot-journal.mjs?v=20261208-fastPath1','crm-lot-journal.mjs?v=20261208-lotOneTxn1','crm-related-candidates.mjs?v=20261208-lotPicker2','crm-offline-browser.mjs?v=20261208-lotPicker2','orders-workspace-ui.mjs?v=20261208-lotPicker2'];
const taskAssets=['crm-task-attachments.mjs?v=20261208-taskFiles1','crm-offline-browser.mjs?v=20261208-taskFiles1'];
candidates.push(...taskAssets);
let worker=fs.readFileSync(path.join(next,'push-sw.js'),'utf8').replaceAll(after,prior);
const linkedAssets=["firebase-cloud-notification-ui.mjs?v=20261208-uiFeedback1","firebase-inapp-notifications.mjs?v=20261208-uiFeedback1","orders-workspace-ui.mjs?v=20261208-uiFeedback1","crm-lot-journal.mjs?v=20261208-uiFeedback1","crm-record-links.mjs?v=20261208-recordLinks1","crm-offline-browser.mjs?v=20261208-recordLinks1","crm-private-notes-ui.mjs?v=20261208-recordLinks1"];
candidates.push(...linkedAssets);
const bookingAssets=["crm-offline-browser.mjs?v=20261208-orderCustomers1","orders-workspace-ui.mjs?v=20261208-orderCustomers1","crm-order-drafts.mjs?v=20261208-orderCustomers1"];
candidates.push(...bookingAssets);
const deltaAssets=["orders-workspace-ui.mjs?v=20261208-visibleDelta1","firebase-cloud-notification-ui.mjs?v=20261208-visibleDelta1","crm-visible-sync-policy.mjs?v=20261208-visibleDelta1"];
candidates.push(...deltaAssets);
const datedAssets=['crm-visible-sync-policy.mjs','firebase-cloud-notification-ui.mjs','firebase-inapp-notifications.mjs','crm-lot-journal.mjs'].map(f=>f+'?v=20261209-lotDeltaCandidate1');
candidates.push(...datedAssets);
const taskReturnAsset='crm-visible-sync-policy.mjs?v=20261209-taskReturnCandidate1';
candidates.push(taskReturnAsset);
for(const item of [taskReturnAsset])worker=worker.replace('"./'+item+'",','');
a.equal(worker,fs.readFileSync(path.join(old,'push-sw.js'),'utf8'));
async function run(name,launch,profile){
 let mode='prior';
 const srv=http.createServer((req,res)=>{
  if(mode==='offline'){req.socket.destroy();return;}
  const u=new URL(req.url,'http://localhost');
  const f=u.pathname.slice(scope.length),folder=mode==='prior'?old:next;
  if(!u.pathname.startsWith(scope)||!/^[-a-z0-9_.]+$/i.test(f))return res.writeHead(404).end();
  if(f==='boot.html')return res.writeHead(200,{'content-type':'text/html'}).end('<meta charset=utf-8><script>navigator.serviceWorker.register("./push-sw.js")</script>');
  const p=mode==='prior'?path.join(old,f):afterPath(f);
  if(!fs.existsSync(p))return res.writeHead(404).end();
  const headers={'cache-control':'no-store','content-type':f.endsWith('.html')?'text/html':'application/javascript'};
  if(f.endsWith('.html'))headers['content-security-policy']="default-src 'none';";
  if(f==="push-sw.js")headers["content-security-policy"]="connect-src 'self'";
  res.writeHead(200,headers).end(fs.readFileSync(p));
 });
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const b=await launch();
 try{
  const c=await b.newContext(profile);const p=await c.newPage();p.setDefaultTimeout(12000);
  await c.route(/^https?:\/\/(?!127\.0\.0\.1)/,r=>r.abort());
  const host='http://127.0.0.1:'+srv.address().port+scope;
  await p.goto(host+'boot.html');
  let ready=false;
  for(let i=0;i<45&&!ready;i++){
   ready=await p.evaluate(async prior=>{
    if(navigator.serviceWorker.controller?.state!=='activated'||(await caches.keys()).includes(prior)===false)return false;
    const c=await caches.open(prior);return !!(await c.match(new URL('crm-offline-browser.mjs?v=20261208-offlineMerge1',location.href).href));
   },prior);
   if(!ready)await new Promise(r=>setTimeout(r,200));
  }
  a.ok(ready,'prior worker activated and its exact Lot module cached');
  await p.evaluate(()=>caches.open('unrelated-other-app'));
  mode='after';
  await p.evaluate(async()=>{const w=await navigator.serviceWorker.getRegistration();await w.update();});
  let byteEqual;
  for(let i=0;i<30;i++){
   byteEqual=await p.evaluate(async ({after,prior,candidates})=>{
    const keys=await caches.keys();
    if(!keys.includes(after)||keys.includes(prior)||!keys.includes('unrelated-other-app'))return null;
    const cache=await caches.open(after);
    return Promise.all(candidates.map(async url=>{const r=await cache.match(new URL(url,location.href).href);return r?await r.text():null;}));
   },{after,prior,candidates});
   if(byteEqual?.every(Boolean))break;
   await new Promise(r=>setTimeout(r,200));
  }
  for(let i=0;i<candidates.length;i++)a.equal(byteEqual?.[i],fs.readFileSync(afterPath(candidates[i].split('?')[0]),'utf8'));
  mode='offline';
  const response=await p.goto(host+'workspace-v2.html?embedded=1');
  a.equal(response.status(),200);
  a.equal(await response.text(),byteEqual[candidates.indexOf('workspace-v2.html')]);
  // Use a controlled page without an app CSP to verify the versioned cached modules.
  console.log(JSON.stringify({engine:name,workerUpgrade:true,exactNewAssets:candidates.length,offlineWorkspaceNavigation:true,retainedUnrelatedCache:true,pushSourceUnchanged:true}));
 }finally{await b.close();srv.close();srv.closeAllConnections();}
}
(async()=>{if(process.env.CRM_ENGINE==='webkit')await run('WebKit',()=>webkit.launch(),devices['iPhone 13']);else await run('Chromium',()=>chromium.launch({args:['--no-sandbox']}),{});})().catch(e=>{console.error(e);process.exitCode=1;});
