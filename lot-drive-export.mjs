import lot from './lot-drive-contract.mjs?v=20261208-lotdrive1';
const sha=async(csv)=>{
 const hash=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(csv));
 return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
};
export async function stageSalesLotExport(rows){
 const csv=lot.write(rows),normalized=lot.read(csv);
 const byDate=new Map();
 for(const r of normalized){if(!byDate.has(r.date))byDate.set(r.date,[]);byDate.get(r.date).push(r);}
 if(byDate.size>14)throw Error('每次最多匯出 14 個有紀錄的銷貨日期，請縮短日期範圍。');
 const preview=Object.freeze(normalized.map(x=>Object.freeze(x)));
 const files=await Promise.all([...byDate].map(async ([date,list])=>{
   const digest=await sha(lot.write(list));
   return Object.freeze({date,rows:list.length,sha256:digest,name:'HONBIN_CRM_OUT_LOT_'+date+'_'+digest+'.csv'});
 }));
 const previewSha256=await sha(csv);
 return Object.freeze({preview,files:Object.freeze(files),payload:Object.freeze({
   action:'exportSalesLotsDaily',mode:'SHARED',rows:Object.freeze(preview.map(r=>Object.freeze({id:r.id,date:r.date}))),previewSha256
 })});
}
export async function confirmSalesLotExport(stage,{authorizedSend,contextValid,groupId}){
 if(!stage?.payload||typeof authorizedSend!=='function'||!contextValid()||!/^[A-Za-z0-9_-]{1,150}$/.test(groupId))throw Error('目前不能匯出，請重新開啟鴻繽記事簿。');
 const result=await authorizedSend({...stage.payload,groupId});
 if(!contextValid())throw Error('帳號或記事簿已變更，請由管理員核對既有匯出。');
 if(result?.sha256!==stage.payload.previewSha256||result?.rows!==stage.preview.length||!Array.isArray(result.files)||result.files.length!==stage.files.length)
  throw Error('無法確認 Drive 匯出結果；請勿重複送出。');
 for(let i=0;i<stage.files.length;i++){
  const a=result.files[i],b=stage.files[i];
  if(!a||!['date','rows','sha256','name'].every(k=>a[k]===b[k]))throw Error('無法確認 Drive 檔名與銷貨日期。');
 }
 return {files:stage.files.length,rows:result.rows};
}
export async function getSalesLotMarks(rows,{groupId,statusSend,contextValid}){
 if(!contextValid())return [];
 const requests=await Promise.all(rows.slice(0,50).map(async r=>({date:r.date,id:r.id,hash:await sha(lot.write([r]))})));
 if(!contextValid()||!requests.length)return [];
 const recv=await statusSend({action:'salesLotExportStatus',mode:'SHARED',groupId,rows:requests},contextValid);
 if(!contextValid()||!Array.isArray(recv?.rows))return [];
 const lookup=new Map(requests.map(r=>[r.date+'|'+r.id,r.hash]));
 return recv.rows.filter(r=>r&&lookup.has(r.date+'|'+r.id)&&['exported','changed','missing','unknown'].includes(r.status));
}
