// Isolated presentation candidate. Host supplies an authorized, stable-ID customer
// directory and a verified internal item picker; neither names nor display codes
// are treated as durable customer/item IDs.
export function mountPartLinks(root,{customers,itemsFor,read,save,canEdit,seedFor=null,addMissing=null,newId=()=>crypto.randomUUID(),confirmDiscard=()=>confirm('有未儲存的內容，要放棄這次修改嗎？')}){
 const doc=root.ownerDocument;
 const el=(tag,t='')=>{const n=doc.createElement(tag);n.textContent=t;return n;};
 const select=(name,choices)=>{const n=el('select');n.setAttribute('aria-label',name);for(const [value,t] of choices){const o=el('option',t);o.value=value;n.append(o);}return n;};
 const field=(name,value='')=>{const n=el('input');n.setAttribute('aria-label',name);n.placeholder=name;n.value=value;return n;};
 const button=(t,action)=>{const n=el('button',t);n.type='button';n.addEventListener('click',action);return n;};
 let customer='',kind='part',data={units:[],parts:[]},ticket=0,loaded=false,editing=null,busy=false,dirty=false;
 const customerSearch=field('輸入客戶關鍵字');
 const pick=select('主客戶',[['','選擇主客戶'],...customers.map(v=>[v.id,v.name])]);
 const search=field('搜尋品號、課別或廠區');
 const message=el('p');message.setAttribute('role','status');message.setAttribute('aria-live','polite');
 const list=el('div'),form=el('form'),controls=el('div');
 const chooseParts=button('品號對照',()=>switchKind('part'));
 const chooseUnits=button('課別／廠區',()=>switchKind('unit'));
 const add=button('新增',()=>void openRow(null));add.hidden=true;
 const fromPhone=button('帶入本機對照',()=>showSeed());fromPhone.hidden=true;
 const seedPanel=el('div');seedPanel.hidden=true;
 controls.append(chooseParts,chooseUnits,add,fromPhone);
 root.replaceChildren(el('h2','共用品號對照'),customerSearch,pick,controls,search,message,seedPanel,form,list);form.hidden=true;
 function closeEditor(){form.hidden=true;form.replaceChildren();editing=null;dirty=false;}
 function canLeave(){return !busy&&(!dirty||confirmDiscard());}
 function toggleEditButtons(){chooseParts.setAttribute('aria-pressed',String(kind==='part'));chooseUnits.setAttribute('aria-pressed',String(kind==='unit'));}
 function switchKind(next){if(kind===next||!canLeave())return;closeEditor();resetSeed();kind=next;search.value='';toggleEditButtons();render();}
 function show(s){message.textContent=s;}
 function resetSeed(){seedPanel.hidden=true;seedPanel.replaceChildren();}
 function seedCandidates(){
  if(typeof seedFor!=='function'||typeof addMissing!=='function'||!customer)return [];
  const known=new Set(data.parts.filter(x=>x.unitId===null).map(x=>String(x.customerPart).normalize('NFKC').trim().toUpperCase()));
  return seedFor(customer).filter(r=>!known.has(r.customerPart.normalize('NFKC').trim().toUpperCase()));
 }
 function showSeed(){
  if(!loaded||!canEdit(customer)||!canLeave()||kind!=='part')return;
  closeEditor();const candidates=seedCandidates(),key=customer;
  if(!candidates.length){show('沒有可帶入的對照；原紀錄不變。');return;}
  const chosen=candidates.slice(0,100),preview=el('ul');
  for(const r of chosen)preview.append(el('li',r.internalCode+' → '+r.customerPart));
  const heading=el('p','預覽 '+chosen.length+' 筆。確認後，會加入這本記事簿，不含售價、不覆寫原有對照。'+(candidates.length>chosen.length?'其餘可分批帶入。':''));
  const cancel=button('取消帶入',resetSeed);
  const confirm=button('確認帶入 '+chosen.length+' 筆',async()=>{
   if(busy||customer!==key||!canEdit(key))return;
   busy=true;confirm.disabled=true;pick.disabled=true;show('正在確認是否已寫入…');
   try{
    const result=await addMissing(key,chosen);
    if(customer!==key)return;
    data=result.state;resetSeed();show('加入 '+result.added+' 筆，略過 '+result.skipped+' 筆已有對照。');render();
   }catch(err){if(customer===key)show('未確認帶入，原對照未覆寫。'+String(err?.message||''));}
   finally{busy=false;confirm.disabled=false;pick.disabled=false;}
  });
  seedPanel.replaceChildren(heading,preview,cancel,confirm);seedPanel.hidden=false;
 }
 function render(){
  add.hidden=!loaded||!customer||!canEdit(customer);
  fromPhone.hidden=kind!=='part'||add.hidden||!seedCandidates().length;
  const term=search.value.trim().toLocaleLowerCase('zh-TW');
  const index=new Map(data.units.map(x=>[x.id,x]));
  const source=kind==='part'?data.parts:data.units;
  list.replaceChildren();
  if(!loaded)return;
  for(const row of source){
   const unit=index.get(kind==='part'?row.unitId:row.parentId);
   const detail=kind==='part'?(unit?.name||'客戶共用'):(unit?.name||'主客戶下層');
   const label=kind==='part'?row.internalCode+' → '+row.customerPart:row.name;
   if(term&&![label,detail,row.vendorPart].filter(Boolean).join(' ').toLocaleLowerCase('zh-TW').includes(term))continue;
   const item=el('article');item.append(el('strong',label),el('small',detail));
   if(!add.hidden)item.append(button('修改',()=>void openRow(row)));list.append(item);
  }
  if(!list.childNodes.length)list.append(el('p',term?'沒有符合的資料':'此處還沒有紀錄。'));
 }
 async function reload(){
  const own=++ticket,key=customer;
  loaded=false;data={units:[],parts:[]};render();
  if(!key){show('先選一間客戶。');return;}
  show('正在讀取對照…');
  try{
   const result=await read(key);
   if(own!==ticket||customer!==key)return;
   data=result.state;loaded=true;show('');render();
  }catch{if(own===ticket){show('沒有讀到已授權的資料，請重新選取客戶。');render();}}
 }
 async function openRow(row){
  if(!loaded||!canEdit(customer)||!canLeave())return;
  closeEditor();resetSeed();const begin=++ticket,key=customer,type=kind;
  let itemChoices=[];
  if(type==='part')try{itemChoices=await itemsFor(key);}catch{if(begin===ticket&&customer===key&&kind===type)show('內部品項無法核對，沒有開啟編輯。');return;}
  if(begin!==ticket||customer!==key||kind!==type||!canEdit(customer))return;
  const current=editing={row,type,key,rev:row?.rev??null,id:row?.id??newId()};
  const groupOptions=data.units.filter(x=>type==='part'||!x.parentId&&x.id!==row?.id).map(x=>[x.id,x.name]);
  const unit=select(type==='part'?'套用課別或廠區':'隸屬廠區',[['',type==='part'?'全客戶共用':'未指定上層廠區'],...groupOptions]);
  unit.value=String((type==='part'?row?.unitId:row?.parentId)??'');
  let collect;
  if(type==='part'){
   const skuFilter=field('搜尋內部品號或名稱');
   const label=x=>x.code+'｜'+x.name+(x.vendor?'｜'+x.vendor:'');
   const itemMap=new Map(itemChoices.map(x=>[x.id,x]));
   const choices=query=>{
    const term=query.trim().toLocaleLowerCase('zh-TW');
    return itemChoices.filter(x=>!term||label(x).toLocaleLowerCase('zh-TW').includes(term)).slice(0,60);
   };
   const sku=select('內部庫存品項',[['','選內部品項'],...choices('').map(x=>[x.id,label(x)])]);
   const previousItem=itemMap.get(row?.itemId);
   if(previousItem&&![...sku.options].some(x=>x.value===previousItem.id)){
    const o=el('option',label(previousItem));o.value=previousItem.id;sku.append(o);
   }
   skuFilter.oninput=()=>{
    const chosen=itemMap.get(sku.value),matched=choices(skuFilter.value);
    const next=select('內部庫存品項',[['','選內部品項'],...matched.map(x=>[x.id,label(x)])]);
    if(chosen&&!matched.some(x=>x.id===chosen.id)){const o=el('option',label(chosen));o.value=chosen.id;next.append(o);}
    sku.replaceChildren(...next.childNodes);sku.value=chosen?.id??'';
   };
   sku.value=row?.itemId??'';
   const alias=field('客戶品號',row?.customerPart??'');
   form.append(skuFilter,sku,alias,unit);
   collect=()=>{const item=itemChoices.find(x=>x.id===sku.value);if(!item)throw Error('請先選內部品項。');
    return {itemId:item.id,internalCode:item.code,customerPart:alias.value,vendorPart:item.vendorPart||'',unitId:unit.value||null};};
  }else{
   const name=field('課別／廠區名稱',row?.name??'');
   const contact=field('聯絡人（選填）',row?.contact??'');
   const address=field('送貨地址（選填）',row?.address??'');
   form.append(name,unit,contact,address);
   collect=()=>({name:name.value,parentId:unit.value||null,contact:contact.value,address:address.value});
  }
  const cancel=button('取消',()=>{if(canLeave())closeEditor();});
  const submit=el('button','儲存');submit.type='submit';
  const retry=button('放棄修改並重讀',()=>{if(!canLeave())return;closeEditor();void reload();});retry.hidden=true;
  form.append(cancel,submit,retry);form.hidden=false;
  form.oninput=()=>{dirty=true;};form.onchange=()=>{dirty=true;};
  form.onsubmit=async ev=>{
   ev.preventDefault();if(busy||editing!==current||customer!==key||!canEdit(key))return;
   let draft;try{draft={...collect(),id:current.id,customerId:key};}catch(e){show(e.message);return;}
   busy=true;submit.disabled=true;pick.disabled=true;show('正在確認儲存…');
   try{
    const result=await save(type,draft,current.rev);
    if(editing!==current||customer!==key)return;
    data=result.state;closeEditor();show('已儲存。');render();
   }catch(e){if(editing===current){show('未確認儲存，內容仍保留。'+String(e?.message||''));retry.hidden=false;}}
   finally{busy=false;submit.disabled=false;pick.disabled=false;}
  };
 }
 customerSearch.oninput=()=>{
  const term=customerSearch.value.trim().toLocaleLowerCase('zh-TW');
  const matched=customers.filter(x=>x.id===customer||!term||x.name.toLocaleLowerCase('zh-TW').includes(term));
  const updated=select('主客戶',[['','選擇主客戶'],...matched.map(x=>[x.id,x.name])]);
  pick.replaceChildren(...updated.childNodes);pick.value=customer;
 };
 pick.onchange=()=>{if(!canLeave()){pick.value=customer;return;}closeEditor();resetSeed();customer=pick.value;search.value='';void reload();};
 search.oninput=render;
 toggleEditButtons();render();show('先選一間客戶。');
 return Object.freeze({canClose:canLeave});
}
