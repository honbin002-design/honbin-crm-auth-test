// Real Service Worker/cache navigation over loopback, with synthetic Firebase.
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),{chromium,webkit,devices}=require('playwright');
const cloud=path.resolve(__dirname,'..'),shell=path.resolve(cloud,'../shell');
const cloudPath='/honbin-crm-auth-test/',shellPath='/-hongbin-personal-crm-beta/';
const sdkOrigin='https://www.gstatic.com/firebasejs/11.9.1/';
const fixture={
 'firebase-app.js':'export const initializeApp=c=>c;',
 'firebase-auth.js':`export const browserLocalPersistence={};export function getAuth(){const uid=sessionStorage.userFixture;return {currentUser:uid?{uid,email:uid+'@example.invalid',emailVerified:true,getIdTokenResult:()=>Promise.reject(Error('SYNTH_ONLINE_LOGIN_DISABLED'))}:null}}
 export async function setPersistence(){}export function onAuthStateChanged(auth,f){f(auth.currentUser);return ()=>{}}`,
 'firebase-firestore.js':'export const getFirestore=()=>({});export function doc(){throw Error("NO_REAL_DATA")}export function getDocFromServer(){}export function setDoc(){}export function serverTimestamp(){};'
};
const mime={'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.json':'application/json'};
const service=http.createServer((req,res)=>{
 const u=new URL(req.url,'http://127.0.0.1'),p=u.pathname;
 const file=p.startsWith(cloudPath)?path.join(cloud,p.slice(cloudPath.length)||'workspace-v2.html'):
  p.startsWith(shellPath)?path.join(shell,p.slice(shellPath.length)||'index.html'):null;
 if(p.startsWith('/synthetic-sdk/')){const src=fixture[p.slice(15)];res.writeHead(src?200:404,{'content-type':'text/javascript; charset=utf-8'});res.end(src||'');return;}
 if(p==='/seed.html'){res.writeHead(200,{'content-type':mime['.html']});return res.end('<!doctype html><title>Synthetic fixture</title>');}
 if(!file||!fs.existsSync(file)||fs.statSync(file).isDirectory()){res.writeHead(404);return res.end();}
 let data=fs.readFileSync(file),ext=path.extname(file);
 if(ext==='.html'||file.endsWith('/push-sw.js'))data=data.toString().replaceAll(sdkOrigin,'/synthetic-sdk/');
 if(file.endsWith('/push-sw.js'))data=String(data).replace("u.origin==='https://www.gstatic.com'&&u.pathname.startsWith('/firebasejs/11.9.1/')","u.origin===self.location.origin&&u.pathname.startsWith('/synthetic-sdk/')");
 if(file.endsWith('/index.html'))data=String(data).replace(/<script[^>]*src="https:\/\/[^"]+"[^>]*><\/script>/g,'');
 res.writeHead(200,{'content-type':mime[ext]||'application/octet-stream','cache-control':'no-store'});res.end(data);
});
async function main(){
 await new Promise((resolve,reject)=>{service.once('error',reject);service.listen(0,'127.0.0.1',resolve);});
 const origin='http://127.0.0.1:'+service.address().port;
 const useWebkit=process.env.CRM_ENGINE==='webkit';
 const b=useWebkit?await webkit.launch({headless:true}):await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/tmp/chromium',args:['--no-sandbox','--disable-background-networking']});
 try{
  const context=await b.newContext({...useWebkit?devices['iPhone 13']:{},viewport:{width:390,height:840},isMobile:true,hasTouch:true});
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/,route=>route.abort());
  const p=await context.newPage();p.setDefaultTimeout(12000);
  await p.goto(origin+cloudPath+'workspace-v2.html');
  await p.getByText('尚未登入，請在設定頁登入。',{exact:true}).waitFor();
  await p.evaluate(()=>navigator.serviceWorker.ready);
  await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await p.evaluate(async s=>{
   const {createIndexedReadCache}=await import(s+'crm-indexed-read-cache.mjs');
   const uid='PwaFixture';
   sessionStorage.userFixture=uid;
   const db=createIndexedReadCache({indexedDB,currentUid:()=>uid});
   await db.put(['verified-session-v2'],{email:uid+'@example.invalid',groups:[{id:'sample',name:'測試群組'}]});
   await db.put(['notes','SHARED','sample',4],{items:[{id:'n4',title:'斷網重新開啟的記事',content:'已讀、不可寫。'}]});
  },cloudPath);
  const before=await p.evaluate(async()=>{const ks=await caches.keys();const cache=await caches.open(ks.find(k=>k.startsWith('honbin-workspace-static-')));return (await cache.keys()).map(k=>new URL(k.url).pathname);});
  assert.ok(before.includes('/synthetic-sdk/firebase-auth.js'));
  assert.ok(before.includes(cloudPath+'crm-offline-browser.mjs'));
  const outer=await context.newPage();await outer.goto(origin+shellPath+'index.html');
  await outer.evaluate(()=>navigator.serviceWorker.ready);await outer.waitForFunction(()=>!!navigator.serviceWorker.controller);
  if(useWebkit){
   await context.addInitScript(()=>Object.defineProperty(Navigator.prototype,'onLine',{get:()=>false}));
   service.close();service.closeAllConnections();
  }else await context.setOffline(true);
  await p.goto(origin+cloudPath+'workspace-v2.html?fresh_test=offline',{waitUntil:'domcontentloaded'});
  await p.locator('#offlineSessionSummary summary').getByText('斷網重新開啟的記事',{exact:false}).waitFor();
  await p.locator('#offlineSessionSummary summary').click();
  await p.getByText('已讀、不可寫。',{exact:true}).waitFor();
  assert.equal(await p.locator('#offlineSessionSummary button').count(),0);
  await outer.reload();await outer.getByRole('heading',{name:'鴻繽科技 CRM'}).waitFor();
  assert.equal(await outer.evaluate(()=>navigator.onLine),false);
  console.log(JSON.stringify({engine:useWebkit?'WebKit':'Chromium',realServiceWorkers:true,offlineNavigationThroughCachedShell:true,cloudPageQueryFallback:true,alreadyReadRecordAvailable:true,readOnly:true,firebaseSDKStubbed:true}));
 }finally{await b.close();service.close();}
}
main().catch(error=>{console.error(error);service.close();process.exitCode=1;});
