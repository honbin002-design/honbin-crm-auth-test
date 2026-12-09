// Authorization and actual writes stay in the original shared-record service.
const idOk=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,90}$/.test(x);
const key=x=>String(x??'').normalize('NFKC').trim().toUpperCase();
const textOkay=x=>typeof x==='string'&&x.length<=120&&!/[\x00-\x1f\x7f\u2028\u2029]/u.test(x);
const fail=()=>{throw Error('已離開品號對照，或目前不具管理者權限。');};
const netLimit=e=>/resource.exhausted|quota|too many requests|deadline.exceeded|permission.denied|unauthenticated/i.test(String(e?.code||'')+' '+String(e?.message||''));
function record(row,known){
 if(!row||!idOk(row.id)||!idOk(row.customerId)||!known.has(row.customerId)||!idOk(row.itemId)||
    row.unitId!==null||!textOkay(row.customerPart)||!row.customerPart.trim()||
    !textOkay(row.internalCode)||!row.internalCode.trim()||!textOkay(row.vendorPart??''))return null;
 const {id,customerId,itemId,internalCode,customerPart}=row;
 return Object.freeze({id,customerId,itemId,internalCode,customerPart,vendorPart:row.vendorPart??'',unitId:null});
}
const matches=(a,b)=>a.itemId===b.itemId&&key(a.internalCode)===key(b.internalCode);
export async function previewAllPartLinks({catalog,read,allowed,onProgress=()=>{}}){
 if(!allowed())fail();
 const names=new Map((catalog.customers||[]).filter(x=>idOk(x?.id)&&typeof x.name==='string').map(x=>[x.id,x.name]));
 const groups=new Map(), issues=[];
 let sourceSkipped=Math.max(0,Number.isSafeInteger(catalog.candidatesSkipped)?catalog.candidatesSkipped:0);
 for(const x of (catalog.seedLinks||[])){
   const r=record(x,names);
   if(!r){sourceSkipped++;continue;}
   if(!groups.has(r.customerId))groups.set(r.customerId,new Map());
   const g=groups.get(r.customerId),k=key(r.customerPart),p=g.get(k);
   if(p&&!matches(p,r)){g.set(k,null);issues.push({name:names.get(r.customerId),code:r.customerPart,kind:'conflict'});}
   else if(!g.has(k))g.set(k,r);
 }
 const plans=[],tally={customers:groups.size,eligible:0,already:0,conflicts:issues.length,readFailed:0,sourceSkipped};
 let i=0,done=0,halt=null;
 const jobs=[...groups].map(([customer,rs])=>[customer,[...rs.values()].filter(Boolean)]);
 async function worker(){
   while(i<jobs.length&&!halt){
    if(!allowed())fail();
    const [customer,rows]=jobs[i++];if(!rows.length){onProgress(++done,jobs.length);continue;}
    let state;
    try{state=(await read(customer)).state;}catch(e){
      if(!allowed())fail();
      if(netLimit(e)){halt=e;throw e;}
      tally.readFailed+=rows.length;issues.push({name:names.get(customer),count:rows.length,kind:'unread'});onProgress(++done,jobs.length);continue;
    }
    if(!allowed())fail();
    const existing=new Map();
    for(const row of state.parts){
      const a=key(row.customerPart);if(!existing.has(a))existing.set(a,[]);
      existing.get(a).push(row);
    }
    const add=[];
    for(const row of rows){
      const old=existing.get(key(row.customerPart))||[], sameId=state.parts.find(x=>x.id===row.id);
      if(!old.length&&!sameId){add.push(row);continue;}
      if(old.length===1&&matches(old[0],row)&&(!sameId||sameId===old[0]))tally.already++;
      else {tally.conflicts++;issues.push({name:names.get(customer),code:row.customerPart,kind:'conflict'});}
    }
    if(add.length){tally.eligible+=add.length;plans.push({customer,name:names.get(customer),rows:Object.freeze(add)});}
    onProgress(++done,jobs.length);
   }
 }
 await Promise.all(Array.from({length:Math.min(4,jobs.length)},worker));
 if(!allowed())fail();
 return Object.freeze({tally:Object.freeze(tally),plans:Object.freeze(plans.sort((a,b)=>a.name.localeCompare(b.name,'zh-TW')).map(Object.freeze)),issues:Object.freeze(issues)});
}
export async function applyAllPartLinks({preview,addMissing,allowed,onProgress=()=>{}}){
 if(!allowed())fail();
 const result={added:0,skippedAtWrite:0,processed:0,unconfirmed:0,remaining:preview.tally.eligible};
 for(const group of preview.plans){
   for(let i=0;i<group.rows.length;i+=100){
     if(!allowed())return {...result,stopped:true};
     const chunk=group.rows.slice(i,i+100);
     try {
       const receipt=await addMissing(group.customer,chunk);
       if(!Number.isSafeInteger(receipt?.added)||!Number.isSafeInteger(receipt?.skipped)||receipt.added<0||receipt.skipped<0||receipt.added+receipt.skipped!==chunk.length)throw Error('unconfirmed');
       result.added+=receipt.added;result.skippedAtWrite+=receipt.skipped;
       result.processed+=chunk.length;result.remaining-=chunk.length;
       if(allowed())onProgress({...result});
     }catch(_){
       return {...result,unconfirmed:chunk.length,remaining:result.remaining-chunk.length,stopped:true};
     }
   }
 }
 return {...result,stopped:false};
}
