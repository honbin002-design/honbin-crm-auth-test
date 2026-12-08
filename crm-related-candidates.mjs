// An accessible manual-entry field with a local, optional candidate menu.
let sequence=0;
const styled=new WeakSet();
function installStyle(input){
 const root=input.getRootNode();if(styled.has(root))return;
 const style=input.ownerDocument.createElement('style');
 style.textContent=`.crm-candidate-anchor{position:relative;min-width:0}.crm-candidate-popup{position:absolute;inset-inline:0;top:100%;z-index:25;margin-top:2px;padding:3px;max-height:min(180px,28vh);overflow:auto;overscroll-behavior:contain;background:#fff;border:1px solid #8ca9c2;border-radius:8px;box-shadow:0 4px 15px #16395a26;color:#142b43;font-size:15px;text-align:start}.crm-candidate-popup.crm-candidate-inline{position:static;width:100%}.crm-candidate-popup[hidden]{display:none!important}.crm-candidate-popup [role=option]{display:flex;align-items:center;min-height:44px;padding:4px 7px;border-bottom:1px solid #e0e8f0;cursor:pointer;white-space:normal;overflow-wrap:anywhere}.crm-candidate-popup [role=option]:is(:hover,[aria-selected=true]){background:#e4effc}.crm-candidate-popup .crm-candidate-hint{padding:3px 7px;color:#506477}`;
 (root.nodeType===9?root.head:root).append(style);styled.add(root);
}
export function shortBusinessName(value){
 const original=String(value??'').trim();
 const stripped=original.replace(/(?:材料應用科技有限公司|實業有限公司|股份有限公司|有限公司|企業社|實業社)$/u,'').trim();
 return stripped||original;
}
export function candidateKey(value){return String(value??'').normalize('NFKC').trim().toLocaleLowerCase('zh-TW');}
export function rankedCandidates(rows,query,limit=80){
 const term=candidateKey(query),seen=new Set(),matched=[];
 for(const item of rows||[]){
  const value=String(item?.value??item??'').trim(),key=candidateKey(value);
  if(!key||seen.has(key))continue;
  const label=String(item?.label||value),parts=[key,candidateKey(label),...(Array.isArray(item?.keys)?item.keys.map(candidateKey):[])];
  if(term&&!parts.some(p=>p.includes(term)))continue;
  seen.add(key);matched.push({value,label,rank:!term||parts.some(p=>p.startsWith(term))?0:1});
 }
 matched.sort((a,b)=>a.rank-b.rank);
 return {rows:matched.slice(0,limit),more:matched.length>limit};
}
export function attachRelatedCandidates(input,{lookup,enabled=()=>true,onOpen=()=>{},onPick=()=>{},inline=false}){
 const d=input.ownerDocument,anchor=input.parentElement,menu=d.createElement('div'),id='crm-related-'+(++sequence);
 installStyle(input);anchor.classList.add('crm-candidate-anchor');
 menu.id=id;menu.className='crm-candidate-popup'+(inline?' crm-candidate-inline':'');menu.setAttribute('role','listbox');menu.hidden=true;anchor.append(menu);
 let rows=[],active=-1,picking=false,composing=false,dismissed=false,outsidePointer=false,blurTimer=0;
 const focus=()=>input.getRootNode().activeElement===input;
 function close(hideForFocus=false){if(hideForFocus)dismissed=true;menu.hidden=true;active=-1;input.removeAttribute('aria-activedescendant');input.setAttribute('aria-expanded','false');}
 function choose(index){
  const item=rows[index];if(!item||!enabled())return;
  picking=true;input.value=item.value;
  input.dispatchEvent(new Event('input',{bubbles:true}));
  input.dispatchEvent(new Event('change',{bubbles:true}));
  onPick(item);picking=false;close(true);
 }
 function update(){
  if(!input.isConnected||!enabled()||!focus()||picking||composing||dismissed){if(!enabled())close();return;}
  const data=lookup(input.value)||{},options=data.rows||[];rows=options;active=-1;
  input.removeAttribute('aria-activedescendant');menu.replaceChildren();
  for(let i=0;i<rows.length;i++){
   const choice=d.createElement('div');choice.id=id+'-'+i;choice.role='option';choice.setAttribute('aria-selected','false');choice.textContent=rows[i].label;
   choice.addEventListener('pointerdown',e=>e.preventDefault());
   choice.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();choose(i);});
   menu.append(choice);
  }
  if(data.more||data.hint){const n=d.createElement('div');n.className='crm-candidate-hint';n.textContent=data.hint||(data.more?'還有更多，請多輸入幾個字。':'');menu.append(n);}
  menu.hidden=!menu.childElementCount;input.setAttribute('aria-expanded',String(!menu.hidden));
 }
 const open=()=>{dismissed=false;if(enabled()){onOpen();update();}};
 const type=()=>{if(!picking&&!composing)open();};
 const blur=()=>{clearTimeout(blurTimer);if(inline&&outsidePointer)blurTimer=setTimeout(()=>{outsidePointer=false;if(!focus())close();},350);else close();};
 const begin=()=>{composing=true;close();};
 const end=()=>{composing=false;type();};
 const isOutside=e=>{const path=e.composedPath();return !path.includes(input)&&!path.includes(menu);};
 const outside=e=>{if(!isOutside(e))return;if(inline){outsidePointer=true;return;}close(true);};
 const afterClick=e=>{if(!inline||!outsidePointer)return;outsidePointer=false;clearTimeout(blurTimer);if(isOutside(e))close(true);};
 const keys=e=>{
  if(composing||e.isComposing||!enabled())return;
  if(e.key==='Escape'&&!menu.hidden){e.preventDefault();close(true);return;}
  if(e.key==='Enter'&&!menu.hidden&&active>=0){e.preventDefault();choose(active);return;}
  if(!['ArrowDown','ArrowUp'].includes(e.key))return;
  if(menu.hidden)open();if(!rows.length||menu.hidden)return;
  e.preventDefault();active=active<0?(e.key==='ArrowDown'?0:rows.length-1):(active+(e.key==='ArrowDown'?1:-1)+rows.length)%rows.length;
  [...menu.querySelectorAll('[role=option]')].forEach((n,i)=>n.setAttribute('aria-selected',String(i===active)));
  input.setAttribute('aria-activedescendant',id+'-'+active);
  menu.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'});
 };
 for(const [name,fn] of [['focus',open],['click',open],['blur',blur],['input',type],['keydown',keys],['compositionstart',begin],['compositionend',end]])input.addEventListener(name,fn);
 d.addEventListener('pointerdown',outside,true);d.addEventListener('click',afterClick,true);
 Object.entries({role:'combobox','aria-autocomplete':'list','aria-expanded':'false','aria-controls':id,autocomplete:'off'}).forEach(([k,v])=>input.setAttribute(k,v));
 return {refresh:update,close,dispose(){close();for(const [name,fn] of [['focus',open],['click',open],['blur',blur],['input',type],['keydown',keys],['compositionstart',begin],['compositionend',end]])input.removeEventListener(name,fn);d.removeEventListener('pointerdown',outside,true);d.removeEventListener('click',afterClick,true);clearTimeout(blurTimer);menu.remove();}};
}
