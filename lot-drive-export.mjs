import lot from './lot-drive-contract.mjs?v=20261208-lotdrive1';
export async function stageSalesLotExport(rows){
 const csv=lot.write(rows);
 const previewBytes=new TextEncoder().encode(csv);
 const hash=await globalThis.crypto.subtle.digest('SHA-256',previewBytes);
 const previewSha256=Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
 const normalized=lot.read(csv);
 if(new Set(normalized.map(x=>x.date)).size>14)throw Error('每次最多匯出 14 個有紀錄的出貨日期，請縮小範圍。');
 const preview=Object.freeze(normalized.map(x=>Object.freeze(x)));
 return Object.freeze({preview,payload:Object.freeze({
  action:'exportSalesLots',mode:'SHARED',rows:Object.freeze(preview.map(r=>Object.freeze({id:r.id,date:r.date}))),previewSha256
 })});
}
export async function confirmSalesLotExport(stage,{authorizedSend,contextValid,groupId}){
 if(!stage?.payload||typeof authorizedSend!=='function'||!contextValid()||!/^[A-Za-z0-9_-]{1,150}$/.test(groupId))throw Error('目前不能匯出，請重新開啟鴻繽記事簿。');
 const result=await authorizedSend({...stage.payload,groupId});
 if(!contextValid())throw Error('帳號或記事簿已變更，請由管理員核對既有匯出。');
 if(result?.sha256!==stage.payload.previewSha256||result?.rows!==stage.preview.length||
    result?.name!=='HONBIN_CRM_OUT_LOT_'+stage.payload.previewSha256+'.csv')throw Error('無法確認 Drive 匯出結果；請勿重複送出。');
 return {name:result.name,rows:result.rows};
}
