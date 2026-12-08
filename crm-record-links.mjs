// Use a validated header inside existing record text, without adding Firestore
// fields or changing the task publisher/reader roles.
const MARK='[CRM_RECORD_LINKS_V1] ';
const expected={customer:/^C_[a-f0-9]{64}$/,product:/^P_[a-f0-9]{64}$/};
const safeString=(v,max)=>typeof v==='string'&&v.trim()===v&&v.length>=1&&v.length<=max&&!/[\x00-\x1f\x7f\u2028\u2029]/u.test(v);
function normalizeLink(kind,value){
 if(value===null)return null;
 const allowed=kind==='product'?['id','name','code']:['id','name'];
 if(!value||typeof value!=='object'||Object.keys(value).some(k=>!allowed.includes(k))||typeof value.id!=='string'||
  !expected[kind].test(value.id)||!safeString(value.name,130)||kind==='product'&&!safeString(value.code,120))throw Error('來源關聯未能確認');
 return {id:value.id,name:value.name,...kind==='product'?{code:value.code}:{}};
}
export function getRecordLinks(text){
 const body=String(text??''),i=body.indexOf('\n'),header=i<0?body:body.slice(0,i);
 if(!header.startsWith(MARK))return {body,links:null,invalid:false};
 try{
  if(header.length>720)throw Error('header');
  const raw=JSON.parse(header.slice(MARK.length));
  if(!raw||Object.keys(raw).length!==2||!Object.hasOwn(raw,'customer')||!Object.hasOwn(raw,'product'))throw Error('header');
  const links={customer:normalizeLink('customer',raw.customer),product:normalizeLink('product',raw.product)};
  if(!links.customer&&!links.product)throw Error('header');
  return {body:i<0?'':body.slice(i+1),links:Object.freeze(links),invalid:false};
 }catch{return {body,links:null,invalid:true};}
}
export function withRecordLinks(rawText,links,max){
 const parsed=getRecordLinks(rawText);
 if(parsed.invalid)throw Error('既有來源關聯格式不符，這次沒有覆蓋。');
 const body=parsed.body,existing=parsed.links;
 const latest={customer:normalizeLink('customer',links?.customer??null),product:normalizeLink('product',links?.product??null)};
 if(existing&&JSON.stringify(existing)!==JSON.stringify(latest))throw Error('草稿已帶有不同關聯；請不要靜默覆寫。');
 const out=latest.customer||latest.product?MARK+JSON.stringify(latest)+'\n'+body:body;
 if(out.length>max)throw Error('內容接近容量上限，請先縮短文字。');
 return out;
}
export function verifyRecordLinks(links,catalog){
 return {customer:links?.customer&&catalog.customers.find(r=>r.id===links.customer.id)||null,
  product:links?.product&&catalog.items.find(r=>r.id===links.product.id)||null};
}
