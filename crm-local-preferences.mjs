// Account-scoped local preferences; no network calls.
export function localPreferences({storage,currentUid,limit=30}){
 const key=()=>{const uid=currentUid();return uid?'honbin_preferences_v1:'+encodeURIComponent(uid):null};
 function read(){try{const k=key();return k?JSON.parse(storage.getItem(k)||'{}'):{} }catch{return {}}}
 function update(fn){try{const k=key();if(!k)return false;const data=read();fn(data);storage.setItem(k,JSON.stringify(data));return true}catch{return false}}
 function recent(kind,id,label){if(!kind||!id)return false;return update(d=>{d.recent=[{kind:String(kind),id:String(id),label:String(label||'').slice(0,200)},...(Array.isArray(d.recent)?d.recent:[]).filter(x=>x.kind!==kind||x.id!==id)].slice(0,limit)})}
 function pin(kind,id){return update(d=>{const p=JSON.stringify([kind,id]);const a=Array.isArray(d.pins)?d.pins:[];d.pins=a.includes(p)?a.filter(x=>x!==p):[p,...a].slice(0,100)})}
 function setLayout(layout){return update(d=>{d.layout=layout==='compact'?'compact':'standard'})}
 function template(kind,payload){
  if(!['notes','tasks','orders','shared-note'].includes(kind)||!payload||typeof payload!=='object')return false;
  let safe;try{safe=JSON.parse(JSON.stringify(payload));if(JSON.stringify(safe).length>32000)return false;}catch{return false;}
  return update(d=>{d.templates={...(d.templates||{}),[kind]:safe};});
 }
 function getTemplate(kind){return read().templates?.[kind]||null}
 function view(kind,payload){
  if(!['Notes','Tasks','Orders'].includes(kind)||!payload||typeof payload!=='object')return false;
  const scroll=Math.max(0,Math.min(200000,Number(payload.scroll)||0)),filter=typeof payload.filter==='string'?payload.filter.slice(0,24):'';
  return update(d=>{d.views={...(d.views||{}),[kind]:{filter,scroll}};});
 }
 return Object.freeze({read,recent,pin,setLayout,template,getTemplate,view});
}
