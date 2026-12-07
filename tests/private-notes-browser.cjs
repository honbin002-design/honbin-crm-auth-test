const fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict');
const {chromium,webkit,devices}=require('playwright');
const root=path.resolve(__dirname,'..'),shell=path.resolve(root,'../shell'),source='https://crm.invalid';
const html=fs.readFileSync(path.join(root,'workspace-v2.html'),'utf8');
const h=html.slice(html.indexOf('<section class="panel" id="localPrivateNotesPanel"'),html.indexOf('<section id="tasksPanel"'));
const fixture=`<!doctype html><meta charset="utf-8"> ${h}
<script type="module">
import {mountPrivateNotes} from './crm-private-notes-ui.mjs';
window.__uid=sessionStorage.getItem('testMember')||'Member_A';window.__legacyReads=0;
window.__panel=mountPrivateNotes({root:document.getElementById('localPrivateNotesPanel'),currentUid:()=>window.__uid,connected:()=>true,readLegacy:async()=>{window.__legacyReads++;return [{id:'imported-a',ownerUid:window.__uid,title:'舊私人記事',content:'保留內容',version:1}];}});
window.__swap=u=>{window.__panel.resetAccount();window.__uid=u;sessionStorage.setItem('testMember',u);window.__panel.show();};
window.__panel.show();
</script>`;
async function run(){
 const safari=process.env.CRM_ENGINE==='webkit';
 const b=safari?await webkit.launch({headless:true}):await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/tmp/chromium',args:['--no-sandbox','--disable-background-networking']});
 try{
  const c=await b.newContext({...safari?devices['iPhone 13']:{},viewport:{width:390,height:840},isMobile:true,hasTouch:true,acceptDownloads:true,serviceWorkers:'block'});
  for(const name of ['dialog'])c.on(name,d=>d.accept());
  const external=[];
  await c.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.hostname==='www.gstatic.com'&&u.pathname.includes('/firebasejs/')){
    const n=u.pathname.split('/').at(-1);
    const bodies={'firebase-app.js':'export const initializeApp=c=>c;', 'firebase-auth.js':'export const browserLocalPersistence={};export function getAuth(){const who=sessionStorage.getItem("offlineCRMFixture");return {currentUser:who?{uid:who,email:who+"@example.invalid",emailVerified:true}:null}}export async function setPersistence(){}export function onAuthStateChanged(auth,f){f(auth.currentUser);return ()=>{}}','firebase-firestore.js':'export const getFirestore=()=>({});export function doc(){throw Error("unexpected doc in signed-out fixture")}export function getDocFromServer(){}export function setDoc(){}export function serverTimestamp(){};'};
    if(bodies[n])return route.fulfill({contentType:'application/javascript',body:bodies[n]});
   }
   if(u.origin!==source){external.push(u.hostname);return route.abort();}
   if(u.pathname.endsWith('/fixture.html'))return route.fulfill({contentType:'text/html',body:fixture});
   const cloud=u.pathname.startsWith('/honbin-crm-auth-test/'), disk=cloud?root:shell;
   const bodyPath=path.join(disk,u.pathname.replace(/^\/[^/]+\//,''));if(!bodyPath.startsWith(disk+'/')||!fs.existsSync(bodyPath)||fs.statSync(bodyPath).isDirectory())return route.fulfill({status:404});
   const ext=path.extname(bodyPath);return route.fulfill({contentType:({'.html':'text/html','.mjs':'application/javascript','.js':'application/javascript','.css':'text/css','.json':'application/json'})[ext]||'application/octet-stream',body:fs.readFileSync(bodyPath)});
  });
  const p=await c.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(5000);
  await p.goto(source+'/honbin-crm-auth-test/fixture.html');await p.waitForFunction(()=>window.__panel);
  await p.getByRole('button',{name:'＋ 新記事'}).click();
  await p.locator('#localNoteTitle').fill('ＡＢＣ 報價');
  await p.locator('#localNoteRich .rn-input').first().fill('本機測試內容');
  await p.locator('#localNoteFile').setInputFiles({name:'附件.txt',mimeType:'text/plain',buffer:Buffer.from('fixture-attachment')});
  await p.getByRole('button',{name:'存到本機'}).click();
  try{await p.getByText('已存於本機，不寫入雲端。').waitFor();}catch(e){console.error('save status',await p.locator('#localNoteStatus').textContent(),'errors',errors,'origin',await p.evaluate(()=>({protocol:location.protocol,secure:isSecureContext,ua:navigator.userAgent,randomUid:typeof crypto.randomUUID})),
   await p.evaluate(async()=>{const {durablePrivateNotes}=await import('./crm-private-notes-db.mjs');
    const db=durablePrivateNotes({factory:indexedDB,currentUid:()=> 'Probe_WebKit'}),value={id:'probe',title:'Probe',content:'Text',version:0,savedAt:Date.now()};
    const results={};for(const [tag,blob] of [['text',null],['blob',new Blob(['body'],{type:'text/plain'})],['file',new File(['body'],'test.txt',{type:'text/plain'})]]){
     try{await db.saveDraft({...value,id:'probe_'+tag,attachments:blob?[{id:'attach',name:'test.txt',mime:'text/plain',blob}]:[]});results[tag]='ok';}
     catch(f){results[tag]=[f?.name,f?.message,String(f)];}}
    return results;}));throw e;}
  await p.reload();await p.locator('#localNoteList').getByText('ＡＢＣ 報價').waitFor();
  await p.locator('#localNoteSearch').fill('abc');
  await p.locator('#localNoteList').getByText('ＡＢＣ 報價').waitFor();
  await p.getByRole('button',{name:'查看／編輯'}).click();await p.getByText('附件.txt',{exact:false}).waitFor();
  await p.getByRole('button',{name:'返回',exact:true}).click();
  await p.getByRole('button',{name:'刪除',exact:true}).click();
  await p.getByRole('button',{name:'回收筒'}).click();
  await p.getByRole('button',{name:'復原',exact:true}).click();
  await p.getByRole('button',{name:'返回記事'}).click();await p.locator('#localNoteList').getByText('ＡＢＣ 報價').waitFor();
  a.equal(await p.evaluate(()=>window.__legacyReads),0);
  await p.evaluate(()=>window.__swap('Member_B'));await p.getByText('沒有符合的本機記事。').waitFor();a.equal(await p.locator('#localNoteList').getByText('ＡＢＣ 報價').count(),0);
  await p.evaluate(()=>window.__swap('Member_A'));await p.locator('#localNoteList').getByText('ＡＢＣ 報價').waitFor();
  await p.locator('summary').filter({hasText:'移轉與備份'}).click();
  await p.getByRole('button',{name:'一次讀取舊雲端記事'}).click();await p.getByText('已匯入 1 筆；舊版 Drive 附件線索保留，原雲端資料未動。').waitFor();
  await p.getByRole('button',{name:'一次讀取舊雲端記事'}).click();await p.getByText('已匯入 0 筆；舊版 Drive 附件線索保留，原雲端資料未動。').waitFor();
  const saved=p.waitForEvent('download');await p.getByRole('button',{name:'下載私人記事備份'}).click();
  const dl=await saved,buffer=fs.readFileSync(await dl.path()),j=JSON.parse(buffer);
  a.equal(j.noteCount,2);a.equal(j.ownerUid,'Member_A');a.ok(j.notes.find(x=>x.title==='ＡＢＣ 報價').attachments[0].sha256);
  await p.evaluate(()=>window.__swap('Member_B'));
  await p.locator('#localNoteImport').setInputFiles({name:'test.json',mimeType:'application/json',buffer});
  await p.getByText('備份格式不支援、帳號不符或內容不完整').waitFor();
  a.equal(await p.locator('#localNoteList').getByText('ＡＢＣ 報價').count(),0);
  await p.evaluate(()=>window.__swap('Member_A'));
  await p.getByRole('button',{name:'＋ 新記事'}).click();
  await p.locator('#localNoteTitle').fill('等待回來的本機草稿');
  await p.locator('#localNoteRich .rn-input').first().fill('畫面切換前的未儲存內容');
  await p.getByRole('button',{name:'返回',exact:true}).click();
  await p.reload();await p.waitForFunction(()=>window.__panel);
  await p.getByRole('button',{name:'繼續草稿'}).click();
  await p.getByText(/已恢復最新草稿/).waitFor();
  a.equal(await p.locator('#localNoteTitle').inputValue(),'等待回來的本機草稿');
  a.equal(await p.locator('#localNoteRich .rn-input').first().inputValue(),'畫面切換前的未儲存內容');
  a.deepEqual(errors,[]);a.deepEqual(external,[]);
  const stock=await c.newPage();await stock.goto(source+'/honbin-crm-auth-test/fixture.html');await stock.waitForFunction(()=>window.__panel);
  await stock.getByRole('button',{name:'＋ 新記事'}).click();
  await stock.getByRole('button',{name:'進銷存統計表'}).click();
  await stock.getByRole('button',{name:'＋新增一筆紀錄'}).click();
  const move=stock.locator('.rn-movement-table tbody tr');
  a.equal(await move.count(),3);
  await move.nth(1).locator('td').first().locator('textarea').fill('甲客戶');
  await move.nth(2).locator('td').first().locator('textarea').fill('乙客戶');
  const rowMenu=stock.getByRole('button',{name:'第 1 筆紀錄操作'});
  a.equal(await rowMenu.evaluate(el=>el.closest('td')===el.closest('tr').lastElementChild&&el.closest('td').previousElementSibling.querySelector('input').type==='checkbox'),true);
  await rowMenu.click();await stock.getByRole('button',{name:'↓ 下方插入'}).click();
  a.equal(await move.count(),4);
  a.equal(await move.nth(1).locator('td textarea').first().inputValue(),'甲客戶');
  a.equal(await move.nth(2).locator('td textarea').first().inputValue(),'');
  a.equal(await move.nth(3).locator('td textarea').first().inputValue(),'乙客戶');
  await stock.getByRole('button',{name:'＋新增客戶叫貨'}).click();
  await stock.getByRole('button',{name:'＋新增採購叫貨'}).click();
  const orderTail=await stock.locator('.rn-orders table').evaluateAll(all=>all.map(t=>t.rows[1].lastElementChild.querySelector('button').textContent));
  a.equal(orderTail.length,2);a.ok(orderTail.every(Boolean));
  const controls=await stock.locator('.rn-stock-controls').evaluate(el=>{
   const [a,b]=el.children,x=a.getBoundingClientRect(),y=b.getBoundingClientRect();return {sameRow:Math.abs(x.y-y.y)<20,noOverflow:el.scrollWidth<=el.clientWidth+3};
  });a.ok(controls.sameRow&&controls.noOverflow);
  const host=await c.newPage(),hostErrors=[];host.on('pageerror',e=>hostErrors.push(e.message));
  await host.addInitScript(()=>{
   if(!location.pathname.startsWith('/-hongbin-personal-crm-beta/'))return;
   if(localStorage.getItem('hongbin_crm_formal_quotes_r73')!==null)return;
   localStorage.setItem('hongbin_crm_master_r70',JSON.stringify({customers:[{name:'合成甲企業'},{name:'合成乙企業'}],products:[],suppliers:[]}));
   localStorage.setItem('hongbin_personal_crm_v3',JSON.stringify({customers:[{id:1,name:'合成甲企業'},{id:2,name:'合成乙企業'}],projects:[{id:3,name:'近期追蹤甲',customerId:1,followDate:'2026-12-09'}],todos:[{id:5,text:'乙專用不顯示',customerId:2,date:'2026-12-10'}]}));
   localStorage.setItem('hongbin_crm_quick_notes_r73',JSON.stringify([{id:90,title:'可復原的測試隨手記',content:'不是真的業務資料',createdAt:'2026-12-01T00:00:00Z'}]));
   localStorage.setItem('hongbin_crm_formal_quotes_r73',JSON.stringify([{id:77,fields:{qdNo:'TEST-ORIGINAL-22',qdCustomer:'合成甲企業',qdDate:'2026-12-05',qdNotes:'測試保留條款'},items:[{name:'合成品測試',model:'ID-MOQ',moq:'20kg',unit:'KG',price:123,qty:1}]}]));
  });
  await host.goto(source+'/-hongbin-personal-crm-beta/index.html');
  await host.locator('[data-tab=customers]').click();await host.locator('[data-customer="合成甲企業"]').click();
  const timeline=host.locator('#customer360Content section').filter({has:host.getByRole('heading',{name:/往來時間軸/})});
  a.match(await timeline.innerText(),/近期追蹤甲[\s\S]*TEST-ORIGINAL-22/);a.equal(await timeline.getByText('乙專用不顯示').count(),0);
  await timeline.getByRole('button',{name:'TEST-ORIGINAL-22'}).click();
  await host.getByRole('button',{name:'複製成新報價'}).click();
  a.notEqual(await host.locator('#qdNo').inputValue(),'TEST-ORIGINAL-22');a.notEqual(await host.locator('#qdDate').inputValue(),'2026-12-05');
  a.equal(await host.locator('#qdCustomer').inputValue(),'合成甲企業');a.equal(await host.locator('.it-moq').first().inputValue(),'20kg');
  a.equal(await host.evaluate(()=>JSON.parse(localStorage.getItem('hongbin_crm_formal_quotes_r73')).length),1);
  await host.locator('#localQuickSearch summary').click();
  await host.locator('#localQuickQuery').fill('ＴＥＳＴ-ＯＲＩＧＩＮＡＬ-２２');
  await host.getByRole('button',{name:'置頂 TEST-ORIGINAL-22'}).click();
  await host.getByRole('button',{name:'我的置頂'}).click();
  await host.getByRole('button',{name:'報價｜TEST-ORIGINAL-22'}).click();
  await host.locator('#recordDetailTitle').getByText('報價單 TEST-ORIGINAL-22').waitFor();
  await host.locator('#localQuickSearch summary').click();
  await host.getByRole('button',{name:'最近查看'}).click();
  await host.getByRole('button',{name:'報價｜TEST-ORIGINAL-22'}).waitFor();
  await host.locator('#localQuickSearch summary').click();
  await host.locator('[data-tab=cloud]').click();
  const frame=host.frameLocator('#cloudWorkspace');
  try{await frame.getByText('尚未登入，請在設定頁登入。').waitFor({state:'attached',timeout:4500})}catch(e){console.error('host',hostErrors,'external',external,'frames',host.frames().map(f=>f.url()),'message',await frame.locator('#message').textContent({timeout:1500}).catch(()=>''));throw e;}
  await host.locator('[data-tab=notes]').click();
  await host.getByRole('button',{name:'可復原的測試隨手記'}).click();
  await host.getByRole('button',{name:'刪除這則隨手記'}).click();
  a.equal(await host.locator('#noteList').getByText('可復原的測試隨手記').count(),0);
  await host.locator('#noteTrash').click();
  await host.getByRole('button',{name:'復原這則隨手記'}).click();
  await host.locator('#noteTrash').click();
  await host.locator('#noteList').getByText('可復原的測試隨手記').waitFor();
  await host.locator('#openPrivateNoteTab').click();
  await host.locator('#hostPrivateNoteTabs').waitFor();
  await frame.locator('#localPrivateNotesPanel').getByText(/請先在雲端設定登入/).waitFor();
  a.equal(await host.locator('#hostPrivateCompatibility').isVisible(),false);
  await host.locator('#hostReturnQuickNote').click();
  await host.locator('#noteListCard').waitFor();
  if(hostErrors.length)throw Error(hostErrors.join('; '));
  const older=await c.newPage();
  await older.route('**/honbin-crm-auth-test/workspace-v2.html**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>舊版測試</title><p>前版工作區替身</p>'}));
  await older.goto(source+'/-hongbin-personal-crm-beta/index.html');
  await older.locator('[data-tab=notes]').click();await older.locator('#openPrivateNoteTab').click();
  await older.locator('#hostPrivateCompatibility').getByText(/記事版面尚未就緒/).waitFor({timeout:7000});

  const offline=await c.newPage(),offlineErrors=[];offline.on('pageerror',e=>offlineErrors.push(e.message));
  await offline.goto(source+'/honbin-crm-auth-test/fixture.html');await offline.waitForFunction(()=>window.__panel);
  await offline.evaluate(async()=>{
   const {createIndexedReadCache}=await import('./crm-indexed-read-cache.mjs');
   for(const name of ['Authorized','OldProof','Other']) {
    const cache=createIndexedReadCache({indexedDB,currentUid:()=>name});
    await cache.put(['verified-session-v2'],{email:name+'@example.invalid',groups:[{id:'fixture-allowed',name:'共同'}]},Date.now()-(name==='OldProof'?48*3600000:0));
    if(name==='Other')continue;
    await cache.put(['notes','SHARED','fixture-allowed',2],{items:[{id:'valid-fixture',title:'第二頁已讀資料',content:'已保存的內容'}]});
    await cache.put(['notes','SHARED','fixture-revoked',0],{items:[{id:'denied-fixture',title:'越權資料',content:'不可顯示'}]});
   }
   sessionStorage.setItem('offlineCRMFixture','Authorized');
  });
  await offline.addInitScript(()=>{if(sessionStorage.getItem('offlineCRMFixture'))Object.defineProperty(Navigator.prototype,'onLine',{get:()=>false});});
  await offline.goto(source+'/honbin-crm-auth-test/workspace-v2.html');
  await offline.locator('#offlineSessionSummary summary').getByText('第二頁已讀資料',{exact:false}).waitFor();
  a.equal(await offline.getByText('越權資料',{exact:false}).count(),0);
  await offline.locator('#offlineSessionSummary summary').getByText('第二頁已讀資料',{exact:false}).click();
  await offline.getByText('已保存的內容',{exact:true}).waitFor();
  await offline.evaluate(()=>sessionStorage.setItem('offlineCRMFixture','Other'));await offline.reload();
  await offline.getByText('沒有符合的已讀快取。').waitFor();
  a.equal(await offline.getByText('第二頁已讀資料',{exact:false}).count(),0);
  await offline.evaluate(()=>sessionStorage.setItem('offlineCRMFixture','OldProof'));await offline.reload();
  await offline.getByText('離線權限尚未核對或已逾期，請先恢復網路。').waitFor();
  a.deepEqual(offlineErrors,[]);
  console.log(JSON.stringify({engine:safari?'WebKit':'Chromium',stockMobileTableInsertion:true,shellLocalSearchPinsAndRecent:true,shellLocalTrashRecovered:true,hostOldVersionWarning:true,stockOrderDeleteAtRowEnd:true,stockControlsShareRow:true,customerTimelineIsolation:true,quoteCopyRemainsUnsaved:true,offlineWorkspaceUsesVerifiedFixture:true,offlineAccessExpiredClosed:true,offlinePreviousPages:true,privateIndexedDBReal:true,mobileBrowserWidth:390,explicitImportOnly:true,normalNoteCloudCalls:0,accountIsolation:true,localAttachmentsBackup:true,localUnsubmittedDraftRecovery:true,outerTwoTabNavigation:true,actualWorkspaceModuleBoots:true,firebaseSDKStubbed:true,cloudDataTouched:false}));
 }finally{await b.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
