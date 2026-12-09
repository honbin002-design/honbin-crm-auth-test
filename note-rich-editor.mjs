// Store structured blocks in the existing note content string, alongside
// unchanged attachment markers. Never interpret stored content as HTML.
const PREFIX='🗂CRM1 ';
const colors=['','red','blue','green','orange','purple'];
const safeHref=value=>{try{const u=new URL(value);return ['https:','http:','mailto:','tel:'].includes(u.protocol)?u.href:''}catch{return ''}};
const marks=value=>({bold:value?.bold===true,italic:value?.italic===true,underline:value?.underline===true,href:safeHref(value?.href),
 color:colors.includes(value?.color)?value.color:'',highlight:value?.highlight===true});
const cell=value=>{
 const text=typeof value?.text==='string'?value.text:'';
 const runs=Array.isArray(value?.runs)?value.runs.map(r=>({text:String(r?.text??''),...marks(r)})):[];
 return {text,...(typeof value?.complete==='boolean'?{complete:value.complete}:{}),...(Number.isInteger(value?.year)?{year:value.year}:{}),...marks(value),...(runs.length&&runs.map(r=>r.text).join('')===text?{runs}:{}),...(Number.isInteger(value?.heading)&&value.heading>=1&&value.heading<=6?{heading:value.heading}:{}),...(['bullet','number','check'].includes(value?.list)?{list:value.list,checked:value.checked===true,number:Number.isSafeInteger(value.number)?value.number:1}:{})};
};
function cleanOrders(o){const clean=(a,n)=>Array.isArray(a)?a.slice(0,300).filter(r=>Array.isArray(r)&&r.length===n).map(r=>r.map(v=>String(v??''))):[];return {sales:clean(o?.sales,3),purchase:clean(o?.purchase,2)}}
function tableGeometry(source,rows){
 const size=(values,length,min,max)=>{
  if(!Array.isArray(values))return null;
  const result=values.slice(0,length).map(v=>Number.isInteger(v)&&v>=min&&v<=max?v:null);
  while(result.length&&result.at(-1)==null)result.pop();
  return result.length?result:null;
 };
 const columnWidths=size(source?.columnWidths,rows[0]?.length||0,60,420),rowHeights=size(source?.rowHeights,rows.length,26,180);
 return {...(columnWidths?{columnWidths}:{}),...(rowHeights?{rowHeights}:{})};
}
function decode(line){
 if(!line.startsWith(PREFIX))return null;
 try{
  const value=JSON.parse(line.slice(PREFIX.length));
  if(value.type==='text'&&typeof value.text==='string')return {type:'text',...cell(value)};
  if(value.type==='table'&&Array.isArray(value.rows)&&value.rows.length&&value.rows.length<=300){
   const width=value.rows[0]?.length;
   if(width>=1&&width<=20&&value.rows.every(row=>Array.isArray(row)&&row.length===width))
    return {type:'table',rows:value.rows.map(row=>row.map(cell)),...tableGeometry(value,value.rows),...(typeof value.opening==='string'?{opening:value.opening}:{}),...(value.orders?{orders:cleanOrders(value.orders)}:{})};
  }
 }catch{}
 return null;
}
export function parseNote(content,isAttachment=()=>false){
 const blocks=[];let plain=[];
 const flush=()=>{if(plain.length){blocks.push({type:'text',...cell({text:plain.join('\n')})});plain=[]}};
 for(const line of String(content||'').split('\n')){
  const rich=decode(line);
  if(rich||isAttachment(line)){flush();blocks.push(rich||{type:'attachment',line})}
  else plain.push(line);
 }
 flush();return blocks;
}
export function serializeNote(blocks){
 const compact=value=>({text:value.text,...(typeof value.complete==='boolean'?{complete:value.complete}:{}),...(Number.isInteger(value.year)?{year:value.year}:{}),...(value.italic?{italic:true}:{}),...(value.href?{href:value.href}:{}),...(value.runs?{runs:value.runs.map(compact)}:{}),...(value.heading?{heading:value.heading}:{}),...(value.list?{list:value.list,checked:value.checked===true,number:Number.isSafeInteger(value.number)?value.number:1}:{}),...(value.bold?{bold:true}:{}),...(value.underline?{underline:true}:{}),...(value.color?{color:value.color}:{}),...(value.highlight?{highlight:true}:{})});
 return blocks.map((block,index)=>{
  if(block.type==='attachment')return block.line;
  if(block.type==='text'&&!block.bold&&!block.italic&&!block.href&&!block.runs&&!block.heading&&!block.list&&!block.underline&&!block.color&&!block.highlight&&blocks[index-1]?.type!=='text'&&blocks[index+1]?.type!=='text'&&!block.text.split('\n').some(line=>line.startsWith(PREFIX)))return block.text;
  return PREFIX+JSON.stringify(block.type==='table'?{type:'table',rows:block.rows.map(row=>row.map(compact)),...tableGeometry(block,block.rows),...(typeof block.opening==='string'?{opening:block.opening}:{}),...(block.orders?{orders:cleanOrders(block.orders)}:{})}:{type:'text',...compact(block)});
 }).join('\n');
}
export function richNotePlainText(content,isAttachment=()=>false){
 return parseNote(content,isAttachment).map(block=>block.type==='table'?block.rows.map(row=>row.map(c=>c.text).join(' | ')).join('\n'):block.type==='text'?textLabel(block)+block.text:'').join('\n').trim();
}
function sliceText(value,start,end=value.text.length){
 const part={...value,text:value.text.slice(start,end)};
 if(value.runs){
  let offset=0;part.runs=[];
  for(const run of value.runs){const a=Math.max(0,start-offset),b=Math.min(run.text.length,end-offset);if(b>a)part.runs.push({...run,text:run.text.slice(a,b)});offset+=run.text.length}
 }
 return part;
}
function updateText(value,next){
 const old=value.text;
 if(value.runs){
  let start=0,end=0;
  while(start<old.length&&start<next.length&&old[start]===next[start])start++;
  while(end<old.length-start&&end<next.length-start&&old[old.length-end-1]===next[next.length-end-1])end++;
  const before=sliceText(value,0,start).runs,after=sliceText(value,old.length-end).runs;
  value.runs=[...before,...(next.length-start-end?[{text:next.slice(start,next.length-end),...marks(before.at(-1)||after[0]||value)}]:[]),...after];
 }
 value.text=next;
}
function element(tag,cls,text){
 const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=text;return node;
}
function style(node,value){
 node.classList.toggle('rn-bold',!!value.bold);
 node.classList.toggle('rn-italic',!!value.italic);
 node.classList.toggle('rn-underline',!!value.underline);
 node.classList.toggle('rn-highlight',!!value.highlight);
 node.dataset.color=value.color||'';
}
function fillRich(node,value){
 const runs=value.runs||[value];
 for(const run of runs){
  const href=safeHref(run.href),span=element(href?'a':'span','',run.text);
  if(href){span.href=href;span.target='_blank';span.rel='noopener noreferrer'}
  style(span,run);node.append(span);
 }
}
function textLabel(value){return value.list==='bullet'?'• ':value.list==='number'?(value.number||1)+'. ':value.list==='check'?(value.checked?'☑ ':'☐ '):''}

// Inventory tables use the existing persisted table format; totals are derived, never stored.
const legacyStockHeaders=['產品編號','客戶／供應商','進貨日期','出貨日期','銷貨日期','進貨數量','銷貨數量'];
const stockHeaders=['客戶名稱','進貨日期','銷貨日期','進貨數量','銷貨數量'];
const isLegacyStock=b=>b?.type==='table'&&b.rows[0]?.length===7&&legacyStockHeaders.every((h,i)=>b.rows[0][i].text===h);
const isStockTable=b=>b?.type==='table'&&b.rows[0]?.length===stockHeaders.length&&stockHeaders.every((h,i)=>b.rows[0][i].text===h);
export function newProductStockContent(){
 return serializeNote([{type:'table',opening:'',orders:{sales:[],purchase:[]},rows:[stockHeaders.map(text=>cell({text})),stockHeaders.map((_,i)=>cell(i===0?{complete:false}:{}))]}]);
}
export function validProductStockContent(content){
 if(typeof content!=='string'||content.length>30000)return false;
 const blocks=parseNote(content);
 return blocks.length===1&&isStockTable(blocks[0])&&blocks[0].rows.length>=2;
}
const today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'});
const cutoff=b=>b._mode==='all'?'9999-12-31':b._mode==='custom'||b._mode==='day'?b._date||today():today();
const rowDate=r=>orderDate(r[3].text.trim()?r[1].text:r[2].text,(r[3].text.trim()?r[1]:r[2]).year);
const completed=r=>r[0].complete!==false;
export function stockTotals(block,projected=false,cumulative=false){
 const products=new Map(),customers=new Map();let invalid=0;
 for(const row of block.rows.slice(1)){
  const values=row.map(v=>v.text.trim());const [p,c,inText,outText]=isLegacyStock(block)?[values[0],values[1],values[5],values[6]]:['',values[0],values[3],values[4]];
  if(!row.some(v=>v.text.trim()))continue;
  const parse=v=>v===''?0:/^\d+(\.\d{1,6})?$/.test(v)&&Number.isFinite(Number(v))&&Number(v)<=1e9?Number(v):NaN;
  const incoming=parse(inText),outgoing=parse(outText);
  if((isLegacyStock(block)&&!p)||!Number.isFinite(incoming)||!Number.isFinite(outgoing)||(!incoming&&!outgoing)||(incoming&&outgoing)||(outgoing&&!c)){invalid++;continue}
  if(isStockTable(block)){const d=rowDate(row);if(!d){invalid++;continue}if(d>cutoff(block)||(!cumulative&&block._mode==='day'&&d!==cutoff(block))||(!projected&&!completed(row)))continue}
  const a=products.get(p)||{incoming:0,outgoing:0};a.incoming+=incoming;a.outgoing+=outgoing;products.set(p,a);
  if(outgoing){const key=JSON.stringify([p,c]);customers.set(key,(customers.get(key)||0)+outgoing)}
 }
 return {products,customers,invalid};
}
function stockTop(block){
 const node=element('div','rn-stock-top');node.style.cssText='display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;margin:4px 0 8px;text-align:center';
 const {products}=stockTotals(block);let incoming=0,outgoing=0;for(const a of products.values()){incoming+=a.incoming;outgoing+=a.outgoing}
 const opening=Number(block.opening||0)||0;const net=(p)=>[...stockTotals(block,p,true).products.values()].reduce((n,a)=>n+a.incoming-a.outgoing,opening);const planned=[...stockTotals(block,true).products.values()].reduce((a,v)=>[a[0]+v.incoming,a[1]+v.outgoing],[0,0]);for(const [label,n] of [['實際進貨',incoming],['實際銷貨',outgoing],['實際庫存',net(false)],['預計進貨',planned[0]-incoming],['預計銷貨',planned[1]-outgoing],['預計庫存',net(true)]]){const tile=element('div','');tile.style.cssText='border:1px solid #d7e0e8;border-radius:6px;padding:5px 2px;font-size:12px';tile.append(element('div','',label));const v=element('strong','',String(Number(n.toFixed(6))));v.style.cssText='display:block;font-size:20px;overflow-wrap:anywhere;color:'+(label==='庫存'?(n<0?'#b91c1c':'#16704a'):'#172333');tile.append(v);node.append(tile)}return node
}

function orderDate(v,year){let raw=String(v).trim();if(/^\d{1,2}[-/]\d{1,2}$/.test(raw))raw=String(year||Number(today().slice(0,4)))+'/'+raw;const m=raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);if(!m)return '';const d=new Date(Date.UTC(+m[1],+m[2]-1,+m[3]));return d.getUTCFullYear()===+m[1]&&d.getUTCMonth()===+m[2]-1&&d.getUTCDate()===+m[3]?d.toISOString().slice(0,10):''}
function orderQty(v){return /^\d+(\.\d{1,6})?$/.test(String(v).trim())&&Number(v)>0&&Number(v)<=1e9?Math.round(Number(v)*1e6):0}
export function orderTotals(b){
 const o=cleanOrders(b.orders),customers=new Map(),pendingCustomers=new Map(),unmatchedCustomers=new Map();let invalid=0;
 const until=cutoff(b);
 const addCustomer=(map,name,qty,done=0)=>{const c=map.get(name)||{qty:0,done:0};c.qty+=qty;c.done+=done;map.set(name,c)};
 const build=(rows,sales)=>rows.map((r,i)=>{const name=sales?r[0].trim():'',date=orderDate(r[sales?1:0]),qty=orderQty(r[sales?2:1]);if(r.some(v=>v.trim())&&(!date||!qty||(sales&&!name)))invalid++;return {i,name,date,qty:date&&(!sales||name)?qty:0,done:0}}).sort((a,b)=>a.date.localeCompare(b.date)||a.i-b.i);
 const sales=build(o.sales,true),purchase=build(o.purchase,false);
 let pendingPurchase=0;
 for(const r of [...sales,...purchase]){
  r.afterCutoff=!!r.qty&&r.date>until;
  if(r.afterCutoff){if(r.name)addCustomer(pendingCustomers,r.name,r.qty);else pendingPurchase+=r.qty;r.qty=0;}
 }
 const movements=[];for(const r of b.rows.slice(1)){if(!completed(r)||!rowDate(r)||rowDate(r)>cutoff(b))continue;const [name,di,ds,qi,qs]=r.map(c=>c.text.trim()),i=orderQty(qi),q=orderQty(qs);if(i&&!qs)movements.push({date:rowDate(r),qty:i,sales:false,name:''});if(q&&!qi&&name)movements.push({date:rowDate(r),qty:q,sales:true,name})}
 let unmatched=0;for(const m of movements.sort((a,b)=>a.date.localeCompare(b.date))){let left=m.qty;if(m.date)for(const o of m.sales?sales:purchase){if(o.date>m.date||o.name!==m.name)continue;const n=Math.min(left,o.qty-o.done);o.done+=n;left-=n;if(!left)break}unmatched+=left;if(left&&m.sales)addCustomer(unmatchedCustomers,m.name,left)}
 for(const a of sales){if(!a.qty)continue;const c=customers.get(a.name)||{qty:0,done:0};c.qty+=a.qty;c.done+=a.done;customers.set(a.name,c)}
 const sum=a=>a.reduce((s,r)=>({qty:s.qty+r.qty,done:s.done+r.done}),{qty:0,done:0});
 return {sales,purchase,customers,st:sum(sales),pt:sum(purchase),invalid,unmatched,pendingCustomers,pendingPurchase,unmatchedCustomers};
}
const oq=n=>String(Number((n/1e6).toFixed(6)));
function orderTable(headers){const t=element('table','rn-table');t.style.cssText='width:100%;min-width:0;table-layout:fixed;font-size:12px';const tr=element('tr','');for(const h of headers){const td=element('td','',h);td.style.cssText='padding:2px;overflow-wrap:anywhere;font-weight:bold';tr.append(td)}t.append(tr);return t}
function orderCell(tr,v,color){const td=element('td','',v);td.style.cssText='padding:2px;min-width:0;overflow-wrap:anywhere'+(color?';color:'+color+';font-weight:bold':'');tr.append(td);return td}
function shortOrderDate(v){const m=String(v||'').match(/^\d{4}-(\d{2})-(\d{2})$/);return m?Number(m[1])+'/'+Number(m[2]):v}
function orderPanel(b,edit,changed,allowed){
 const wrap=element('div','rn-orders');const o=b.orders||{sales:[],purchase:[]};
 const hint=element('div','','上方已完成的銷貨會依同一客戶沖抵叫貨。超出統計日期的叫貨不計入欠貨。');hint.style.cssText='font-size:12px;color:#435568;margin:2px 0 5px';wrap.append(hint);
 for(const [key,title,headers] of [['sales','客戶叫貨紀錄',['客戶','叫貨日期','叫貨量','已出貨','尚欠貨']],['purchase','採購叫貨紀錄',['叫貨日期','採購量','已到貨','未到貨']]]){
 wrap.append(element('strong','',title));const t=orderTable(edit?[...headers,'']:headers);const widths=key==='sales'?(edit?[27,20,15,15,15,8]:[30,22,16,16,16]):(edit?[30,21,21,21,7]:[34,22,22,22]);const cg=element('colgroup','');for(const w of widths){const col=element('col','');col.style.width=w+'%';cg.append(col)}t.prepend(cg);t.style.tableLayout='fixed';wrap.append(t);
 o[key].forEach((r,i)=>{const tr=element('tr','');r.forEach((v,j)=>{const dateField=j===r.length-2;const td=orderCell(tr,edit?'':dateField?shortOrderDate(v):v);if(edit){const input=element('input','');input.type='text';input.value=dateField?shortOrderDate(v):v;input.placeholder=j===r.length-2?'月/日':'';if(j===r.length-1)input.inputMode='decimal';input.style.cssText='width:100%;min-width:0;box-sizing:border-box;font-size:16px!important;padding:1px;min-height:24px!important;height:26px;border-radius:4px';input.oninput=()=>{if(allowed()){r[j]=dateField?(orderDate(input.value)||input.value):input.value;changed(false)}};if(j===r.length-2)input.onblur=()=>{const d=input.value===shortOrderDate(r[j])?r[j]:orderDate(input.value);if(allowed()&&d){r[j]=d;input.value=shortOrderDate(d);changed(false)}};td.append(input);}});for(const k of ['done','left']){const td=orderCell(tr,'0');td.dataset.orderKey=key;td.dataset.orderIndex=i;td.dataset.orderValue=k}if(edit){const td=orderCell(tr,'');const del=element('button','alt','×');del.type='button';del.setAttribute('aria-label','刪除此筆叫貨');del.style.cssText='width:100%;min-width:0!important;min-height:24px!important;height:24px;padding:0!important;font-size:16px;color:#a22';del.onclick=()=>{if(allowed()&&confirm('刪除此筆叫貨？')){o[key].splice(i,1);changed(true)}};td.append(del)}t.append(tr)});
 if(edit){const add=element('button','alt',key==='sales'?'＋新增客戶叫貨':'＋新增採購叫貨');add.type='button';add.style.cssText='width:100%;margin:4px 0;font-size:16px';add.onclick=()=>{if(!allowed()||o[key].length>=300)return;b.orders=o;o[key].push(key==='sales'?['','','']:['','']);changed(true)};wrap.append(add)}
 }refreshOrders(wrap,b);return wrap
}
function refreshOrders(w,b){
 const a=orderTotals(b),by={sales:new Map(a.sales.map(r=>[r.i,r])),purchase:new Map(a.purchase.map(r=>[r.i,r]))};
 w.querySelectorAll('[data-order-key]').forEach(td=>{
  const r=by[td.dataset.orderKey].get(Number(td.dataset.orderIndex));if(!r)return;
  const left=r.qty-r.done;
  td.textContent=r.afterCutoff?(td.dataset.orderValue==='left'?'未計入':'—'):oq(td.dataset.orderValue==='done'?r.done:left);
  td.title=r.afterCutoff?'這筆叫貨超出統計日期，未計入總覽。':'';
  td.style.color=r.afterCutoff?'#536475':td.dataset.orderValue==='left'?(left?'#b91c1c':'#16704a'):'';
 });
}
function orderSummary(b){const a=orderTotals(b),node=element('div','rn-stock-summary');node.style.cssText='font-size:13px;line-height:1.5';node.append(element('strong','','各客戶欠貨總覽'));const t=orderTable(['客戶名稱','總叫貨','已出貨','尚欠貨']);const add=(name,v)=>{const tr=element('tr','');orderCell(tr,name);orderCell(tr,oq(v.qty));orderCell(tr,oq(v.done));orderCell(tr,oq(v.qty-v.done),v.qty>v.done?'#b91c1c':'#16704a');t.append(tr)};for(const [name,v] of [...a.customers].sort((x,y)=>(y[1].qty-y[1].done)-(x[1].qty-x[1].done)))add(name,v);add('合計',a.st);node.append(t,element('strong','','採購到貨總覽'),element('div','','總採購 '+oq(a.pt.qty)+'｜已到貨 '+oq(a.pt.done)+'｜未到貨 '+oq(a.pt.qty-a.pt.done)));
 const footer=(label,map)=>{if(!map.size)return;const p=element('div','');p.append(element('strong','',label),document.createTextNode([...map].map(([name,v])=>name+' '+oq(v.qty)).join('、')));node.append(p)};
 footer('超出統計日期的客戶叫貨：',a.pendingCustomers);
 if(a.pendingPurchase)node.append(element('div','','超出統計日期的採購叫貨：'+oq(a.pendingPurchase)));
 footer('未沖抵的客戶出貨（請核對客戶名及日期）：',a.unmatchedCustomers);
 const st=stockTotals(b,false,true);let balance=Number(b.opening||0)||0;for(const v of st.products.values())balance+=v.incoming-v.outgoing;const available=balance-(a.st.qty-a.st.done)/1e6;node.append(element('div','','扣除欠貨後庫存：'+Number(available.toFixed(6))),element('div','','預計庫存：'+Number((available+(a.pt.qty-a.pt.done)/1e6).toFixed(6))));if(a.invalid||st.invalid||a.unmatched)node.append(element('div','','未沖抵進銷貨：'+oq(a.unmatched)+'；不完整紀錄：'+(a.invalid+st.invalid)+'。日期可填月/日或完整年月日。'));return node}

function stockSummary(block){
 if(isStockTable(block))return orderSummary(block);
 const node=element('div','rn-stock-summary');node.style.cssText='font-size:13px;padding:6px 4px;line-height:1.5;overflow-wrap:anywhere';
 const {products,customers,invalid}=stockTotals(block),fmt=n=>String(Number(n.toFixed(6)));
 if(isStockTable(block))node.append(element('strong','','客戶累計銷貨'));
 if(!isStockTable(block))for(const [p,a] of products){const balance=a.incoming-a.outgoing;const line=element('div','',(p?p+'｜':'')+'進 '+fmt(a.incoming)+'｜銷 '+fmt(a.outgoing)+'｜庫存 '+fmt(balance));if(balance<0)line.style.color='#b91c1c';node.append(line)}
 for(const [key,n] of customers){const [p,c]=JSON.parse(key);node.append(element('div','',(p?p+'｜':'')+c+'｜累計銷貨 '+fmt(n)))}
 if(invalid){const warning=element('div','','有 '+invalid+' 筆資料不完整或數量不合法，未納入統計。');warning.style.color='#b91c1c';node.append(warning)}
 if(!products.size&&!invalid)node.append(element('div','','填入進貨或銷貨數量後自動統計；期初庫存以第一筆進貨登錄。'));
 return node;
}

function stockFilter(b,refresh){const w=element('div','rn-stock-filter');w.style.cssText='display:flex;gap:4px;flex-wrap:wrap;margin:0;flex:1;min-width:0';const sel=element('select','');for(const [v,t] of [['today','截至今日'],['custom','截至指定日'],['day','單日統計'],['all','全部統計']]){const o=element('option','',t);o.value=v;sel.append(o)}sel.value=b._mode||'today';sel.style.cssText='width:auto!important;min-width:0;flex:1;font-size:16px;min-height:28px!important;padding:2px 4px';const date=element('input','');date.type='date';date.value=b._date||today();date.style.cssText='min-width:0;font-size:16px;width:auto!important;max-width:100%;min-height:28px!important';const change=()=>{b._mode=sel.value;b._date=date.value||today();date.hidden=!['custom','day'].includes(sel.value);refresh()};sel.onchange=change;date.onchange=change;date.hidden=!['custom','day'].includes(sel.value);w.append(sel,date);return w}
function tableNode(block,makeCell,edit=false,changed=()=>{},allowed=()=>false,onReadToggle=null){
 const wrap=element('div','rn-table-wrap'),table=element('table','rn-table'),tbody=element('tbody');
 const refreshStock=()=>{wrap.querySelector('.rn-stock-top')?.replaceWith(stockTop(block));wrap.querySelector('.rn-stock-summary')?.replaceWith(stockSummary(block));const orders=wrap.querySelector('.rn-orders');if(orders)refreshOrders(orders,block);};
 const geometry=(isStockTable(block)||isLegacyStock(block))?{}:tableGeometry(block,block.rows);
 if(geometry.columnWidths){
  const cols=element('colgroup'),widths=block.rows[0].map((_,i)=>geometry.columnWidths[i]||88);
  for(const width of widths){const col=element('col');col.style.width=width+'px';cols.append(col);}
  table.append(cols);table.style.width=widths.reduce((sum,n)=>sum+n,0)+'px';
 }
 block.rows.forEach((row,r)=>{
  const tr=element('tr');if(geometry.rowHeights?.[r])tr.style.height=geometry.rowHeights[r]+'px';row.forEach((value,c)=>{
   const td=element('td');td.append(makeCell(value,r,c));tr.append(td);
  });if(isStockTable(block)){const td=element('td','rn-stock-check');if(!r)td.textContent='完成';else{const ck=element('input','');ck.type='checkbox';ck.checked=completed(row);ck.disabled=!edit&&(!onReadToggle||!row.some(value=>value.text.trim()));ck.setAttribute('aria-label','進銷貨完成：第 '+r+' 筆');ck.style.cssText='width:13px!important;height:13px!important;min-height:0!important;min-width:0!important;margin:0!important;padding:0!important';ck.onchange=async()=>{
 if(!edit){
  const target=ck.checked,expected=completed(row);ck.checked=expected;ck.disabled=true;
  try{if(onReadToggle&&await onReadToggle(r,expected,target)){row[0].complete=target;ck.checked=target;if(ck.isConnected)refreshStock();}}finally{if(ck.isConnected)ck.disabled=!onReadToggle}
  return;
 }
 if(!allowed()){ck.checked=completed(row);return}row[0].complete=ck.checked;changed()
};td.append(ck);if(edit)td.onclick=e=>{if(e.target===td)ck.click()}}tr.append(td)}tbody.append(tr);
 });table.append(tbody);wrap.append(table);if(isStockTable(block)){wrap.style.cssText='width:100%;max-width:100%;min-width:0;overflow:visible';table.classList.add('rn-movement-table');table.style.cssText='width:100%;min-width:0;table-layout:fixed;font-size:11px';const widths=edit?[24,16,16,17,17,10]:[26,17,17,15,15,10];table.querySelectorAll('td').forEach((td,i)=>{td.style.cssText='min-width:0;width:'+widths[i%6]+'%;padding:2px;overflow-wrap:anywhere';td.querySelectorAll('textarea,.rn-field,.rn-value').forEach(n=>n.style.cssText='width:100%;min-width:0;max-width:100%;box-sizing:border-box;padding:1px;font-size:16px!important;line-height:1.2;min-height:0!important;overflow-wrap:anywhere')});}if(isStockTable(block)||isLegacyStock(block))wrap.append(stockSummary(block));if(isStockTable(block)){wrap.insertBefore(orderPanel(block,false),wrap.querySelector('.rn-stock-summary'));wrap.prepend(stockTop(block));const label=element('div','rn-stock-opening','期初庫存：'+(block.opening||'0'));label.style.cssText='font-size:14px;margin:4px 0';wrap.prepend(label);const refresh=refreshStock;const controls=element('div','rn-stock-controls');controls.style.cssText='display:flex;align-items:center;gap:5px;flex-wrap:wrap';label.replaceWith(controls);controls.append(label,stockFilter(block,refresh));label.style.cssText='display:flex;align-items:center;gap:3px;flex:0 0 auto;font-size:13px;margin:0'}
 if(!edit&&(block.rows.length>=12||(!isStockTable(block)&&block.rows[0]?.length>=4))){
  // Put the table alone in the scrolling region; live filters, totals and order tools stay outside.
  const pane=element('div','rn-frozen-pane');
  pane.tabIndex=0;pane.setAttribute('role','region');
  pane.setAttribute('aria-label',isStockTable(block)?'進銷存表格，固定標題列和第一欄':'記事表格，固定第一列和第一欄');
  table.before(pane);pane.append(table);table.classList.add('rn-frozen-grid');
  if(geometry.columnWidths?.[0]>180){
   const toggle=element('button','alt rn-freeze-toggle','固定第一欄');
   toggle.type='button';toggle.setAttribute('aria-pressed','true');
   toggle.onclick=()=>{
    const pinned=!table.classList.toggle('rn-unpin-first');
    toggle.setAttribute('aria-pressed',String(pinned));
    pane.setAttribute('aria-label',pinned?'記事表格，固定第一列和第一欄':'記事表格，固定第一列');
   };
   pane.before(toggle);
  }
 }
 return wrap;
}
// Changes one encoded inventory block; leaves all other lines and attachment references byte-for-byte intact.
export function setSavedStockCompletion(content,blockIndex,rowIndex,expected,next,isAttachment=()=>false){
 if(!Number.isSafeInteger(blockIndex)||!Number.isSafeInteger(rowIndex)||rowIndex<1||typeof expected!=='boolean'||typeof next!=='boolean')throw Error('進銷貨列格式不正確');
 const target=parseNote(content,isAttachment)[blockIndex];const row=target?.rows?.[rowIndex];
 if(!isStockTable(target)||!row||!row.some(x=>x.text.trim())||completed(row)!==expected)throw Error('進銷貨紀錄已變更，請重新開啟。');
 let indices=[];const lines=String(content).split('\n');
 for(let i=0;i<lines.length;i++){const d=decode(lines[i]);if(isStockTable(d)&&JSON.stringify(d)===JSON.stringify(target))indices.push(i);}
 if(indices.length!==1)throw Error('無法唯一核對進銷貨表格，請從編輯頁確認。');
 row[0].complete=next;lines[indices[0]]=serializeNote([target]);return lines.join('\n');
}
export function renderRichBlock(body,block,{onStockToggle=null}={}){
 if(block.type==='table'){
  body.append(tableNode(block,value=>{const span=element('div','rn-value');style(span,value);fillRich(span,value);return span},false,()=>{},()=>false,onStockToggle));
 }else if(block.type==='text'){
  const p=element(block.heading?'h'+block.heading:'div','rn-text rn-value');style(p,block);p.append(element('span','rn-list-prefix',textLabel(block)));fillRich(p,block);body.append(p);
 }
}
export function createRichEditor({root,source,onChange,isAttachment,attachmentLabel,onPasteFiles=()=>{},canPaste=()=>true,stockOnly=false}){
 let blocks=[],active=null,selected=null,pasteNotice='',rendering=false,activeStockPopup=null;
 const toolbar=element('div','rn-toolbar'),canvas=element('div','rn-canvas'),status=element('div','hint rn-status');
 status.setAttribute('role','status');root.append(toolbar,canvas,status);
 function sync(){
  source.value=serializeNote(blocks);
  status.textContent=source.value.length>30000?'內容超過 30000 字，請縮短後再儲存。':pasteNotice;
  canvas.querySelectorAll('.rn-stock-summary').forEach(n=>{const b=n.parentElement._stockBlock;if(b){const next=stockSummary(b);n.replaceWith(next);const wrap=next.parentElement;const old=wrap.querySelector('.rn-stock-top');if(old)old.replaceWith(stockTop(b));const orders=wrap.querySelector('.rn-orders');if(orders)refreshOrders(orders,b)}});
  onChange();
 }
 function button(label,action,title=label){
  const b=element('button','alt',label);b.type='button';b.title=title;
  b.addEventListener('click',action);toolbar.append(b);return b;
 }
 function target(){return active?.value||null}
 function applyMark(name,value){
  const item=target();if(!item)return;
  item[name]=value===undefined?!item[name]:value;
  if(item.runs)item.runs=item.runs.map(run=>({...run,[name]:item[name]}));
  if(selected)style(selected,item);active.refresh?.();sync();updateTools();
 }
 function addBlock(block){
  const index=active?blocks.indexOf(active.block)+1:blocks.length;
  // Insert after the current caret, preserving the remaining paragraph.
  if(active?.block.type==='text'&&selected&&block.type==='table'){
   const paragraph=active.block,position=selected.selectionEnd;
   if(position<paragraph.text.length){
    blocks.splice(index,0,sliceText(paragraph,position));
    Object.assign(paragraph,sliceText(paragraph,0,position));
   }
  }
  blocks.splice(index,0,block);active={block,value:block.type==='table'?block.rows[isStockTable(block)?1:0][0]:block,r:isStockTable(block)?1:0,c:0};
  render(true);sync();
 }
 button('＋文字',()=>addBlock({type:'text',...cell({text:''})}));
 button('▦ 表格',()=>addBlock({type:'table',rows:Array.from({length:2},()=>Array.from({length:3},()=>cell()))}));
 if(stockOnly)toolbar.hidden=true;
 const bold=button('粗體',()=>applyMark('bold'));
 const italic=button('斜體',()=>applyMark('italic'));
 const underline=button('底線',()=>applyMark('underline'));
 const highlight=button('標示',()=>applyMark('highlight'));
 const select=element('select','rn-color');select.setAttribute('aria-label','文字顏色');
 ['預設色','紅色','藍色','綠色','橘色','紫色'].forEach((label,i)=>{const o=element('option','',label);o.value=colors[i];select.append(o)});
 select.addEventListener('change',()=>applyMark('color',select.value));toolbar.append(select);
 function modifyTable(kind){
  if(active?.block?.type!=='table')return;
  const {block,r,c}=active,rows=block.rows;
  if(isStockTable(block)&&(kind.startsWith('col')||(r===0&&kind==='row-')))return;
  const shift=(key,index,remove)=>{
   const values=block[key];if(!Array.isArray(values)||index>=values.length)return;
   if(remove)values.splice(index,1);else values.splice(index,0,null);
  };
  if(kind==='row+') {if(rows.length>=300)return;shift('rowHeights',r+1,false);rows.splice(r+1,0,rows[0].map((_,i)=>cell(isStockTable(block)&&i===0?{complete:false}:{})));active.r++}
  if(kind==='col+') {if(rows[0].length>=20)return;shift('columnWidths',c+1,false);rows.forEach(row=>row.splice(c+1,0,cell()));active.c++}
  if(kind==='row-'){if(rows.length===1||!confirm('刪除這一列及內容？'))return;shift('rowHeights',r,true);rows.splice(r,1);active.r=Math.min(r,rows.length-1)}
  if(kind==='col-'){if(rows[0].length===1||!confirm('刪除這一欄及內容？'))return;shift('columnWidths',c,true);rows.forEach(row=>row.splice(c,1));active.c=Math.min(c,rows[0].length-1)}
  active.value=rows[active.r][active.c];render(true);sync();
 }
 const sizing=(label,key,axis,options)=>{
  const select=element('select','rn-table-size');select.setAttribute('aria-label',label);
  const defaults=element('option','',label+'：自動');defaults.value='';select.append(defaults);
  for(const px of options){const option=element('option','',label+'：'+px);option.value=String(px);select.append(option);}
  select.onchange=()=>{
   if(!canPaste()||!active||active.block.type!=='table'||isStockTable(active.block)||isLegacyStock(active.block))return;
   const {block}=active,value=Number(select.value)||null;
   block[key]??=[];block[key][active[axis]]=value;render(false);sync();
  };
  toolbar.append(select);return {select,key,axis};
 };
 const sizingTools=[sizing('欄寬','columnWidths','c',[60,88,120,160,220,300]),sizing('列高','rowHeights','r',[26,36,48,64,90,120])];
 const tableTools=[button('＋列',()=>modifyTable('row+')),button('＋欄',()=>modifyTable('col+')),button('−列',()=>modifyTable('row-')),button('−欄',()=>modifyTable('col-'))];
 function move(delta){
  if(!active)return;const at=blocks.indexOf(active.block),next=at+delta;
  if(next<0||next>=blocks.length)return;
  blocks.splice(at,1);blocks.splice(next,0,active.block);render(false);sync();
 }
 const up=button('上移',()=>move(-1)),down=button('下移',()=>move(1));
 const remove=button('移除',()=>{
  if(!active||!confirm('移除此內容區塊？'))return;
  blocks.splice(blocks.indexOf(active.block),1);if(!blocks.length)blocks.push({type:'text',...cell()});
  active=null;render(false);sync();
 });
 function updateTools(){
  const value=target(),table=active?.block?.type==='table';
  [bold,italic,underline,highlight,select].forEach(b=>b.disabled=!value||active.block.type==='attachment');
  [[bold,'bold'],[italic,'italic'],[underline,'underline'],[highlight,'highlight']].forEach(([b,k])=>b.setAttribute('aria-pressed',String(!!value?.[k])));
  select.value=value?.color||'';tableTools.forEach((b,i)=>b.hidden=!table||(isStockTable(active?.block)&&(i===1||i===3)));
  for(const {select,key,axis} of sizingTools){
   const value=String(active?.block?.[key]?.[active?.[axis]]||'');
   select.hidden=!table||isStockTable(active.block)||isLegacyStock(active.block);
   const custom=select.querySelector('[data-custom]');if(custom)custom.remove();
   if(value&&![...select.options].some(o=>o.value===value)){const o=element('option','',select.getAttribute('aria-label')+'：'+value);o.value=value;o.dataset.custom='1';select.append(o)}
   select.value=value;
  }
  [up,down,remove].forEach(b=>b.disabled=!active);
 }
 // One mounted representation per field. Mixed formatting is rendered when
 // idle; entering the field replaces it with a native textarea. The original
 // model and its styled runs remain intact, including intentional repetitions.
 function resize(input){
  if(!input.isConnected)return;
  input.style.height='0px';
  input.style.height=Math.max(input.scrollHeight,input.closest('.rn-movement-table')?20:input.closest('.rn-table-wrap')?22:38)+'px';
 }
 function inputFor(block,value,r=0,c=0){
  const field=element('div','rn-field');
  const input=element('textarea','rn-input');input.rows=1;input.value=value.text;if(isStockTable(block)&&(c===3||c===4))input.inputMode='decimal';
  const label=block.type==='table'?'第 '+(r+1)+' 列，第 '+(c+1)+' 欄':'記事文字';
  input.setAttribute('aria-label',label);input.placeholder=block.type==='text'?'輸入記事內容':'';
  if(value.heading)input.classList.add('rn-heading');
  style(input,value);
  let composing=false;
  const commit=()=>{if(!rendering&&field.isConnected&&value.text!==input.value){updateText(value,input.value);if(isStockTable(block)&&(c===1||c===2)){value.year=Number(today().slice(0,4))}sync()}};
  const refresh=()=>{
   if(field.firstChild===input){style(input,value);resize(input);return}
   const display=field.firstChild;display.replaceChildren();style(display,value);fillRich(display,value);
  };
  const activate=()=>{active={block,value,r,c,refresh,focus:mountInput};selected=input;updateTools()};
  function mountInput(){
   if(!canPaste()||!field.isConnected)return;
   if(field.firstChild!==input){field.replaceChildren(input);input.value=value.text}
   activate();resize(input);input.focus({preventScroll:true});resize(input);
  }
  function mountDisplay(){
   const display=element('div','rn-idle rn-value');display.tabIndex=0;display.setAttribute('role','button');
   display.setAttribute('aria-label',label+'，點選編輯');style(display,value);fillRich(display,value);
   display.addEventListener('click',event=>{event.preventDefault();mountInput()});
   display.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();mountInput()}});
   field.replaceChildren(display);
  }
  input.addEventListener('focus',activate);
  input.addEventListener('compositionstart',()=>{composing=true});
  input.addEventListener('compositionend',()=>{composing=false;commit();resize(input)});
  input.addEventListener('input',event=>{resize(input);if(!composing&&!event.isComposing)commit()});
  input.addEventListener('blur',()=>{composing=false;commit();if(!rendering&&field.isConnected&&(value.runs?.length||value.href))mountDisplay();setTimeout(focusState,0)});
  if(value.runs?.length||value.href)mountDisplay();else field.append(input);
  if(active?.value===value){selected=input;active.refresh=refresh;active.focus=mountInput}
  return field;
 }
 function render(focus){
  activeStockPopup?.();
  rendering=true;canvas.replaceChildren();selected=null;
  blocks.forEach(block=>{
   if(block.type==='table'){const stock=isStockTable(block)||isLegacyStock(block);const wrap=tableNode(block,(value,r,c)=>stock&&r===0?element('div','rn-value',value.text):inputFor(block,value,r,c),true,sync,canPaste);if(stock)wrap._stockBlock=block;if(isStockTable(block)){const label=wrap.querySelector('.rn-stock-opening');label.textContent='期初庫存';const opening=element('input','rn-stock-opening-input');opening.type='text';opening.inputMode='decimal';opening.value=block.opening||'';opening.placeholder='0';opening.setAttribute('aria-label','期初庫存');opening.style.cssText='font-size:16px!important;min-height:28px!important;box-sizing:border-box';opening.oninput=()=>{if(!canPaste())return;if(/^\d*(\.\d{0,6})?$/.test(opening.value)){block.opening=opening.value;sync()}else opening.value=block.opening||''};label.append(opening);const add=element('button','alt','＋新增一筆紀錄');add.type='button';add.style.cssText='width:100%;margin:6px 0;font-size:16px';add.onclick=()=>{if(!canPaste()||block.rows.length>=300)return;block.rows.push(stockHeaders.map((_,i)=>cell(i===0?{complete:false}:{})));active={block,value:block.rows.at(-1)[0],r:block.rows.length-1,c:0};render(true);sync()};const movementBody=wrap.querySelector('table.rn-table tbody');const menu=element('div','rn-row-menu');menu.hidden=true;menu.style.cssText='position:fixed;z-index:1000;background:#fff;border:1px solid #aab9cb;border-radius:8px;box-shadow:0 3px 12px #0002;padding:4px;display:none;gap:4px';wrap.append(menu);let chosen=0;const outside=e=>{if(!menu.contains(e.target)&&!e.target.closest?.('[data-stock-row-action]'))close()};const escape=e=>{if(e.key==='Escape')close()};const close=()=>{menu.hidden=true;menu.style.display='none';document.removeEventListener('pointerdown',outside,true);document.removeEventListener('keydown',escape,true);if(activeStockPopup===close)activeStockPopup=null};const insertAt=at=>{close();if(!canPaste()||block.rows.length>=300)return;const row=stockHeaders.map((_,j)=>cell(j===0?{complete:false}:{}));block.rows.splice(at,0,row);active={block,value:row[0],r:at,c:0};render(true);sync()};for(const [label,fn] of [['↑ 上方插入',()=>insertAt(chosen)],['↓ 下方插入',()=>insertAt(chosen+1)],['刪除',()=>{if(!canPaste()||!confirm('刪除這筆紀錄？'))return;close();block.rows.splice(chosen,1);active=null;render(false);sync()}],['×',close]]){const b=element('button','alt',label);b.type='button';b.style.cssText='font-size:12px;padding:4px;min-height:32px;min-width:28px';b.onclick=fn;menu.append(b)}[...movementBody.rows].slice(1).forEach((tr,i)=>{const td=element('td','rn-movement-action');tr.append(td);const b=element('button','alt','⋯');b.type='button';b.dataset.stockRowAction='1';b.setAttribute('aria-label','第 '+(i+1)+' 筆紀錄操作');td.style.cssText='width:7%;padding:0;vertical-align:middle;text-align:center';b.style.cssText='font-size:14px;line-height:18px;height:22px!important;min-height:0!important;min-width:0!important;width:100%!important;padding:0!important;margin:0!important;background:transparent';b.onclick=e=>{e.stopPropagation();if(!canPaste())return;if(!menu.hidden&&chosen===i+1){close();return}activeStockPopup?.();chosen=i+1;menu.hidden=false;menu.style.display='flex';activeStockPopup=close;document.addEventListener('pointerdown',outside,true);document.addEventListener('keydown',escape,true);const rect=b.getBoundingClientRect();menu.style.left=Math.max(4,Math.min(rect.right-menu.offsetWidth,window.innerWidth-menu.offsetWidth-4))+'px';menu.style.top=Math.max(4,Math.min(rect.bottom,window.innerHeight-menu.offsetHeight-4))+'px'};td.append(b)});const actionHead=element('td','rn-movement-action','');movementBody.rows[0].append(actionHead);const editWidths=[23,15,15,15,15,10,7];for(const tr of movementBody.rows)[...tr.cells].forEach((td,i)=>{td.style.width=editWidths[i]+'%'});const oldOrders=wrap.querySelector('.rn-orders');oldOrders.replaceWith(orderPanel(block,true,rebuild=>{if(rebuild){active=null;render(false)}sync()},canPaste));wrap.insertBefore(add,wrap.querySelector('.rn-orders'))}canvas.append(wrap);}
   else if(block.type==='attachment'){
    const b=element('button','alt rn-attachment',attachmentLabel(block.line));b.type='button';
    b.onclick=()=>{active={block,value:null};selected=null;updateTools()};canvas.append(b);
   }else {
    const group=element('div','rn-paragraph');
    if(block.list==='check'){
     const check=element('input','rn-check');check.type='checkbox';check.checked=block.checked;
     check.setAttribute('aria-label','待辦完成');check.onchange=()=>{block.checked=check.checked;sync()};group.append(check);
    }else if(block.list)group.append(element('span','rn-list-label',textLabel(block)));
    group.append(inputFor(block,block));
    canvas.append(group);
   }
  });
  rendering=false;updateTools();
  requestAnimationFrame(()=>{canvas.querySelectorAll('textarea').forEach(resize);if(focus&&active?.focus)active.focus();focusState()});
 }
 function paste(event){
  if(!canPaste()||!event.clipboardData)return;
  if(event.target.closest('.rn-orders')||isStockTable(active?.block))return; // native text paste in inventory cells
  const data=event.clipboardData;
  const html=data.getData('text/html'),plain=data.getData('text/plain');
  const files=Array.from(data.items||[]).filter(i=>i.kind==='file').map(i=>i.getAsFile()).filter(Boolean);
  if(!files.length)files.push(...Array.from(data.files||[]));
  const result=importClipboard(html,plain,files);
  if(!result.blocks.length&&!result.files.length&&!result.warnings.length)return;
  event.preventDefault();
  const imported=result.blocks;
  if(active?.block.type==='table'&&imported.length===1&&imported[0].type==='table'){
   const {block,r,c}=active,rows=imported[0].rows;
   if(r+rows.length>300||c+rows[0].length>20||block.rows.slice(r,r+rows.length).some(row=>row.slice(c,c+rows[0].length).some(v=>v.text))){
    addBlock(imported[0]);result.warnings.push('為保留原表格內容，已插入獨立表格。');
   }else{
    const width=Math.max(block.rows[0].length,c+rows[0].length);
    while(block.rows.length<r+rows.length)block.rows.push([]);
    block.rows.forEach(row=>{while(row.length<width)row.push(cell())});
    rows.forEach((row,i)=>row.forEach((v,j)=>block.rows[r+i][c+j]=v));
    active.value=block.rows[r][c];
   }
  }else if(active?.value&&imported.length===1&&imported[0].type==='text'&&(active.block.type==='table'||(active.value.text&&!imported[0].heading&&!imported[0].list))){
   const value=active.value,from=selected?.selectionStart??value.text.length,to=selected?.selectionEnd??from;
   const a=sliceText(value,0,from),b=sliceText(value,to),paste=imported[0];
   value.text=a.text+paste.text+b.text;
   if(value.runs||paste.runs||JSON.stringify(marks(value))!==JSON.stringify(marks(paste)))value.runs=[...(a.runs||[a]),...(paste.runs||[paste]),...(b.runs||[b])].filter(r=>r.text).map(r=>({text:r.text,...marks(r)}));
  }else if(imported.length){
   const at=active?blocks.indexOf(active.block):blocks.length;
   if(active?.block.type==='text'){
    const value=active.block,from=selected?.selectionStart??value.text.length,to=selected?.selectionEnd??from;
    const left=sliceText(value,0,from),right=sliceText(value,to);
    blocks.splice(at,1,...(left.text?[left]:[]),...imported,...(right.text?[right]:[]));
   }else blocks.splice(active?at+1:at,0,...imported);
   active=null;
  }
  pasteNotice=['已貼入 '+imported.length+' 個內容區塊。',...result.warnings].join(' ');
  render(false);sync();
  if(result.files.length)onPasteFiles(result.files);
 }
 canvas.addEventListener('paste',paste);
 const focusState=()=>document.documentElement.classList.toggle('rn-typing',!!document.activeElement?.matches('#richNoteEditor .rn-input'));
 root.addEventListener('focusin',focusState);root.addEventListener('focusout',()=>setTimeout(focusState,0));
 return {
  load(content,{keepNotice=false}={}){if(!keepNotice)pasteNotice='';blocks=parseNote(content,isAttachment);if(!blocks.length)blocks=[{type:'text',...cell()}];active=null;render(false);status.textContent=pasteNotice},
  focus(){const first=canvas.querySelector('textarea,.rn-idle');if(first?.matches('.rn-idle'))first.click();else first?.focus({preventScroll:true})}
 };
}

// Clipboard HTML is parsed into a deliberately small data model. No copied
// DOM, attributes, scripts, external images or CSS are inserted into the page.
export function importClipboard(html,plain,clipboardFiles=[]){
 const blocks=[],files=clipboardFiles.filter(f=>/^image\//i.test(f.type)),warnings=[];
 if(clipboardFiles.length!==files.length)warnings.push('非圖片附件請使用記事的檔案上傳功能。');
 let matchedImageFiles=0;
 const providedImages=files.length;
 const ignored=new Set(['SCRIPT','STYLE','META','LINK','IFRAME','OBJECT','EMBED','SVG','HEAD','NOSCRIPT']);
 function attrs(node,parent){
  const s=node.style||{},tag=node.tagName;
  const rgb=String(s.color||'').match(/rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/i);
  let color=parent.color;
  if(colors.includes(s.color))color=s.color;
  else if(rgb){const [r,g,b]=rgb.slice(1).map(Number);if(r>g*1.3&&r>b*1.3)color='red';else if(b>r*1.3&&b>g*1.1)color='blue';else if(g>r*1.2&&g>b*1.2)color='green';else if(r>150&&g>70&&b<100)color='orange'}
  return marks({...parent,bold:parent.bold||['B','STRONG'].includes(tag)||s.fontWeight==='bold'||Number(s.fontWeight)>=600,
   italic:parent.italic||['I','EM'].includes(tag)||s.fontStyle==='italic',
   underline:parent.underline||tag==='U'||String(s.textDecoration).includes('underline')||String(s.textDecorationLine).includes('underline'),
   highlight:parent.highlight||tag==='MARK'||!!(s.backgroundColor&&!['transparent','rgb(255, 255, 255)','white'].includes(s.backgroundColor)),
   color,href:tag==='A'?safeHref(node.getAttribute('href')):parent.href});
 }
 function image(node){
  const src=node.getAttribute('src')||'',alt=node.getAttribute('alt')||'圖片';
  if(matchedImageFiles<providedImages){matchedImageFiles++;return ''}
  if(/^data:image\/(png|jpeg|gif|webp|heic|heif);base64,/i.test(src)){
   try{const [header,encoded]=src.split(',',2),mime=header.slice(5).split(';')[0];if(encoded.length>28*1024*1024)throw Error('too large');
    const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));files.push(new File([bytes],'貼上圖片-'+(files.length+1)+'.'+mime.split('/')[1],{type:mime}));return '';
   }catch{warnings.push('有圖片無法解析，請另外使用照片上傳。')}
  }
  if(safeHref(src)&&/^https?:/i.test(src)){warnings.push('外部圖片已保留原始連結，請視需要另行上傳。');return alt+'：'+src}
  warnings.push('有圖片未包含可讀取的影像資料，請另外使用照片上傳。');return '['+alt+'：待上傳]';
 }
 function runsOf(node,base={}){
  if(node.nodeType===3)return [{text:node.nodeValue||'',...marks(base)}];
  if(node.nodeType!==1||ignored.has(node.tagName))return [];
  if(node.tagName==='BR')return [{text:'\n',...marks(base)}];
  if(node.tagName==='IMG'){const text=image(node);return text?[{text,...marks(base)}]:[]}
  if(node.tagName==='INPUT')return node.getAttribute('type')==='checkbox'?[]:[{text:node.getAttribute('value')||'',...marks(base)}];
  const m=attrs(node,base);
  const result=Array.from(node.childNodes).flatMap(n=>runsOf(n,m));
  if(['DIV','P','LI'].includes(node.tagName)&&result.length)result.push({text:'\n',...marks(m),blockSeparator:true});
  return result;
 }
 function valueFrom(runs){
  const merged=[];
  for(const run of runs){if(!run.text)continue;const prev=merged.at(-1);if(prev&&JSON.stringify(marks(prev))===JSON.stringify(marks(run)))prev.text+=run.text;else merged.push({...run})}
  const text=merged.map(r=>r.text).join('');
  if(merged.length===1)return cell(merged[0]);
  return cell({text,runs:merged});
 }
 function paragraph(node,extra={}){
  const runs=Array.from(node.childNodes).flatMap(n=>runsOf(n,attrs(node,{})));
  const value=valueFrom(runs);
  const check=node.querySelector?.('input[type="checkbox"]');
  if(check)extra={...extra,list:'check',checked:check.hasAttribute('checked')};
  else if(/^[☐☑☒✓]\s*/.test(value.text)){extra={...extra,list:'check',checked:!value.text.startsWith('☐')};updateText(value,value.text.replace(/^[☐☑☒✓]\s*/,''))}
  blocks.push({type:'text',...value,...extra});
 }
 function table(node){
  const rows=Array.from(node.rows);
  if(rows.length>300){warnings.push('表格超過支援大小，已保留為純文字。');blocks.push({type:'text',...cell({text:rows.map(row=>Array.from(row.cells).map(td=>td.textContent).join('\t')).join('\n')})});return}
  const grid=[];
  let merged=false,overflow=false;
  rows.forEach((row,r)=>{
   grid[r]||=[];let c=0;
   for(const td of row.cells){
    while(grid[r][c])c++;
    const rs=Math.max(1,td.rowSpan||1),cs=Math.max(1,td.colSpan||1);
    if(r+rs>300||c+cs>20){overflow=true;break}
    if(rs>1||cs>1)merged=true;
    const runs=runsOf(td);while(runs.at(-1)?.blockSeparator)runs.pop();
    const value=valueFrom(runs);
    for(let y=r;y<r+rs;y++){grid[y]||=[];for(let x=c;x<c+cs;x++)grid[y][x]=y===r&&x===c?value:cell()}
    c+=cs;
   }
  });
  if(overflow||grid.length>300){warnings.push('表格超過支援大小，已保留為純文字。');blocks.push({type:'text',...cell({text:rows.map(row=>Array.from(row.cells).map(td=>td.textContent).join('\t')).join('\n')})});return}
  const width=Math.max(0,...grid.map(r=>r.length));
  if(width){blocks.push({type:'table',rows:grid.map(r=>Array.from({length:width},(_,c)=>r[c]||cell()))});if(merged)warnings.push('合併儲存格已展開為可編輯欄列。')}
 }
 const blockTags=new Set(['DIV','P','SECTION','ARTICLE','BLOCKQUOTE','PRE','H1','H2','H3','H4','H5','H6','UL','OL','TABLE','LI']);
 function walk(node){
  let inline=[];
  const flush=()=>{if(inline.length){const value=valueFrom(inline);if(value.text.trim()||value.text.includes('\n'))blocks.push({type:'text',...value});inline=[]}};
  for(const n of node.childNodes){
   if(n.nodeType===1&&ignored.has(n.tagName))continue;
   if(n.nodeType!==1||!blockTags.has(n.tagName)){inline.push(...runsOf(n));continue}
   flush();
   if(n.tagName==='TABLE'){table(n);continue}
   if(['UL','OL'].includes(n.tagName)){
    let number=Number(n.getAttribute('start'))||1;
    for(const li of n.children){if(li.tagName==='LI')paragraph(li,{list:n.tagName==='UL'?'bullet':'number',number:number++});else walk(li)}
    if(n.querySelector('ul ul,ul ol,ol ul,ol ol'))warnings.push('多層清單已轉為單層文字。');
    continue;
   }
   if(/^H[1-6]$/.test(n.tagName)){paragraph(n,{heading:Number(n.tagName[1])});continue}
   if(Array.from(n.children).some(c=>blockTags.has(c.tagName)))walk(n);
   else paragraph(n);
  }
  flush();
 }
 if(html){
  try{const template=document.createElement('template');template.innerHTML=html;walk(template.content)}
  catch{warnings.push('格式無法辨識，已使用純文字。');blocks.length=0}
 }
 if(!blocks.some(b=>b.type==='table'||b.text?.trim())&&plain){
  blocks.length=0;
  const rows=plain.replace(/\r\n?/g,'\n').replace(/\n$/,'').split('\n');
  if(rows.length>=1&&rows.every(row=>row.includes('\t'))&&rows.length<=300&&Math.max(...rows.map(row=>row.split('\t').length))<=20){
   const values=rows.map(row=>row.split('\t')),width=Math.max(...values.map(r=>r.length));
   blocks.push({type:'table',rows:values.map(r=>Array.from({length:width},(_,i)=>cell({text:r[i]||''})))});
  }else blocks.push({type:'text',...cell({text:plain})});
  if(html)warnings.push('已使用剪貼簿純文字備援。');
 }
 if(html&&blocks.length)warnings.push('已轉換為 CRM 可編輯格式；特殊版面、字型及圖片位置可能不同，請核對內容。');
 if(!html&&plain&&!blocks.some(b=>b.type==='table'))warnings.push('剪貼簿只提供純文字；原格式無法保留。');
 if(files.length)warnings.push('圖片將透過既有 Google Drive 上傳並附加在記事末端。');
 return {blocks,files,warnings:[...new Set(warnings)]};
}
