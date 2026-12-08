// Isolated CRM business model, not connected to production storage or permissions.
// A customer alias, the physical inventory code, and the delivery unit are separate.
const codeKey=s=>String(s??'').normalize('NFKC').trim().toLocaleUpperCase('zh-TW');
const validId=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,90}$/.test(s);
function id(s,label){
 if(!validId(s))throw Error('請選擇已確認的'+label);
 return s;
}
function label(s,title,{optional=false,max=120}={}){
 if(typeof s!=='string'&&!(optional&&s==null))throw Error(title+'必須使用文字');
 const text=String(s??'').trim();
 if((!text&&!optional)||text.length>max||/[\x00-\x1f\x7f\u2028\u2029]/u.test(text))throw Error(title+'不完整或過長');
 return text;
}
function nextVersion(old,expected){
 if(old?old.rev!==expected:expected!==null)throw Error('資料已被更新，請重新載入');
 return (old?.rev||0)+1;
}
export function saveDeliveryUnit(state,input,expected=null){
 const key=id(input.id,'課別／廠區編號'),customerId=id(input.customerId,'主客戶');
 const old=state.units.find(x=>x.id===key);
 if(old&&old.customerId!==customerId)throw Error('不能將既有課別移到另一客戶');
 const name=label(input.name,'課別／廠區名稱'),parentId=input.parentId?id(input.parentId,'隸屬廠區'):null;
 if(parentId){
  const parent=state.units.find(x=>x.id===parentId&&x.customerId===customerId&&!x.parentId);
  if(!parent||parentId===key||state.units.some(x=>x.parentId===key))throw Error('請選擇同一客戶的上層廠區');
 }
 if(state.units.some(x=>x.id!==key&&x.customerId===customerId&&x.parentId===parentId&&codeKey(x.name)===codeKey(name)))
  throw Error('同客戶、同廠區已有相同課別');
 const row={id:key,rev:nextVersion(old,expected),customerId,parentId,name,
  contact:label(input.contact,'聯絡人',{optional:true}),address:label(input.address,'送貨地址',{optional:true,max:240})};
 return {...state,units:[...state.units.filter(x=>x.id!==key),row]};
}
export function savePartLink(state,input,expected=null){
 const key=id(input.id,'對照編號'),customerId=id(input.customerId,'主客戶');
 const unitId=input.unitId?id(input.unitId,'課別／廠區'):null;
 if(unitId&&!state.units.some(u=>u.id===unitId&&u.customerId===customerId))throw Error('課別不屬於指定客戶');
 const itemId=id(input.itemId,'內部庫存品項');
 const internalCode=label(input.internalCode,'內部品號');
 const customerPart=label(input.customerPart,'客戶品號');
 const old=state.parts.find(x=>x.id===key);
 if(old&&old.customerId!==customerId)throw Error('不能將既有對照移到另一客戶');
 // Same customer and unit must not silently map one displayed code to two physical items.
 if(state.parts.some(x=>x.id!==key&&x.customerId===customerId&&x.unitId===unitId&&codeKey(x.customerPart)===codeKey(customerPart)))
  throw Error('此客戶及出貨單位已有相同客戶品號，請修改原對照');
 const row={id:key,rev:nextVersion(old,expected),customerId,unitId,itemId,internalCode,customerPart,
  vendorPart:label(input.vendorPart,'供應商品號',{optional:true})};
 return {...state,parts:[...state.parts.filter(x=>x.id!==key),row]};
}
export function lookupForSale(state,{customerId,unitId=null,term,mode='customerPart'}){
 customerId=id(customerId,'主客戶');
 const unit=unitId?state.units.find(u=>u.id===unitId&&u.customerId===customerId):null;
 if(unitId&&!unit)throw Error('課別不屬於指定客戶');
 const needle=codeKey(term);if(!needle)return {kind:'none',candidates:[]};
 const field=mode==='internal'?'internalCode':'customerPart';
 const rows=state.parts.filter(x=>x.customerId===customerId&&codeKey(x[field])===needle);
 const levels=unit?[unit.id,...unit.parentId?[unit.parentId]:[],null]:[null];
 for(const level of levels){
  const matched=rows.filter(x=>x.unitId===level);
  if(matched.length)return {kind:matched.length===1?'unique':'choice',candidates:matched.map(x=>({...x}))};
 }
 // Do not use a dept-specific alias when no dept is chosen, or pick for another dept.
 return {kind:'none',candidates:[]};
}
export function freezeSaleLabels({customerId,customerName,unit,link}){
 customerId=id(customerId,'主客戶');
 if(link.customerId!==customerId||unit&&unit.customerId!==customerId||
  link.unitId!=null&&link.unitId!==unit?.id&&link.unitId!==unit?.parentId)throw Error('出貨單位與品號對照不一致');
 return Object.freeze({customerId,customerName:label(customerName,'客戶完整名稱'),
  unitId:unit?.id??null,deliveryUnit:unit?.name??'',locationId:unit?.parentId??null,
  itemId:link.itemId,internalCode:link.internalCode,customerPart:link.customerPart,
  vendorPart:link.vendorPart,linkId:link.id,linkRev:link.rev});
}
