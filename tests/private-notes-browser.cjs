const fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict');
const {chromium}=require('playwright');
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
 const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/tmp/chromium',args:['--no-sandbox','--disable-background-networking']});
 try{
  const c=await b.newContext({viewport:{width:390,height:840},isMobile:true,hasTouch:true,acceptDownloads:true,serviceWorkers:'block'});
  for(const name of ['dialog'])c.on(name,d=>d.accept());
  const external=[];
  await c.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.hostname==='www.gstatic.com'&&u.pathname.includes('/firebasejs/')){
    const n=u.pathname.split('/').at(-1);
    const bodies={'firebase-app.js':'export const initializeApp=c=>c;', 'firebase-auth.js':'export const browserLocalPersistence={};export function getAuth(){return {currentUser:null}}export async function setPersistence(){}export function onAuthStateChanged(auth,f){f(null);return ()=>{}}','firebase-firestore.js':'export const getFirestore=()=>({});export function doc(){throw Error("unexpected doc in signed-out fixture")}export function getDocFromServer(){}export function setDoc(){}export function serverTimestamp(){};'};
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
  await p.getByText('已存於本機，不寫入雲端。').waitFor();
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
  const host=await c.newPage(),hostErrors=[];host.on('pageerror',e=>hostErrors.push(e.message));
  await host.goto(source+'/-hongbin-personal-crm-beta/index.html');
  const frame=host.frameLocator('#cloudWorkspace');
  try{await frame.getByText('尚未登入，請在設定頁登入。').waitFor({state:'attached',timeout:4500})}catch(e){console.error('host',hostErrors,'external',external,'frames',host.frames().map(f=>f.url()),'message',await frame.locator('#message').textContent({timeout:1500}).catch(()=>''));throw e;}
  await host.locator('[data-tab=notes]').click();
  await host.locator('#openPrivateNoteTab').click();
  await host.locator('#hostPrivateNoteTabs').waitFor();
  await frame.locator('#localPrivateNotesPanel').getByText(/請先在雲端設定登入/).waitFor();
  await host.locator('#hostReturnQuickNote').click();
  await host.locator('#noteListCard').waitFor();
  if(hostErrors.length)throw Error(hostErrors.join('; '));
  console.log(JSON.stringify({privateIndexedDBReal:true,mobileBrowserWidth:390,explicitImportOnly:true,normalNoteCloudCalls:0,accountIsolation:true,localAttachmentsBackup:true,localUnsubmittedDraftRecovery:true,outerTwoTabNavigation:true,actualWorkspaceModuleBoots:true,firebaseSDKStubbed:true,cloudDataTouched:false}));
 }finally{await b.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
