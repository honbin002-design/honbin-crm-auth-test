const a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{chromium,webkit,devices}=require('playwright');
const cloud=path.resolve(__dirname,'..'),shell=path.resolve(cloud,'../shell'),host='https://crm.invalid';
const cp='/honbin-crm-auth-test/',sp='/-hongbin-personal-crm-beta/';
const sdk={
 'firebase-app.js':'export const initializeApp=c=>c;',
 'firebase-auth.js':'export const browserLocalPersistence={};export function getAuth(){return {currentUser:null}} export async function setPersistence(){} export function onAuthStateChanged(auth,f){f(null);return ()=>{}}',
 'firebase-firestore.js':'export const getFirestore=()=>({});export function doc(){throw Error("NO_REAL_DATA")}export function getDocFromServer(){}export function setDoc(){}export function serverTimestamp(){}'
};
(async()=>{
 const safari=process.env.CRM_ENGINE==='webkit';
 const b=safari?await webkit.launch({headless:true}):await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/usr/bin/chromium',args:['--no-sandbox']});
 try{
 for(const width of [320,375,390,430]){
  const cx=await b.newContext({...safari?devices['iPhone 13']:{},viewport:{width,height:840},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  const p=await cx.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(8000);
  await cx.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.hostname==='www.gstatic.com'&&sdk[u.pathname.split('/').at(-1)])return route.fulfill({contentType:'application/javascript',body:sdk[u.pathname.split('/').at(-1)]});
   if(u.origin!==host)return route.abort();
   const part=u.pathname.startsWith(cp)?cp:sp,dir=part===cp?cloud:shell,f=path.resolve(dir,u.pathname.slice(part.length)||'index.html');
   if(!f.startsWith(dir+'/')||!fs.existsSync(f)||fs.statSync(f).isDirectory())return route.fulfill({status:404});
   return route.fulfill({contentType:({'.html':'text/html','.mjs':'application/javascript','.js':'application/javascript','.css':'text/css','.json':'application/json'})[path.extname(f)]||'application/octet-stream',body:fs.readFileSync(f)});
  });
  await p.goto(host+sp+'index.html');const frame=p.frameLocator('#cloudWorkspace');
  await frame.getByText('尚未登入，請在設定頁登入。',{exact:true}).waitFor();
  a.equal(await frame.locator('#migrationTools').isVisible(),false);
  const group='[aria-label="本機筆記分頁"] button';
  const sizes=async(sel,scope=p)=>scope.locator(sel).evaluateAll(arr=>arr.map(x=>{const r=x.getBoundingClientRect();return {w:Math.round(r.width),h:Math.round(r.height),y:Math.round(r.y)};}));
  const equalPair=pair=>{a.equal(pair.length,2);a.ok(Math.abs(pair[0].w-pair[1].w)<=1);a.equal(pair[0].h,pair[1].h);a.ok(pair[0].h>=44);a.equal(pair[0].y,pair[1].y);};
  await p.locator('[data-tab="notes"]').click();equalPair(await sizes('#panel-notes '+group));
  await p.locator('#openPrivateNoteTab').click();equalPair(await sizes('#hostPrivateNoteTabs '+group));
  await p.locator('[data-tab="backup"]').click();await p.locator('#openCloudBackup').click();
  await frame.locator('#migrationTools[open]').waitFor();a.equal(await frame.locator('#fullCRMBackup').isDisabled(),true);
  a.equal(new URL(p.url()).pathname,sp+'index.html');
  await p.locator('#hostReturnBackup').click();await p.locator('#panel-backup').waitFor();
  // No cloud identity; expose real pane DOM for visual measurements only.
  await p.locator('[data-tab="cloud"]').click();
  await frame.locator('#migrationTools').waitFor({state:'hidden'});
  await frame.locator('#app').evaluate(async app=>{
   const $=id=>document.getElementById(id);window.syntheticCloudReads=0;
   for(const id of ['notesPanel','groupWrap','tasksPanel','ordersPanel','noteEditor'])$(id).hidden=false;
   $('group').add(new Option('合成群組','synthetic'));
   $('taskGroup').add(new Option('合成群組','synthetic'));
   const orders=await import('./orders-workspace-ui.mjs'),ordersSdk={
    doc:()=>({}),collection:()=>({}),query:()=>({}),limit:()=>({}),orderBy:()=>({}),where:()=>({}),startAfter:()=>({}),serverTimestamp:()=>({}),runTransaction:()=>{throw Error('NO_WRITE')},
    getDocsFromServer:async()=>{window.syntheticCloudReads++;return {docs:[]};}
   };
   window.orderTest=orders.mountOrdersWorkspace({container:$('ordersMount'),embedded:true,db:{},sdk:ordersSdk,auth:{currentUser:{uid:'Synthetic'}},groups:{},listVerifiedGroups:async()=>[{id:'synthetic',name:'合成群組'}]});
   await window.orderTest.ready;
  });
  a.equal(await frame.locator('#privateNotes').isVisible(),false);
  a.equal(await frame.locator('#sharedNotes').isVisible(),false);
  const task=await sizes('#tasksPanel .list-tabs button',frame);equalPair(task);
  const aSearch=await frame.locator('#tasksPanel .list-controls').evaluate(e=>({w:e.clientWidth,s:e.scrollWidth,fs:getComputedStyle(e.querySelector('input')).fontSize}));
  a.ok(aSearch.s<=aSearch.w+1,JSON.stringify(aSearch));a.equal(aSearch.fs,'16px');
  const orders=frame.locator('#ordersMount');
  const filters=await orders.locator('[data-filter]').evaluateAll(arr=>arr.map(x=>{const r=x.getBoundingClientRect();return {w:r.width,h:r.height,y:r.y}}));
  a.equal(filters.length,5);a.ok(filters.every(f=>f.h>=44&&f.h===filters[0].h&&f.y===filters[0].y&&Math.abs(f.w-filters[0].w)<1));
  a.equal(await orders.locator('#refresh').isVisible(),false);
  await orders.locator('#new').click();await orders.locator('input[name="productName"]').fill('未送出的合成草稿');
  await orders.evaluate(()=>window.orderTest.refresh());a.equal(await orders.locator('input[name="productName"]').inputValue(),'未送出的合成草稿');
  await orders.locator('#cancel').click();
  await orders.locator('#resumeDraft').click();a.equal(await orders.locator('input[name="productName"]').inputValue(),'未送出的合成草稿');
  await orders.evaluate(el=>{
   Object.defineProperty(navigator,'onLine',{get:()=>false,configurable:true});
   el.shadowRoot.querySelector('#form').dispatchEvent(new Event('submit',{cancelable:true}));
   delete navigator.onLine;
  });
  await orders.getByText('目前離線，沒有送出共用訂貨。草稿留在這台裝置。',{exact:true}).waitFor();
  await orders.locator('#cancel').click();
  // Actual editor and viewer, no cloud save. Verify bounds, 1 representation,
  // string codec, readonly rendering and reopening.
  if(width===390){
   await frame.locator('#richNoteEditor').evaluate(async root=>{
    const {createRichEditor,serializeNote,parseNote,renderRichBlock}=await import('./note-rich-editor.mjs');
    const src=document.createElement('textarea');src.hidden=true;root.after(src);
    window.layoutTool=createRichEditor({root,source:src,canPaste:()=>true,onChange:()=>{}});window.layoutSrc=src;
    window.layoutTool.load(serializeNote([{type:'table',rows:[[{text:'這格只顯示一次'},{text:'欄二'}],[{text:'列二'},{text:''}]]}]));
    window.layoutParse=parseNote;window.layoutRender=renderRichBlock;
   });
   await frame.locator('#richNoteEditor td').first().click();
   await frame.locator('#richNoteEditor .rn-table-size[aria-label=欄寬]:visible').selectOption('160');await frame.locator('#richNoteEditor .rn-table-size[aria-label=列高]:visible').selectOption('64');
   const verified=await frame.locator('#richNoteEditor').evaluate(root=>{
    const encoded=window.layoutSrc.value,block=window.layoutParse(encoded)[0];
    const area=document.createElement('div');root.after(area);window.layoutRender(area,block);
    const cols=area.querySelectorAll('col'),td=area.querySelector('td'),tr=td.closest('tr');
    window.layoutTool.load(encoded);
    return {width:cols[0].style.width,height:tr.style.height,text:td.textContent,source:root.querySelector('td textarea')?.value??root.querySelector('td').textContent,values:[block.columnWidths[0],block.rowHeights[0]]};
   });a.deepEqual(verified,{width:'160px',height:'64px',text:'這格只顯示一次',source:'這格只顯示一次',values:[160,64]});
  }
  a.deepEqual(errors,[]);console.log(JSON.stringify({engine:safari?'WebKit':'Chromium',width,backupRoute:true,noteTabs:true,taskFilters:true,orderFiveOnRow:true,draftRetained:true,tableDimensions:width===390}));
  await cx.close();
 }
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
