import {dataRead as readPartLinks,partLinksDocId} from './crm-part-links-store.mjs';
import {freezeSaleLabels} from './crm-part-links-model.mjs';
import {matchSaleSnapshot,packSaleSnapshot,snapshotDocId,stageSaleSnapshotWrite,verifySelectedLink} from './crm-lot-part-snapshot.mjs';
import {attachRelatedCandidates,candidateKey,rankedCandidates,shortBusinessName} from './crm-related-candidates.mjs?v=20261208-partLinks1';
import {stageSalesLotExport,confirmSalesLotExport,getSalesLotMarks} from './lot-drive-export.mjs?v=20261208-lotmarks1';
// Uses existing authorized shared notes; no database, rule or index migration.
const kinds=Object.freeze({in:{title:'進貨 Lot 紀錄',date:'進貨日期',product:'進貨品號'},out:{title:'出貨 Lot 紀錄',date:'銷貨日期',product:'出貨品號'}});
const FLAG='HONBIN_LOT_JOURNAL_V1\n',ID=/^crmLotV1_(in|out|pendingout)_(\d{4}-\d{2}-\d{2})$/;
const ROW_ID=/^[A-Za-z0-9_-]{1,100}$/;
const MAX_LOTS=20;
const MULTI_BASE=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const batchPrefix=id=>id+'_b';
const isNewEntryId=(rowId,id)=>rowId===id||rowId.startsWith(batchPrefix(id));
function idInGuard(row,g){return g.batchBase?isNewEntryId(row.id,g.batchBase):row.id===g.rowId;}
function createLotRows(kind,input,base,lines){
 if(!MULTI_BASE.test(base)||!Array.isArray(lines)||lines.length<2||lines.length>MAX_LOTS)throw Error('同筆請填 2～'+MAX_LOTS+' 個 Lot。');
 const seen=new Set();
 return lines.map((line,index)=>{
  if(!line||!String(line.lot??'').trim())throw Error('第 '+(index+1)+' 列請填 Lot No；待補批號請另存一筆。');
  let row;
  try{row={id:batchPrefix(base)+String(index+1).padStart(2,'0'),...rowFields(kind,{...input,product:line.product??input.product,lot:line.lot,qty:line.qty})};}
  catch(e){throw Error('第 '+(index+1)+' 列：'+e.message);}
  const code=JSON.stringify([candidateKey(row.product),candidateKey(row.lot)]);
  if(seen.has(code))throw Error('同一品號有重複的 Lot No：'+row.product+'／'+row.lot+'，請合併數量。');
  seen.add(code);return row;
 });
}
export const HOME_OWNER='Iy5BWeZ17KW3Ost0m38LEhcjO9F3';
const reader=new Set(['VIEWER','EDITOR','ADMIN']),writer=new Set(['EDITOR','ADMIN']);
const norm=x=>String(x??'').normalize('NFKC').trim().toLocaleLowerCase('zh-TW');
export function isLotNotebook(g,owner=HOME_OWNER){
 return !!g&&g.ownerUid===owner&&['鴻繽','鴻繽記事簿'].includes(String(g.name??'').normalize('NFKC').trim())&&reader.has(g.role);
}
export function lotDocument(id){
 const m=String(id??'').match(ID);return m&&dateValue(m[2])?{kind:m[1],date:m[2]}:null;
}
export function dateValue(value){
 const s=String(value??'');if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return '';
 const t=Date.parse(s+'T00:00:00Z');return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===s?s:'';
}
function personText(v,label,max){
 const s=String(v??'').normalize('NFKC').trim();
 if(!s||s.length>max||/[\r\n\x00-\x1f]/.test(s))throw Error('請填寫有效的'+label+'（最多 '+max+' 字）。');
 return s;
}
function quantity(v){
 const s=String(v??'').normalize('NFKC').trim();
 if(!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,6})?$/.test(s)||!/[1-9]/.test(s))
  throw Error('數量須大於 0，最多 9 位整數及 6 位小數。');
 return s.replace(/(\.\d*?[1-9])0+$|\.0+$/,'$1');
}
function rowFields(kind,row){
 const pending=kind==='pendingout',view=pending?'out':kind;
 if(!Object.hasOwn(kinds,view))throw Error('未支援的批號類別。');
 const date=dateValue(row.date);if(!date)throw Error('請選擇有效的'+kinds[view].date+'。');
 if(pending&&String(row.lot??'').trim())throw Error('待補批號必須是空白。');
 return {date,product:personText(row.product,'品號',100),qty:quantity(row.qty),lot:pending?'':personText(row.lot,'Lot No',120),
  ...(view==='out'?{customer:personText(row.customer,'客戶',120)}:{})};
}
function packed(kind,date,rows){
 const body=FLAG+JSON.stringify({kind,date,rows});
 if(body.length>29500)throw Error('此日期的批號資料已達容量上限，沒有覆蓋既有資料。');
 return body;
}
function unpack(id,data){
 const meta=lotDocument(id);
 if(!meta||data?.deleted||typeof data?.content!=='string'||!data.content.startsWith(FLAG))
  throw Error('這筆批號資料格式不符或已停止使用，沒有覆蓋既有資料。');
 let p;try{p=JSON.parse(data.content.slice(FLAG.length));}catch{}
 if(!p||p.kind!==meta.kind||p.date!==meta.date||!Array.isArray(p.rows))throw Error('批號資料格式不符。');
 const ids=new Set();
 return p.rows.map(r=>{
  if(!r||!ROW_ID.test(r.id)||ids.has(r.id)||r.date!==p.date)throw Error('批號資料格式不符。');
  ids.add(r.id);return {id:r.id,...rowFields(meta.kind,r)};
 });
}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
// Append to the existing shared note collection with its existing rules and revision checks.
 // A ledger row is a record, not a push message; no notification event is created for routine entries.
export function lotNoteStore({db,sdk,validAccess}){
 const assertCurrent=c=>{if(!validAccess(c))throw Error('帳號、記事簿或連線已切換，請重新查詢。');};
 const ref=(c,id)=>sdk.doc(db,'groups',c.groupId,'notes',id);
 const conflict=()=>Object.assign(Error('NOTE_VERSION_CONFLICT'),{code:'NOTE_VERSION_CONFLICT'});
 const write=(c,id,expected,title,content,guard=null)=>{
  if(!writer.has(c.role)||!lotDocument(id))throw Error('這本記事簿目前沒有編輯權限。');
  return sdk.runTransaction(db,async tx=>{
   assertCurrent(c);const d=ref(c,id);
   const [snap,other]=await Promise.all([tx.get(d),guard?tx.get(ref(c,guard.id)):null]);assertCurrent(c);
   if(other?.exists()&&!other.data().deleted&&unpack(guard.id,other.data()).some(row=>idInGuard(row,guard)))
    throw Error('這筆銷貨先前已儲存，請返回列表查詢後再編輯，沒有新增第二筆。');
   const old=snap.exists()?snap.data():null;
   if(expected===null){
    if(old)throw conflict();
    const now=sdk.Timestamp.now();
    tx.set(d,{ownerUid:c.uid,groupId:c.groupId,title,content,createdAt:now,updatedAt:now,version:1,deleted:false});
   }else{
    if(!old||old.deleted||old.groupId!==c.groupId||old.version!==expected)throw conflict();
    tx.update(d,{title,content,updatedAt:sdk.Timestamp.now(),version:expected+1});
   }
  });
 };
 return {
  readSaleIdentity:async(c,row)=>{
   assertCurrent(c);
   const id=snapshotDocId(row.id),doc=await sdk.getDocFromServer(ref(c,id));assertCurrent(c);
   if(doc.metadata?.fromCache||!doc.exists())return null;
   const data=doc.data();
   if(data?.groupId!==c.groupId||data.deleted)return null;
   return matchSaleSnapshot(row,{id,content:data.content});
  },
  readRange:async(c,first,last,{after=null,size=94}={})=>{
   assertCurrent(c);const key=sdk.documentId(),col=sdk.collection(db,'groups',c.groupId,'notes');
   const result=await sdk.getDocsFromServer(sdk.query(col,sdk.where(key,'>=',first),sdk.where(key,'<=',last),sdk.orderBy(key,'asc'),...(after?[sdk.startAfter(after)]:[]),sdk.limit(size)));
   if(result.metadata?.fromCache)throw Error('未能從伺服器確認批號紀錄。');
   assertCurrent(c);return result.docs.map(n=>({id:n.id,data:n.data()}));
  },
  readDay:async(c,noteId)=>{
   assertCurrent(c);const n=await sdk.getDocFromServer(ref(c,noteId));
   if(n.metadata?.fromCache)throw Error('未能從伺服器確認批號紀錄。');
   assertCurrent(c);return n.exists()?n.data():null;
  },
  createDay:(c,id,title,content,guard)=>write(c,id,null,title,content,guard),
  updateDay:(c,id,version,title,content,guard)=>write(c,id,version,title,content,guard),
  mutateDay:(c,id,title,modify,guard=null,saleIdentity=null,partEditCheck=null)=>{
   const meta=lotDocument(id);
   if(!writer.has(c.role)||!meta||typeof modify!=='function')throw Error('這本記事簿目前沒有編輯權限。');
   return sdk.runTransaction(db,async tx=>{
    assertCurrent(c);const d=ref(c,id);
   const edits=saleIdentity?(Array.isArray(saleIdentity)?saleIdentity:[saleIdentity]):[];
   const sides=edits.map(x=>ref(c,snapshotDocId(x.row.id)));
   const partSide=partEditCheck?ref(c,snapshotDocId(partEditCheck.id)):null;
   const [snap,other,partBefore,...sideBefore]=await Promise.all([tx.get(d),guard?tx.get(ref(c,guard.id)):null,partSide?tx.get(partSide):null,...sides.map(side=>tx.get(side))]);assertCurrent(c);
   if(partBefore?.exists())throw Error('這筆已有出貨品號／課別快照，不能直接改客戶或內部品號；原紀錄未變。');
   const old=snap.exists()?snap.data():null;
   if(old&&(old.groupId!==c.groupId||old.deleted||!Number.isSafeInteger(old.version)||old.version<1))throw conflict();
   if(other?.exists()&&!other.data().deleted&&unpack(guard.id,other.data()).some(row=>idInGuard(row,guard)))
    throw Error('這筆銷貨先前已儲存，請返回列表查詢後再編輯，沒有新增第二筆。');
   const next=modify(old?unpack(id,old):[]);
   if(next===null){
    if(edits.some((x,i)=>!sideBefore[i]?.exists()||sideBefore[i].data()?.groupId!==c.groupId||sideBefore[i].data()?.deleted||
     sideBefore[i].data()?.content!==packSaleSnapshot(x.row,x.snapshot)))
     throw Error('未確認原銷貨的品號對照，沒有新增第二筆。');
    return;
   }
   const now=sdk.Timestamp.now(),content=packed(meta.kind,meta.date,next);
   if(edits.length){
    if(sideBefore.some(x=>x?.exists()))throw Error('已有銷貨對照，請先回查核對，沒有新增第二筆。');
    const selected=edits[0].snapshot;
    if(!['out','pendingout'].includes(meta.kind)||edits.some(x=>x.row.date!==meta.date||x.snapshot.customerId!==selected.customerId||
     next.filter(r=>same(r,x.row)).length!==1))throw Error('品號對照不屬於本次銷貨。');
    const customerDoc=await tx.get(ref(c,partLinksDocId(selected.customerId)));assertCurrent(c);
    const approved=readPartLinks(c,selected.customerId,customerDoc);
    for(const item of edits)verifySelectedLink(approved.state,item.snapshot);
    edits.forEach((x,i)=>stageSaleSnapshotWrite({tx,ref:sides[i],reader:sideBefore[i],c,row:x.row,snapshot:x.snapshot,timestamp:now}));
   }
   if(old)tx.update(d,{title,content,updatedAt:now,version:old.version+1});
    else tx.set(d,{ownerUid:c.uid,groupId:c.groupId,title,content,createdAt:now,updatedAt:now,version:1,deleted:false});
   });
  },
  movePendingToOut:(c,from,to,partEditCheck=null)=>{
   const p=lotDocument(from.id),o=lotDocument(to.id);
   if(!writer.has(c.role)||p?.kind!=='pendingout'||o?.kind!=='out'||p.date!==o.date)throw Error('待補批號轉入範圍不符。');
   return sdk.runTransaction(db,async tx=>{
    assertCurrent(c);const pRef=ref(c,from.id),oRef=ref(c,to.id);
    const side=partEditCheck?ref(c,snapshotDocId(partEditCheck.id)):null;
   const [ps,os,identity]=await Promise.all([tx.get(pRef),tx.get(oRef),side?tx.get(side):null]);assertCurrent(c);
   if(identity?.exists())throw Error('這筆已有出貨品號／課別快照，不能直接改客戶或內部品號；原紀錄未變。');
    const pending=ps.exists()?ps.data():null,done=os.exists()?os.data():null;
    if(!pending||pending.deleted||pending.groupId!==c.groupId||pending.version!==from.version||
       (to.version===null?!!done:!done||done.deleted||done.groupId!==c.groupId||done.version!==to.version))throw conflict();
    const now=sdk.Timestamp.now();tx.update(pRef,{title:from.title,content:from.content,updatedAt:now,version:from.version+1});
    if(done)tx.update(oRef,{title:to.title,content:to.content,updatedAt:now,version:to.version+1});
    else tx.set(oRef,{ownerUid:c.uid,groupId:c.groupId,title:to.title,content:to.content,createdAt:now,updatedAt:now,version:1,deleted:false});
   });
  }
 };
}
export function lotRecords({getAccess,validAccess,readRange,readDay,createDay,updateDay,mutateDay,movePendingToOut,readSaleIdentity}){
 async function context(write=false){
  const c=await getAccess();
  if(!c||!validAccess(c)||!reader.has(c.role)||(write&&!writer.has(c.role)))
   throw Error(write?'這本記事簿目前沒有編輯權限。':'目前沒有鴻繽記事簿的存取權。');
  return c;
 }
 const assertLive=c=>{if(!validAccess(c))throw Error('帳號、記事簿或連線已切換，請重新查詢。');};
 return {
  async saleIdentity(row){
   if(typeof readSaleIdentity!=='function')return null;
   const c=await context();assertLive(c);
   const value=await readSaleIdentity(c,row);assertLive(c);return value;
  },
  async find(kind,from,to){
   from=dateValue(from);to=dateValue(to);
   if(!from||!to||from>to)throw Error('請輸入有效的查詢日期範圍。');
   if((Date.parse(to)-Date.parse(from))/86400000>92)throw Error('單次最多查 93 天，請縮短日期範圍。');
   if(!Object.hasOwn(kinds,kind))throw Error('未支援的批號類別。');
   const c=await context();assertLive(c);
   const types=kind==='out'?['out','pendingout']:[kind];
   const batches=await Promise.all(types.map(type=>readRange(c,'crmLotV1_'+type+'_'+from,'crmLotV1_'+type+'_'+to)));
   assertLive(c);
   const rows=[],unreadable=[];
   for(let i=0;i<types.length;i++){
    const type=types[i],docs=batches[i];
    if(docs.length>93)throw Error('查詢結果超過限制，請縮短日期範圍。');
    for(const doc of docs){
     const m=lotDocument(doc.id);
     if(!m||m.kind!==type||m.date<from||m.date>to||doc.data?.deleted)continue;
     try{rows.push(...unpack(doc.id,doc.data));}catch{unreadable.push(m.date);}
    }
   }
   rows.sort((a,b)=>b.date.localeCompare(a.date));
   return {rows,unreadable};
  },
  inboundCatalogScan(asOf){
   asOf=dateValue(asOf);if(!asOf)throw Error('找不到進貨紀錄的截止日期。');
   const index=new Map(),size=60,minDate='0001-01-01',prefix='crmLotV1_in_';
   const asOfMillis=Date.parse(asOf+'T00:00:00Z'),minMillis=Date.parse(minDate+'T00:00:00Z'),day=86400000;
   const recentMillis=Math.max(minMillis,asOfMillis-(size-1)*day);
   const recentFrom=new Date(recentMillis).toISOString().slice(0,10);
   const olderTo=recentMillis>minMillis?new Date(recentMillis-day).toISOString().slice(0,10):null;
   let last=null,done=false,initial=true,anchor=null,running=false,total=0,unreadable=0;
   return async ()=>{
    if(running)throw Error('正在查詢進貨候選。');
    running=true;
    try{
     const c=await context();assertLive(c);
     const stamp=JSON.stringify([c.uid,c.groupId,c.epoch,c.network,c.revision,c.role]);
     if(anchor!==null&&anchor!==stamp)throw Error('存取權已變更，請重新讀取候選。');
     anchor??=stamp;
     if(!done){
      // Firestore cannot do a descending key scan with a bounded document-ID query.
      // Fetch the latest sixty calendar days via the working ascending path, then
      // page only the non-overlapping older range on explicit request.
      const low=prefix+(initial?recentFrom:minDate),high=prefix+(initial?asOf:olderTo);
      const docs=await readRange(c,low,high,{after:initial?null:last,size:size+1});assertLive(c);
      if(docs.length>size+1||(initial&&docs.length>size)||total+Math.min(size,docs.length)>2400)
       throw Error('進貨候選讀取已達上限；仍可手填。');
      const next=[];
      for(const doc of docs.slice(0,size)){
       const meta=lotDocument(doc.id),previous=next.at(-1)?.id||(initial?null:last);
       if(!meta||meta.kind!=='in'||doc.id<low||doc.id>high||previous&&doc.id<=previous)
        throw Error('進貨紀錄順序無法確認，請重新讀取候選。');
       let rows=[];
       if(!doc.data?.deleted)try{rows=unpack(doc.id,doc.data);}catch{unreadable++;}
       next.push({id:doc.id,rows});
      }
      for(const doc of next)for(const row of doc.rows){
       const pk=candidateKey(row.product),lk=candidateKey(row.lot);
       if(!index.has(pk)){if(index.size>=16000)throw Error('進貨候選筆數已達上限；仍可手填。');index.set(pk,{product:row.product,lots:new Map()});}
       const p=index.get(pk);
       if(!p.lots.has(lk)){if(p.lots.size>=5000)throw Error('此品號批號過多，請手動核對紀錄。');p.lots.set(lk,{lot:row.lot,date:row.date});}
       else if(p.lots.get(lk).date<row.date)p.lots.set(lk,{lot:row.lot,date:row.date});
      }
      total+=next.length;
      if(initial){initial=false;done=!olderTo;}
      else{if(next.length)last=next.at(-1).id;done=docs.length<=size;}
     }
     return {complete:done,days:total,unreadable,products:[...index.values()].map(p=>({product:p.product,lots:[...p.lots.values()].sort((a,b)=>b.date.localeCompare(a.date)||a.lot.localeCompare(b.lot,'zh-TW'))}))};
    }finally{running=false;}
   };
  },
  balanceScan(asOf){
   asOf=dateValue(asOf);
   if(!asOf)throw Error('無法確認結餘截止日期。');
   const parts={in:{after:null,done:false,rows:[]},out:{after:null,done:false,rows:[]}};
   const pageSize=60,maxDocs=2400,maxRows=75000;
   let anchor=null,running=false,docsLoaded=0,rowsLoaded=0,ready=null;
   const stamp=c=>JSON.stringify([c.uid,c.groupId,c.epoch,c.network,c.revision,c.role]);
   return async ()=>{
    if(running)throw Error('正在查詢批號，請稍候。');
    running=true;
    try{
     const c=await context();assertLive(c);
     if(anchor!==null&&anchor!==stamp(c))throw Error('存取權已變更，請重新計算。');
     anchor??=stamp(c);
     if(ready)return ready;
     const batches=await Promise.all(Object.entries(parts).filter(([,p])=>!p.done).map(async([kind,p])=>{
      const first='crmLotV1_'+kind+'_0001-01-01',last='crmLotV1_'+kind+'_'+asOf;
      const docs=await readRange(c,first,last,{after:p.after,size:pageSize+1});assertLive(c);
      if(docs.length>pageSize+1)throw Error('批號讀取超出預期，未計算結餘。');
      let cursor=p.after??'',rows=[];
      const slice=docs.slice(0,pageSize);
      for(const doc of slice){
       const meta=lotDocument(doc.id);
       if(!meta||meta.kind!==kind||meta.date>asOf||doc.id<=cursor)throw Error('批號日期或順序無法確認，未計算結餘。');
       cursor=doc.id;
       if(doc.data?.deleted)continue;
       try{rows.push(...unpack(doc.id,doc.data));}
       catch{throw Error('有批號紀錄讀不到：'+meta.date+'。未用不完整資料計算結餘。');}
      }
      return {kind,cursor,rows,days:slice.length,done:docs.length<=pageSize};
     }));
     assertLive(c);
     const count=batches.reduce((n,p)=>n+p.days,0);
     const rowCount=batches.reduce((n,p)=>n+p.rows.length,0);
     if(docsLoaded+count>maxDocs||rowsLoaded+rowCount>maxRows)throw Error('資料量超過此頁的結算上限，未用不完整資料計算結餘。');
     docsLoaded+=count;rowsLoaded+=rowCount;
     for(const b of batches){
      const p=parts[b.kind];p.after=b.cursor;p.done=b.done;
      for(const row of b.rows)p.rows.push(row);
     }
     if(parts.in.done&&parts.out.done)ready={complete:true,asOf,docsLoaded,rows:lotBalances(parts.in.rows,parts.out.rows)};
     return ready||{complete:false,asOf,docsLoaded,rows:[]};
    }finally{running=false;}
   };
  },
  async saveLots(kind,input,base,lines){
   if(!Object.hasOwn(kinds,kind)||typeof mutateDay!=='function')throw Error('目前無法一次安全儲存多個 Lot。');
   const batch=createLotRows(kind,input,base,lines);
   const date=batch[0].date,id='crmLotV1_'+kind+'_'+date;
   const c=await context(true);
   const guard=kind==='out'?{id:'crmLotV1_pendingout_'+date,batchBase:base}:null;
   const attached=batch.flatMap((row,i)=>{
    const snapshot=lines[i].partSnapshot??null;
    if(!snapshot)return [];
    if(kind!=='out')throw Error('進貨不能使用出貨品號對照。');
    return [{row,snapshot}];
   });
   await mutateDay(c,id,kinds[kind].title+'｜'+date,rows=>{
    const old=rows.filter(row=>isNewEntryId(row.id,base));
    if(old.length){
     if(old.length===batch.length&&batch.every(x=>old.some(r=>same(r,x))))return null;
     throw Error('這組 Lot 先前可能已儲存或已修改。請查原紀錄，不要另建。');
    }
    return [...rows,...batch];
   },guard,attached);
   assertLive(c);return batch;
  },
  async save(kind,input,id,previous=null){
   if(!ROW_ID.test(id)||previous&&previous.id!==id)throw Error('批號識別不符。');
   if(!Object.hasOwn(kinds,kind))throw Error('未支援的批號類別。');
   const bucket=kind==='out'&&!String(input.lot??'').trim()?'pendingout':kind;
   const wasPending=kind==='out'&&previous?.lot==='';
   if(previous&&kind==='out'&&!wasPending&&bucket==='pendingout')throw Error('已登錄的批號不可改成空白；若填錯請改成正確的批號。');
   const row={id,...rowFields(bucket,input)},dayId='crmLotV1_'+bucket+'_'+row.date;
   if(previous&&previous.date!==row.date)throw Error('既有紀錄不能直接跨日搬移。請核對原日期。');
   const guard=!previous&&kind==='out'?{id:'crmLotV1_'+(bucket==='out'?'pendingout':'out')+'_'+row.date,rowId:id,...(MULTI_BASE.test(id)?{batchBase:id}:{})}:null;
   const c=await context(true),pendingTitle='出貨待補 Lot｜'+row.date,title=bucket==='pendingout'?pendingTitle:kinds[kind].title+'｜'+row.date;
   const promote=wasPending&&bucket==='out',pendingId='crmLotV1_pendingout_'+row.date;
   const saleIdentity=input.partSnapshot??null;
   const partEditCheck=previous&&kind==='out'&&(previous.product!==row.product||previous.customer!==row.customer)?{id:row.id}:null;
   if(saleIdentity&&(kind!=='out'||previous||typeof mutateDay!=='function'))throw Error('目前僅能在新增銷貨時核對客戶品號。');
   if(!promote&&typeof mutateDay==='function'){
    // Read the authoritative day once inside the transaction. Firestore
    // retries apply the same pure row operation to a newer day snapshot.
    await mutateDay(c,dayId,title,rows=>{
     if(!previous&&MULTI_BASE.test(id)&&rows.some(r=>r.id!==id&&isNewEntryId(r.id,id)))throw Error('這筆已用多個 Lot 儲存，請返回列表核對。');
     const existing=rows.find(r=>r.id===row.id);
     if(existing&&same(existing,row))return null;
     if(previous?(!existing||!same(existing,previous)):!!existing)
      throw Error('這筆紀錄已由其他成員修改，請重新查詢後再編輯。輸入內容已保留。');
     return previous?rows.map(r=>r.id===id?row:r):[...rows,row];
    },guard,saleIdentity?{row,snapshot:saleIdentity}:null,partEditCheck);
    assertLive(c);return row;
   }
   for(let attempt=0;attempt<3;attempt++){
    assertLive(c);
    const [old,prior]=await Promise.all([readDay(c,dayId),promote?readDay(c,pendingId):null]);assertLive(c);
    const rows=old?unpack(dayId,old):[],pendingRows=prior?unpack(pendingId,prior):[];
    const existing=rows.find(r=>r.id===row.id),pendingRow=pendingRows.find(r=>r.id===row.id);
    if(existing&&same(existing,row)&&!pendingRow)return row;
    if(promote?(!pendingRow||!same(pendingRow,previous)||!!existing):previous?(!existing||!same(existing,previous)):!!existing)
     throw Error('這筆紀錄已由其他成員修改，請重新查詢後再編輯。輸入內容已保留。');
    const next=previous&&!promote?rows.map(r=>r.id===id?row:r):[...rows,row];
    try{
     if(promote){
      if(typeof movePendingToOut!=='function')throw Error('目前無法安全補登批號，待補資料保留。');
      await movePendingToOut(c,{id:pendingId,version:prior.version,title:pendingTitle,content:packed('pendingout',row.date,pendingRows.filter(r=>r.id!==id))},
       {id:dayId,version:old?.version??null,title,content:packed('out',row.date,next)},partEditCheck);
     }else if(old)await updateDay(c,dayId,old.version,title,packed(bucket,row.date,next),guard);
     else await createDay(c,dayId,title,packed(bucket,row.date,next),guard);
     assertLive(c);return row;
    }catch(e){
     if(e?.code!=='NOTE_VERSION_CONFLICT'||attempt===2)throw e;
    }
   }
  },
  async remove(kind,previous){
   if(!previous||!ROW_ID.test(previous.id))throw Error('無法確認要刪除的紀錄。');
   const bucket=kind==='out'&&previous.lot===''?'pendingout':kind;
   const row={id:previous.id,...rowFields(bucket,previous)},dayId='crmLotV1_'+bucket+'_'+row.date;
   const c=await context(true),title=kinds[kind].title+'｜'+row.date;
   for(let attempt=0;attempt<3;attempt++){
    assertLive(c);const old=await readDay(c,dayId);assertLive(c);
    const rows=old?unpack(dayId,old):[],existing=rows.find(r=>r.id===row.id);
    if(!existing)return false;
    if(!same(existing,row))throw Error('此筆已由其他成員修改。請重新查詢再刪除。');
    try{
     await updateDay(c,dayId,old.version,title,packed(bucket,row.date,rows.filter(r=>r.id!==row.id)));
     assertLive(c);return true;
    }catch(e){if(e?.code!=='NOTE_VERSION_CONFLICT'||attempt===2)throw e;}
   }
  }
 };
}
export function matchingLots(rows,filter){
 if(typeof filter.by==='string'){
  if(filter.by==='pending')return rows.filter(r=>r.lot==='');
  const q=norm(filter.keyword);
  if(!q)return [...rows];
  if(filter.by==='date')return rows.filter(row=>row.date===filter.keyword);
  const keys=filter.by==='all'?(filter.out?['customer','product','lot']:['product','lot']):[filter.by];
  return rows.filter(row=>keys.some(k=>norm(row[k]).includes(q)||k==='customer'&&norm(filter.customerLabel?.(row[k])).includes(q)));
 }
 const wants=['customer','product','lot'].map(k=>[k,norm(filter[k])]);
 return rows.filter(row=>wants.every(([k,q])=>!q||norm(row[k]).includes(q)));
}
const micro=str=>{const [integer,decimal='']=str.split('.');return BigInt(integer)*1000000n+BigInt(decimal.padEnd(6,'0'));};
function decimal(n){if(n<0n)return '-'+decimal(-n);const rest=(n%1000000n).toString().padStart(6,'0').replace(/0+$/,'');return (n/1000000n).toString()+(rest?'.'+rest:'');}
export function lotTotals(rows){
 const by=new Map();
 for(const row of rows){
  const key=norm(row.product),prev=by.get(key)||{product:row.product,count:0,quantity:0n};
  prev.count++;prev.quantity+=micro(row.qty);by.set(key,prev);
 }
 return [...by.values()].sort((a,b)=>a.product.localeCompare(b.product,'zh-TW')).map(r=>({...r,quantity:decimal(r.quantity)}));
}
export function lotBalances(inbound,outbound){
 const by=new Map();
 for(const [kind,rows] of [['in',inbound],['out',outbound]]){
  for(const row of rows){
   if(!norm(row.lot))continue;
   const key=JSON.stringify([norm(row.product),norm(row.lot)]);
   if(!by.has(key))by.set(key,{product:row.product,lot:row.lot,inbound:0n,outbound:0n,shipments:[]});
   const target=by.get(key);
   target[kind==='in'?'inbound':'outbound']+=micro(row.qty);
   if(kind==='out')target.shipments.push({date:row.date,customer:row.customer,qty:row.qty});
  }
 }
 return [...by.values()].sort((a,b)=>a.product.localeCompare(b.product,'zh-TW')||a.lot.localeCompare(b.lot,'zh-TW')).map(x=>{
  const left=x.inbound-x.outbound;
  return {...x,inbound:decimal(x.inbound),outbound:decimal(x.outbound),balance:decimal(left),negative:left<0n,
   shipments:x.shipments.sort((a,b)=>b.date.localeCompare(a.date)||a.customer.localeCompare(b.customer,'zh-TW'))};
 });
}
export function searchLotBalances(rows,query){
 const q=norm(query);
 return !q?[...rows]:rows.filter(x=>[x.product,x.lot,x.supplier,x.rawSupplier].some(value=>norm(value).includes(q))||
  x.shipments.some(v=>v.date.includes(q)||norm(v.customer).includes(q)||norm(v.customerLabel).includes(q)));
}
export function mountLotJournal({root,db,today,back,canEdit,lotExport,supplierFor=()=>'',masterCandidates=()=>[],shortName=(_,value)=>shortBusinessName(value),partOptions=null,onFeedback=null,onReady=()=>{}}){
 const $=id=>root.querySelector('#'+id),el=(tag,label)=>{const n=document.createElement(tag);if(label!==undefined)n.textContent=label;return n;};
 let kind='in',generation=0,rows=[],unsent=null,resolved=null,loading=false,saving=false,dirty=false,active=false;
 const start=$('lotFrom'),end=$('lotTo'),form=$('lotForm'),records=$('lotRows'),state=$('lotStatus');
 let inBalance=false,balanceScan=null,balanceRows=null,balanceDetail=null,balancePage=0,shipmentPage=0,appliedBalanceQuery='',balanceTicket=0,balanceBusy=false,balanceFocus=null;
 const field=id=>$(id).value.trim(),say=(t,kind='')=>{
   const routine=/^已一次儲存 [0-9]+ 列品號／Lot。$/.test(t)||t==='查詢完成。'||t==='此筆已不存在。'||t==='已刪除此筆批號。'||t==='已儲存批號紀錄。';
  if(onFeedback&&(routine||kind==='important')){state.textContent='';onFeedback(t,{transient:routine&&kind!=='important'});return;}
  state.textContent=t;state.classList.toggle('lot-routine',routine);
 };
 const selector=$('lotFilterField'),keyword=$('lotFilterValue'),range=$('lotRange'),rangeFields=$('lotRangeFields'),pager=$('lotPager');
 const filter=()=>({by:selector.value,keyword:keyword.value.trim(),out:kind==='out',customerLabel:c=>shortName('customer',c)});
 let loadedRange=null,observedTicket=null;
 const queryDays=()=>selector.value==='date'&&keyword.value?[keyword.value,keyword.value]:[start.value,end.value];
 let returnFocus=null, batchAttempt=null;
 function renderFilter(){
  const day=selector.value==='date', out=kind==='out', previous=keyword.type;
  keyword.disabled=selector.value==='pending';
  keyword.type=day?'date':'search';if(previous!==keyword.type)keyword.value='';
  keyword.placeholder=({product:'輸入品號',lot:'輸入 Lot No',customer:'輸入客戶'})[selector.value]||(out?'客戶、品號或 Lot No':'品號或 Lot No');
  $('lotFilterLabel').textContent=day?kinds[kind].date:'關鍵字';
  range.hidden=day;rangeFields.hidden=day||!range.open;
  const short=value=>value.slice(5).replace('-','/');
  $('lotRangeSummary').textContent=!dateValue(start.value)||!dateValue(end.value)?'查詢日期區間':start.value.slice(0,4)!==end.value.slice(0,4)
   ?'日期區間：'+start.value+' ～ '+end.value:'日期區間：'+short(start.value)+' ～ '+short(end.value);
 }
 let driveStage=null,driveRevision=0,driveSending=false,exportable=false;
 const drivePanel=$('lotDriveExport'),mayExport=()=>!!(drivePanel&&lotExport?.allowed()&&active&&!inBalance&&kind==='out'&&exportable&&!loading);
 const exportMarks=new Map(),markKey=row=>row.date+'|'+row.id;let markRevision=0,markBusy=false,markPageInFlight='',nextMarkPage='';
 const showMarks=()=>typeof lotExport?.statusSend==='function'&&kind==='out';
 function stopMarks(){markRevision++;markBusy=false;markPageInFlight='';nextMarkPage='';const refresh=$('lotDriveCheckMarks');if(refresh)refresh.disabled=false;if($('lotDriveMarksStatus'))$('lotDriveMarksStatus').textContent='';}
 function resetMarks(){stopMarks();exportMarks.clear();}
 let visibleMarks=new Map();
 function refreshVisibleMarks(){
  for(const [key,node] of visibleMarks)paintMark(node,exportMarks.get(key));
 }
 function paintMark(node,mark){
  const map={exported:'已匯出',changed:'已修改，待重匯',missing:'未匯出',unknown:'尚未確認'};
  node.textContent=map[mark?.status]||'尚未確認';node.dataset.status=mark?.status||'unknown';
  if(mark?.at&&Number.isFinite(Date.parse(mark.at)))node.title='最近匯出：'+new Date(mark.at).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'});
  else node.removeAttribute('title');
 }
 const exportRows=(list)=>list.filter(row=>!!String(row.lot??'').trim());
 const markPageKey=()=>JSON.stringify([$('lotPage').dataset.index||'0',filter()]);
 function refreshMarks(){
  if(!showMarks()||!mayExport())return;
  const pageKey=markPageKey();
  if(markBusy){nextMarkPage=pageKey===markPageInFlight?'':pageKey;return;}
  const hits=matchingLots(rows,filter()),page=Number($('lotPage').dataset.index||0);
  const batch=exportRows(hits.slice(page*50,(page+1)*50));if(!batch.length)return;
  const ticket=++markRevision,gid=lotExport.groupId(),live=()=>mayExport()&&markRevision===ticket&&lotExport.groupId()===gid;
  const status=$('lotDriveMarksStatus');markBusy=true;markPageInFlight=pageKey;$('lotDriveCheckMarks').disabled=true;
  status.textContent='正在核對這一頁的匯出標記…';
  void getSalesLotMarks(batch,{groupId:gid,statusSend:lotExport.statusSend,contextValid:live}).then(marks=>{
   if(!live())return;
   for(const mark of marks)exportMarks.set(markKey(mark),mark);
   status.textContent=marks.some(m=>m.status==='unknown')?'部分標記未能確認，請勿把它當作未匯出。':'';
   refreshVisibleMarks();
  }).catch(()=>{if(live())status.textContent='暫時無法核對匯出標記。'}).finally(()=>{
   if(markRevision!==ticket)return;
   const queued=nextMarkPage;nextMarkPage='';markPageInFlight='';markBusy=false;$('lotDriveCheckMarks').disabled=false;
   if(queued&&queued===markPageKey())refreshMarks();
  });
 }

 function resetDrive(){
  if(!drivePanel)return;driveRevision++;driveStage=null;
  $('lotDriveRows').replaceChildren();$('lotDriveRows').hidden=true;$('lotDriveConfirm').hidden=true;$('lotDriveCancel').hidden=true;$('lotDriveStatus').textContent='';
  drivePanel.hidden=!mayExport();if($('lotDriveCheckMarks')){$('lotDriveCheckMarks').hidden=!showMarks();$('lotDriveCheckMarks').disabled=markBusy;}
 }
 if(drivePanel){
  if($('lotDriveCheckMarks'))$('lotDriveCheckMarks').onclick=refreshMarks;
  $('lotDriveCancel').onclick=resetDrive;
  $('lotDrivePreview').onclick=async()=>{
   if(!mayExport()||driveSending)return;resetDrive();const rev=driveRevision;
   try{
    const matched=matchingLots(rows,filter()),ready=exportRows(matched);
    if(!ready.length)throw Error('這批都是待補 Lot，沒有資料可匯出。');
    const staged=await stageSalesLotExport(ready);
    if(!mayExport()||rev!==driveRevision)return;
    driveStage=staged;
    const list=$('lotDriveRows');for(const row of staged.preview)list.append(el('li',[row.date,shortName('customer',row.customer),row.product,row.qty,row.lot].join('｜')));
    list.hidden=false;$('lotDriveConfirm').hidden=false;$('lotDriveCancel').hidden=false;
    $('lotDriveStatus').textContent='核對 '+staged.preview.length+' 筆，按銷貨日期分成 '+staged.files.length+' 份 CSV。'+(matched.length>ready.length?'已排除 '+(matched.length-ready.length)+' 筆待補 Lot。':'')+'確認後才會送到公司 Drive。';
   }catch(e){if(rev===driveRevision)$('lotDriveStatus').textContent=e.message||'目前無法匯出。';}
  };
  $('lotDriveConfirm').onclick=async()=>{
   if(!mayExport()||driveSending||!driveStage)return;
   const rev=driveRevision,gid=lotExport.groupId(),stage=driveStage;
   const contextValid=()=>mayExport()&&rev===driveRevision&&gid===lotExport.groupId();
   driveSending=true;$('lotDriveConfirm').disabled=true;
   try{
    const result=await confirmSalesLotExport(stage,{authorizedSend:p=>lotExport.send(p,contextValid),contextValid,groupId:gid});
    if(contextValid()){if(showMarks()){stopMarks();for(const r of stage.preview)exportMarks.set(markKey(r),{status:'exported'});refreshVisibleMarks();}resetDrive();$('lotDriveStatus').textContent='已送到待補登 Lot：'+result.rows+' 筆、'+result.files+' 份；尚未寫入 ERP。';}
   }catch(e){if(contextValid()){$('lotDriveStatus').textContent=({LOT_SOURCE_CHANGED:'有紀錄已變更，請重新查詢後再次核對。',LOT_EXPORT_FORBIDDEN:'只有鴻繽記事簿的有效成員能匯出。',LOT_FOLDER_NOT_PRIVATE:'目標資料夾權限已變更，沒有匯出。',LOT_UNCONFIRMED_LIMIT:'有未確認的匯出，請先由管理員核對。',LOGIN_REQUIRED:'登入已到期，請重新登入再匯出。'}[e?.message]||'匯出未確認，請先至 Drive 核對，不要重複送出。');$('lotDriveConfirm').hidden=true;}}
   finally{driveSending=false;$('lotDriveConfirm').disabled=false;}
  };
 }

 const button=(name,fn)=>{const b=el('button',name);b.type='button';b.className='alt';b.onclick=()=>fn(b);return b;};
 function display(){
  const hits=matchingLots(rows,filter()),out=kind==='out';
  visibleMarks.clear();records.replaceChildren();
  const pending=out?hits.filter(r=>r.lot==='').length:0;
  $('lotCount').textContent=hits.length+' 筆符合｜已讀 '+rows.length+' 筆'+(pending?'｜待補 Lot '+pending+' 筆':'');
  const stats=$('lotTotals');stats.replaceChildren();
  for(const x of lotTotals(hits)){const r=el('li');r.append(el('strong',x.product),document.createTextNode('｜'+x.count+' 筆｜合計 '+x.quantity));stats.append(r);}
  pager.hidden=hits.length<=50;
  if(!hits.length){$('lotPage').textContent='';$('lotPrev').disabled=$('lotNext').disabled=true;records.append(el('p',rows.length?'沒有符合條件的批號。':'這段日期沒有紀錄。'));return;}
  const t=el('table'),head=el('thead'),tr=el('tr'),body=el('tbody');
  t.setAttribute('role','table');head.setAttribute('role','rowgroup');tr.setAttribute('role','row');body.setAttribute('role','rowgroup');
  const names=[kinds[kind].date,...(out?['客戶']:[]),'品號','數量','Lot No',...(canEdit()?['操作']:[])];
  for(const name of names){const th=el('th',name);th.scope='col';th.setAttribute('role','columnheader');tr.append(th);}head.append(tr);
  // Keep the browser responsive. Statistics cover every matching row, not just this page.
  let page=Math.min(Number($('lotPage').dataset.index||0),Math.ceil(hits.length/50)-1);
  $('lotPage').dataset.index=page;$('lotPage').textContent='第 '+(page+1)+'／'+Math.ceil(hits.length/50)+' 頁';
  $('lotPrev').disabled=page<=0;$('lotNext').disabled=(page+1)*50>=hits.length;
  for(const row of hits.slice(page*50,(page+1)*50)){
   const line=el('tr');line.setAttribute('role','row');
   const cell=(key,val)=>{const n=el('td',val);n.dataset.col=key;n.setAttribute('role','cell');return n;};
   for(const k of ['date',...(out?['customer']:[]),'product','qty']){
    const column=cell(k,k==='customer'?shortName('customer',row[k]):row[k]);
    if(k==='product'&&out&&hasPartUI&&typeof db.saleIdentity==='function'){
     const detail=el('span');detail.className='lot-part-details';detail.hidden=true;
     const check=button(row[k],async()=>{
      if(!detail.hidden){detail.hidden=true;check.setAttribute('aria-expanded','false');return;}
      const token=generation;detail.hidden=false;check.setAttribute('aria-expanded','true');detail.textContent='讀取別名…';
      try{
       const found=await db.saleIdentity(row);
       if(!active||token!==generation||!detail.isConnected)return;
       detail.textContent=found?[found.customerPart?'客戶品號 '+found.customerPart:'',found.deliveryUnit].filter(Boolean).join('｜'):'這筆未有客戶品號或課別快照';
      }catch{if(detail.isConnected&&token===generation)detail.textContent='目前無法核對別名。';}
     });
     check.className='lot-record-part';check.title='查看銷貨品號與課別';check.setAttribute('aria-expanded','false');
     column.replaceChildren(check,detail);
    }
    line.append(column);
   }
   const lotCell=cell('lot');lotCell.append(el('div',row.lot||'待補 Lot'));
   if(showMarks()&&row.lot){const status=el('span');status.className='lot-export-mark';visibleMarks.set(markKey(row),status);paintMark(status,exportMarks.get(markKey(row)));lotCell.append(status);}line.append(lotCell);
   if(canEdit()){const q=cell('actions');q.append(button('編輯',trigger=>openForm(row,trigger)));line.append(q);}body.append(line);
  }
  t.append(head,body);records.append(t);
 }
 function clearResults(){loadedRange=null;pager.hidden=true;exportable=false;resetMarks();resetDrive();rows=[];visibleMarks.clear();records.replaceChildren();$('lotTotals').replaceChildren();$('lotCount').textContent='尚未查詢';$('lotPage').textContent='';$('lotPage').dataset.index=0;$('lotPrev').disabled=$('lotNext').disabled=true;}
 function canDiscard(){return !dirty||confirm('這筆批號紀錄尚未儲存。確定離開輸入畫面？');}
 let catalog=null,catalogIndex=new Map(),catalogScan=null,catalogBusy=false,catalogStep=0,catalogAttempted=false,catalogError=false,selectedLot=null,selectedCustomer=null;
 const maySuggest=()=>active&&!inBalance&&!form.hidden&&!saving&&canEdit();
 const lotField=$('lotNumber'),productField=$('lotProduct'),customerField=$('lotCustomer');
 const partBox=$('lotPartTools'),partFields=$('lotPartFields'),partOpen=$('lotOpenPart'),partUnit=$('lotDeliveryUnit'),partTerm=$('lotAliasKeyword'),partChoices=$('lotAliasChoices'),partHint=$('lotPartHint');
 const hasPartUI=Boolean(partOptions&&partBox&&partFields&&partOpen&&partUnit&&partTerm&&partChoices&&partHint);
 let partEpoch=0,partData=null,chosenPart=null;
 const fullCustomer=()=>selectedCustomer?.display===customerField.value?selectedCustomer.full:customerField.value.trim();
 function resetPartChoice(){
  ++partEpoch;partData=chosenPart=null;if(!hasPartUI)return;partFields.hidden=true;partChoices.replaceChildren();partUnit.replaceChildren();partTerm.value='';partHint.textContent='';partOpen.disabled=false;
 }
 function paintPartChoices(){
  partChoices.replaceChildren();
  if(!partData)return;
  const unit=partData.state.units.find(x=>x.id===partUnit.value);
  const order=unit?[unit.id,...unit.parentId?[unit.parentId]:[],null]:[null];
  const key=candidateKey(partTerm.value),used=new Set();
  for(const level of order)for(const link of partData.state.parts){
   const alias=candidateKey(link.customerPart);
   if(link.unitId!==level||used.has(alias))continue;
   used.add(alias);
   if(key&&!candidateKey(link.customerPart+' '+link.internalCode).includes(key))continue;
   if(partChoices.childNodes.length>=14)return;
   partChoices.append(button(link.customerPart+' → '+link.internalCode,()=>{
    if(!partData||!maySuggest()||partData.full!==fullCustomer())return;
    const existing=productField.value.trim();
    if(existing&&existing!==link.internalCode&&!confirm('將內部品號由「'+existing+'」改為「'+link.internalCode+'」？原選批號會清空。'))return;
    if(existing!==link.internalCode){productField.value=link.internalCode;lotField.value='';selectedLot=null;refreshLotCues();}
    chosenPart=link;dirty=true;partHint.textContent='已套用客戶品號 '+link.customerPart+'；批號依內部品號 '+link.internalCode+'。';
    lotField.focus({preventScroll:true});
   }));
  }
  if(!partChoices.childNodes.length&&!chosenPart)partHint.textContent=key?'找不到符合的比對，可照原流程手填。':'此客戶／課別尚無對照，可照原流程手填。';
 }
 if(hasPartUI)partOpen.onclick=async()=>{
  if(!partOptions||!maySuggest()||kind!=='out'||resolved)return;
  if(!partFields.hidden){partFields.hidden=true;return;}
  if(!fullCustomer()){say('請先選主客戶，再讀取品號或課別。');customerField.focus();return;}
  partFields.hidden=false;
  if(partData&&partData.full===fullCustomer()){paintPartChoices();return;}
  const t=++partEpoch,full=fullCustomer();partOpen.disabled=true;partHint.textContent='正在核對課別和品號…';
  try{
   const result=await partOptions(full);
   if(t!==partEpoch||!maySuggest()||fullCustomer()!==full)return;
   partData={...result,full};partHint.textContent='';
   const label=el('option','未指定課別／廠區');label.value='';partUnit.replaceChildren(label);
   for(const u of result.state.units){const parent=result.state.units.find(x=>x.id===u.parentId);const option=el('option',parent?parent.name+'｜'+u.name:u.name);option.value=u.id;partUnit.append(option);}
   paintPartChoices();
  }catch(err){if(t===partEpoch)partHint.textContent=err?.message||'目前無法核對，仍可手填原表單。';}
  finally{if(t===partEpoch)partOpen.disabled=false;}
 };
 if(hasPartUI){partUnit.onchange=()=>{chosenPart=null;dirty=true;partHint.textContent='';paintPartChoices();};
 partTerm.oninput=paintPartChoices;}
 function selectedSaleIdentity(input){
  if(kind!=='out'||resolved||!partData||partData.full!==input.customer)return null;
  const unit=partData.state.units.find(x=>x.id===partUnit.value)||null;
  if(chosenPart&&chosenPart.internalCode===input.product){
   return freezeSaleLabels({customerId:partData.customer.id,customerName:input.customer,unit,link:chosenPart});
  }
  if(!unit)return null;
  return {customerId:partData.customer.id,customerName:input.customer,unitId:unit.id,deliveryUnit:unit.name,locationId:unit.parentId??null,
   itemId:null,internalCode:input.product,customerPart:'',vendorPart:'',linkId:null,linkRev:null};
 }

 const candidateStatus=$('lotCandidateStatus'),candidateMore=$('lotCandidateMore');
 const salesCandidateDock=id=>()=>kind==='out'?($(id)||$('lotCandidateDock')):null;
 const qtyField=$('lotQty'), qtyPanel=$('lotCandidateQtyTools'), qtyStatus=$('lotCandidateQtyStatus'), qtyRefresh=$('lotCandidateQtyRefresh');
 const saleSteps=[productField,customerField,lotField,qtyField];
 const toNextSaleField=field=>{
  if(!maySuggest()||kind!=='out')return;
  const next=saleSteps[saleSteps.indexOf(field)+1];
  if(next){next.focus();return;}
  // The last Return dismisses the keyboard; only the explicit button saves.
  qtyField.blur();
 };
 const qtyFreshMs=60000,qtyScopeKey=(product,lot)=>JSON.stringify([candidateKey(product),candidateKey(lot)]);
 let qtyAccess=0,qtyJob=null,qtyIndex=null,qtyConfirmed=0,qtyTime=0,qtyOnDate='',qtyAutoThisForm=false,qtyShow=false,qtyError=false,qtyMore=false;
 const qtyStillFresh=()=>!!qtyIndex&&qtyOnDate===today()&&Date.now()>=qtyConfirmed&&Date.now()-qtyConfirmed<qtyFreshMs;
 function syncQtyStatus(){
  const visible=maySuggest()&&kind==='out'&&qtyShow;
  const text=qtyJob?.busy?'正在核對剩餘量…':qtyError?'剩餘量暫時無法確認。':qtyMore?'仍有較早紀錄，核對完整後才顯示餘量。':
    qtyStillFresh()?'':'尚未確認目前剩餘量。';
  qtyPanel.hidden=!visible||!text;
  if(qtyStatus.textContent!==text)qtyStatus.textContent=text;
  qtyRefresh.hidden=!visible||!!qtyJob?.busy||qtyStillFresh();
  qtyRefresh.textContent=qtyMore?'續查剩餘量':'重查剩餘量';
 }
 function clearQtyBalance(){
  qtyAccess++;qtyJob=null;qtyIndex=null;qtyConfirmed=0;qtyTime=0;qtyOnDate='';qtyAutoThisForm=qtyShow=qtyError=qtyMore=false;syncQtyStatus();
 }
 async function loadQtyBalance(explicit=false,product=productField.value){
  if(kind!=='out'||!maySuggest()||!candidateKey(product))return;
  qtyShow=true;
  if(!explicit){if(qtyAutoThisForm){syncQtyStatus();return;}qtyAutoThisForm=true;}
  if(qtyJob?.busy||!explicit&&(qtyStillFresh()||qtyJob||qtyError)){syncQtyStatus();return;}
  const day=today();
  if(!qtyJob||qtyJob.day!==day){
   qtyError=qtyMore=false;qtyJob={day,scan:db.balanceScan(day),busy:false};qtyIndex=null;
  }
  const job=qtyJob,ticket=qtyAccess;job.busy=true;syncQtyStatus();refreshLotCues();
  try{
   // One bounded batch per visit/refresh. For long histories, only an explicit
   // continuation reads another page; typing different SKUs performs no scans.
   const result=await job.scan();
   if(job!==qtyJob||ticket!==qtyAccess)return;
   if(result.complete){
    qtyIndex=new Map(result.rows.map(row=>[qtyScopeKey(row.product,row.lot),{balance:row.balance,inbound:row.inbound,negative:row.negative}]));
    qtyConfirmed=Date.now();qtyTime=qtyConfirmed;qtyOnDate=day;qtyMore=false;
   }else qtyMore=true;
  }catch{
   if(job===qtyJob&&ticket===qtyAccess){qtyIndex=null;qtyError=true;qtyMore=false;}
  }finally{
   if(job===qtyJob&&ticket===qtyAccess){
    job.busy=false;
    if(qtyIndex||qtyError)qtyJob=null;
    syncQtyStatus();refreshLotCues();
   }
  }
 }
 function quantityLabel(product,lot){
  if(!qtyIndex||qtyOnDate!==today())return '餘量未確認';
  const row=qtyIndex.get(qtyScopeKey(product,lot));if(!row||row.inbound==='0')return '餘量未確認';
  const count=row.balance;
  if(qtyStillFresh())return row.negative?'帳面差額 '+count+'（待核）':'剩餘 '+count;
  const at=new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(qtyTime);
  return '上次 '+at+' 餘 '+count;
 }
 qtyRefresh.onclick=()=>void loadQtyBalance(true);
 function syncCatalogStatus(){
  const visible=maySuggest()&&kind==='out';
  const text=catalogBusy?'正在讀取進貨候選…':catalogError?'進貨候選暫時讀不到。可手填或重試。':
   catalog?.unreadable?'有 '+catalog.unreadable+' 天的進貨紀錄格式異常；仍可選其他已讀候選。':
   catalog&&!catalog.complete?'可續讀較早的進貨紀錄。':'';
  $('lotCandidateTools').hidden=!visible||!(catalogBusy||catalogError||catalog&&!catalog.complete||catalog?.unreadable);
  if(candidateStatus.textContent!==text)candidateStatus.textContent=text;
  candidateMore.hidden=!visible||catalogBusy||!(catalogError||catalog&&!catalog.complete);
  candidateMore.disabled=catalogBusy;
  candidateMore.textContent=catalogError?'重讀進貨候選':'載入其餘候選';
 }
 function resetCatalog(){catalogStep++;catalogBusy=false;catalogAttempted=false;catalogError=false;catalog=null;catalogScan=null;catalogIndex=new Map();syncCatalogStatus();}
 async function loadCatalog(force=false){
  if(kind!=='out'||!maySuggest()||catalogBusy||(!force&&catalogAttempted)||catalog?.complete&&!catalogError)return;
  catalogAttempted=true;catalogError=false;
  const ticket=++catalogStep;catalogBusy=true;syncCatalogStatus();
  try{
   if(!catalogScan)catalogScan=db.inboundCatalogScan(today());
   // This scan belongs to the current authorized Lot view, not one form.
   // Closing the first form while it loads must not strand the next form.
   const rows=await catalogScan();if(ticket!==catalogStep)return;
   catalog=rows;catalogIndex=new Map(rows.products.map(p=>[candidateKey(p.product),p]));
  }catch(e){
   if(ticket!==catalogStep)return;catalog=null;catalogScan=null;catalogIndex.clear();catalogError=true;
  }finally{if(ticket===catalogStep){catalogBusy=false;syncCatalogStatus();productCombo.refresh();refreshLotCues();}}
 }
 function catalogHint(defaultHint){
  if(catalogBusy)return '讀取中，仍可手填。';
  if(catalogError)return ''; // Inline status and retry are already shown below the fields.
  return catalog&&!catalog.complete?'如無符合項目，可載入較早的進貨紀錄。':defaultHint;
 }
 const emptyHint=(data,what)=>data.rows?.length?data:{...data,hint:catalogHint(what)};
 const productCombo=attachRelatedCandidates(productField,{dock:salesCandidateDock('lotProductDock'),bounded:true,preferUp:true,enabled:maySuggest,toggleLabel:'顯示進貨品號候選',
  onOpen:()=>{if(kind==='out')void loadCatalog();},afterPick:()=>toNextSaleField(productField),
  lookup:q=>{if(kind==='in')return rankedCandidates(masterCandidates('product',q),q);
   return emptyHint(rankedCandidates([...catalogIndex.values()].map(p=>({value:p.product})),q),'無符合的進貨品號，可直接手填。');
  }});
 const lotCombo=attachRelatedCandidates(lotField,{dock:salesCandidateDock('lotCandidateDock'),bounded:true,enabled:()=>maySuggest()&&kind==='out',toggleLabel:'顯示此品號的批號候選',
  onOpen:()=>{void loadCatalog();void loadQtyBalance();},afterPick:()=>toNextSaleField(lotField),
  onPick:item=>{selectedLot={product:candidateKey(productField.value),value:item.value};},
  lookup:lotLookup});
 function lotLookup(q,product=productField.value){
  if(!candidateKey(product))return {rows:[],hint:'先填或選品號，再查對應批號。'};
  const p=catalogIndex.get(candidateKey(product));
  return emptyHint(rankedCandidates(p?.lots.map(x=>({value:x.lot,label:x.lot+'｜'+quantityLabel(p.product,x.lot)+'｜進貨 '+x.date}))||[],q),'無符合的進貨批號，可直接手填。');
 }
 const extraArea=$('lotExtraRows'),multiTools=$('lotMultiTools'),moreLot=$('lotMore'),sumLot=$('lotMultiSum'),extraLotRows=[];
 function updateLotSum(){
  if(!sumLot||!moreLot)return;
  moreLot.disabled=saving||extraLotRows.length>=MAX_LOTS-1;
  if(!extraLotRows.length){sumLot.textContent='';return;}
  const products=new Set([productField,...extraLotRows.map(x=>x.product)].map(x=>candidateKey(x.value)).filter(Boolean));
  if(products.size>1){sumLot.textContent=products.size+' 個品號・'+(1+extraLotRows.length)+' 列';return;}
  let total=0n,complete=0;
  for(const qty of [qtyField,...extraLotRows.map(x=>x.qty)])try{total+=micro(quantity(qty.value));complete++;}catch{}
  sumLot.textContent=complete?'合計 '+decimal(total):'';
 }
 function deleteExtraLotRows(){
  for(const x of extraLotRows){x.combo?.dispose();x.productCue?.dispose();}
  extraLotRows.length=0;extraArea?.replaceChildren();updateLotSum();
 }
 function addExtraLot(){
  if(!extraArea||saving||resolved||!maySuggest()||extraLotRows.length>=MAX_LOTS-1)return;
  const group=el('div'),lotBox=el('div'),prodBox=el('div'),prodLabel=el('label',kinds[kind].product),label=el('label','Lot No'),qtyLabel=el('label','數量'),product=el('input'),lot=el('input'),qty=el('input'),dock=el('div'),prodDock=el('div'),remove=el('button','移除');
  group.className='lot-extra-row';const suffix=String(crypto.randomUUID());
  product.id='lotProductLine_'+suffix;prodLabel.htmlFor=product.id;
  product.type='text';product.maxLength=100;product.required=true;product.autocomplete='off';product.enterKeyHint='next';
  product.value=extraLotRows.at(-1)?.product.value.trim()||productField.value.trim();
  lot.id='lotLine_'+suffix;qty.id='lotQuantity_'+suffix;label.htmlFor=lot.id;qtyLabel.htmlFor=qty.id;
  lot.type='text';lot.maxLength=120;lot.required=true;lot.autocomplete='off';lot.enterKeyHint='next';
  qty.type='text';qty.inputMode='decimal';qty.maxLength=16;qty.required=true;qty.enterKeyHint='done';
  dock.className='lot-anchored-dock';dock.hidden=true;remove.type='button';remove.className='alt';
  prodBox.className='lot-extra-product';prodDock.className='lot-anchored-dock';prodDock.hidden=true;
  prodBox.append(prodLabel,product,prodDock);lotBox.append(label,lot,dock);qtyLabel.append(qty);group.append(prodBox,remove,lotBox,qtyLabel);extraArea.append(group);
  const entry={group,product,lot,qty,selected:null,combo:null,productCue:null};
  function changeRowProduct(){
   if(entry.selected&&candidateKey(product.value)!==entry.selected.product&&lot.value===entry.selected.value)lot.value='';
   entry.selected=null;entry.combo?.close();dirty=true;
  }
  entry.productCue=attachRelatedCandidates(product,{dock:()=>prodDock,bounded:true,preferUp:true,enabled:()=>maySuggest()&&group.isConnected,
   toggleLabel:'顯示此列品號候選',onOpen:()=>{if(kind==='out')void loadCatalog();},onPick:changeRowProduct,afterPick:()=>lot.focus(),
   lookup:q=>kind==='in'?rankedCandidates(masterCandidates('product',q),q):emptyHint(rankedCandidates([...catalogIndex.values()].map(p=>({value:p.product})),q),'無符合的進貨品號，可直接手填。')});
  product.addEventListener('input',changeRowProduct);
  product.addEventListener('keydown',e=>{if(!e.defaultPrevented&&e.key==='Enter'&&!e.isComposing&&e.keyCode!==229){e.preventDefault();lot.focus();}});
  entry.combo=attachRelatedCandidates(lot,{dock:()=>dock,bounded:true,enabled:()=>maySuggest()&&kind==='out'&&group.isConnected,toggleLabel:'顯示此列批號候選',
    onOpen:()=>{void loadCatalog();void loadQtyBalance(false,product.value);},afterPick:()=>qty.focus(),
    onPick:item=>{entry.selected={product:candidateKey(product.value),value:item.value};dirty=true;},
    lookup:q=>lotLookup(q,product.value)});
  lot.addEventListener('input',()=>{entry.selected=null;});lot.addEventListener('keydown',e=>{if(!e.defaultPrevented&&e.key==='Enter'&&!e.isComposing&&e.keyCode!==229){e.preventDefault();qty.focus();}});
  qty.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229){e.preventDefault();qty.blur();}});
  remove.onclick=()=>{if(saving)return;entry.combo.dispose();entry.productCue.dispose();const i=extraLotRows.indexOf(entry);if(i>=0)extraLotRows.splice(i,1);group.remove();dirty=true;updateLotSum();moreLot.focus();};
  extraLotRows.push(entry);dirty=true;updateLotSum();product.focus({preventScroll:false});product.select();
 }
 const refreshLotCues=()=>{lotCombo.refresh();for(const x of extraLotRows){x.combo.refresh();x.productCue.refresh();}};
 if(moreLot)moreLot.onclick=addExtraLot;
 function setCustomer(value){
  const full=String(value||'').trim(),display=shortName('customer',full);
  selectedCustomer=full&&display?{full,display}:null;customerField.value=display||full;
 }
 const customerCombo=attachRelatedCandidates(customerField,{dock:salesCandidateDock('lotCustomerDock'),bounded:true,preferUp:true,enabled:()=>maySuggest()&&kind==='out',lookup:q=>rankedCandidates(masterCandidates('customer',q),q),onPick:item=>setCustomer(item.value),afterPick:()=>toNextSaleField(customerField)});
 for(const fld of saleSteps){
  fld.addEventListener('keydown',event=>{
   if(event.defaultPrevented||event.key!=='Enter'||event.isComposing||event.keyCode===229||!maySuggest()||kind!=='out')return;
   event.preventDefault();
   if(fld.value.trim()||fld===lotField)toNextSaleField(fld);
  });
 }
 form.addEventListener('keydown',event=>{
  if(!event.defaultPrevented&&kind==='out'&&event.key==='Enter'&&event.target.tagName==='INPUT'&&!event.isComposing)event.preventDefault();
 });
 customerField.addEventListener('input',()=>{if(selectedCustomer&&customerField.value!==selectedCustomer.display)selectedCustomer=null;if(partData&&partData.full!==fullCustomer())resetPartChoice();});
 productField.addEventListener('input',()=>{
  if(chosenPart&&chosenPart.internalCode!==productField.value)chosenPart=null;
  if(selectedLot&&candidateKey(productField.value)!==selectedLot.product){
   if(lotField.value===selectedLot.value)lotField.value='';
   selectedLot=null;
  }
  lotCombo.close();
 });
 lotField.addEventListener('input',()=>{selectedLot=null;});
 candidateMore.onclick=()=>void loadCatalog(true);
 function closeForm({restore=false}={}){
  const trigger=returnFocus;returnFocus=null;
  form.hidden=true;form.reset();batchAttempt=null;deleteExtraLotRows();if(multiTools)multiTools.hidden=true;resetPartChoice();if(hasPartUI)partBox.hidden=true;dirty=false;unsent=null;resolved=null;selectedLot=null;selectedCustomer=null;productCombo.close();lotCombo.close();customerCombo.close();qtyAutoThisForm=qtyShow=false;syncQtyStatus();syncCatalogStatus();
  root.classList.remove('lot-form-open');$('lotBack').textContent='‹ 返回記事';
  if(restore){say('');(trigger?.isConnected?trigger:$('lotAdd')).focus({preventScroll:true});}
 }
 function openForm(row,trigger){
  if(!canEdit()||saving||!canDiscard())return;
  returnFocus=trigger;resetDrive();say('');root.classList.add('lot-form-open');$('lotBack').textContent='‹ 返回列表';
  form.hidden=false;form.reset();deleteExtraLotRows();if(multiTools)multiTools.hidden=!!row||typeof db.saveLots!=='function';resetPartChoice();dirty=false;resolved=row||null;if(hasPartUI)partBox.hidden=kind!=='out'||!!row;unsent=row?.id||crypto.randomUUID();
  $('lotDate').value=row?.date||today();$('lotDate').readOnly=!!row;
  $('lotProduct').value=row?.product||'';setCustomer(row?.customer||'');
  $('lotQty').value=row?.qty||'';$('lotNumber').value=row?.lot||'';
  $('lotFormTitle').textContent=row?'編輯批號紀錄':'新增'+kinds[kind].title;
  $('lotDelete').hidden=!row;$('lotDelete').disabled=false;
  for(const fld of saleSteps){if(kind==='out')fld.setAttribute('enterkeyhint',fld===qtyField?'done':'next');else fld.removeAttribute('enterkeyhint');}
  syncQtyStatus();syncCatalogStatus();productCombo.refresh();refreshLotCues();customerCombo.refresh();$('lotProduct').focus({preventScroll:true});if(kind==='out')void loadCatalog();
 }
 async function search({keepPage=false,preserveRows=false,quiet=false}={}){
  if(!active||inBalance||saving||!form.hidden)return;
  if(selector.value==='date'&&!keyword.value){say('請先選擇日期，再按「查詢」。');return;}
  const page=keepPage?$('lotPage').dataset.index||'0':'0',[from,to]=queryDays();
  const g=++generation;loading=true;if(!preserveRows)clearResults();$('lotFind').disabled=true;
  if(!quiet)say('');
  const statusTimer=setTimeout(()=>{if(active&&g===generation&&form.hidden&&!quiet)say('正在從伺服器查詢…');},280);
  try{
   const result=await db.find(kind,from,to);if(!active||g!==generation)return;$('lotPage').dataset.index=page;
   loadedRange={kind,from,to,unreadable:new Set(result.unreadable)};
   rows=result.rows;exportable=!result.unreadable.length&&exportRows(rows).length>0;display();
   if(form.hidden&&(result.unreadable.length||!quiet))say(result.unreadable.length?'部分日期格式異常，未列入統計：'+result.unreadable.join('、'):'查詢完成。');
  }catch(e){if(active&&g===generation&&form.hidden)say(quiet?'紀錄已儲存，列表未能重讀；可按查詢再確認。':e.message||'讀取失敗，請重試。');}
  finally{clearTimeout(statusTimer);if(g===generation){loading=false;$('lotFind').disabled=false;resetDrive();if(form.hidden)refreshMarks();}}
 }
 async function refreshObserved(itemIds,stillCurrent){
  const anchor=loadedRange,g=generation;
  const stable=()=>{
   const [from,to]=queryDays();
   return active&&!root.hidden&&!inBalance&&!loading&&!saving&&!driveSending&&!driveStage&&!markBusy&&form.hidden&&
     !range.open&&!rangeFields.contains(document.activeElement)&&document.activeElement!==keyword&&document.activeElement!==selector&&
     anchor===loadedRange&&kind===anchor?.kind&&from===anchor?.from&&to===anchor?.to&&g===generation&&stillCurrent();
  };
  if(observedTicket||!stable())return false;
  const days=new Set();
  for(const id of itemIds){
   const day=lotDocument(id);
   if(day&&(day.kind===kind||kind==='out'&&day.kind==='pendingout')&&day.date>=anchor.from&&day.date<=anchor.to)days.add(day.date);
  }
  // A burst stays on the manual/normal search path; never fan out by date.
  if(!days.size||days.size>2)return false;
  const ticket={};observedTicket=ticket;
  try{
   const changes=[];
   for(const date of days){
    if(!stable())return false;
    const result=await db.find(kind,date,date);
    if(!stable()||result.unreadable.length||result.rows.some(row=>row.date!==date))return false;
    changes.push(...result.rows);
   }
   if(!stable())return false;
   for(const date of days)anchor.unreadable.delete(date);
   for(const key of exportMarks.keys())if(days.has(key.split('|')[0]))exportMarks.delete(key);
   rows=[...rows.filter(row=>!days.has(row.date)),...changes].sort((a,b)=>b.date.localeCompare(a.date));
   exportable=!anchor.unreadable.size&&exportRows(rows).length>0;
   display();resetDrive();
   return true;
  }catch{return false;}finally{if(observedTicket===ticket)observedTicket=null;}
 }
 function renderKind(){
  const out=kind==='out';
  $('lotBalanceTab').setAttribute('aria-pressed','false');
  $('lotIn').setAttribute('aria-pressed',String(!out));$('lotOut').setAttribute('aria-pressed',String(out));
  $('lotTitle').textContent=kinds[kind].title;
  $('lotDateLabel').textContent=kinds[kind].date;
  $('lotProductLabel').textContent=kinds[kind].product;
  if(!out&&['customer','pending'].includes(selector.value)){selector.value='all';keyword.value='';}
  for(const value of ['customer','pending'])selector.querySelector('option[value='+value+']')?.remove();
  if(out)for(const [value,label] of [['customer','客戶'],['pending','待補 Lot']]){const o=el('option',label);o.value=value;selector.append(o);}
  lotField.required=!out;lotField.placeholder=out?'可先留白，之後補登':'';
  $('lotCustomerWrap').hidden=!out;$('lotCustomer').required=out;renderFilter();
  $('lotAdd').hidden=!canEdit();$('lotAdd').disabled=saving;
  root.dataset.kind=kind;$('lotRole').hidden=canEdit();$('lotRole').textContent='唯讀｜可查詢與統計';
 }
 function select(next,initial){
  if(saving||driveSending||!canDiscard())return false;
  if(balanceBusy)resetBalance();
  inBalance=false;$('lotBalancePanel').hidden=true;$('lotBrowseControls').hidden=$('lotBrowseResults').hidden=false;
  closeForm();kind=next;clearResults();renderKind();
  if(initial?.date){start.value=initial.date;end.value=initial.date;renderFilter();}
  void search();return true;
 }
 function balanceLabel(row){return [row.supplier||'供應商未登錄',row.product,row.lot].join('｜');}
 function paginate(prefix,page,count){
  const pages=Math.max(1,Math.ceil(count/30)),pos=Math.min(page,pages-1);
  $(prefix+'Page').textContent=(pos+1)+'／'+pages;
  $(prefix+'Pager').hidden=pages===1;$(prefix+'Prev').disabled=pos===0;$(prefix+'Next').disabled=pos===pages-1;
  return pos;
 }
 function resetBalance(){
  balanceTicket++;balanceBusy=false;balanceScan=null;balanceRows=null;balanceDetail=null;balanceFocus=null;balancePage=shipmentPage=0;
  appliedBalanceQuery='';$('lotBalanceSearch').value='';$('lotBalanceDetailSearch').value='';
  $('lotBalanceList').replaceChildren();$('lotBalanceShipments').replaceChildren();
  $('lotBalanceDetail').hidden=true;$('lotBalanceBrowse').hidden=false;
  $('lotBalancePager').hidden=$('lotShipmentPager').hidden=true;
  $('lotBalanceLoad').disabled=false;$('lotBalanceLoad').textContent='重新計算';
  $('lotBalanceStatus').textContent='';
 }
 function showBalance(){
  if(saving||driveSending||!canDiscard())return;
  inBalance=true;generation++;loading=false;closeForm();resetDrive();stopMarks();say('');
  $('lotFind').disabled=$('lotAdd').disabled=false;
  $('lotTitle').textContent='Lot 結餘';
  for(const id of ['lotIn','lotOut','lotBalanceTab'])$(id).setAttribute('aria-pressed',String(id==='lotBalanceTab'));
  $('lotBrowseControls').hidden=$('lotBrowseResults').hidden=true;$('lotBalancePanel').hidden=false;
  if(!balanceRows&&!balanceBusy)void loadBalance();else renderBalance();
 }
 function renderShipments(){
  const target=balanceDetail;if(!target)return;
  const list=$('lotBalanceShipments'),q=norm($('lotBalanceDetailSearch').value);
  const shipments=target.shipments.filter(r=>!q||norm(r.customer).includes(q)||norm(shortName('customer',r.customer)).includes(q)||r.date.includes(q));
  shipmentPage=paginate('lotShipment',shipmentPage,shipments.length);list.replaceChildren();
  if(!shipments.length){list.append(el('li',q?'沒有符合的出貨。':'這個批號沒有出貨紀錄。'));return;}
  for(const row of shipments.slice(shipmentPage*30,(shipmentPage+1)*30)){
   const item=el('li'),cell=el('span',shortName('customer',row.customer)+'｜'+row.date),qty=el('strong',row.qty);
   qty.setAttribute('aria-label','出貨數量 '+row.qty);item.append(cell,qty);list.append(item);
  }
 }
 function balanceText(row){return row.inbound==='0'?'未有進貨紀錄，餘量不明':row.negative?'帳面差額 '+row.balance+'（待核）':'結餘 '+row.balance;}
 function openBalanceDetail(row,trigger){
  balanceDetail=row;balanceFocus=trigger;shipmentPage=0;$('lotBalanceDetailSearch').value='';
  $('lotBalanceDetailTitle').textContent=balanceLabel(row)+'｜'+balanceText(row);
  $('lotBalanceDetailTotals').textContent=(row.inbound==='0'?'進貨未記錄':'總進貨 '+row.inbound)+'｜總出貨 '+row.outbound+'｜'+balanceText(row);
  $('lotBalanceBrowse').hidden=true;$('lotBalanceDetail').hidden=false;renderShipments();$('lotBalanceBack').focus();
 }
 function renderBalance(){
  const root=$('lotBalanceList');root.replaceChildren();
  if(!balanceRows){$('lotBalancePager').hidden=true;return;}
  const hits=searchLotBalances(balanceRows,appliedBalanceQuery);
  balancePage=paginate('lotBalance',balancePage,hits.length);
  if(!hits.length){root.append(el('p','沒有符合的品號或批號。'));return;}
  for(const row of hits.slice(balancePage*30,(balancePage+1)*30)){
   const b=el('button'),title=el('strong',balanceLabel(row)),qty=el('span',balanceText(row));b.type='button';b.className='alt lot-balance-row';b.title=balanceLabel(row)+'｜'+balanceText(row);
   qty.className='lot-balance-qty'+(row.negative&&row.inbound!=='0'?' negative':'');b.append(title,qty);
   b.onclick=()=>openBalanceDetail(row,b);root.append(b);
  }
 }
 async function loadBalance(){
  if(!active||!inBalance||balanceBusy)return;
  balanceScan=db.balanceScan('9999-12-31');
  const current=++balanceTicket,status=$('lotBalanceStatus');balanceBusy=true;
  $('lotBalanceLoad').disabled=true;status.textContent='正在讀取全部進貨與出貨紀錄…';
  try{
   let result;
   do{
    result=await balanceScan();if(!active||!inBalance||current!==balanceTicket)return;
    if(!result.complete)status.textContent='正在讀取全部紀錄（已讀 '+result.docsLoaded+' 份日紀錄）…';
   }while(!result.complete);
   balanceRows=result.rows.map(row=>{
    const supplier=supplierFor(row.product);
    return {...row,supplier:shortName('supplier',supplier),rawSupplier:supplier,shipments:row.shipments.map(x=>({...x,customerLabel:shortName('customer',x.customer)}))};
   });
   const known=balanceRows.filter(row=>row.inbound!=='0').length;
   status.textContent=known+' 組有進貨紀錄'+(known<balanceRows.length?'｜'+(balanceRows.length-known)+' 組只有出貨，餘量不明':'')+'。未補 Lot 的銷貨不分攤到任何批號。';
   renderBalance();
  }catch(error){if(active&&inBalance&&current===balanceTicket){balanceScan=null;balanceRows=null;renderBalance();status.textContent=error.message||'無法計算結餘，請重試。';}}
  finally{if(current===balanceTicket){balanceBusy=false;$('lotBalanceLoad').disabled=false;}}
 }
 $('lotBalanceTab').onclick=()=>{if(!inBalance)showBalance();};
 $('lotBalanceLoad').onclick=()=>{
  appliedBalanceQuery=$('lotBalanceSearch').value.trim();balancePage=0;
  if(balanceRows)renderBalance();else void loadBalance();
 };
 $('lotBalanceReset').onclick=()=>{appliedBalanceQuery='';$('lotBalanceSearch').value='';balancePage=0;renderBalance();};
 $('lotBalanceSearch').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();$('lotBalanceLoad').click();}});
 $('lotBalanceDetailSearch').oninput=()=>{shipmentPage=0;renderShipments();};
 $('lotBalanceBack').onclick=()=>{balanceDetail=null;$('lotBalanceDetail').hidden=true;$('lotBalanceBrowse').hidden=false;(balanceFocus||$('lotBalanceSearch')).focus();};
 for(const [id,diff] of [['lotBalancePrev',-1],['lotBalanceNext',1]])$(id).onclick=()=>{balancePage=Math.max(0,balancePage+diff);renderBalance();};
 for(const [id,diff] of [['lotShipmentPrev',-1],['lotShipmentNext',1]])$(id).onclick=()=>{shipmentPage=Math.max(0,shipmentPage+diff);renderShipments();};
 $('lotIn').onclick=()=>{if(inBalance||kind!=='in')select('in');};$('lotOut').onclick=()=>{if(inBalance||kind!=='out')select('out');};
 function cancelForm(){if(!saving&&canDiscard())closeForm({restore:true});}
 $('lotBack').onclick=()=>{if(inBalance&&balanceDetail){$('lotBalanceBack').click();return;}if(!form.hidden){cancelForm();return;}if(!saving)back();};
 $('lotFind').onclick=()=>void search();
 $('lotAdd').onclick=()=>openForm(null,$('lotAdd'));
 $('lotCancel').onclick=cancelForm;
 keyword.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();void search();}};
 $('lotDelete').onclick=async()=>{
  if(!active||!canEdit()||saving||!resolved||form.hidden)return;
  const row=resolved,pending=generation,mode=kind;
  if(!confirm('確定刪除這筆'+(mode==='in'?'進貨':'出貨')+'批號？\n'+row.product+'｜'+row.lot+
   '\n只刪除此筆，其他紀錄不變。'+(dirty?'目前尚未儲存的修改也不會保留。':'')))return;
  const current=()=>active&&generation===pending&&kind===mode&&resolved===row&&canEdit();
  saving=true;$('lotSave').disabled=true;$('lotDelete').disabled=true;
  try{
   if(mode==='out'&&row.lot){
    if(!lotExport?.allowed()||typeof lotExport.statusSend!=='function')throw Error('無法確認是否已匯出，這筆未刪除。');
    say('正在核對此筆是否已匯出…');
    const groupId=lotExport.groupId();
    const marks=await getSalesLotMarks([row],{groupId,statusSend:lotExport.statusSend,
      contextValid:()=>current()&&lotExport.allowed()&&groupId===lotExport.groupId()});
    if(!current())return;
    if(marks[0]?.status==='exported'||marks[0]?.status==='changed')throw Error('這筆已匯到公司 Drive，不能直接刪除，以免留下舊的出貨檔。');
    if(marks[0]?.status!=='missing')throw Error('無法確認是否已匯出，這筆未刪除。');
   }
   if(!current())return;say('正在刪除單筆批號…');
   const removed=await db.remove(mode,row);if(removed){clearQtyBalance();resetBalance();if(mode==='in')resetCatalog();}
   if(!current())return;
   closeForm();rows=rows.filter(r=>markKey(r)!==markKey(row));exportMarks.delete(markKey(row));display();resetDrive();
   if(selector.value==='date'&&!keyword.value){keyword.value=row.date;renderFilter();}
   saving=false;await search({keepPage:true});
   if(active)say(removed?'已刪除此筆批號。':'此筆已不存在。');
  }catch(error){
   if(current())say(error?.code==='NOTE_VERSION_CONFLICT'?'資料有更新，請重新查詢再刪除。':error.message||'刪除結果未確認，請先核對紀錄。','important');
  }finally{saving=false;$('lotSave').disabled=false;$('lotDelete').disabled=false;}
 };
 form.addEventListener('input',()=>{dirty=true;updateLotSum();});
 form.addEventListener('change',()=>updateLotSum());
 form.onsubmit=async e=>{
  e.preventDefault();if(!active||saving||!canEdit()||!unsent)return;
  const expected=generation;const input={date:field('lotDate'),product:field('lotProduct'),customer:selectedCustomer?.display===field('lotCustomer')?selectedCustomer.full:field('lotCustomer'),qty:field('lotQty'),lot:field('lotNumber')};
  saving=true;$('lotSave').disabled=true;$('lotDelete').disabled=true;say('正在儲存…');
  const toRestore=[...form.querySelectorAll('input,select,button')].filter(node=>!node.disabled);
  for(const node of toRestore)node.disabled=true;
  try{
   const identity=selectedSaleIdentity(input);if(identity)input.partSnapshot=identity;
   const adding=extraLotRows.length>0;
   const lines=adding?[{product:input.product,lot:input.lot,qty:input.qty,partSnapshot:identity},...extraLotRows.map(x=>{
    const product=x.product.value.trim();return {product,lot:x.lot.value,qty:x.qty.value,partSnapshot:selectedSaleIdentity({...input,product})};
   })]:[];
   if(adding)createLotRows(kind,input,unsent,lines); // validate before locking a retry
   const payload=adding?JSON.stringify([kind,input.date,input.customer,lines]):null;
   if(batchAttempt!==null&&batchAttempt!==payload)throw Error('上一次結果未確認。請維持原內容重試，或先到列表核對，不要重複建檔。');
   if(adding)batchAttempt=payload;
   const savedRows=adding?await db.saveLots(kind,input,unsent,lines):[await db.save(kind,input,unsent,resolved)];
   const saved=savedRows[0];clearQtyBalance();resetBalance();if(kind==='in')resetCatalog();
   if(!active||expected!==generation)return;
   closeForm();if(selector.value==='date'&&keyword.value!==saved.date)keyword.value=saved.date;
   if(saved.date<start.value||saved.date>end.value){start.value=saved.date;end.value=saved.date;}
   renderFilter();saving=false;
   const seenSaved=new Set(savedRows.map(markKey));
   rows=[...savedRows,...rows.filter(r=>!seenSaved.has(markKey(r)))].sort((a,b)=>b.date.localeCompare(a.date));
   display();
   say(adding?'已一次儲存 '+savedRows.length+' 列品號／Lot。':saved.lot?'已儲存批號紀錄。':'已儲存銷貨，批號待補；不列入 ERP 批號匯出。',saved.lot?'':'important');
   void search({keepPage:true,preserveRows:true,quiet:true});
  }catch(error){if(active)say(error.message||'未確認儲存結果。可用原內容重試。','important');}
  finally{saving=false;for(const node of toRestore)node.disabled=false;$('lotSave').disabled=false;$('lotDelete').disabled=false;updateLotSum();}
 };
 function updateFilter(){
  nextMarkPage='';resetDrive();$('lotPage').dataset.index=0;
  if(!loading)display();
 }
 range.ontoggle=renderFilter;
 selector.onchange=()=>{renderFilter();updateFilter();};keyword.oninput=updateFilter;
 start.onchange=end.onchange=renderFilter;
 for(const [id,delta] of [['lotPrev',-1],['lotNext',1]])$(id).onclick=()=>{
  $('lotPage').dataset.index=Math.max(0,Number($('lotPage').dataset.index||0)+delta);display();refreshMarks();
 };
 return {
  show(initial=null){
   active=true;root.hidden=false;start.value=today().slice(0,7)+'-01';end.value=today();
   onReady();return select(initial?.kind==='pendingout'?'out':initial?.kind||'in',initial);
  },
  refreshObserved,
  active:()=>active,
  busy:()=>saving||driveSending,
  canNavigate:()=>!saving&&!driveSending&&canDiscard(),
  close(){active=false;inBalance=false;clearQtyBalance();resetCatalog();resetBalance();$('lotBalancePanel').hidden=true;generation++;root.hidden=true;closeForm();selector.value='all';keyword.value='';range.open=false;renderFilter();clearResults();say('');}
 };
}
