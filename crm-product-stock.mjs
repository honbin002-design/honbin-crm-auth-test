// Product inventories use private-to-group reserved records, with existing Firestore rules.
export const STOCK_PREFIX='crmLotV1_stock_';
const stockEnd='crmLotV1_stock`',validGroup=/^[A-Za-z0-9_-]{1,150}$/;
const roles=new Set(['VIEWER','EDITOR','ADMIN']);
export const stockEditorRole=role=>role==='EDITOR'||role==='ADMIN';
export const normalizeStockCode=code=>String(code??'').normalize('NFKC').trim();
export async function stockDocumentId(code) {
 const key=normalizeStockCode(code);
 if(!key||key.length>120||/[\u0000-\u001f\u007f]/u.test(key))throw Error('請填寫有效的品號（最多 120 字）。');
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key.toUpperCase()));
 return STOCK_PREFIX+Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
}
export function productStockStore({db,sdk,active,validContent}){
 function scope(c,write=false){
  if(!c||!validGroup.test(c.groupId)||!roles.has(c.role)||!active(c))throw Error('帳號、群組或連線已變更。');
  if(write&&!stockEditorRole(c.role))throw Error('此群組為唯讀。');
 }
 const idOK=id=>new RegExp('^'+STOCK_PREFIX+'[0-9a-f]{64}$').test(id);
 const path=(c,id)=>sdk.doc(db,'groups',c.groupId,'notes',id);
 const unpack=(c,snap)=>{
  const d=snap.data();if(!idOK(snap.id)||!d||d.deleted||d.groupId!==c.groupId||!validContent(d.content))return null;
  return {id:snap.id,title:d.title,content:d.content,version:d.version};
 };
 return {
  async list(c,after=null){
   scope(c);
   const col=sdk.collection(db,'groups',c.groupId,'notes'),key=sdk.documentId();
   const q=sdk.query(col,sdk.orderBy(key),after?sdk.startAfter(after):sdk.startAt(STOCK_PREFIX),sdk.endBefore(stockEnd),sdk.limit(26));
   const result=await sdk.getDocsFromServer(q);scope(c);
   if(result.metadata?.fromCache)throw Error('尚未核對雲端資料。');
   const page=result.docs.slice(0,25);
   return {items:page.map(s=>unpack(c,s)).filter(Boolean),next:result.docs.length>25?page.at(-1):null};
  },
  async get(c,id){
   scope(c);if(!idOK(id))throw Error('產品紀錄識別碼無效。');
   const result=await sdk.getDocFromServer(path(c,id));scope(c);
   if(result.metadata?.fromCache)throw Error('尚未核對雲端資料。');
   return result.exists()?unpack(c,result):null;
  },
  async write(c,{id,title,content,expected}){
   scope(c,true);title=normalizeStockCode(title);
   const stable=await stockDocumentId(title);if(id&&id!==stable)throw Error('不可更改已建檔的品號。');
   if(!validContent(content)||content.length>30000)throw Error('進銷紀錄超出容量，或包含無法儲存的表格。');
   if(expected!==null&&(!Number.isSafeInteger(expected)||expected<1))throw Error('無法確認紀錄版次。');
   scope(c,true);
   return sdk.runTransaction(db,async tx=>{
    scope(c,true);const ref=path(c,stable),snap=await tx.get(ref);
    scope(c,true);const before=snap.exists()?snap.data():null;
    if(before&&(before.groupId!==c.groupId||before.deleted||!validContent(before.content)))throw Error('此品號有保留紀錄，未覆蓋任何資料。');
    if(before?.content===content&&before.title===title&&((expected===null&&before.version===1&&before.ownerUid===c.uid)||before.version===expected+1))
      return {id:stable,title,content,version:before.version};
    const now=sdk.Timestamp.now();
    if(expected===null){
     if(before)throw Error('這個品號已建檔，請從清單開啟既有紀錄。');
     tx.set(ref,{ownerUid:c.uid,groupId:c.groupId,title,content,createdAt:now,updatedAt:now,version:1,deleted:false});
    }else{
     if(!before||before.version!==expected)throw Error('有人已更新這筆紀錄。這次未覆蓋雲端資料，請保留或複製目前輸入後再開啟新版。');
     tx.update(ref,{title,content,updatedAt:now,version:expected+1});
    }
    return {id:stable,title,content,version:expected===null?1:expected+1};
   });
  }
 };
}
export function mountProductStock({root,scope,store,createRichEditor,renderRichBlock,parseNote,newContent,say,focus}){
 const $=id=>root.querySelector('#'+id),rowNode=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n;};
 const group=$('stockGroup'),list=$('stockList'),body=$('stockBody'),editor=$('stockEditor'),view=$('stockView'),listView=$('stockListView');
 const code=$('stockCode'),source=$('stockSource'),search=$('stockSearch'),text=$('stockStatus'),form=$('stockForm'),more=$('stockNext');
 let generation=0,records=[],cursor=null,read=null,context=null,writing=false,initial=null,editing=null,parked=null;
 const rich=createRichEditor({root:$('stockRich'),source,onChange:()=>{},isAttachment:()=>false,attachmentLabel:()=>'',canPaste:()=>!!context&&stockEditorRole(context.role)&&!!scope(context.groupId)&&!writing,stockOnly:true});
 function panel(name){listView.hidden=name!=='list';view.hidden=name!=='view';editor.hidden=name!=='edit';if(name!=='list')focus?.();}
 function dirty(){return !editor.hidden&&initial&&(initial.title!==code.value||initial.content!==source.value);}
 function canClose(){if(writing){say('正在儲存進銷紀錄，請稍候。');return false;}return !dirty()||confirm('有尚未儲存的進銷紀錄，確定離開？');}
 function clear(){++generation;records=[];cursor=null;read=null;context=null;editing=null;writing=false;initial=null;code.value='';source.value='';rich.load('');list.replaceChildren();body.replaceChildren();more.hidden=true;panel('list');}
 function showRows(){
  const q=normalizeStockCode(search.value).toUpperCase(),visible=records.filter(r=>!q||r.title.toUpperCase().includes(q));
  list.replaceChildren(...visible.map(v=>{const n=rowNode('button',v.title+'　›');n.type='button';n.className='alt';n.dataset.stockId=v.id;n.onclick=()=>open(v.id);return n;}));
  if(!visible.length)list.append(rowNode('p',q?'已載入的品號沒有符合結果，可用「直接查品號」查詢。':'這個群組還沒有產品進銷紀錄。'));
  more.hidden=!cursor;
 }
 async function load(append=false){
  const seq=++generation;context=scope(group.value);const c=context;editing=null;panel('list');
  if(!append){records=[];cursor=null;list.replaceChildren();more.hidden=true;}
  $('stockNew').hidden=!c||!stockEditorRole(c.role);text.textContent=c?'正在讀取產品進銷紀錄…':'請確認網路連線與群組權限。';if(!c)return false;
  more.disabled=true;
  try{const result=await store.list(c,append?cursor:null);if(seq!==generation)return false;
   records=append?[...records,...result.items.filter(v=>!records.some(x=>x.id===v.id))]:result.items;
   cursor=result.next;showRows();text.textContent='';return true;
  }catch(e){if(seq===generation)text.textContent=e.message;return false;}
  finally{if(seq===generation)more.disabled=false;}
 }
 function showItem(item){
  read=item;editing=null;view.querySelector('h3').textContent=item.title;
  $('stockEdit').hidden=!stockEditorRole(context.role);
  body.replaceChildren();const c=context;
  const toggle=stockEditorRole(c.role)?async(row,old,next)=>{
   if(writing||read!==item)return false;
   const seq=generation;
   try{const mod=await import('./note-rich-editor.mjs?v=20261209-productStock1');if(seq!==generation||read!==item||writing)return false;
    const content=mod.setSavedStockCompletion(item.content,0,row,old,next);
    writing=true;const saved=await store.write(c,{...item,content,expected:item.version});
    if(seq===generation)showItem(saved);return seq===generation;
   }catch(e){if(seq===generation)say(e.message);return false;}
   finally{if(seq===generation)writing=false;}
  }:null;
  renderRichBlock(body,parseNote(item.content)[0],{onStockToggle:toggle});panel('view');
 }
 async function open(id){
  const seq=++generation,c=context;if(!c)return;
  text.textContent='正在讀取紀錄…';
  try{const item=await store.get(c,id);if(seq!==generation)return;
   text.textContent=item?'':'找不到這個品號的紀錄。';if(item)showItem(item);
  }catch(e){if(seq===generation)text.textContent=e.message;}
 }
 function edit(item){
  if(!context||!stockEditorRole(context.role))return;
  editing=item;code.value=item?.title||'';code.readOnly=!!item;source.value=item?.content||newContent();rich.load(source.value);
  initial={title:code.value,content:source.value};text.textContent='';panel('edit');if(!item)code.focus();
 }
 group.onchange=()=>{search.value='';void load();};
 search.oninput=showRows;more.onclick=()=>load(true);
 $('stockFind').onclick=async()=>{try{const c=context,seq=generation,id=await stockDocumentId(search.value);if(seq===generation&&c===context)await open(id);}catch(e){text.textContent=e.message;}};
 $('stockNew').onclick=()=>edit(null);$('stockEdit').onclick=()=>edit(read);
 $('stockBack').onclick=()=>load();$('stockCancel').onclick=()=>{if(!canClose())return;if(editing)showItem(editing);else void load();};
 form.onsubmit=async e=>{
  e.preventDefault();if(writing||!context)return;
  const seq=generation,c=context,expected=editing?.version??null,submit=$('stockSave');
  writing=true;submit.disabled=true;text.textContent='儲存中…';
  try{const saved=await store.write(c,{id:editing?.id,title:code.value,content:source.value,expected});
   if(seq!==generation)return;text.textContent='已儲存。';showItem(saved);
  }catch(e){if(seq===generation)text.textContent=e.message;}
  finally{if(seq===generation){writing=false;submit.disabled=false;}}
 };
 return {clear,canClose,load,forgetDraft(){parked=null;},park(){
  if(context&&(dirty()||writing))parked={uid:context.uid,groupId:context.groupId,editing,initial,title:code.value,content:source.value};
 },async openGroups(groups,preferred){
  clear();form.querySelector('button[type=submit]').disabled=false;
  const opts=groups.map(g=>{const o=rowNode('option',g.name);o.value=g.id;return o;});
  group.replaceChildren(...opts);if(opts.some(o=>o.value===preferred))group.value=preferred;search.value='';
  const result=await load();
  const saved=parked,c=context;
  if(result&&saved&&c?.uid===saved.uid&&c.groupId===saved.groupId&&stockEditorRole(c.role)){
   parked=null;edit(saved.editing);code.value=saved.title;source.value=saved.content;rich.load(saved.content);initial=saved.initial;
   text.textContent='已恢復尚未確認的輸入，請核對後再儲存。';
  }
  return result;
 }};
}
