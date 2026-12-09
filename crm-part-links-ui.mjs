import {previewAllPartLinks,applyAllPartLinks} from './crm-part-links-bulk.mjs?v=20261209-partBulk1';
import {attachRelatedCandidates,rankedCandidates,shortBusinessName} from './crm-related-candidates.mjs?v=20261208-lotNextBalance1';
// Isolated presentation candidate. Host supplies an authorized, stable-ID customer
// directory and a verified internal item picker; neither names nor display codes
// are treated as durable customer/item IDs.
export function mountPartLinks(root,{customers,itemsFor,read,save,canEdit,bulk=null,seedFor=null,addMissing=null,newId=()=>crypto.randomUUID(),confirmDiscard=()=>confirm('有未儲存的內容，要放棄這次修改嗎？')}){
 const doc=root.ownerDocument;
 const el=(tag,t='')=>{const n=doc.createElement(tag);n.textContent=t;return n;};
 const select=(name,choices)=>{const n=el('select');n.setAttribute('aria-label',name);for(const [value,t] of choices){const o=el('option',t);o.value=value;n.append(o);}return n;};
 const field=(name,value='')=>{const n=el('input');n.setAttribute('aria-label',name);n.placeholder=name;n.value=value;return n;};
 const button=(t,action)=>{const n=el('button',t);n.type='button';n.addEventListener('click',action);return n;};
 let bulkWriting=false;
 let customer='',kind='part',data={units:[],parts:[]},ticket=0,loaded=false,editing=null,busy=false,dirty=false,disposed=false,skuCombo=null;
 const customerDirectory=new Map(customers.map(x=>[x.id,x]));
 const customerSearch=field('客戶');customerSearch.type='search';customerSearch.placeholder='輸入客戶名稱或簡稱';
 customerSearch.id='partCustomerSearch';customerSearch.setAttribute('enterkeyhint','search');
 const customerField=el('div');customerField.className='part-field';
 const label=el('label','客戶');label.htmlFor=customerSearch.id;
 const dock=el('div');dock.className='part-candidate-dock';dock.hidden=true;
 const selectedLabel=el('p');selectedLabel.className='hint';
 const customerRow=el('div');customerRow.className='part-customer-row';
 const clearCustomer=button('重置',resetCustomer);clearCustomer.className='alt';clearCustomer.id='partCustomerReset';
 clearCustomer.setAttribute('aria-label','重置客戶搜尋');
 customerRow.append(customerSearch,clearCustomer);
 customerField.append(label,customerRow,dock,selectedLabel);
 const search=field('搜尋品號、課別或廠區');
 const message=el('p');message.setAttribute('role','status');message.setAttribute('aria-live','polite');
 const list=el('div'),form=el('form'),controls=el('div'),actions=el('div'),work=el('div');
 controls.className='part-modes';controls.setAttribute('role','group');controls.setAttribute('aria-label','對照類型');
 actions.className='part-actions';work.hidden=true;
 const chooseParts=button('品號對照',()=>switchKind('part'));
 const chooseUnits=button('課別／廠區',()=>switchKind('unit'));
 const add=button('＋ 新增品號對照',()=>void openRow(null));add.hidden=true;
 const fromPhone=button('預覽可帶入的對照',()=>showSeed());
 const seedPanel=el('div');seedPanel.hidden=true;seedPanel.id='partLinkSeedPreview';
 const advanced=el('details'),seedHelp=el('p','只把這台手機已有的品號對照加到共用記事簿，不含售價，不覆寫。確認前不會分享。');
 advanced.hidden=true;advanced.append(el('summary','從本機帶入舊對照'),seedHelp,fromPhone,seedPanel);
 const hint=el('p');hint.className='hint';
 controls.append(chooseParts,chooseUnits);actions.append(add);
 const help=el('details');help.append(el('summary','這裡怎麼用？'),
  el('p','先選客戶，再查品號。不分課別或廠區時，直接新增品號對照，選「全客戶共用」即可。'),
  el('p','同一客戶有一課、二課或不同廠區時，先到「課別／廠區」新增，再把品號對照指定給該課別或廠區。'));
 work.append(controls,hint,actions,search,form,list,advanced);
 const bulkTools=el('details'),bulkPanel=el('div'),bulkMessage=el('p'),bulkPreview=el('div');
 bulkTools.id='partBulkTools';bulkTools.hidden=!bulk?.allowed();
 bulkPanel.className='part-actions';bulkPanel.hidden=!bulk?.allowed();bulkMessage.className='hint';bulkMessage.setAttribute('role','status');bulkMessage.setAttribute('aria-live','polite');
 bulkPreview.hidden=true;
 let bulkTicket=0,preview=null;
 const globalPreview=button('預覽全部本機舊對照',()=>void stageAll());
 const cancelAll=button('取消批次',()=>{if(!bulkWriting){++bulkTicket;preview=null;bulkPreview.hidden=true;bulkPreview.replaceChildren();bulkMessage.textContent='';globalPreview.disabled=false;}});
 bulkPanel.append(globalPreview,bulkMessage);
 bulkTools.append(el('summary','舊對照移轉'),bulkPanel,bulkPreview);
 help.append(bulkTools);
 root.replaceChildren(customerField,message,work,help);form.hidden=true;
 const bulkAllowed=()=>!disposed&&!!bulk?.allowed();
 const fingerprint=c=>c.revision??JSON.stringify(c.seedLinks||[]);
 async function stageAll(){
   if(!bulkAllowed()||busy||bulkWriting||!canLeave())return;
   closeEditor();resetSeed();
   preview=null;const step=++bulkTicket,live=()=>step===bulkTicket&&bulkAllowed();
   globalPreview.disabled=true;bulkPreview.hidden=false;bulkPreview.replaceChildren(cancelAll);bulkMessage.textContent='正在取用本機對照…';
   try{
    const source=await bulk.catalog();if(!live())return;
    const plan=await previewAllPartLinks({catalog:source,read,allowed:live,onProgress:(n,total)=>{if(live())bulkMessage.textContent='核對既有對照：'+n+'／'+total+' 位客戶。';}});
    if(!live())return;
    preview={plan,key:fingerprint(source),step};
    const t=plan.tally;
    const explanation=el('p','預覽：'+t.customers+' 位客戶，可新增 '+t.eligible+' 筆。已有 '+t.already+' 筆、衝突 '+t.conflicts+' 筆、本機未能對上 '+t.sourceSkipped+' 筆、暫時無法核對 '+t.readFailed+' 筆。');
    explanation.setAttribute('role','status');
    const details=el('details'),reasons=el('ul');
    details.append(el('summary','查看未帶入原因'));
    for(const it of plan.issues.slice(0,120))reasons.append(el('li',it.name+'：'+(it.kind==='conflict'?(it.code||'品號')+' 有不同對應，保留原資料':'暫時無法核對 '+it.count+' 筆，這次不帶入')));
    if(plan.issues.length>120)reasons.append(el('li','另外 '+(plan.issues.length-120)+' 個項目保留不寫，可到個別客戶核對。'));
    if(t.sourceSkipped)reasons.append(el('li','本機有 '+t.sourceSkipped+' 筆無法唯一對上客戶或品項，先略過。'));
    details.append(reasons);details.hidden=!reasons.childNodes.length;
    const confirmAll=button('確認帶入 '+t.eligible+' 筆',()=>void commitAll());
    confirmAll.disabled=!t.eligible;bulkPreview.replaceChildren(explanation,details,
      el('p','確認後會寫進目前的共用記事簿，成員可查看。只新增，不覆蓋，不帶價格。'),cancelAll,confirmAll);
    bulkMessage.textContent='尚未寫入共用記事簿。';
   }catch(e){if(live()){bulkMessage.textContent='無法完成預覽，未寫入任何對照。'+String(e?.message||'');bulkPreview.hidden=true;}}
   finally{if(live())globalPreview.disabled=false;}
 }
 async function commitAll(){
   const selected=preview;
   if(!selected||!bulkAllowed()||busy||bulkWriting||!canLeave())return;
   preview=null;bulkWriting=true;busy=true;closeEditor();resetSeed();
   customerSearch.disabled=clearCustomer.disabled=true;globalPreview.disabled=true;
   bulkPreview.replaceChildren();bulkMessage.textContent='正在重新確認本機主資料及權限…';
   try{
    const now=await bulk.catalog();
    if(!bulkAllowed())throw Error('已離開品號對照。');
    if(fingerprint(now)!==selected.key){bulkMessage.textContent='本機對照已變更，請重新預覽。未寫入。';return;}
    const result=await applyAllPartLinks({preview:selected.plan,addMissing:bulk.addMissing,allowed:bulkAllowed,onProgress:r=>{bulkMessage.textContent='已核對 '+r.processed+'／'+selected.plan.tally.eligible+' 筆。';}});
    if(!bulkAllowed())return;
    const msg='已新增 '+result.added+' 筆。'+(result.skippedAtWrite?'確認時已有對照或出現衝突 '+result.skippedAtWrite+' 筆，未覆蓋。':'')+
      (result.stopped?'已暫停：尚未處理 '+result.remaining+' 筆'+(result.unconfirmed?'，另有 '+result.unconfirmed+' 筆結果未確認':'')+'。請重新預覽核對後再試。':'');
    bulkMessage.textContent=msg;
    if(!result.stopped&&!result.skippedAtWrite){
      bulkTools.open=false;help.open=false;bulk?.notify?.(msg);
    }
    if(customer)void reload();
   }catch(e){if(bulkAllowed())bulkMessage.textContent='本輪未能完成。請重新預覽核對。'+String(e?.message||'');}
   finally{bulkWriting=false;busy=false;customerSearch.disabled=clearCustomer.disabled=false;globalPreview.disabled=false;bulkPreview.hidden=true;}
 }
 const customerRows=customers.map(x=>({value:x.id,label:shortBusinessName(x.name)===x.name?x.name:(shortBusinessName(x.name)+'｜'+x.name),keys:[x.name,shortBusinessName(x.name)]}));
 const customerCombo=attachRelatedCandidates(customerSearch,{dock,bounded:true,enabled:()=>!disposed&&!busy,
   lookup:q=>rankedCandidates(customerRows,q,18),onPick:item=>{
    const choice=customerDirectory.get(item.value);
    if(!choice||!canLeave()){customerSearch.value=customerDirectory.get(customer)?.name||'';return;}
    customerSearch.value=choice.name;selectedLabel.textContent='目前客戶：'+shortBusinessName(choice.name);
    if(customer===choice.id&&loaded)return;
    closeEditor();resetSeed();customer=choice.id;kind='part';search.value='';toggleEditButtons();void reload();
   }
 });
 customerSearch.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.defaultPrevented&&!e.isComposing){e.preventDefault();show('請點候選中的客戶。');}});
 function resetCustomer(){
  if(!canLeave())return;
  ++ticket;
  closeEditor();resetSeed();customer='';kind='part';loaded=false;data={units:[],parts:[]};
  customerSearch.value='';search.value='';selectedLabel.textContent='';
  toggleEditButtons();render();show('');
  customerCombo.close(true);
 }
 function closeEditor(){skuCombo?.dispose();skuCombo=null;form.hidden=true;form.replaceChildren();editing=null;dirty=false;}
 function canLeave(){return !disposed&&!busy&&(!dirty||confirmDiscard());}
 function toggleEditButtons(){chooseParts.setAttribute('aria-pressed',String(kind==='part'));chooseUnits.setAttribute('aria-pressed',String(kind==='unit'));}
 function switchKind(next){if(kind===next||!canLeave())return;closeEditor();resetSeed();kind=next;search.value='';toggleEditButtons();render();}
 function show(s){message.textContent=s;}
 function resetSeed(){advanced.open=false;seedPanel.hidden=true;seedPanel.replaceChildren();}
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
   busy=true;confirm.disabled=true;customerSearch.disabled=clearCustomer.disabled=true;show('正在確認是否已寫入…');
   try{
    const result=await addMissing(key,chosen);
    if(disposed||customer!==key)return;
    data=result.state;resetSeed();show('加入 '+result.added+' 筆，略過 '+result.skipped+' 筆已有對照。');render();
   }catch(err){if(customer===key)show('未確認帶入，原對照未覆寫。'+String(err?.message||''));}
   finally{busy=false;confirm.disabled=false;customerSearch.disabled=clearCustomer.disabled=false;}
  });
  seedPanel.replaceChildren(heading,preview,cancel,confirm);seedPanel.hidden=false;
 }
 function render(){
  add.hidden=!loaded||!customer||!canEdit(customer);
  work.hidden=!customer||!loaded;
  add.textContent=kind==='part'?'＋ 新增品號對照':'＋ 新增課別／廠區';
  hint.textContent=kind==='part'?'把內部品號配到客戶的叫法。':'同一客戶有不同課別或廠區時才需要設定。';
  search.placeholder=kind==='part'?'搜尋這位客戶的品號對照':'搜尋這位客戶的課別／廠區';search.setAttribute('aria-label',search.placeholder);
  advanced.hidden=kind!=='part'||add.hidden||!seedCandidates().length;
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
  if(!key){show('先輸入客戶名稱，再點候選。');return;}
  show('正在讀取對照…');
  try{
   const result=await read(key);
   if(disposed||own!==ticket||customer!==key)return;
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
   const skuField=el('div');skuField.className='part-field part-edit-field';
   const skuFilter=field('內部品號');skuFilter.placeholder='輸入內部品號或產品名稱';skuFilter.type='search';
   const skuDock=el('div');skuDock.className='part-candidate-dock';skuDock.hidden=true;
   const itemLabel=x=>x.code+'｜'+x.name+(x.vendor?'｜'+x.vendor:'');
   const itemMap=new Map(itemChoices.map(x=>[x.id,x]));
   const skuRows=itemChoices.map(x=>({value:x.id,label:itemLabel(x),keys:[x.code,x.name,x.vendor]}));
   let skuId=row?.itemId??'',picked=itemMap.get(skuId);
   if(picked)skuFilter.value=itemLabel(picked);
   const skuCaption=el('label','內部品號');skuFilter.id='partSkuSearch';skuCaption.htmlFor=skuFilter.id;
   skuField.append(skuCaption,skuFilter,skuDock);
   const alias=field('客戶品號',row?.customerPart??'');alias.value=row?.customerPart??'';
   const aliasField=el('div');aliasField.className='part-field';
   const aliasLabel=el('label','客戶品號');alias.id='partAlias';aliasLabel.htmlFor=alias.id;aliasField.append(aliasLabel,alias);
   const scopeField=el('div');scopeField.className='part-field';
   const scopeLabel=el('label','課別／廠區（選填）');unit.id='partSkuScope';scopeLabel.htmlFor=unit.id;scopeField.append(scopeLabel,unit);
   form.append(skuField,aliasField,scopeField);
   skuCombo=attachRelatedCandidates(skuFilter,{dock:skuDock,bounded:true,enabled:()=>!disposed&&!busy,
     lookup:q=>rankedCandidates(skuRows,q,18),onPick:item=>{const record=itemMap.get(item.value);if(!record)return;
       skuId=record.id;skuFilter.value=itemLabel(record);dirty=true;}
   });
   skuFilter.addEventListener('input',()=>{if(itemMap.get(skuId)&&skuFilter.value!==itemLabel(itemMap.get(skuId)))skuId='';});
   skuFilter.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.defaultPrevented&&!e.isComposing){e.preventDefault();show('請從候選選擇內部品號。');}});
   collect=()=>{const item=itemMap.get(skuId);if(!item)throw Error('請先從候選選擇內部品項。');
    return {itemId:item.id,internalCode:item.code,customerPart:alias.value,vendorPart:item.vendorPart||'',unitId:unit.value||null};};
  }else{
   const name=field('課別／廠區名稱',row?.name??'');
   const contact=field('聯絡人（選填）',row?.contact??'');
   const address=field('送貨地址（選填）',row?.address??'');
   for(const [i,f] of [name,unit,contact,address].entries()){
    f.id='partUnitField'+i;
    const group=el('div');group.className='part-field';
    const label=el('label',f.getAttribute('aria-label'));label.htmlFor=f.id;group.append(label,f);form.append(group);
   }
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
   busy=true;submit.disabled=true;customerSearch.disabled=clearCustomer.disabled=true;show('正在確認儲存…');
   try{
    const result=await save(type,draft,current.rev);
    if(disposed||editing!==current||customer!==key)return;
    data=result.state;closeEditor();show('已儲存。');render();
   }catch(e){if(editing===current){show('未確認儲存，內容仍保留。'+String(e?.message||''));retry.hidden=false;}}
   finally{busy=false;submit.disabled=false;customerSearch.disabled=clearCustomer.disabled=false;}
  };
 }
 search.oninput=render;
 toggleEditButtons();render();show(customers.length?'輸入客戶名稱，再直接點候選。':'這台手機沒有可用的客戶。請先匯入成員主資料，再回來。');
 return Object.freeze({canClose:canLeave,dispose(){disposed=true;++ticket;++bulkTicket;preview=null;customerCombo.dispose();closeEditor();}});
}
