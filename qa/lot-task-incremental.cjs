const a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{chromium,webkit,devices}=require('playwright');
const host='https://crm.fixture.invalid';
const authSdk=`export const browserLocalPersistence={};export function getAuth(){return {currentUser:{uid:'Fixture_Member',email:'fixture@invalid.example',emailVerified:true,getIdTokenResult:async()=>({claims:{firebase:{sign_in_provider:'google.com'}}}),getIdToken:async()=>''}}} export async function setPersistence(){} export function onAuthStateChanged(auth,f){f(auth.currentUser);return ()=>{}}`;
const firestore=`
export const getFirestore=()=>({});
const ref=(x,...p)=>({path:[...(x?.path||[]),...p],id:p.at(-1)||'NewFixtureID'});
export const doc=ref,collection=ref,query=(r,...clauses)=>({...r,clauses}),orderBy=(field,direction)=>({field,direction}),where=(field,operator,value)=>({field,operator,value}),limit=n=>({limit:n}),startAfter=x=>({after:x}),documentId=()=>('__name__'),serverTimestamp=()=>({});
export const Timestamp={now:()=>({})};
const records=new Map(),key=r=>r.path.join('/');
const no=()=>{throw Error('FIXTURE_WRITE_NOT_IN_TRANSACTION')};
export const setDoc=no,updateDoc=no,writeBatch=no;
export async function runTransaction(_db,work){
 const ops=[];const tx={get:async r=>snap(r.id,records.get(key(r))||null),set:(r,data)=>ops.push([r,data]),update:(r,data)=>ops.push([r,{...records.get(key(r)),...data}])};
 const result=await work(tx);
 for(const [r,data] of ops){records.set(key(r),data);window.fixtureWrites=(window.fixtureWrites||[]);window.fixtureWrites.push({path:key(r),data});}
 return result;
}
const snap=(id,v)=>({id,exists:()=>!!v,data:()=>v,metadata:{fromCache:false}});
export async function getDocFromServer(ref){
 const [top,g,sub]=ref.path;
 if(records.has(key(ref)))return snap(ref.id,records.get(key(ref)));
 if(top==='groups'&&g==='Company_Fixture_Group'&&!sub)return snap(g,{ownerUid:'Iy5BWeZ17KW3Ost0m38LEhcjO9F3',name:'鴻繽記事簿'});
 if(top==='groups'&&g==='Company_Fixture_Group'&&sub==='members'&&!window.lotRevoked)return snap(ref.id,{uid:'Fixture_Member',status:'ACTIVE',role:'EDITOR'});
 if(top==='groups'&&g==='Fixture_Group'&&!sub)return snap(g,{ownerUid:'Fixture_Member',name:'合成記事簿'});
 if(top==='profiles')return snap(g,{nickname:'測試成員'});
 if(top==='groups'&&sub==='notes'&&ref.id==='Fixture_Note')return snap(ref.id,{title:'合成共用記事',content:'離線前已讀',groupId:g,ownerUid:'Fixture_Member',version:1});
 if(top==='groups'&&sub==='notes'&&ref.id==='FixtureMatching'&&!window.membershipRevoked)return snap(ref.id,{title:'舊批搜尋命中',content:'唯一關鍵測試',groupId:g,ownerUid:'Fixture_Member',version:1});
 return snap(ref.id,null);
}
export const getDoc=getDocFromServer;
export async function getDocsFromServer(ref){
 const [top,g,sub]=ref.path;let docs=[];window.fixtureReads=(window.fixtureReads||0)+1;
 if(top==='users'&&sub==='groupIndex'){
  window.membershipReads=(window.membershipReads||0)+1;
  if(window.membershipHold)await window.membershipHold;
  if(window.membershipFails)throw Error('FIXTURE_OFFLINE');
  if(!window.membershipRevoked)docs=[snap('Fixture_Group',{}),snap('Company_Fixture_Group',{})];
 }
 if(top==='groups'&&sub==='notes'&&ref.clauses?.some(x=>x.operator==='>='&&String(x.value).startsWith('crmLotV1_'))){
  const low=ref.clauses.find(x=>x.operator==='>=').value,high=ref.clauses.find(x=>x.operator==='<=').value;
  const limit=ref.clauses.find(x=>x.limit)?.limit||94,after=ref.clauses.find(x=>x.after)?.after;
  const kind=low.startsWith('crmLotV1_out_')?'out':'in';
  window.lotQueries??=[];window.lotQueries.push({low,high,after,limit});
  if(low===high&&window.fixtureSlowLot){window.fixtureSlowLotReads=(window.fixtureSlowLotReads||0)+1;await window.fixtureSlowLot;}
  if(ref.clauses.some(x=>x.direction==='desc'))throw Error('Firestore does not support descending key scans');
  if(g!=='Company_Fixture_Group'||window.lotRevoked)throw Error('LOT_ACCESS_FORBIDDEN');
  if(window.glitchOneShot&&kind==='in'&&limit===61){
   window.glitchOneShot=false;throw Error('FIXTURE_CATALOG_ONCE');
  }
  const rows=[];
  if(kind==='in')for(let i=0;i<64;i++){
   const date=new Date(Date.UTC(2026,8,1+i)).toISOString().slice(0,10);
   rows.push({date,product:'A701',lot:'L-001',qty:'2',id:'InLot_'+i});
   if(i===0)rows.push({date,product:'A701',lot:'L-002-舊批',qty:'2',id:'OldLot'});
   if(i===63)rows.push({date,product:'B701',lot:'B-ONLY',qty:'9',id:'B701row'});
  }
  else{
   rows.push({date:'2026-12-01',product:'A701',lot:'L-001',qty:window.lotDayQuantity||'5.25',customer:'合成客戶甲',id:'OutLot_1'});
   rows.push({date:'2026-12-02',product:'A701',lot:'L-001',qty:'0.25',customer:'合成客戶乙',id:'OutLot_2'});
   rows.push({date:'2026-12-02',product:'XX501',lot:'L-001',qty:'7',customer:'只屬於另一品號',id:'OutLot_3'});
  }
  const days=new Map();for(const row of rows){const key='crmLotV1_'+kind+'_'+row.date;if(!days.has(key))days.set(key,[]);days.get(key).push(row);}
  const descending=ref.clauses.some(x=>x.direction==='desc');
  const matches=[...days].sort((a,b)=>descending?b[0].localeCompare(a[0]):a[0].localeCompare(b[0])).filter(([id])=>id>=low&&id<=high&&(!after||(descending?id<after:id>after))).slice(0,limit).map(([id,list])=>{
   if(window.glitchBadDay&&kind==='in'&&limit===61&&id.endsWith('2026-11-02'))return snap(id,{version:1,content:'OLD_UNREADABLE_DAY',groupId:g});
   const content='HONBIN_LOT_JOURNAL_V1'+String.fromCharCode(10)+JSON.stringify({kind,date:list[0].date,rows:list});
   return snap(id,{version:1,content,groupId:g});
  });
  return {docs:matches,metadata:{fromCache:false}};
 }
 if(top==='groups'&&sub==='notes'&&!window.membershipRevoked){
  window.fixtureNoteQueries??=[];window.fixtureNoteQueries.push({group:g,limit:ref.clauses?.find(x=>x.limit)?.limit,after:ref.clauses?.find(x=>x.after)?.after?.id});
  const newer=Array.from({length:11},(_,i)=>snap(i===0?'Fixture_Note':'FixturePage_'+i,{title:'合成共用記事 '+i,content:'離線前已讀',groupId:g,ownerUid:'Fixture_Member',version:1}));
  docs=ref.clauses?.some(x=>x.after)?[snap('FixtureMatching',{title:'舊批搜尋命中',content:'唯一關鍵測試',groupId:g,ownerUid:'Fixture_Member',version:1})]:newer;
  if(g==='Company_Fixture_Group'&&!ref.clauses?.some(x=>x.after))docs=[snap('crmLotV1_in_2026-12-01',{title:'內部進貨日資料',content:'Lot raw not for ordinary notes',groupId:g,ownerUid:'Fixture_Member',version:1}),...docs];
  for(const h of window.fixtureLotHints||[])if(h.group===g)docs=[snap(h.id,{groupId:g,version:h.version,updatedAt:{toMillis:()=>Date.now()},content:'never in an alert'}),...docs];
  if(g==='Fixture_Group'&&window.shiftNotes)docs=docs.map(x=>x.id==='Fixture_Note'?snap('New_Fixture_Note',{title:'移動排序的新文章',content:'合成內容',groupId:g,ownerUid:'Fixture_Member',version:1}):x);
 }

 if(top==='groups'&&sub==='tasks'){
 if(ref.clauses?.some(x=>x.field==='status')){window.taskListQueries??=[];window.taskListQueries.push(g);}
 docs=[
 snap('FixtureTaskA',{status:'OPEN',title:'樣品測試甲',description:'待聯絡',createdBy:'Fixture_Member',assignedUid:null,dueDate:''}),
 snap('FixtureTaskB',{status:'OPEN',title:'送貨確認乙',description:'待到貨',extensionPendingId:window.fixtureTaskScope&&g===window.fixtureTaskScope.group?window.fixtureTaskScope.request:'Fixture_Request',createdBy:'Fixture_Member',assignedUid:'Fixture_Member',dueDate:''})];
 }
 if(top==='groups'&&sub==='orders'){
  const key='groups/'+g+'/orders/Fixture_Order';
  if(!records.has(key))records.set(key,{createdBy:'Fixture_Member',revision:1,details:{productName:'合成產品 A701',supplierName:'合成供應商',quantity:30,unit:'KG',status:'ORDERED',requesterUid:'Fixture_Member',orderedByUid:'Fixture_Member',orderDate:'2026-12-01',dueDate:'2026-12-14',specification:'',note:'',arrivedQuantity:0}});
  docs=[snap('Fixture_Order',records.get(key))];
 }
 if(top==='groups'&&sub==='notificationEvents')docs=[];
 return {docs,size:docs.length,metadata:{fromCache:false}};
}
export const getDocs=getDocsFromServer;
`;
(async()=>{
 const safari=process.env.CRM_ENGINE==='webkit';
 const b=safari?await webkit.launch({headless:true}):await chromium.launch({headless:true,...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{}),args:['--no-sandbox']});
 try{
 const pictures=process.env.CRM_COMPARE_CAPTURE==='1';
 async function exercise(stage,width){
 const cloud=path.resolve(process.env.CRM_CLOUD_TREE||'cloud-tree');
 const shell=path.resolve(process.env.CRM_SHELL_TREE||'shell-tree');
 const ctx=await b.newContext({...safari?devices['iPhone 13']:{},viewport:{width,height:740},deviceScaleFactor:1,isMobile:true,hasTouch:true,serviceWorkers:'block'});
 await ctx.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.origin===host&&/\/(?:notes-preview-config|firebase-web-config)\.mjs$/.test(u.pathname))return route.fulfill({
   contentType:'application/javascript',body:'export const firebaseConfig={projectId:"synthetic-fixture-only",apiKey:"not-a-key",authDomain:"identity.fixture.invalid"};export const firestoreReadyForRealData=true;'
  });
  if(u.origin===host&&u.pathname.endsWith('/crm-drive-config.mjs'))return route.fulfill({
   contentType:'application/javascript',body:'export const CRM_DRIVE_ENDPOINT="https://drive.fixture.invalid";export const CRM_DRIVE_FOLDER_ID="synthetic-folder";'
  });
  const sdk={'firebase-app.js':'export const initializeApp=x=>x;','firebase-auth.js':authSdk,'firebase-firestore.js':firestore};
  if(u.origin===host&&u.pathname.startsWith('/fixture-sdk/')&&sdk[u.pathname.split('/').at(-1)])return route.fulfill({contentType:'application/javascript',body:sdk[u.pathname.split('/').at(-1)]});
  if(u.origin!==host)return route.abort();
  const isCloud=u.pathname.startsWith('/honbin-crm-auth-test/'),folder=isCloud?cloud:shell,p=path.resolve(folder,u.pathname.replace(/^\/[^/]+\//,'')||'index.html');
  const override=path.join(__dirname,path.basename(p));
  const readPath=isCloud&&fs.existsSync(override)?override:p;
  if(!p.startsWith(folder+'/')||!fs.existsSync(readPath)||fs.statSync(readPath).isDirectory())return route.fulfill({status:404});
  const html=path.extname(p)==='.html';
  const bytes=fs.readFileSync(readPath);
  return route.fulfill({headers:html?{'content-security-policy':"default-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'none'; img-src 'self' data: blob:"}:undefined,contentType:({'.html':'text/html','.mjs':'application/javascript','.js':'application/javascript','.css':'text/css'})[path.extname(p)]||'application/octet-stream',body:html?bytes.toString().replaceAll('https://www.gstatic.com/firebasejs/11.9.1/','/fixture-sdk/').replaceAll('honbin-crm-notes-spark','synthetic-fixture-only'):bytes});
 });
 await ctx.addInitScript(()=>{
  if(!localStorage.getItem('hongbin_crm_master_r70')){
   const products=Array.from({length:3200},(_,i)=>({name:'合成測試品 '+i,model:'F-'+i}));
   products.push({name:'壓軸客戶常用品',model:'TAIL-3201',unit:'KG',supplier:'深層合成供應商',customerName:'深層合成客戶'});
   products.push({name:'另一供應商尾端品',model:'OTHER-3202',unit:'BUCKET',supplier:'後段合成供應商',customerName:'測試另一戶'});
   const customers=Array.from({length:1300},(_,i)=>({name:'合成客戶 '+i}));
   customers.push({name:'深層合成客戶',shortName:'唯一尾段簡稱'});
   localStorage.setItem('hongbin_crm_master_r70',JSON.stringify({products,customers,suppliers:[]}));
  }
 });
 const page=await ctx.newPage(),errors=[];page.on('dialog',d=>d.accept());page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(9000);
 await page.clock.install({time:new Date('2026-12-08T16:28:00Z')});
 const homeStart=Date.now();
 await page.goto(host+'/-hongbin-personal-crm-beta/index.html');
 const frame=page.frameLocator('#cloudWorkspace'),note=frame.getByRole('button',{name:'合成共用記事',exact:true});
 await page.locator('#panel-home').waitFor();
 const homeMs=Date.now()-homeStart;
 const cloudAccount=()=>frame.locator('#identity').evaluate(e=>e.textContent.includes('Google 帳號：'));
 for(let i=0;i<12&&!await cloudAccount();i++)await page.waitForTimeout(150);
 a.equal(await cloudAccount(),true);
 await page.locator('[data-home-view=orders]:not([data-home-metric])').click();
 await frame.locator('#tabLot').click();
 await frame.locator('#lotJournalPanel').waitFor();
 await frame.locator('#lotOut').click();
 const app=frame.locator('#app'), rows=frame.locator('#lotRows');
 await rows.getByText('5.25',{exact:true}).waitFor();
 await page.waitForTimeout(800);
 a.match(await frame.locator('#notificationStatus').textContent(),/已於/);
 const scans=()=>app.evaluate(()=>window.lotQueries||[]);
 const tick=async (hints,qty='5.30')=>{
  await app.evaluate((_,x)=>{window.fixtureLotHints=x.hints;window.lotDayQuantity=x.qty;}, {hints,qty});
  await page.clock.fastForward(301000);
  await page.waitForTimeout(550);
 };
 const sig=(group,id,version)=>({group,id,version});
 const same='Company_Fixture_Group',other='Fixture_Group';
 const baseline=(await scans()).length;
 await tick([sig(other,'crmLotV1_out_2026-12-01',2),sig(same,'crmLotV1_out_2026-11-30',2),sig(same,'crmLotV1_in_2026-12-01',2)]);
 a.equal((await scans()).length,baseline,'wrong group, kind, or range do not refresh lot');
 await tick([sig(same,'crmLotV1_out_2026-12-01',2)]);
 await rows.getByText('5.3',{exact:true}).waitFor();
 a.equal((await scans()).length,baseline+2,'a single day uses only out and pendingout reads');
 for(const q of (await scans()).slice(-2))a.equal(q.low,q.high,'never re-fetch the whole range');
 await rows.getByText('0.25',{exact:true}).waitFor();
 const notices=frame.locator('#notificationCount');
 const badge=await notices.textContent();
 await tick([sig(same,'crmLotV1_out_2026-12-01',2)]);
 a.equal((await scans()).length,baseline+2,'no duplicate date refresh on unchanged versions');
 a.equal(await notices.textContent(),badge,'lot version adds no user notification');
 await frame.locator('#lotAdd').click();
 const form=frame.locator('#lotForm');
 await form.waitFor();
 await form.locator('#lotNumber').fill('draft-local');
 await page.waitForTimeout(550);
 const before=(await scans()).length;
 await tick([sig(same,'crmLotV1_out_2026-12-01',3)],'6.3');
 a.equal((await scans()).length,before,'protected editing');
 a.equal(await form.locator('#lotNumber').inputValue(),'draft-local');
 await form.getByRole('button',{name:'取消',exact:true}).click();
 // An authorized day response that comes back after leaving must never paint the old view.
 await app.evaluate(()=>{window.fixtureSlowLot=new Promise(resolve=>window.releaseFixtureLot=resolve);});
 await tick([sig(same,'crmLotV1_out_2026-12-01',4)],'8.95');
 a.equal(await app.evaluate(()=>window.fixtureSlowLotReads),2);
 await frame.locator('#tabTasks').click();
 await app.evaluate(()=>window.releaseFixtureLot());
 await page.waitForTimeout(100);
 a.equal(await frame.locator('#lotJournalPanel').isVisible(),false);
 a.equal(await rows.getByText('8.95',{exact:true}).count(),0);
 await frame.locator('#tasksList').getByText('送貨確認乙',{exact:false}).first().waitFor();
 const group=await frame.locator('#taskGroup').inputValue();
 const taskReads=()=>app.evaluate(()=>window.taskListQueries?.length||0);
 const taskBase=await taskReads();
 await app.evaluate((_,g)=>{window.fixtureTaskScope={group:g,request:'Fixture_New_Request'}},group);
 await tick([]);
 a.equal(await taskReads(),taskBase+1,'bounded task extension change refreshes visible group once');
 await tick([]);
 a.equal(await taskReads(),taskBase+1,'unchanged task extension does not reread');
 await app.evaluate((_,g)=>{window.fixtureTaskScope={group:g,request:'Fixture_Request'}},group);
 await tick([]);
 a.equal(await taskReads(),taskBase+2,'return to old task scope still refreshes');
 a.equal(await notices.textContent(),badge,'task extension adds no user notification');
 a.deepEqual(errors,[]);
 const writes=await app.evaluate(()=>window.fixtureWrites?.length||0);a.equal(writes,0);
 await ctx.close();
 return {width,targetedDayQueries:2,unrelatedQueries:0,repeatQueries:0,protectedDraft:true,staleResponseDidNotPaint:true,noUserNotice:true,taskExtensionRefreshes:2,fixtureWrites:writes};

 }
 for(const width of (process.env.CRM_FLOW_WIDTHS||'375,390,430').split(',').map(Number))console.log(JSON.stringify({engine:safari?'WebKit':'Chromium',...await exercise('flow',width)}));
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
