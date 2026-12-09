import {getRecordLinks,withRecordLinks} from './crm-record-links.mjs?v=20261208-recordLinks1';
import {attachRelatedCandidates,candidateKey,rankedCandidates,shortBusinessName} from './crm-related-candidates.mjs?v=20261208-lotPicker2';
import {ARCHIVE_SCOPE,mergeOrderArchive,orderSnapshotItems} from './crm-order-read-archive.mjs?v=20261208-orderarchive1';
import {durableDrafts} from './crm-durable-drafts.mjs?v=20261208-draftguard1';
import {orderDrafts,orderDraftFields} from './crm-order-drafts.mjs?v=20261208-orderCustomers1';
import {createIndexedReadCache,migratingReadCache} from './crm-indexed-read-cache.mjs';
import {localPreferences} from './crm-local-preferences.mjs';
import {createReadCache} from './crm-offline-read-cache.mjs';
import {orderService,normalizeOrder,orderStatusLabels,orderChangeSummary,orderLines,orderExtraLines} from './orders-v1-service.mjs?v=20261208-fastPath1';

const taiwanToday=()=>{const parts=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());const pick=k=>parts.find(p=>p.type===k)?.value||'';return [pick('year'),pick('month'),pick('day')].join('-')};
const arrivalOutstanding=d=>['ORDERED','PARTIAL'].includes(d?.status);
export function visibleArrivalShortcut(item,mode,date=taiwanToday()){
 const d=item?.details;if(!mode)return true;if(!arrivalOutstanding(d)||!/^\d{4}-\d{2}-\d{2}$/.test(String(d.dueDate||'')))return false;
 return mode==='today'?d.dueDate===date:mode==='late'&&d.dueDate<date;
}
const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const stamp=value=>value?.toDate?.().toLocaleString('zh-TW',{hour12:false})||'待確認';
export const matchesOrderFilter=(item,filter)=>filter==='all'||item?.details?.status===filter||(filter==='ORDERED'&&item?.details?.status==='PARTIAL');
export function formatOrderShareSummary(details){
 // No purchaser identity, notes, supplier, internal IDs, history or contact information.
 const singleLine=value=>String(value??'').replace(/[\u0000-\u001f\u007f]+/g,' ').trim();
 const lines=orderLines(details).map(line=>'• '+singleLine(line.productName)+'｜'+singleLine(line.quantity)+' '+singleLine(line.unit));
 return ['訂貨摘要',...lines,'需求日期：'+(singleLine(details.dueDate)||'未指定'),'狀態：'+(orderStatusLabels[details.status]||'未確認')].join('\n');
}
export function compareOutstandingDueDate(a,b){
 const key=item=>{
  const date=item?.details?.dueDate;
  if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))return '9999-99-99';
  const parsed=new Date(date+'T00:00:00Z');
  return Number.isFinite(parsed.valueOf())&&parsed.toISOString().startsWith(date+'T')?date:'9999-99-99';
 };
 const aa=key(a),bb=key(b);
 return aa<bb?-1:aa>bb?1:0;
}
const fieldLabels={productName:'品名',specification:'規格',quantity:'數量',unit:'單位',supplierName:'供應商',requesterUid:'建立人',orderedByUid:'訂貨人',orderDate:'訂貨日期',dueDate:'預計交期',arrivedQuantity:'已到貨數量',status:'狀態',note:'備註',lineItems:'其他品項'};

const markup=`<style>
 :host{display:block;color:#20334d;font:inherit}*{box-sizing:border-box}
 button,input,select,textarea{font:inherit;color:inherit;border:1px solid #bdccdc;border-radius:10px;background:#fff;min-height:44px;padding:8px 11px}
 button{cursor:pointer}button:disabled{opacity:.55;cursor:default}.primary,.active{background:#205a9a;color:#fff;border-color:#205a9a}
 .toolbar{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:7px;align-items:end}.toolbar label{display:grid;gap:3px}
 .toolbar select{width:100%}.filters{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:7px;margin:10px 0}
 .toolbar.embedded-toolbar{grid-template-columns:minmax(0,1fr) auto}.toolbar.embedded-toolbar label{grid-column:auto;min-width:0}.toolbar select,.search{font-size:16px}.filters button{min-width:0;min-height:44px;padding:4px 3px;font-size:.84rem;white-space:nowrap;border-radius:9px}.search{width:100%}.status{margin:8px 0;color:#52657b;font-size:.9rem}.list{display:grid;gap:9px;margin:9px 0}
 .card,.detail{border:1px solid #d6e1ed;border-radius:10px;background:#fff;padding:8px 10px}.card{width:100%;text-align:left;display:grid;gap:3px}
 .card strong{font-size:1rem}.card[aria-expanded="true"]{display:none}.detail.inline{border-radius:12px}.meta{color:#52657b;font-size:.88rem;overflow-wrap:anywhere}.row{display:flex;align-items:center;justify-content:space-between;gap:8px}
 .order-quick{display:flex;gap:6px;flex-wrap:wrap;margin:6px 0}.order-quick button{min-height:38px;padding:4px 7px;font-size:.85rem}.fields{column-gap:6px!important;row-gap:5px!important}
 .fields label{font-size:12px}.fields input,.fields select{font-size:16px;min-height:38px;padding:4px 6px}.fields textarea{font-size:16px;padding:4px 6px}
 .pill{font-size:.8rem;padding:3px 8px;border-radius:20px;background:#e7eff9;white-space:nowrap}.detail h2{font-size:1.1rem;margin:0 0 8px}
 .detail p{margin:5px 0;overflow-wrap:anywhere}.share-copy-field{display:grid;gap:4px;margin:6px 0}.share-copy-field textarea{width:100%;font-size:16px;resize:vertical}.actions{display:flex;gap:7px;flex-wrap:wrap;margin-top:10px}.fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}
 .fields label{display:grid;gap:3px;min-width:0}.fields input,.fields select,.fields textarea{width:100%;min-width:0;max-width:100%;box-sizing:border-box}.wide{grid-column:1/-1}
 .history{margin:7px 0 0;padding-left:19px;font-size:.88rem}.history li{padding:5px 0;border-bottom:1px solid #e7ecf2;overflow-wrap:anywhere}
 .order-quick:empty,.order-quick:not([role]):has(>button[hidden]:first-child):has(>button[hidden]:last-child),.status:empty{display:none}.order-search{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:5px;align-items:center}.order-search .order-quick{display:flex;flex-wrap:nowrap;gap:4px;margin:0}.order-search .order-quick button{min-height:44px;padding:4px;font-size:.73rem;white-space:nowrap}.toolbar.embedded-toolbar label>span{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}.card{border:0;border-bottom:1px solid #d6e1ed;border-radius:0;padding:6px 8px}.row,.meta{line-height:1.35}.list{gap:0;margin:4px 0}.filters{margin:4px 0}
 .statusChoices{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}.statusChoices label{display:flex;align-items:center;justify-content:center;min-height:44px;border:1px solid #bdccdc;border-radius:10px;cursor:pointer;text-align:center;padding:4px;font-size:.88rem}.statusChoices input{position:absolute;opacity:0;width:1px;height:1px;pointer-events:none}.statusChoices label:has(input:checked){background:#205a9a;color:white;border-color:#205a9a}.statusChoices label:has(input:focus-visible){outline:3px solid #8ab4e0}.identity{font-size:.85rem;color:#52657b;margin:4px 0 8px}
.lineRow{border:1px solid #d6e1ed;border-radius:10px;padding:9px;margin:8px 0}.lineRow h3{margin:0 0 6px;font-size:.92rem}.lineFields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}.lineFields label{display:grid;gap:3px}.lineFields input{width:100%}.hint{font-size:.85rem;color:#52657b}.empty{padding:12px 0}.error{color:#a33225}.more{margin:7px 0}
 [hidden]{display:none!important}@media(max-width:520px){.toolbar{grid-template-columns:1fr 1fr}.toolbar label{grid-column:1/-1}.toolbar button{min-width:0}.fields,.lineFields{grid-template-columns:repeat(2,minmax(0,1fr))}.filters{grid-template-columns:repeat(5,minmax(58px,1fr));overflow-x:auto;scroll-padding-inline:2px;padding:3px 2px}.statusChoices{grid-template-columns:repeat(2,minmax(0,1fr))}}
 .order-entry{background:#fff;border-bottom:1px solid #d6e1ed;display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:4px}.order-entry>.card{border:0;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:7px}.order-copy{display:grid;min-width:0;gap:3px}.order-copy strong{overflow-wrap:anywhere}.order-entry .pill{align-self:center;justify-self:end}.order-entry>.detail{grid-column:1/-1}.arrival-row-action{height:44px;min-width:44px;margin-right:4px;color:#194875}
 .quick-order-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
 #quickOrderPick label{min-width:0;font-size:.84rem}
 #quickOrderPick :is(input[type=text],select){width:100%;min-width:0;font-size:16px;height:44px}
 #quickAllProducts{display:flex;gap:5px;align-items:center;margin:3px 0}
 #quickAllProducts input{min-height:0;width:18px;height:18px}
 :host(.show-order-quick) :is(.filters,.order-search,.toolbar #new,.toolbar #refresh,#list,#more,#detailHome,#dueSortNote){display:none!important}
 :host(.show-order-quick) .toolbar{grid-template-columns:1fr}
 :host(.show-order-quick) .toolbar label>span{position:static;width:auto;height:auto;overflow:visible;clip-path:none}
 :host(.show-order-quick) .detail{border:0;padding:4px}
 :host(:not(.show-order-quick)) #orderTemplates>summary{display:none}
 :host(.show-order-quick) :is(#orderTemplates,#orderAdvanced)>summary{min-height:44px;align-content:center;cursor:pointer;color:#194875}
 :host(.show-order-quick) #orderTemplates>.actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));margin:0 0 4px}
 :host(.show-order-quick) #orderTemplates button{min-height:44px;padding:4px 7px}
 :host(.show-order-quick) #orderExtra:not(:has(.lineRow))>:is(strong,.hint){display:none}
 :host(.show-order-quick) #form>.actions{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px;margin-top:6px}
 :host(.show-order-quick) #form>.actions button{min-height:44px;padding:4px 2px}
 :host(.show-order-quick) #form>.fields{grid-template-columns:repeat(6,minmax(0,1fr));gap:4px!important}
 :host(.show-order-quick) #form>.fields>label{grid-column:span 3;gap:2px}
 :host(.show-order-quick) #form>.fields>label.wide{grid-column:1/-1}
 :host(.show-order-quick) #form label:has(input[name=quantity]){grid-column:span 2}
 :host(.show-order-quick) #form label:has(input[name=unit]){grid-column:span 1}
 :host(.show-order-quick) #form>.fields :is(input,select):not([type=radio]){min-height:44px}
 :host(.show-order-quick) #form>.fields>label.wide textarea{height:52px}
 .quick-required-mark,.quick-quantity-label,.quick-state-label{display:none}
 :host(.show-order-quick) :is(.quick-required-mark,.quick-quantity-label,.quick-state-label){display:inline}
 :host(.show-order-quick) :is(.regular-quantity-label,.regular-state-label){display:none}
 :host(.show-order-quick) .toolbar select{min-height:44px;box-sizing:border-box}
 :host(.show-order-quick) :is(#orderAdvanced,#orderTemplates)>summary{min-height:44px}
 :host(.show-order-quick) #form .fields :is(input,select,textarea):not([type=radio]){min-width:0;max-width:100%;box-sizing:border-box}
 :host(.show-order-quick) #orderStatusField>span{display:block;font-size:.84rem;margin-bottom:3px}
 :host(.show-order-quick) .statusChoices{display:flex;gap:4px;flex-wrap:wrap}
 :host(.show-order-quick) .statusChoices label{min-width:75px;padding:3px 8px}
 :host(.show-order-quick) .statusChoices label:has(input:is([value=PARTIAL],[value=RECEIVED])){display:none}
 :host(.show-order-quick) #form:not(.legacy-quick-status) :is(#orderArrivedLabel,label:has([data-field=arrivedQuantity])){display:none}
 #quickStatusHint{margin:2px 0 0}
 .order-advanced summary{min-height:40px;align-content:center}
 :host(.show-order-quick) #editIdentity,:host(.show-order-quick) #editTitle{display:none}
  .toolbar,.toolbar.embedded-toolbar{display:flex;flex-wrap:wrap;gap:5px 7px;align-items:center;justify-content:flex-start}
 .toolbar label{display:flex;align-items:center;gap:6px;min-width:0; max-width:100%;margin:0}
 .toolbar label>span,.toolbar.embedded-toolbar label>span{position:static;width:auto;height:auto;overflow:visible;clip-path:none;white-space:nowrap;color:#52657b;font-size:.81rem}
 .toolbar #group{width:clamp(106px,38vw,172px);max-width:100%;min-width:0;min-height:44px;padding:4px 7px}
 .toolbar .order-scope-back{min-height:44px;padding:4px 7px;white-space:nowrap}
 .toolbar:has(.order-scope-back:not([hidden])) #group{width:clamp(90px,32vw,148px)}
 .toolbar:has(.order-scope-back:not([hidden])) :is(#refresh,#new){display:none!important}
 </style>
 <div class="toolbar"><button id="cancel" type="button" class="order-scope-back" hidden>‹ 返回列表</button><button id="cancelArrival" type="button" class="order-scope-back" hidden>‹ 返回列表</button><label><span>群組</span><select id="group" aria-label="共用群組"></select></label><button id="refresh">重新整理</button><button id="new" class="primary">＋ 新增訂貨</button></div><div class="order-quick"><button id="resumeDraft" type="button" hidden>繼續本機草稿</button><button id="discardDraft" type="button" hidden>捨棄本機草稿</button></div>
 <div class="filters" role="tablist" aria-label="訂貨狀態"><button role="tab" aria-selected="true" class="active" data-filter="all">全部</button><button role="tab" aria-selected="false" data-filter="PENDING">待訂貨</button><button role="tab" aria-selected="false" data-filter="ORDERED">已訂貨</button><button role="tab" aria-selected="false" data-filter="PARTIAL">部份到貨</button><button role="tab" aria-selected="false" data-filter="RECEIVED">已完成</button></div>
 <div class="order-search"><input id="search" class="search" aria-label="搜尋訂貨" placeholder="搜尋客戶、品號或訂貨"><div class="order-quick" role="group" aria-label="只篩選目前已讀取的訂貨"><button id="arrivalToday" type="button" aria-pressed="false">今日到貨</button><button id="arrivalLate" type="button" aria-pressed="false">逾期未到齊</button></div></div>
 <p id="dueSortNote" class="hint" hidden>已載入的待到貨按需求日排列，最早在前；未填日期放最後。</p><p id="status" class="status" role="status"></p><div id="list" class="list"></div><button id="more" class="more" hidden>載入更多</button>
 <section id="arrivalEditor" class="detail" hidden><h2>確認到貨</h2><p id="arrivalTitle"></p>
 <form id="arrivalForm"><div id="arrivalFields" class="fields"></div><div class="actions"><button id="saveArrival" type="submit" class="primary">確認到貨</button></div></form></section>
 <div id="detailHome"><section id="detail" class="detail" hidden></section></div>
 <section id="editor" class="detail" hidden><div id="quickOrderPick" hidden><div class="quick-order-grid"><span id="quickOrderCustomerSlot"></span><label>最近訂貨<select id="quickOrderRecent"><option value="">不帶入</option></select></label></div><datalist id="quickCustomerList"></datalist><datalist id="quickProductList"></datalist><label id="quickAllProducts"><input id="quickOrderIncludeAll" type="checkbox"> 同時顯示其他客戶品項</label></div><h2 id="editTitle">新增訂貨</h2><p id="editIdentity" class="identity"></p><form id="form"><div class="fields">
 <div class="wide" id="regularOrderCustomerSlot"><label id="orderCustomerLabel"><span id="orderCustomerText">關聯客戶（選填）</span><input id="quickCustomer" type="text" maxlength="130" autocomplete="off" placeholder="搜尋名稱／簡稱"></label></div>
 <label><span>品號 1<span class="quick-required-mark" aria-hidden="true">＊</span></span><input name="productName" maxlength="120" required></label>
 <label><span class="regular-quantity-label">訂貨數量 1</span><span class="quick-quantity-label">數量＊</span><input inputmode="decimal" name="quantity" type="number" step="any" min="0.001" required></label><label><span>單位<span class="quick-required-mark" aria-hidden="true">＊</span></span><input name="unit" maxlength="20" value="KG" required></label>
 <label><span>供應商<span class="quick-required-mark" aria-hidden="true">＊</span></span><input name="supplierName" maxlength="120" required></label><label>需求日期<input name="dueDate" type="date"></label><details class="wide order-advanced" id="orderAdvanced" open><summary>其他欄位</summary><div class="fields"><label>包裝<input name="specification" maxlength="200"></label><label>訂貨日期<input name="orderDate" type="date"></label><div class="wide" id="orderStatusField"><span>訂貨狀態<span class="quick-required-mark" aria-hidden="true">＊</span></span><div class="statusChoices" role="radiogroup" aria-label="訂貨狀態"><label><input type="radio" name="status" value="PENDING" checked><span class="regular-state-label">待訂貨</span><span class="quick-state-label">待訂</span></label><label><input type="radio" name="status" value="ORDERED"><span class="regular-state-label">已訂貨</span><span class="quick-state-label">已訂</span></label><label><input type="radio" name="status" value="PARTIAL">部分到貨</label><label><input type="radio" name="status" value="RECEIVED">已完成</label></div><p id="quickStatusHint" class="hint" role="status" hidden></p></div>
 <label id="orderArrivedLabel">已到貨數量<input name="arrivedQuantity" type="number" step="any" min="0" value="0"></label></div></details>
 <div class="wide" id="orderExtra"><strong>同筆訂貨的其他品號</strong><div id="extraLines"></div><button id="addLine" type="button">＋ 增加品號</button><p class="hint">每筆最多 10 個品號，各品號可填不同數量、包裝與到貨數量。</p></div>
 <label class="wide">備註<textarea name="note" rows="2" maxlength="2000"></textarea></label>
 </div><div class="actions"><button id="saveDraftQuick" type="button" hidden>存草稿</button><button id="save" type="submit" class="primary">儲存</button></div></form><details id="orderTemplates" open><summary>訂貨範本</summary><div class="actions"><button id="saveOrderTemplate" type="button">存成常用範本</button><button id="applyOrderTemplate" type="button">套用訂貨範本</button></div></details></section>`;

export function mountOrdersWorkspace({initialViewActive=true,container,db,sdk,auth,groups,listVerifiedGroups,listOfflineGroups,onGroupReady,defaultGroupId='',embedded=false,revealControl=null,onFeedback=null,findOrderCustomer=null,onLinkedRecord=null,masterCandidates=()=>[],shortName=(_,value)=>shortBusinessName(value)}){
 if(!container||!auth?.currentUser||!groups)throw Error('ORDER_AUTH_REQUIRED');
 const root=container.shadowRoot||container.attachShadow({mode:'open'});
 root.innerHTML=markup;
 const $=id=>root.getElementById(id);
 $('regularOrderCustomerSlot').hidden=!findOrderCustomer;
 if(!findOrderCustomer)$('orderCustomerText').textContent='客戶（挑品用）';
 const svc=orderService({db,sdk,currentUid:()=>auth.currentUser?.uid});
 const owner=auth.currentUser.uid;
 const readCacheOptions={storage:localStorage,currentUid:()=>auth.currentUser?.uid===owner?owner:null,maxAge:7*86400000};
 const prefs=localPreferences({storage:localStorage,currentUid:readCacheOptions.currentUid});
 const readCache=migratingReadCache({primary:createIndexedReadCache({...readCacheOptions,indexedDB:globalThis.indexedDB}),legacy:createReadCache(readCacheOptions),currentUid:readCacheOptions.currentUid});
 let quickContext=null,quickDone=null,arrivalEdit=null,verifiedGroups=[],groupId='',items=[],cursor=null,hasMore=false,filter='all',epoch=0,loading=false,saving=false,editing=null,disposed=false;
 const drafts=durableDrafts({kind:'order',account:readCacheOptions.currentUid,factory:orderDrafts});
 function draftData(){
  const fields=Object.fromEntries(new FormData($('form')));fields.supplierName=supplierValue();
  const name=findOrderCustomer?quickCustomerValue():'';if(name||orderLinkedCustomer){fields.customerInput=name;fields.linkedNote=packOrderDraft(fields.note,orderLinkedCustomer);}
  return orderDraftFields(fields,[...$('extraLines').children].map(row=>Object.fromEntries(
   [...row.querySelectorAll('[data-field]')].map(field=>[field.dataset.field,field.value]))));
 }
 function showDraftChoice(){
  const exists=groupId&&drafts.read(groupId);
  $('resumeDraft').hidden=!exists||!$('editor').hidden;
  $('discardDraft').hidden=!exists||!!exists.pending||!$('editor').hidden;
  $('resumeDraft').textContent=exists?.pending?'核對上次未確認訂貨':'繼續本機草稿';
 }
 async function preserveOrderDraft(){
  if(disposed||saving||!groupId||editing||$('editor').hidden||drafts.read(groupId)?.pending)return true;
  const group=groupId,revision=epoch,form=$('form'),draft=draftData();
  const nonempty=Object.entries(draft.fields).some(([k,v])=>v.trim()&&(k==='unit'?v!=='KG':k==='status'?!!quickContext||v!=='PENDING':k==='arrivedQuantity'?Number(v)!==0:true))
   ||draft.lines.some(line=>Object.entries(line).some(([k,v])=>v.trim()&&(k==='unit'?v!=='KG':k==='arrivedQuantity'?Number(v)!==0:true)));
  if(await (nonempty?drafts.save(group,draft):drafts.remove(group)))return live(revision)&&group===groupId&&form.isConnected;
  if(live(revision)&&group===groupId)showStatus(drafts.conflicted(group)?
   '另一個頁面已有新版訂貨草稿，這個畫面沒有覆蓋它。請先複製目前內容，再重開草稿核對。':
   '草稿無法存入本機，請先保留畫面。',true);return false;
 }
 function dataForQuickOptions(){
  if(!quickContext)return;
  const customer=quickCustomerValue(),tail=quickContext.products||[];
  const norm=x=>String(x||'').normalize('NFKC').trim().toLocaleLowerCase('zh-TW');
  const common=customer?tail.filter(row=>row[4]&&[row[4]].some(name=>norm(name)===norm(customer))):[];
  const available=common.length&&!$('quickOrderIncludeAll').checked?common:[...new Set([...common,...tail])];
  const opts=available.filter(row=>row[0]||row[1]).map(row=>new Option(row[0]+(row[3]?'｜'+shortName('supplier',row[3]):''),row[1]||row[0]));
  $('quickProductList').replaceChildren(...opts);productCue.refresh();refreshExtraProductCues();
  $('quickAllProducts').hidden=!common.length;
  return available;
 }
 function applyProductRow(row,key){
  const form=$('form');
  if(form.elements.namedItem('productName').value.trim()!==key||!row||!quickContext||drafts.read(groupId)?.pending)return;
  const [name,model,unit,supplier]=row;
  if(model)form.elements.namedItem('productName').value=model;
  if(unit)form.elements.namedItem('unit').value=unit;
  if(supplier)setSupplier(supplier);
  preserveOrderDraft();
 }
 let catalogTicket=0,customerTicket=0,catalogTimer,customerTimer;
 function stopQuickLookups(){
  clearTimeout(catalogTimer);clearTimeout(customerTimer);
  ++catalogTicket;++customerTicket;
 }
 function productInput(){return $('form').elements.namedItem('productName');}
 async function refreshQuickProducts(exact=false){
  const own=quickContext,selected=groupId,ticket=++catalogTicket;
  if(disposed||!own?.lookup||drafts.read(selected)?.pending)return;
  const key=productInput().value.trim(),client=quickCustomerValue(),all=$('quickOrderIncludeAll').checked;
  let result;try{result=await own.lookup('product',key,client,all,exact);}catch{return;}
  if(disposed||!result||own!==quickContext||selected!==groupId||ticket!==catalogTicket||productInput().value.trim()!==key||
     quickCustomerValue()!==client||$('quickOrderIncludeAll').checked!==all)return;
  $('quickAllProducts').hidden=!result.common;
  $('quickProductList').replaceChildren(...result.rows.filter(row=>row[0]||row[1]).map(row=>new Option(row[0]+(row[3]?'｜'+shortName('supplier',row[3]):''),row[1]||row[0])));
  productCue.refresh();refreshExtraProductCues();if(exact&&result.rows.length===1)applyProductRow(result.rows[0],key);
 }
 async function refreshQuickCustomers(){
  const own=quickContext,ticket=++customerTicket;
  if(disposed||!own?.lookup)return;
  const term=$('quickCustomer').value;let result;try{result=await own.lookup('customer',term,'',true,false)}catch{return;}
  if(!disposed&&result&&own===quickContext&&ticket===customerTicket&&term===$('quickCustomer').value)
   {$('quickCustomerList').replaceChildren(...result.rows.filter(x=>x[0]).map(x=>new Option(shortName('customer',x[0]),x[0])));customerCue.refresh();}
 }
 function setQuickProduct(){
  if(!quickContext||drafts.read(groupId)?.pending)return;
  clearTimeout(catalogTimer);
  const key=productInput().value.trim();
  const matches=(dataForQuickOptions()||[]).filter(row=>(row[1]||row[0])===key||row[0]===key);
  if(matches.length===1)applyProductRow(matches[0],key);
  else if(key)void refreshQuickProducts(true);
 }
 const quickStates=['ORDERED','PENDING'];
 function syncQuickStatus(){
  const form=$('form'),group=$('orderStatusField').querySelector('[role=radiogroup]'),hint=$('quickStatusHint');
  const status=form.elements.namedItem('status').value,legacy=!!quickContext&&['PARTIAL','RECEIVED'].includes(status),pending=!!drafts.read(groupId)?.pending;
  form.classList.toggle('legacy-quick-status',legacy);
  if(quickContext)group.setAttribute('aria-required','true');else group.removeAttribute('aria-required');
  group.removeAttribute('aria-invalid');
  hint.hidden=!legacy;hint.classList.remove('error');
  hint.textContent=legacy?'原草稿：'+orderStatusLabels[status]+'。'+(pending?'請保持原內容核對上次送出。':'請選待訂貨或已訂貨，或到訂貨管理續編原狀態。'):'';
 }
 const supplierInput=$('form').elements.namedItem('supplierName'),quickCustomerInput=$('quickCustomer');
 let supplierIdentity=null,quickCustomerIdentity=null,orderLinkedCustomer=null;
 function holder(field,kind,raw){
  const value=String(raw||'').trim(),display=shortName(kind,value);
  field.value=display||value;
  return {value,display:field.value};
 }
 function setSupplier(value){supplierIdentity=holder(supplierInput,'supplier',value);}
 function setQuickCustomer(value){quickCustomerIdentity=holder(quickCustomerInput,'customer',value);}
 function packOrderDraft(note,customer){if(!customer)return '';try{return withRecordLinks(note,{customer,product:null},3500);}catch{return '';}}
 function loadOrderCustomer(note,typed=''){
  const parsed=getRecordLinks(note);orderLinkedCustomer=parsed.links?.customer||null;
  setQuickCustomer(typed||orderLinkedCustomer?.name||'');
  return parsed.body;
 }
 const displayedCustomer=details=>{
  const c=getRecordLinks(details?.note).links?.customer;
  return c?shortName('customer',c.name):'';
 };
 function supplierValue(){return supplierIdentity?.display===supplierInput.value?supplierIdentity.value:supplierInput.value.trim();}
 function quickCustomerValue(){return quickCustomerIdentity?.display===quickCustomerInput.value?quickCustomerIdentity.value:quickCustomerInput.value.trim();}
 supplierInput.addEventListener('input',()=>{if(supplierIdentity?.display!==supplierInput.value)supplierIdentity=null;});
 quickCustomerInput.addEventListener('input',()=>{if(quickCustomerIdentity?.display!==quickCustomerInput.value){quickCustomerIdentity=null;orderLinkedCustomer=null;}});
 const maySuggest=()=>!disposed&&!$('editor').hidden&&!saving&&!drafts.read(groupId)?.pending;
 const asOptions=id=>[...$(id).options].map(o=>({value:o.value,label:o.label||o.value}));
 const customerCue=attachRelatedCandidates(quickCustomerInput,{enabled:()=>maySuggest()&&(!!quickContext||!!findOrderCustomer),
  onOpen:()=>{if(!$('quickCustomerList').options.length)void refreshQuickCustomers();},
  lookup:q=>rankedCandidates(quickContext?asOptions('quickCustomerList'):masterCandidates('customer',q),q),
  onPick:item=>{setQuickCustomer(item.value);orderLinkedCustomer=null;if(quickContext)quickContext.customer=item.value;void refreshQuickProducts();void preserveOrderDraft();}});
 const productCue=attachRelatedCandidates(productInput(),{enabled:maySuggest,
  onOpen:()=>{if(quickContext&&!$('quickProductList').options.length)void refreshQuickProducts();},
  lookup:q=>rankedCandidates(quickContext?asOptions('quickProductList'):masterCandidates('product',q),q),
  onPick:item=>{
   if(quickContext){setQuickProduct();return;}
   const matches=masterCandidates('product',item.value,true).filter(r=>candidateKey(r.value)===candidateKey(item.value));
   if(matches.length!==1)return;
   const {supplier,unit}=matches[0];
   if(supplier&&!supplierValue())setSupplier(supplier);
   const unitField=$('form').elements.namedItem('unit');
   if(unit&&!unitField.value.trim())unitField.value=unit;
   void preserveOrderDraft();
  }});
 const extraProductCues=new Map();
 function refreshExtraProductCues(){for(const cue of extraProductCues.values())cue.refresh();}
 function clearExtraLines(){
  for(const cue of extraProductCues.values())cue.dispose();
  extraProductCues.clear();$('extraLines').replaceChildren();
 }
 const supplierCue=attachRelatedCandidates(supplierInput,{enabled:maySuggest,
  lookup:q=>rankedCandidates(masterCandidates('supplier',q),q),
  onPick:item=>{setSupplier(item.value);void preserveOrderDraft();}});
 function applyQuickOrderUI(){
  root.querySelector('#quickOrderPick').hidden=!quickContext;
  const slot=$(quickContext?'quickOrderCustomerSlot':'regularOrderCustomerSlot');
  if($('orderCustomerLabel').parentNode!==slot)slot.append($('orderCustomerLabel'));
  $('regularOrderCustomerSlot').hidden=!!quickContext||!findOrderCustomer;
  root.querySelector('#saveDraftQuick').hidden=!quickContext;
  $('orderTemplates').open=!quickContext;
  const advanced=$('orderAdvanced'),statusField=$('orderStatusField');
  if(quickContext){
   advanced.before(statusField);
   const choices=statusField.querySelector('.statusChoices');
   choices.prepend(choices.querySelector('label:has(input[value=ORDERED])'));
  }else{
   $('orderArrivedLabel').before(statusField);
   const choices=statusField.querySelector('.statusChoices');
   choices.prepend(choices.querySelector('label:has(input[value=PENDING])'));
  }
  syncQuickStatus();
  $('save').textContent=quickContext?'送出訂貨':'儲存';
  advanced.open=!quickContext||$('form').elements.namedItem('status').value==='PARTIAL';
  if(!quickContext){$('form').elements.namedItem('productName').removeAttribute('list');return;}
  $('form').elements.namedItem('productName').removeAttribute('list');
  $('quickCustomerList').replaceChildren(...(quickContext.customers||[]).filter(x=>x[0]).map(x=>new Option(shortName('customer',x[0]),x[0])));
  $('quickOrderRecent').replaceChildren(new Option('不帶入',''),...items.slice(0,12).map(x=>new Option(x.details.productName+'｜'+shortName('supplier',x.details.supplierName),x.id)));
  dataForQuickOptions();
  void refreshQuickProducts();void refreshQuickCustomers();
 }
 async function openQuick(context,onDone){
  await ready;
  if(!groupId||disposed||auth.currentUser?.uid!==owner||saving||!verifiedGroups.some(g=>g.id===groupId&&['ADMIN','EDITOR'].includes(g.role)))return false;
  const group=groupId,revision=epoch;
  try{await drafts.refresh()}catch{if(live(revision))showStatus('本機訂貨草稿無法安全開啟。',true);return false;}
  if(!live(revision)||group!==groupId||!drafts.anchor(group))return false;
  quickContext=context;quickDone=onDone;container.classList.add('show-order-quick');
  if(drafts.read(groupId))reopenDraft();
  else{
   openEditor();
   setQuickCustomer(context.customer||'');
   const product=context.product,form=$('form');
   if(product){
    if(product.model||product.name)form.elements.namedItem('productName').value=product.model||product.name;
    if(product.unit)form.elements.namedItem('unit').value=product.unit;
    if(product.supplier)setSupplier(product.supplier);
    preserveOrderDraft();
   }
  }
  $('editTitle').textContent='快速訂貨';applyQuickOrderUI();return true;
 }
 async function closeQuick({alreadyPreserved=false}={}){
  const active=quickContext;
  if(!active||!alreadyPreserved&&!await preserveOrderDraft()||quickContext!==active)return false;
  stopQuickLookups();quickContext=null;quickDone=null;
  container.classList.remove('show-order-quick');applyQuickOrderUI();clearView();return true;
 }
 $('quickCustomer').oninput=()=>{
  void preserveOrderDraft();if(!quickContext)return;
  quickContext.customer=quickCustomerValue();clearTimeout(customerTimer);clearTimeout(catalogTimer);
  customerTimer=setTimeout(()=>{void refreshQuickCustomers();void refreshQuickProducts();},110);
 };
 $('quickOrderIncludeAll').onchange=()=>{void refreshQuickProducts();};
 productInput().addEventListener('input',()=>{clearTimeout(catalogTimer);catalogTimer=setTimeout(()=>{void refreshQuickProducts()},110);});
 $('form').elements.namedItem('productName').addEventListener('change',setQuickProduct);
 $('quickOrderRecent').onchange=()=>{
  if(!quickContext||drafts.read(groupId)?.pending)return;
  const item=items.find(x=>x.id===$('quickOrderRecent').value);if(!item)return;
  if($('form').elements.namedItem('productName').value&&!confirm('以這筆訂貨帶入目前草稿？不會直接送出。'))return;
  openEditor(null,item);$('editTitle').textContent='快速訂貨';applyQuickOrderUI();preserveOrderDraft();
 };
 $('saveDraftQuick').onclick=async()=>{
  if(!quickContext)return;
  const pending=drafts.read(groupId)?.pending;
  if(!pending&&!await drafts.save(groupId,draftData())){showStatus('本機草稿未能保存，請先保留畫面。',true);return;}
  const done=quickDone;if(await closeQuick({alreadyPreserved:true}))done?.('draft');
 };
 function reopenDraft(){
  const saved=drafts.read(groupId);if(!saved||!drafts.anchor(groupId))return;
  openEditor();
  const form=$('form');for(const [k,v] of Object.entries(saved.fields)){const input=form.elements.namedItem(k);if(input){if(k==='supplierName')setSupplier(v);else input.value=v;}}
  loadOrderCustomer(saved.fields.linkedNote||'',saved.fields.customerInput||'');
  if(!saved.fields.customerInput&&saved.pending){
   const known=getRecordLinks(saved.pending.payload?.note).links?.customer;
   if(known){orderLinkedCustomer=known;setQuickCustomer(known.name);}
  }
  clearExtraLines();saved.lines.forEach(addLine);
  if(saved.pending)showStatus('上次建立結果尚未確認。請用原內容按儲存核對，不會另建一張。');
 }
 const saveBeforeLeave=()=>preserveOrderDraft();
 window.addEventListener('pagehide',saveBeforeLeave);
 const names=new Map(),namesInFlight=new Map();let arrivalMode='',loadFailed=false,readHintTimer=0;
 const restoredFilter=prefs.read().views?.Orders?.filter;if(['all','PENDING','ORDERED','PARTIAL','RECEIVED'].includes(restoredFilter))filter=restoredFilter;
 const live=check=>!disposed&&auth.currentUser?.uid===owner&&check===epoch;
 const showStatus=(text,error=false)=>{
  clearTimeout(readHintTimer);
  const routine=/^(?:到貨已確認。|已複製|已套用本機範本|已儲存本機範本|訂貨已送出|訂貨已儲存)/u.test(text);
  if(onFeedback&&text&&(error||routine)){
   $('status').textContent='';$('status').classList.remove('error');onFeedback(text,{transient:!error});return;
  }
  $('status').textContent=text;$('status').classList.toggle('error',error);
 };
 const nameFor=async id=>{
  if(!id)return '—';if(names.has(id))return names.get(id);if(namesInFlight.has(id))return namesInFlight.get(id);
  const work=(async()=>{
   let name=id===owner?(auth.currentUser?.displayName||auth.currentUser?.email||'本人'):'成員（'+id.slice(0,8)+'…）';
   try{const snap=await sdk.getDocFromServer(sdk.doc(db,'profiles',id));if(snap.exists()&&snap.data().nickname)name=snap.data().nickname}catch{}
   if(!disposed&&auth.currentUser?.uid===owner)names.set(id,name);return name;
  })().finally(()=>namesInFlight.delete(id));namesInFlight.set(id,work);return work;
 };
 const person=id=>id?(names.get(id)||(id===owner?(auth.currentUser?.displayName||auth.currentUser?.email||'本人'):'成員（'+id.slice(0,8)+'…）')):'—';
 const orderNoteHistory=value=>{const parsed=getRecordLinks(value);return [parsed.links?.customer?'客戶：'+shortName('customer',parsed.links.customer.name):'',parsed.body].filter(Boolean).join('｜')||'—';};
 const actorValue=(field,value)=>field==='requesterUid'||field==='orderedByUid'?person(value):field==='supplierName'?shortName('supplier',value):field==='status'?(orderStatusLabels[value]||value):field==='note'?orderNoteHistory(value):field==='lineItems'?(Array.isArray(value)&&value.length?value.map(line=>line.productName+' '+line.quantity+' '+line.unit).join('、'):'—'):String(value??'（空）');
 const canUpdate=()=>navigator.onLine&&verifiedGroups.some(g=>g.id===groupId&&['ADMIN','EDITOR'].includes(g.role));
 let orderListMarkup=null;
 function render(){
  const term=$('search').value.trim().toLocaleLowerCase('zh-Hant');
  const shown=items.filter(x=>visibleArrivalShortcut(x,arrivalMode)&&(!term||(()=>{const linked=getRecordLinks(x.details.note);return [x.details.productName,x.details.specification,x.details.supplierName,shortName('supplier',x.details.supplierName),linked.body,linked.links?.customer?.name,shortName('customer',linked.links?.customer?.name),...orderExtraLines(x.details).flatMap(line=>[line.productName,line.specification]),person(x.createdBy||x.details.requesterUid),person(x.details.orderedByUid),person(x.updatedBy)]
   .join(' ').toLocaleLowerCase('zh-Hant').includes(term);})()));
  const dueSorted=!!arrivalMode||filter==='ORDERED'||filter==='PARTIAL';
  if(dueSorted)shown.sort(compareOutstandingDueDate);
  $('dueSortNote').hidden=!dueSorted||!shown.length;
  const allowArrival=canUpdate();
  const displayRows=shown.map(row=>({...row,details:{...row.details,supplierName:shortName('supplier',row.details.supplierName)}}));
  const nextMarkup=shown.length?displayRows.map(x=>`<article class="order-entry"><button class="card" data-id="${escapeHtml(x.id)}"><span class="order-copy"><strong>${escapeHtml(displayedCustomer(x.details)||x.details.productName)}</strong>${displayedCustomer(x.details)?`<span class="meta">${escapeHtml(x.details.productName)}${orderExtraLines(x.details).length?' 等 '+(orderExtraLines(x.details).length+1)+' 項':''}</span>`:orderExtraLines(x.details).length?`<span class="meta">共 ${orderExtraLines(x.details).length+1} 個品號</span>`:''}<span class="meta">${escapeHtml(x.details.supplierName)} · ${escapeHtml(x.details.quantity)} ${escapeHtml(x.details.unit)}</span><span class="meta">訂貨 ${escapeHtml(x.details.orderDate||'—')}｜需求 ${escapeHtml(x.details.dueDate||'—')}</span></span><span class="pill">${escapeHtml(orderStatusLabels[x.details.status]||x.details.status)}</span></button>${allowArrival&&arrivalOutstanding(x.details)?`<button type="button" class="arrival-row-action" data-arrive="${escapeHtml(x.id)}">到貨</button>`:''}</article>`).join(''):loading||loadFailed?'':`<p class="empty">${items.length?'沒有符合的訂貨':'尚無訂貨紀錄'}</p>`;
  // An equivalent filter or late profile nickname response need not detach
  // visible buttons and their focused or expanded record.
  if(nextMarkup!==orderListMarkup){
   const detail=$('detail');$('detailHome').append(detail);
   $('list').innerHTML=nextMarkup;orderListMarkup=nextMarkup;
   if(!detail.hidden&&editing){const card=[...$('list').querySelectorAll('button[data-id]')].find(x=>x.dataset.id===editing);if(card){card.setAttribute('aria-expanded','true');card.after(detail)}else clearView()}
  }
  $('more').hidden=!hasMore;
 }
 for(const [id,kind] of [['arrivalToday','today'],['arrivalLate','late']])$(id).onclick=()=>{
  arrivalMode=arrivalMode===kind?'':kind;
  $('arrivalToday').setAttribute('aria-pressed',String(arrivalMode==='today'));
  $('arrivalLate').setAttribute('aria-pressed',String(arrivalMode==='late'));
  clearView();render();
  showStatus(arrivalMode?'僅篩選已讀取的訂貨，不增加雲端查詢。':'');
 };
 function clearView(){$('cancel').hidden=$('cancelArrival').hidden=true;arrivalEdit=null;$('arrivalEditor').hidden=true;root.querySelectorAll('button[data-id][aria-expanded="true"]').forEach(x=>x.setAttribute('aria-expanded','false'));const detail=$('detail');detail.hidden=true;detail.classList.remove('inline');$('detailHome').append(detail);editing=null;$('editor').hidden=true;showDraftChoice()}
 // These server pages are not status-filtered. Reuse them briefly only
 // across status selections; a forced refresh or any write always clears them.
 const orderServerPages=new Map();
 function readOrderPage(group,cursor,allowReuse){
  if(!cursor?.id&&cursor!=null)return svc.listPage(group,{cursor,size:30,tab:'all'});
  const key=JSON.stringify([group,cursor?.id??null]),clock=Date.now(),known=orderServerPages.get(key);
  if(allowReuse&&known&&clock>=known.at&&clock-known.at<15000)return known.promise;
  const row={at:clock,promise:null};
  row.promise=Promise.resolve().then(()=>svc.listPage(group,{cursor,size:30,tab:'all'})).catch(error=>{
   if(orderServerPages.get(key)===row)orderServerPages.delete(key);throw error;
  });
  orderServerPages.set(key,row);
  while(orderServerPages.size>8)orderServerPages.delete(orderServerPages.keys().next().value);
  return row.promise;
 }
 function displayConfirmedOrder(record){
  orderServerPages.clear();++epoch;loading=false;loadFailed=false;$('more').disabled=false;
  if(record?.details){
   const known=items.find(row=>row.id===record.id);
   const confirmed=known&&known.revision>record.revision?known:record;
   items=items.filter(row=>row.id!==confirmed.id);
   if(matchesOrderFilter(confirmed,filter))items.unshift(confirmed);
   const check=epoch,group=groupId;
   void readCache.update(['orders',group,ARCHIVE_SCOPE],previous=>mergeOrderArchive(previous,[confirmed],group),()=>live(check)&&group===groupId);
  }
  // A confirmed write is immediately visible; the next explicit refresh may
  // recheck the surrounding list, but does not make the just-finished save wait.
  clearView();render();
 }
 async function load(reset=false,{reuseStatusPages=false}={}){
  if(reset&&!reuseStatusPages)orderServerPages.clear();
  if(!groupId||disposed)return;
  if(loading&&!reset)return;
  loading=true;loadFailed=false;
  if(reset||!navigator.onLine){++epoch;items=[];cursor=null;hasMore=false;clearView();render()}
  const check=epoch,group=groupId,requestedFilter=filter;
  $('more').disabled=true;showStatus('');
  readHintTimer=setTimeout(()=>{if(live(check)&&loading&&!items.length)showStatus('正在讀取訂貨……');},280);
  if(!navigator.onLine){
   try{
    const allowed=await listOfflineGroups?.();
    if(!live(check)||group!==groupId||requestedFilter!==filter||navigator.onLine)return;
    if(!allowed?.some(row=>row.id===group)){showStatus('離線｜此訂貨群組沒有有效的已核對存取權。',true);return;}
    const hits=(await readCache.list()).filter(row=>row.scope[0]==='orders'&&row.scope[1]===group);
    const latest=hits[0];
    const combined=orderSnapshotItems(hits,group).filter(x=>!x.deleted&&matchesOrderFilter(x,requestedFilter));
    if(!live(check)||group!==groupId||requestedFilter!==filter||navigator.onLine)return;
    if(combined.length||hits.some(row=>row.scope[2]===requestedFilter)){
     items=combined;hasMore=false;render();
     const lastAt=items[0]?._offlineSeenAt??latest?.at;
     showStatus(Number.isFinite(lastAt)?'離線快取｜'+new Date(lastAt).toLocaleString('zh-TW'):'離線快取｜沒有符合的訂貨');
    }
    else showStatus('目前離線，尚無此篩選條件的快取。',true);
    return combined.length>0||hits.some(row=>row.scope[2]===requestedFilter);
   }catch(error){if(live(check))showStatus('離線訂貨快取暫時無法讀取。',true);}
   finally{if(live(check)){loading=false;$('more').disabled=false}}
   return;
  }
  try{
   // Scan in update order so each status retains correct pagination without a new Firestore index.
   const batch=[],observed=[];let scannedPages=0;const seenAt=Date.now();
   do{
    scannedPages++;
    const page=await readOrderPage(group,cursor,reuseStatusPages);
    if(!live(check)||group!==groupId)return;
    cursor=page.cursor;hasMore=page.hasMore;
    const found=page.items.filter(item=>matchesOrderFilter(item,requestedFilter));
    observed.push(...page.items);batch.push(...found);
    if(found.length){
     const known=new Set(items.map(x=>x.id));items.push(...found.filter(x=>!known.has(x.id)).map(x=>({...x,_offlineSeenAt:seenAt})));
     render();showStatus('');
    }
   }while(hasMore&&batch.length<30&&scannedPages<3);
   loading=false;
   if(observed.length)void readCache.update(['orders',group,ARCHIVE_SCOPE],previous=>mergeOrderArchive(previous,observed,group),()=>live(check)&&group===groupId);
   void readCache.put(['orders',group,filter],{items});render();showStatus(hasMore&&batch.length<30?'本批搜尋已達讀取上限，可按下一批繼續。':'');
   void Promise.all([...new Set(batch.flatMap(x=>[x.createdBy,x.details.requesterUid,x.updatedBy,x.details.orderedByUid]).filter(Boolean))].map(nameFor))
    .then(()=>{if(live(check)&&group===groupId)render();}).catch(()=>{});
   return true;
  }catch(error){if(live(check)){loadFailed=true;showStatus('讀取失敗：'+String(error?.code||error?.message||error),true);render();}}
  finally{if(live(check)){loading=false;$('more').disabled=false}}
 }
 async function showDetail(id){
  const item=items.find(x=>x.id===id);if(!item)return;
  const check=epoch,group=groupId,offline=!navigator.onLine;
  if(offline){
   const allowed=await Promise.resolve().then(()=>listOfflineGroups?.()).catch(()=>null);
   if(!live(check)||group!==groupId||navigator.onLine)return;
   if(!allowed?.some(row=>row.id===group)){clearView();showStatus('離線｜此訂貨群組沒有有效的已核對存取權。',true);return;}
  }
  clearView();editing=id;const d=item.details,customer=getRecordLinks(d.note).links?.customer;
  $('detail').innerHTML=`<h2>${escapeHtml(d.productName)}</h2>${customer?`<button type="button" id="viewOrderCustomer">客戶：${escapeHtml(displayedCustomer(d))}</button>`:''}${orderLines(d).map((line,index)=>`<p>品號 ${index+1}：${escapeHtml(line.productName)} · 訂貨 ${escapeHtml(line.quantity)} ${escapeHtml(line.unit)} · 包裝 ${escapeHtml(line.specification||'—')} · 已到貨 ${escapeHtml(line.arrivedQuantity)} ${escapeHtml(line.unit)}</p>`).join('')}<p>供應商：${escapeHtml(shortName('supplier',d.supplierName))} · ${escapeHtml(orderStatusLabels[d.status])}</p><p>建立人：${escapeHtml(person(item.createdBy||d.requesterUid))} · 訂貨人：${escapeHtml(person(d.orderedByUid))}</p><p>訂貨日期：${escapeHtml(d.orderDate||'—')} · 預計交期：${escapeHtml(d.dueDate||'—')}</p><p>備註：${escapeHtml(getRecordLinks(d.note).body||'—')}</p><div class="actions"><button id="edit" class="primary">編輯</button><button id="arrivalQuick" type="button" ${arrivalOutstanding(d)?'':'hidden'}>登錄到貨</button><button id="copyOrder" type="button">複製為新草稿</button><button id="copyOrderSummary" type="button">複製摘要</button><button id="closeDetail">收合</button></div><label class="share-copy-field" id="copyOrderManual" hidden>可手動複製摘要<textarea id="copyOrderText" rows="4" readonly></textarea></label><h3>異動紀錄</h3><ol id="history" class="history"><li>讀取中……</li></ol>`;
  const card=[...$('list').querySelectorAll('button[data-id]')].find(x=>x.dataset.id===id);
  if(card){card.setAttribute('aria-expanded','true');card.after($('detail'))}
  $('detail').classList.add('inline');$('detail').hidden=false;
  if($('viewOrderCustomer'))$('viewOrderCustomer').onclick=()=>onLinkedRecord?.('customer',customer.id);
  $('edit').onclick=()=>openEditor(id);$('closeDetail').onclick=clearView;
  $('arrivalQuick').onclick=()=>openArrival(id);$('arrivalQuick').hidden=!canUpdate()||!arrivalOutstanding(d);
  $('copyOrder').onclick=async()=>{
   const group=groupId,revision=epoch;
   if(!await prepareNewOrderDraft(group,revision)||!live(revision)||editing!==id||group!==groupId)return;
   openEditor(null,item);showStatus('已複製到新草稿，日期、到貨與狀態需重新確認。尚未送出。');
  };
  $('copyOrderSummary').onclick=async()=>{
   const button=$('copyOrderSummary'),field=$('copyOrderManual'),input=$('copyOrderText');
   const current=()=>live(check)&&editing===id&&groupId===group&&button.isConnected&&!$('detail').hidden;
   if(!current())return;
   const summary=formatOrderShareSummary(d);
   try{
    if(!navigator.clipboard?.writeText)throw Error('CLIPBOARD_UNAVAILABLE');
    await navigator.clipboard.writeText(summary);
    if(current()){field.hidden=true;showStatus('已複製訂貨摘要，尚未傳送。');}
   }catch{
    if(current()){field.hidden=false;input.value=summary;input.focus({preventScroll:true});input.select();showStatus('無法自動複製，請選取摘要後複製。');}
   }
  };
  $('edit').hidden=offline;
  $('copyOrder').hidden=offline;
  if(offline){
   const history=await readCache.get(['history','orders',group,id]);
   if(!live(check)||editing!==id||group!==groupId||navigator.onLine)return;
   const lines=Array.isArray(history?.value?.lines)?history.value.lines.filter(text=>typeof text==='string'):[];
   const box=$('history');box.replaceChildren();
   for(const text of lines.length?lines:['尚無已讀的離線異動紀錄。']){const line=document.createElement('li');line.textContent=text;box.append(line);}
   return;
  }
  try{
   const history=await svc.listHistory(group,id);if(!live(check)||editing!==id||group!==groupId)return;
   await Promise.all([...new Set(history.flatMap(entry=>(entry.changes||orderChangeSummary(entry.before,entry.after)).filter(c=>c.field==='requesterUid'||c.field==='orderedByUid').flatMap(c=>[c.before,c.after])).filter(Boolean))].map(nameFor));
   if(!live(check)||editing!==id)return;
   $('history').replaceChildren();
   const lines=[];
   for(const entry of history){
    const actor=await nameFor(entry.actorUid);if(!live(check)||editing!==id)return;
    const li=document.createElement('li');
    const changes=entry.changes||orderChangeSummary(entry.before,entry.after);
    li.textContent=stamp(entry.changedAt)+'｜'+actor+'｜'+
     (entry.kind==='CREATE'?'建立訂貨：'+String(entry.after?.productName||d.productName):
      changes.map(c=>(fieldLabels[c.field]||c.field)+'：'+actorValue(c.field,c.before)+' → '+actorValue(c.field,c.after)).join('；')||'沒有欄位變更');
    $('history').append(li);lines.push(li.textContent.slice(0,1200));
   }
   if(live(check)&&editing===id&&group===groupId)void readCache.put(['history','orders',group,id],{lines});
  }catch(error){if(live(check))$('history').textContent='歷史讀取失敗：'+String(error?.code||error?.message||error)}
 }
 function openArrival(id){
  const item=items.find(row=>row.id===id);
  if(!item||!canUpdate()||!arrivalOutstanding(item.details)||saving)return;
  if(!$('editor').hidden){showStatus('請先儲存或返回訂貨編輯，再登錄到貨。',true);return;}
  clearView();arrivalEdit={item,group:groupId};const lines=orderLines(item.details);
  $('arrivalTitle').textContent=item.details.productName+'｜'+shortName('supplier',item.details.supplierName);
  const fields=$('arrivalFields');fields.replaceChildren();
  for(const [i,line] of lines.entries()){
   const label=document.createElement('label'),input=document.createElement('input');
   label.textContent=line.productName+'：本次到貨（'+line.unit+'）';input.name='arrival-'+i;
   input.type='number';input.inputMode='decimal';input.min='0';input.max=String(Math.max(0,line.quantity-line.arrivedQuantity));input.step='any';input.value='0';
   label.append(input);fields.append(label);
  }
  $('arrivalEditor').hidden=false;$('cancelArrival').hidden=false;if(revealControl)revealControl('saveArrival');else $('arrivalEditor').scrollIntoView({block:'start'});
 }
 $('cancelArrival').onclick=clearView;
 $('arrivalForm').addEventListener('focusin',()=>{if(revealControl)revealControl('saveArrival');});
 $('arrivalForm').onsubmit=async event=>{
  event.preventDefault();if(!arrivalEdit||saving||!canUpdate())return;
  const {item,group}=arrivalEdit,lines=orderLines(item.details),form=$('arrivalForm');
  if(group!==groupId)return;
  const amounts=lines.map((_,i)=>Number(form.elements.namedItem('arrival-'+i).value));
  if(!amounts.some(n=>n>0)||amounts.some((n,i)=>!Number.isFinite(n)||n<0||n+lines[i].arrivedQuantity>lines[i].quantity+1e-8)){
   showStatus('請輸入本次實際到貨，且不得大於未到數量。',true);return;
  }
  const arrived=lines.map((line,i)=>({...line,arrivedQuantity:Math.min(line.quantity,Number((line.arrivedQuantity+amounts[i]).toFixed(6)))}));
  const patch={arrivedQuantity:arrived[0].arrivedQuantity,status:arrived.every(l=>l.arrivedQuantity===l.quantity)?'RECEIVED':'PARTIAL'};
  if(arrived.length>1)patch.lineItems=arrived.slice(1);
  saving=true;$('saveArrival').disabled=true;
  try{
   const receipt=await svc.update(group,item.id,patch,item.revision,{withDetails:true});
   if(group!==groupId||auth.currentUser?.uid!==owner||disposed)return;
   displayConfirmedOrder(receipt.details?{...item,details:receipt.details,revision:receipt.revision,updatedBy:receipt.updatedBy,_offlineSeenAt:Date.now()}:null);
   showStatus('到貨已確認。');
  }
  catch(error){showStatus(error?.message==='ORDER_CHANGED_RELOAD'?'這筆訂貨已有更新，請重新整理後確認，這次未覆蓋。':'到貨未確認：'+String(error?.message||error),true);}
  finally{saving=false;$('saveArrival').disabled=false}
 };
 function revealField(field){if($('editor').hidden||!field?.closest('form'))return;requestAnimationFrame(()=>field.scrollIntoView({block:'center',behavior:'smooth'}))}
 function addLine(line={}){
  if($('extraLines').children.length>=9){showStatus('每筆訂貨最多 10 個品號。',true);return}
  const row=document.createElement('div');row.className='lineRow';
  row.innerHTML=`<h3>品號 ${$('extraLines').children.length+2}</h3><div class="lineFields"><label>品號<input data-field="productName" maxlength="120" required value="${escapeHtml(line.productName||'')}"></label><label>包裝<input data-field="specification" maxlength="200" value="${escapeHtml(line.specification||'')}"></label><label>訂貨數量<input data-field="quantity" type="number" step="any" min="0.001" required value="${escapeHtml(line.quantity??'')}"></label><label>單位<input data-field="unit" maxlength="20" required value="${escapeHtml(line.unit||'KG')}"></label><label>已到貨數量<input data-field="arrivedQuantity" type="number" step="any" min="0" value="${escapeHtml(line.arrivedQuantity??0)}"></label></div><button type="button" data-remove-line>移除此品號</button>`;
  row.querySelector('[data-remove-line]').onclick=()=>{extraProductCues.get(row)?.dispose();extraProductCues.delete(row);row.remove();$('addLine').hidden=false;[...$('extraLines').children].forEach((item,i)=>item.querySelector('h3').textContent='品號 '+(i+2));preserveOrderDraft()};
  $('extraLines').append(row);$('addLine').hidden=$('extraLines').children.length>=9;
  const input=row.querySelector('[data-field="productName"]');
  const cue=attachRelatedCandidates(input,{enabled:()=>maySuggest()&&row.isConnected,bounded:true,
   lookup:q=>rankedCandidates([...(quickContext?asOptions('quickProductList'):[]),...masterCandidates('product',q)],q),
   onPick:item=>{
    const hits=masterCandidates('product',item.value,true).filter(r=>candidateKey(r.value)===candidateKey(item.value));
    const unit=row.querySelector('[data-field="unit"]');
    if(hits.length===1&&hits[0].unit&&(!unit.value.trim()||(!line.unit&&unit.value==='KG')))unit.value=hits[0].unit;
    void preserveOrderDraft();
   }});
  extraProductCues.set(row,cue);
 }
 function extraData(){return [...$('extraLines').children].map(row=>Object.fromEntries(
  [...row.querySelectorAll('[data-field]')].map(field=>[field.dataset.field,
   ['quantity','arrivedQuantity'].includes(field.dataset.field)?Number(field.value):field.value.trim()])))}
 function allLines(){const form=$('form');return [{quantity:Number(form.elements.namedItem('quantity').value),
  arrivedQuantity:Number(form.elements.namedItem('arrivedQuantity').value)},...extraData()]}
 function openEditor(id=null,copy=null){
  const item=items.find(x=>x.id===id);if(id&&!item)return;
  clearView();editing=id;const form=$('form');form.reset();supplierIdentity=null;clearExtraLines();$('addLine').hidden=false;
  const skip=new Set(['arrivedQuantity','orderDate','dueDate','status','requesterUid','orderedByUid']);
  const data=item?.details||copy?.details||{};
  for(const [key,value] of Object.entries(data)){const field=form.elements.namedItem(key);if(field&&(!copy||!skip.has(key))){if(key==='supplierName')setSupplier(value);else field.value=value;}}
  if(!item&&quickContext){form.querySelectorAll('input[name=status]').forEach(input=>input.checked=false);syncQuickStatus();}
  form.elements.namedItem('note').value=loadOrderCustomer(data.note);
  for(const line of orderExtraLines(data))addLine(copy?{...line,arrivedQuantity:0}:line);
  if(!item){if(!copy)form.elements.namedItem('unit').value='KG';form.elements.namedItem('arrivedQuantity').value='0'}
  $('editIdentity').textContent='建立人：'+person(item?.createdBy||item?.details.requesterUid||owner)+'　訂貨人：'+person(item?.details.orderedByUid);
  $('editTitle').textContent=item?'修改訂貨':'新增訂貨';$('detail').hidden=true;$('editor').hidden=false;$('cancel').hidden=false;showDraftChoice();
  if(copy)preserveOrderDraft();
  const first=form.elements.namedItem('productName');
  if(!item){first.focus({preventScroll:true});revealField(first)}else $('editor').scrollIntoView({block:'start',behavior:'smooth'});
 }
 async function initialize(){
  let list;
  try{list=await (listVerifiedGroups?.()||groups.listGroupsFromServer())}
  catch(error){if(!navigator.onLine||error?.code!=='permission-denied')throw error;await auth.currentUser?.getIdToken(true);list=await groups.listGroupsFromServer()}
  if(disposed||auth.currentUser?.uid!==owner)throw Error('ACCOUNT_CHANGED');
  verifiedGroups=list;
  $('group').replaceChildren();
  for(const group of list){const option=document.createElement('option');option.value=group.id;option.textContent=group.name;$('group').append(option)}
  groupId=list.find(group=>group.id===defaultGroupId)?.id||list[0]?.id||'';
  $('group').value=groupId;
  applyStatusFilter();
  const localDrafts=drafts.refresh().then(()=>{if(!disposed&&auth.currentUser?.uid===owner)showDraftChoice();})
   .catch(()=>{if(!disposed&&auth.currentUser?.uid===owner)showStatus('本機訂貨草稿無法安全開啟。',true);});
  if(!groupId){showStatus('目前沒有已加入的群組。');onGroupReady?.();await localDrafts;return}
  onGroupReady?.();await Promise.all([load(true),localDrafts]);
 }
 $('group').onchange=async()=>{
  if(saving){$('group').value=groupId;return;}
  if(quickContext&&!verifiedGroups.some(g=>g.id===$('group').value&&['ADMIN','EDITOR'].includes(g.role))){
   $('group').value=groupId;showStatus('此群組為唯讀，請選可編輯的群組。',true);return;
  }
  const next=$('group').value;
  if(!await preserveOrderDraft()){$('group').value=groupId;return;}
  groupId=next;
  if(quickContext){const context=quickContext,done=quickDone;await load(true);if(quickContext===context)void openQuick(context,done);return;}
  await load(true);
 };
 $('refresh').hidden=embedded;root.querySelector('.toolbar').classList.toggle('embedded-toolbar',embedded);
 const refresh=({background=false}={})=>{
  if(saving||!$('editor').hidden||!$('arrivalEditor').hidden||background&&!$('detail').hidden){
   if(!background)showStatus('請先處理目前的訂貨表單，再重新整理。');
   return 'preserved';
  }
  return load(true);
 };
 async function prepareNewOrderDraft(group,revision,{resumePending=false}={}){
  try{await drafts.refresh()}catch{if(live(revision))showStatus('本機訂貨草稿無法安全開啟。',true);return false;}
  if(!live(revision)||group!==groupId||!drafts.anchor(group))return false;
  const old=drafts.read(group);
  if(old?.pending){if(resumePending)reopenDraft();else showStatus('先核對上次未確認訂貨，這次沒有建立新草稿。',true);return false;}
  if(old&&!confirm('本機已有未送出的訂貨，取代原草稿嗎？'))return false;
  if(old&&!await drafts.remove(group)){if(live(revision))showStatus('草稿已有變更，沒有取代原稿。',true);return false;}
  return live(revision)&&group===groupId;
 }
 $('refresh').onclick=refresh;$('new').onclick=async()=>{
  if(await prepareNewOrderDraft(groupId,epoch,{resumePending:true}))openEditor();
 };
 $('resumeDraft').onclick=async()=>{
  const group=groupId,revision=epoch;
  try{await drafts.refresh()}catch{if(live(revision))showStatus('本機訂貨草稿無法安全開啟。',true);return;}
  if(live(revision)&&group===groupId)reopenDraft();
 };
 $('discardDraft').onclick=async()=>{if(confirm('捨棄這個本機草稿？不會改動共用訂貨。')&&await drafts.remove(groupId))showDraftChoice();};$('more').onclick=()=>load();$('search').oninput=render;
 function applyStatusFilter(){root.querySelectorAll('[data-filter]').forEach(x=>{const active=x.dataset.filter===filter;x.classList.toggle('active',active);x.setAttribute('aria-selected',String(active));});}
 root.querySelectorAll('[data-filter]').forEach(button=>button.onclick=()=>{
  if(saving||!$('editor').hidden){showStatus('請先儲存或返回草稿，再切換訂貨狀態。');return;}
  filter=button.dataset.filter;applyStatusFilter();prefs.view('Orders',{filter});load(true,{reuseStatusPages:true});
 });
 $('list').onclick=event=>{const arrival=event.target.closest('button[data-arrive]');if(arrival){openArrival(arrival.dataset.arrive);return;}const button=event.target.closest('button[data-id]');if(button)void showDetail(button.dataset.id)};
 $('cancel').onclick=async()=>{if(!await preserveOrderDraft())return;if(quickContext){const done=quickDone;if(await closeQuick({alreadyPreserved:true}))done?.('cancelled');return;}clearView();};
 $('saveOrderTemplate').onclick=()=>{
  if(disposed||auth.currentUser?.uid!==owner||$('editor').hidden)return;
  const values=new FormData($('form'));
  const fields=['productName','specification','quantity','unit','supplierName','note'];
  if(!String(values.get('productName')||'').trim()){showStatus('請先輸入品號，再儲存範本。',true);return;}
  if(prefs.getTemplate('orders')&&!confirm('將這份欄位取代裝置上的原訂貨範本？'))return;
  const clean=Object.fromEntries(fields.map(k=>[k,values.get(k)]));clean.supplierName=supplierValue();
  clean.lineItems=extraData().map(line=>({...line,arrivedQuantity:0}));
  showStatus(prefs.template('orders',clean)?'已儲存本機範本；不保留成員、日期、到貨量。':'本機範本無法保存。');
 };
 $('applyOrderTemplate').onclick=()=>{
  if(disposed||auth.currentUser?.uid!==owner||$('editor').hidden)return;
  if(editing){showStatus('請開新增訂貨再套用，避免覆蓋既有資料。',true);return;}
  const saved=prefs.getTemplate('orders');if(!saved){showStatus('還沒有本機訂貨範本。');return;}
  if($('form').elements.namedItem('productName').value&&!confirm('用範本取代未送出的輸入？'))return;
  openEditor(null,{details:saved});showStatus('已套用本機範本；尚未送出。');
 };
 $('form').addEventListener('focusin',event=>revealField(event.target));
 $('addLine').onclick=()=>{addLine();preserveOrderDraft()};$('form').addEventListener('input',preserveOrderDraft);
 function updateOrderIdentity(){
  const item=items.find(x=>x.id===editing),status=new FormData($('form')).get('status');
  $('editIdentity').textContent='建立人：'+person(item?.createdBy||item?.details.requesterUid||owner)+
   '　訂貨人：'+(status==='PENDING'?'—':person(item?.details.orderedByUid||owner));
 }
 $('form').addEventListener('change',event=>{
  const form=$('form'),status=form.elements.namedItem('status');
  if(event.target.name==='status'){
   syncQuickStatus();
   const arrived=form.elements.namedItem('arrivedQuantity');
   if(['PENDING','ORDERED'].includes(status.value)){
    arrived.value='0';$('extraLines').querySelectorAll('[data-field="arrivedQuantity"]').forEach(x=>x.value='0');
   }
   if(status.value==='RECEIVED'){
    const quantity=Number(form.elements.namedItem('quantity').value);
    if(quantity>0)arrived.value=String(quantity);
    $('extraLines').querySelectorAll('.lineRow').forEach(row=>{
     const q=Number(row.querySelector('[data-field="quantity"]').value);
     if(q>0)row.querySelector('[data-field="arrivedQuantity"]').value=String(q);
    });
   }
   updateOrderIdentity();
  }else if(event.target.name==='arrivedQuantity'||event.target.dataset.field==='arrivedQuantity'){
   const lines=allLines();
   if(lines.every(line=>line.quantity>0&&line.arrivedQuantity>=0&&line.arrivedQuantity<=line.quantity)){
    const any=lines.some(line=>line.arrivedQuantity>0);
    if(any)status.value=lines.every(line=>line.arrivedQuantity===line.quantity)?'RECEIVED':'PARTIAL';
    else if(['PARTIAL','RECEIVED'].includes(status.value))status.value='ORDERED';
    updateOrderIdentity();
   }
  }
  // Status controls can change delivered quantities after the input event.
  void preserveOrderDraft();
 });
 let viewActive=false,viewportListening=false,hostObserver=null,hostSurface=null;
 try{if(embedded&&window.parent!==window)hostSurface=window.frameElement?.closest('#panel-cloud')||null;}catch{}
 const onViewport=()=>{
  if(!viewportListening||disposed)return;
  const active=root.activeElement;if(active?.matches('input,select,textarea'))revealField(active);
 };
 function syncViewport(){
  const listen=viewActive&&!disposed&&!hostSurface?.hidden;
  if(listen===viewportListening)return;
  viewportListening=listen;
  if(listen)window.visualViewport?.addEventListener('resize',onViewport);
  else window.visualViewport?.removeEventListener('resize',onViewport);
 }
 function setViewActive(active){
  viewActive=!!active&&!disposed;
  if(viewActive&&!hostObserver&&hostSurface&&typeof MutationObserver==='function'){
   hostObserver=new MutationObserver(syncViewport);
   hostObserver.observe(hostSurface,{attributes:true,attributeFilter:['hidden']});
  }else if(!viewActive&&hostObserver){hostObserver.disconnect();hostObserver=null;}
  syncViewport();
 }
 setViewActive(initialViewActive);
 $('form').onsubmit=async event=>{
  event.preventDefault();if(saving||disposed||auth.currentUser?.uid!==owner)return;
  if(!navigator.onLine){
   if(editing){showStatus('目前離線，這筆既有訂貨的修改未送出。請保留畫面，恢復連線後再儲存。',true);return;}
   const revision=epoch,group=groupId,committed=await preserveOrderDraft();
   if(live(revision)&&group===groupId)showStatus(committed?
    '目前離線，沒有送出共用訂貨。未送出的新訂貨內容只留在這台裝置。':
    '目前離線，沒有送出共用訂貨；草稿沒有確認保存，請先保留畫面。',true);
   return;
  }
  if(quickContext&&!drafts.read(groupId)?.pending&&!quickStates.includes($('form').elements.namedItem('status').value)){
   const hint=$('quickStatusHint');hint.textContent='請先選「已訂」或「待訂」。';hint.hidden=false;hint.classList.add('error');
   $('orderStatusField').querySelector('[role=radiogroup]').setAttribute('aria-invalid','true');
   $('orderStatusField').querySelector('input[value=ORDERED]').focus();
   return;
  }
  saving=true;$('save').disabled=true;
  const check=epoch,group=groupId,id=editing,previous=items.find(x=>x.id===id);
  let created=null,updated=null;
  try{
   const customerName=findOrderCustomer?quickCustomerValue():orderLinkedCustomer?.name||'',openingPending=drafts.read(group)?.pending;
   if(!openingPending){
    if(customerName&&findOrderCustomer&&orderLinkedCustomer?.name!==customerName){
     const match=await findOrderCustomer(customerName);
     if(!live(check)||group!==groupId)return;
     if(quickCustomerValue()!==customerName)throw Error('客戶在核對時有更改，請確認後再儲存。');
     orderLinkedCustomer=match;
    }
    if(!live(check)||group!==groupId)return;
    if(customerName&&!orderLinkedCustomer)throw Error('請從候選單確認正式客戶；沒有要關聯時可將客戶欄清空。');
    if(!customerName)orderLinkedCustomer=null;
   }
   const draft=draftData(),data=Object.fromEntries(new FormData($('form')));
   data.note=orderLinkedCustomer?withRecordLinks(data.note,{customer:orderLinkedCustomer,product:null},2000):data.note;data.supplierName=supplierValue();data.quantity=Number(data.quantity);data.arrivedQuantity=Number(data.arrivedQuantity);
   const extra=extraData();if(extra.length||previous?.details?.lineItems)data.lineItems=extra;
   data.requesterUid=previous?.details.requesterUid||previous?.createdBy||owner;data.orderedByUid=previous?.details.orderedByUid||'';
   if(data.status==='PENDING'){data.orderedByUid='';data.orderDate='';data.arrivedQuantity=0;extra.forEach(line=>line.arrivedQuantity=0)}
   else{if(!data.orderedByUid)data.orderedByUid=owner;if(!data.orderDate)data.orderDate=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Taipei'})}
   if(data.status==='RECEIVED'){data.arrivedQuantity=data.quantity;extra.forEach(line=>line.arrivedQuantity=line.quantity)}
   const lines=orderLines(data),any=lines.some(line=>line.arrivedQuantity>0),all=lines.every(line=>line.quantity>0&&line.arrivedQuantity===line.quantity);
   if(['PENDING','ORDERED'].includes(data.status)&&any)throw Error('已有到貨數量，請選「部份到貨」或「已完成」');
   if(data.status==='PARTIAL'&&(!any||all))throw Error('部份到貨須有到貨數量，且尚未全部到齊');
   if(previous){const receipt=await svc.update(group,id,data,previous.revision,{withDetails:true});
    if(receipt.details)updated={...previous,details:receipt.details,revision:receipt.revision,updatedBy:receipt.updatedBy,_offlineSeenAt:Date.now()};}
   else{
    const newOrder=async()=>{
    if(!live(check)||group!==groupId)throw Error('ACCOUNT_CHANGED');
    await drafts.refresh();
    if(!live(check)||group!==groupId)throw Error('ACCOUNT_CHANGED');
    const existing=drafts.read(group);let pending=existing?.pending;
    if(pending&&JSON.stringify(orderDraftFields(existing.fields,existing.lines))!==JSON.stringify(draft))throw Error('上次建單結果未知。請回到原本草稿，用同樣內容重試。');
    if(!pending){
     const d=data,term=x=>String(x||'').normalize('NFKC').trim().toLocaleLowerCase('zh-TW');
     const duplicates=items.some(order=>order.details.status!=='RECEIVED'&&term(order.details.productName)===term(d.productName)&&term(order.details.supplierName)===term(d.supplierName)&&Number(order.details.quantity)===d.quantity);
     if(duplicates&&!confirm('已讀資料有一筆同品號、供應商與數量的未完成訂貨。仍建立新單？'))return;
     pending={id:svc.newId(group),payload:normalizeOrder(data)};
     if(!await drafts.save(group,draft,pending))throw Error('無法先保留防重紀錄，尚未送出。');
    }
    if(!live(check)||group!==groupId)throw Error('ACCOUNT_CHANGED');
    try{
     const receipt=await svc.create(group,pending.payload,{createId:pending.id,retry:!!existing?.pending});
     if(receipt!==pending.id)throw Error('建單結果尚未核對，請保留原草稿。');
     const readback=existing?.pending?await sdk.getDocFromServer(sdk.doc(db,'groups',group,'orders',receipt)).catch(()=>null):null;
     const stored=readback&&!readback.metadata?.fromCache&&readback.exists()?readback.data():null;
     created=existing?.pending?{id:receipt,details:stored?.details&&!stored.deleted?stored.details:null,revision:stored?.revision,createdBy:stored?.createdBy,updatedBy:stored?.updatedBy,_offlineSeenAt:Date.now()}:
      {id:receipt,details:pending.payload,revision:1,createdBy:owner,updatedBy:owner,deleted:false,_offlineSeenAt:Date.now()};
     if(auth.currentUser?.uid===owner)await drafts.remove(group,{confirmed:true,expectedId:pending.id}).catch(()=>false);
    }
    catch(error){
     if(!existing?.pending&&['permission-denied','invalid-argument','unauthenticated','failed-precondition'].includes(error.code)){
      if(auth.currentUser?.uid===owner&&await drafts.remove(group,{confirmed:true,expectedId:pending.id}))await drafts.save(group,draft);
     }
     throw error;
    }
    };
    if(navigator.locks?.request)await navigator.locks.request('honbin-order-submit:'+owner+':'+group,{ifAvailable:true},lock=>{if(!lock)throw Error('同一群組已有頁面正在提交，請稍後核對。');return newOrder();});
    else await newOrder();
   }
   if(!live(check)||group!==groupId||!previous&&!created)return;
   orderServerPages.clear();
   if(quickContext){
    const done=quickDone;stopQuickLookups();quickContext=null;quickDone=null;
    container.classList.remove('show-order-quick');applyQuickOrderUI();clearView();
    if(created){
     // Only show a server-confirmed order, never an unsent draft. An old
     // status, arrival shortcut, or keyword must not hide the new order.
     const wasFiltered=filter!=='all';
     filter='all';arrivalMode='';$('search').value='';applyStatusFilter();
     for(const key of ['arrivalToday','arrivalLate'])$(key).setAttribute('aria-pressed','false');
     const known=items.find(row=>row.id===created.id);
     if(created.details)items=[known&&known.revision>created.revision?known:created,...items.filter(row=>row.id!==created.id)];
     if(wasFiltered){cursor=null;hasMore=true;}
     if(created.details)void readCache.update(['orders',group,ARCHIVE_SCOPE],rows=>mergeOrderArchive(rows,[created],group),()=>live(check)&&group===groupId);
     render();showStatus(created.details?'訂貨已送出，可在目前群組的「全部」查看。':'已核對先前送出成功；若列表未見，請重新整理，不要重送。');
    }
    done?.('saved');return;
   }
   displayConfirmedOrder(updated||created);
   showStatus('訂貨已儲存，異動紀錄已寫入。');
  }catch(error){if(live(check))showStatus('儲存失敗：'+String(error?.code||error?.message||error),true)}
  finally{saving=false;if(!disposed)$('save').disabled=false}
 };
 const ready=initialize();
 async function openRecord(targetGroup,targetId){
  await ready;
  if(!navigator.onLine||disposed||saving||!$('editor').hidden||!auth.currentUser||auth.currentUser.uid!==owner||
     !/^[A-Za-z0-9_-]{1,150}$/.test(targetId)||
     ![...$('group').options].some(option=>option.value===targetGroup))return false;
  if(groupId!==targetGroup){groupId=targetGroup;$('group').value=targetGroup;await load(true)}
  const snap=await sdk.getDocFromServer(sdk.doc(db,'groups',targetGroup,'orders',targetId));
  if(disposed||auth.currentUser?.uid!==owner||groupId!==targetGroup||!snap.exists())return false;
  const item={id:snap.id,...snap.data()};
  void readCache.put(['orders',targetGroup,targetId],{items:[item]});
  items=[item,...items.filter(x=>x.id!==item.id)];render();await showDetail(item.id);
  $('detail').scrollIntoView({block:'start',behavior:'smooth'});
  return true;
 }
 return {ready,openRecord,openQuick,closeQuick,setViewActive,visibleGroup:()=>viewActive&&!disposed&&auth.currentUser?.uid===owner&&$('editor').hidden&&$('arrivalEditor').hidden&&$('detail').hidden?groupId:null,isBusy:()=>saving,refresh,dispose(){disposed=true;customerCue.dispose();productCue.dispose();supplierCue.dispose();clearExtraLines();++epoch;orderServerPages.clear();stopQuickLookups();quickContext=null;quickDone=null;container.classList.remove('show-order-quick');window.removeEventListener('pagehide',saveBeforeLeave);setViewActive(false);root.replaceChildren()}};
}
