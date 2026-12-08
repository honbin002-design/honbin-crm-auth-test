import {getRecordLinks} from './crm-record-links.mjs?v=20261208-recordLinks1';
function shortBusinessName(value){
 const original=String(value??'').trim(),short=original.replace(/(?:\s*(?:材料應用科技有限公司|交通工業製造|實業有限公司|股份有限公司|有限公司|工業公司|科技材料|工程行|代工所|企業社|實業社|電子|興業|企業|工業|國際|精密|材料))+$/u,'').trim();
 return short||original;
}
import {orderSnapshotItems} from './crm-order-read-archive.mjs?v=20261208-orderarchive1';
import {parseNote,renderRichBlock,richNotePlainText} from './note-rich-editor.mjs?v=20261208-frozentables1';
import {attachmentLine} from './crm-drive-client.mjs?v=20261103-central-v1';
import {photoLine} from './firebase-drive-photo-links.mjs?v=20261103-v1';
const attached=line=>Boolean(attachmentLine(line)||photoLine(line));
const val=o=>o&&typeof o==='object'&&!Array.isArray(o)?o:null;
const HISTORY_LIFETIME=7*86400000,RETAINED_LIMIT=32,SNAPSHOT_LIMIT=470*1024;
export const READ_REMOVALS='read-removals-v1';
export function knownRemovedReadIds(value,now=Date.now()){
 return new Set((Array.isArray(value?.removed)?value.removed:[]).filter(x=>typeof x?.id==='string'&&recent(x.at,now)).map(x=>x.id));
}
const recent=(at,now)=>Number.isFinite(at)&&at<=now&&now-at<=HISTORY_LIFETIME;
const shareable=item=>val(item)&&typeof item.id==='string'&&item.id&&!item.deleted&&!item.id.startsWith('crmLotV1_');
export function preserveDisplacedReadItems(previous,items,now=Date.now()){
 // Keep exact current page for paging. The retained part is only for offline
 // lookup: replacing a page is not evidence that displaced records were deleted.
 const result={items,observedAt:now,retained:[]};
 const current=new Set(items.map(item=>item.id));
 let budget=SNAPSHOT_LIMIT-JSON.stringify(result).length;
 const prior=Array.isArray(previous?.items)&&recent(previous.observedAt,now)?previous.items.map(item=>({item,at:previous.observedAt})):[];
 const older=Array.isArray(previous?.retained)?previous.retained:[];
 for(const row of [...prior,...older].sort((a,b)=>b.at-a.at)){
  if(!recent(row?.at,now)||!shareable(row.item)||current.has(row.item.id))continue;
  const cost=JSON.stringify(row).length+1;if(cost>budget)continue;
  current.add(row.item.id);budget-=cost;result.retained.push(row);
  if(result.retained.length>=RETAINED_LIMIT)break;
 }
 return result;
}
export function rememberReadRemoval(previous,id,now=Date.now()){
 const before=Array.isArray(previous?.removed)?previous.removed:[];
 return {removed:[{id,at:now},...before.filter(row=>row?.id!==id&&recent(row?.at,now))].slice(0,220)};
}
function workspaceSearchInfo(kind,item){
 if(kind==='notes'){const p=getRecordLinks(item.content);
  return [richNotePlainText(p.body,attached),p.links?.customer?.name,p.links?.product?.code].filter(Boolean).join(' ');}
 if(kind==='tasks'){const p=getRecordLinks(item.description);
  return [p.body.split('\n').map(line=>attachmentLine(line)?.name||line).join(' '),p.links?.customer?.name,item.completionReply,item.status,item.dueDate].join(' ');}
 const data=val(item.details)||{},lines=[data,...(Array.isArray(data.lineItems)?data.lineItems:[])];
 const p=getRecordLinks(data.note);
 return [data.supplierName,shortBusinessName(data.supplierName),p.body,p.links?.customer?.name,shortBusinessName(p.links?.customer?.name),data.status,...lines.flatMap(l=>[l?.productName,l?.specification,l?.quantity,l?.arrivedQuantity,l?.unit])].join(' ');
}
export function cachedWorkspaceIndex(snapshots,verifiedGroups,{kinds=null,includeInfo=true,includeRetained=false}={}){
 const groups=new Map((Array.isArray(verifiedGroups)?verifiedGroups:[]).map(g=>[String(g.id),String(g.name||g.id)]));const records=new Map(),seen=new Set();
 const orderRows=new Map(),removals=new Map();
 const readRows=[...(snapshots||[])],now=Date.now();
 for(const row of snapshots||[]){
  const [kind,visibility,group,key]=row.scope||[];
  if(kind==='notes'&&visibility==='SHARED'&&key===READ_REMOVALS&&groups.has(group)&&Array.isArray(row.value?.removed)){
   for(const id of knownRemovedReadIds(row.value,now))removals.set(JSON.stringify([kind,group,id]),true);
  }
 }
 if(includeRetained)for(const row of snapshots||[]){
  const [kind,visibility,group]=row.scope||[];
  if(!(kind==='notes'&&visibility==='SHARED'&&groups.has(group)||kind==='tasks'&&groups.has(visibility))||!Array.isArray(row.value?.retained))continue;
  for(const x of row.value.retained)if(recent(x?.at,now)&&shareable(x.item))readRows.push({scope:row.scope,at:x.at,value:{items:[x.item]}});
 }
 for(const row of (!kinds||kinds.includes('orders')?snapshots:[])||[]){
  if(row.scope?.[0]!=='orders'||!groups.has(row.scope[1]))continue;
  if(!orderRows.has(row.scope[1]))orderRows.set(row.scope[1],[]);
  orderRows.get(row.scope[1]).push(row);
 }
 const bestOrders=new Map([...orderRows].map(([group,rows])=>[group,new Map(orderSnapshotItems(rows,group).map(order=>[order.id,order]))]));
 for(const row of readRows.sort((a,b)=>b.at-a.at)){
  const [kind,groupOrVisibility,maybeGroup]=row.scope||[];
  const group=kind==='notes'&&groupOrVisibility==='SHARED'?maybeGroup:['tasks','orders'].includes(kind)?groupOrVisibility:'';
  if(kinds&&!kinds.includes(kind)||!groups.has(group)||!Number.isFinite(row.at)||!Array.isArray(row.value?.items))continue;
  for(const item of row.value.items){
   if(!val(item)||typeof item.id!=='string'||!item.id)continue;
   if(item.groupId&&item.groupId!==group)continue;
   const id=JSON.stringify([kind,group,item.id]);if(seen.has(id)||removals.has(id))continue;
   const chosen=kind==='orders'?bestOrders.get(group)?.get(item.id):item;
   if(!chosen)continue;seen.add(id);if(chosen.deleted)continue;
   const data=kind==='orders'?val(chosen.details)||{}:chosen;
   const title=String(chosen.title||data.productName||shortBusinessName(data.supplierName)||chosen.id);
   const info=includeInfo?workspaceSearchInfo(kind,chosen):'';
   records.set(id,{kind,group,groupName:groups.get(group),id:item.id,title,info,at:kind==='orders'?chosen._offlineSeenAt:row.at,item:chosen});
  }
 }
 return [...records.values()];
}
const str=x=>typeof x==='string'||typeof x==='number'?String(x):typeof x?.seconds==='number'?new Date(x.seconds*1000).toLocaleString('zh-TW'):'';
const term=x=>String(x??'').normalize('NFKC').toLocaleLowerCase('zh-TW');
const node=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e};
const idFor=r=>JSON.stringify([r.group,r.id]);
export function cachedWorkOverview(rows,account,today){
 let overdueTasks=0,dueToday=0,lateOrders=0;
 for(const r of rows){
  if(r.kind==='tasks'&&r.item.status==='OPEN'&&r.item.assignedUid===account&&r.item.dueDate&&r.item.dueDate<today)overdueTasks++;
  const d=r.item.details;if(r.kind==='orders'&&['ORDERED','PARTIAL'].includes(d?.status)&&d.dueDate){if(d.dueDate===today)dueToday++;else if(d.dueDate<today)lateOrders++;}
 }
 return {overdueTasks,dueToday,lateOrders};
}
export function matchesHomeMetric(row,metric,account,today){
 if(!metric)return true;
 if(metric==='receiving')return row.kind==='orders'&&['ORDERED','PARTIAL'].includes(row.item.details?.status);
 if(metric!=='open'&&metric!=='overdue')return false;
 if(row.kind!=='tasks'||row.item.status!=='OPEN'||row.item.assignedUid!==account)return false;
 return metric==='open'||!!row.item.dueDate&&row.item.dueDate<today;
}
export function renderOfflineWorkspace({root,snapshots,verifiedGroups,verifiedAt,includeRetained=false,stillAllowed=()=>true,readCachedAttachment,preferences=null,account='',today='',initialQuery='',initialRecord=null,homeMetric=''}){
 const rows=cachedWorkspaceIndex(snapshots,verifiedGroups,{includeInfo:false,includeRetained}),readHistory=new Map(),searchMemo=new WeakMap();
 const searchable=row=>{
  if(!searchMemo.has(row))searchMemo.set(row,term(row.title+' '+workspaceSearchInfo(row.kind,row.item)+' '+row.groupName));
  return searchMemo.get(row);
 };
 for(const snapshot of snapshots||[]){
  const [scope,kind,group,id]=snapshot.scope||[],key=JSON.stringify([kind,group,id]);
  if(scope!=='history'||!Array.isArray(snapshot.value?.lines)||!Number.isFinite(snapshot.at))continue;
  const existing=readHistory.get(key);if(existing&&existing.at>=snapshot.at)continue;
  readHistory.set(key,{at:snapshot.at,lines:snapshot.value.lines.filter(x=>typeof x==='string').slice(0,kind==='notes'?500:100)});
 }
 const select=node('select'),search=node('input'),out=node('div'),view=node('select');
 search.type='search';search.value=String(initialQuery||'').slice(0,100);search.placeholder='搜尋已讀記事、任務、訂貨';search.setAttribute('aria-label',search.placeholder);
 select.setAttribute('aria-label','離線資料類型');
 const kinds={all:'全部',notes:'共用記事',tasks:'任務',orders:'訂貨'};
 for(const [k,t] of Object.entries(kinds)){const o=node('option',t);o.value=k;select.append(o);}
 root.replaceChildren(node('h3',preferences?'已讀工作總覽與快搜':'離線資料快取'),node('p','最後核對權限：'+new Date(verifiedAt).toLocaleString('zh-TW')+'。只顯示這台裝置曾讀過的內容，不代表伺服器最新資料。'));
 if(preferences){
  const totals=cachedWorkOverview(rows,account,today);
  root.append(node('p','我的逾期任務 '+totals.overdueTasks+'｜今日到貨 '+totals.dueToday+'｜逾期未到齊 '+totals.lateOrders));
  view.setAttribute('aria-label','快捷檢視');
  for(const [k,t] of [['all','全部已讀'],['recent','最近查看'],['pins','我的置頂']]){const o=node('option',t);o.value=k;view.append(o);}
  root.append(view);
 }
 const metricLabels={open:'我的待辦任務',overdue:'我的逾期任務',receiving:'待到貨訂貨'};
 if(metricLabels[homeMetric])root.append(node('h4',metricLabels[homeMetric]+'｜已讀資料'));
 root.append(select,search,out);
 function safe(){if(stillAllowed())return true;root.replaceChildren();return false;}
 function recordView(r){
  if(!safe())return;
  const area=node('section');area.append(node('h4',r.title),node('small',r.groupName+'｜已快取於 '+new Date(r.at).toLocaleString('zh-TW')));
  if(preferences){const pin=node('button');pin.type='button';pin.className='alt';const key=JSON.stringify([r.kind,idFor(r)]);
   const label=()=>pin.textContent=(preferences.read().pins||[]).includes(key)?'取消置頂':'置頂';label();pin.onclick=()=>{if(safe()&&preferences.pin(r.kind,idFor(r)))label();};area.append(pin);}

  const info=(label,v)=>{const s=str(v);if(s)area.append(node('p',label+'：'+s));};
  const showOfflineLink=x=>{if(x?.customer)info('關聯客戶',shortBusinessName(x.customer.name));if(x?.product)info('關聯產品',x.product.code);};
  function showAttachment(file){
    const p=node('p',(file?.name||'舊 Drive 照片')+'：尚未確認離線副本。');area.append(p);
    if(file&&readCachedAttachment){
     const button=node('button','查看已快取附件');button.type='button';button.className='alt';p.append(' ',button);
     button.onclick=async()=>{button.disabled=true;try{
      if(!safe())return;const data=await readCachedAttachment(r,file);if(!safe()||!p.isConnected)return;
      if(!data){p.textContent=file.name+'：本機沒有已下載的附件。';return}
      if(data.thumbnail){const img=node('img');img.alt=file.name;const u=URL.createObjectURL(data.blob);img.onload=img.onerror=()=>URL.revokeObjectURL(u);img.src=u;p.replaceChildren(node('span','僅快取縮圖'),img);}
      else{const u=URL.createObjectURL(data.blob),a=node('a','開啟已快取附件');a.href=u;a.download=file.name;a.rel='noopener';p.replaceChildren(a);setTimeout(()=>URL.revokeObjectURL(u),60_000);}
     }finally{button.disabled=false;}};
    }
  }
  if(r.kind==='notes'){
   const linked=getRecordLinks(r.item.content);showOfflineLink(linked.links);
   for(const block of parseNote(linked.body,attached)){
    if(block.type!=='attachment'){renderRichBlock(area,block);continue;}
    showAttachment(attachmentLine(block.line));
   }
  }else if(r.kind==='tasks'){
   for(const [key,label] of [['status','狀態'],['dueDate','期限'],['executeDate','執行日'],['completionReply','完成回覆'],['extensionReason','延期原因'],['completedAt','完成時間']])info(label,r.item[key]);
   const linked=getRecordLinks(r.item.description);showOfflineLink(linked.links);
   for(const line of linked.body.split('\n')){const file=attachmentLine(line);if(file)showAttachment(file);else info('說明',line);}
  }else{
   const d=r.item.details||r.item,linked=getRecordLinks(d.note);showOfflineLink(linked.links);
   for(const [key,label] of [['supplierName','供應商'],['status','狀態'],['orderDate','訂貨日'],['dueDate','預計交期'],['note','備註']])info(label,key==='supplierName'?shortBusinessName(d[key]):key==='note'?linked.body:d[key]);
   for(const [i,l] of [d,...(Array.isArray(d.lineItems)?d.lineItems:[])].entries()){
    area.append(node('h5','品項 '+(i+1)));for(const [key,label] of [['productName','品號'],['specification','包裝'],['quantity','數量'],['arrivedQuantity','已到貨'],['unit','單位']])info(label,l[key]);
   }
  }
  const history=readHistory.get(JSON.stringify([r.kind,r.group,r.id]));
  if(history){
   const list=node('details');list.append(node('summary','已讀歷史｜'+new Date(history.at).toLocaleString('zh-TW')));
   list.addEventListener('toggle',()=>{
    if(!list.open||list.childElementCount!==1||!safe())return;
    if(history.lines.length){const ol=node('ol');for(const line of history.lines)ol.append(node('li',line));list.append(ol);}
    else list.append(node('p','上次讀取時尚無紀錄。'));
   });
   area.append(list);
  }
  return area;
 }
 let paintedResult=null;
 function draw(){
  if(!safe())return;
  const q=term(search.value).trim();
  const prefs=preferences?.read()||{},pins=Array.isArray(prefs.pins)?prefs.pins:[],recent=new Map((Array.isArray(prefs.recent)?prefs.recent:[]).map((x,i)=>[JSON.stringify([x.kind,x.id]),i]));
  const key=x=>JSON.stringify([x.kind,idFor(x)]);
  const hits=rows.filter(x=>matchesHomeMetric(x,homeMetric,account,today)&&(select.value==='all'||select.value===x.kind)&&(!q||searchable(x).includes(q))&&(view.value==='recent'?recent.has(key(x)):view.value==='pins'?pins.includes(key(x)):true));
  if(view.value==='recent')hits.sort((a,b)=>recent.get(key(a))-recent.get(key(b)));else hits.sort((a,b)=>Number(pins.includes(key(b)))-Number(pins.includes(key(a)))||b.at-a.at);
  const visible=hits.slice(0,240),stamp=JSON.stringify([hits.length,...visible.map(key)]);
  if(stamp===paintedResult)return; // Same data and order: keep the expanded record and focus.
  paintedResult=stamp;
  out.replaceChildren();
  if(!hits.length){out.append(node('p','沒有符合的已讀快取。'));return;}
  for(const r of visible){const d=node('details'),s=node('summary',kinds[r.kind]+'｜'+r.title);d.append(s);d.addEventListener('toggle',()=>{if(d.open&&d.childElementCount===1){const body=recordView(r);if(body){preferences?.recent(r.kind,idFor(r),r.title);d.append(body);}}});out.append(d);}
  if(hits.length>240)out.append(node('p','符合 '+hits.length+' 筆。請用搜尋縮小範圍。'));
 }
 select.onchange=draw;view.onchange=draw;search.oninput=draw;
 if(initialRecord){
  const exact=rows.find(x=>x.kind===initialRecord.kind&&x.group===initialRecord.group&&x.id===initialRecord.id);
  const body=exact&&recordView(exact);
  if(body){out.replaceChildren(body);return;}
 }
 draw();
}
