// An accessible manual-entry field with a local, optional candidate menu.
let sequence=0;
const styled=new WeakSet(),boundedMenu=new WeakMap(),dockOwner=new WeakMap();
function installStyle(input){
 const root=input.getRootNode();if(styled.has(root))return;
 const style=input.ownerDocument.createElement('style');
 style.textContent=`.crm-candidate-anchor{position:relative;min-width:0}.crm-candidate-popup{position:absolute;inset-inline:0;top:100%;z-index:25;margin-top:2px;padding:3px;max-height:min(180px,28vh);overflow:auto;overscroll-behavior:contain;background:#fff;border:1px solid #8ca9c2;border-radius:8px;box-shadow:0 4px 15px #16395a26;color:#142b43;font-size:15px;text-align:start}.crm-candidate-popup.crm-candidate-inline{position:static;width:100%}.crm-candidate-popup.crm-candidate-up{top:auto;bottom:100%;margin-top:0;margin-bottom:2px}.crm-candidate-popup[hidden]{display:none!important}.crm-candidate-popup [role=option]{display:flex;align-items:center;min-height:44px;touch-action:manipulation;padding:4px 7px;border-bottom:1px solid #e0e8f0;cursor:pointer;white-space:normal;overflow-wrap:anywhere}.crm-candidate-popup [role=option]:is(:hover,[aria-selected=true]){background:#e4effc}.crm-candidate-popup .crm-candidate-hint{padding:3px 7px;color:#506477}`;
 (root.nodeType===9?root.head:root).append(style);styled.add(root);
}
export function shortBusinessName(value){
 const original=String(value??'').trim();
 const stripped=original.replace(/(?:\s*(?:材料應用科技有限公司|交通工業製造|實業有限公司|股份有限公司|有限公司|工業公司|科技材料|工程行|代工所|企業社|實業社|電子|興業|企業|工業|國際|精密|材料))+$/u,'').trim();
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
export function attachRelatedCandidates(input,{lookup,enabled=()=>true,onOpen=()=>{},onPick=()=>{},inline=false,bounded=false,preferUp=false,toggleLabel='',dock=null,floating=false,afterPick=()=>{}}){
 const d=input.ownerDocument,anchor=input.parentElement,menu=d.createElement('div'),id='crm-related-'+(++sequence);
 installStyle(input);anchor.classList.add('crm-candidate-anchor');
 menu.id=id;menu.className='crm-candidate-popup'+(inline?' crm-candidate-inline':'')+(floating?' crm-candidate-floating':'');menu.setAttribute('role','listbox');
 const sourceLabel=input.getAttribute('aria-labelledby');if(sourceLabel)menu.setAttribute('aria-labelledby',sourceLabel);
 menu.hidden=true;anchor.append(menu);
 const toggle=toggleLabel?d.createElement('button'):null;
 if(toggle){
  toggle.type='button';toggle.className='crm-candidate-toggle';toggle.textContent='▾';
  toggle.setAttribute('aria-label',toggleLabel);toggle.setAttribute('aria-controls',id);
  toggle.setAttribute('aria-expanded','false');toggle.hidden=!enabled();anchor.insertBefore(toggle,menu);
 }
 let rows=[],active=-1,picking=false,composing=false,dismissed=false,outsidePointer=false,blurTimer=0;
 let signature='',forcedOpen=false,docked=null,dockInteraction=false,pressTimer=0;
 const focus=()=>input.getRootNode().activeElement===input;
 function releaseDock(){
  if(docked&&dockOwner.get(docked)===menu){dockOwner.delete(docked);docked.hidden=true;}
 }
 function setDock(){
  const next=typeof dock==='function'?dock():dock;
  if(next===docked)return;
  releaseDock();docked=next||null;dockInteraction=false;
  menu.classList.toggle('crm-candidate-docked',!!docked);
  menu.classList.remove('crm-candidate-up');menu.style.removeProperty('max-height');
  (docked||anchor).append(menu);signature='';
 }
 function displayDock(){
  if(!docked)return;
  if(menu.hidden){releaseDock();return;}
  dockOwner.set(docked,menu);docked.hidden=false;
 }
 function place(){
  if(!bounded||menu.hidden||docked)return;
  const box=anchor.getBoundingClientRect(),form=anchor.closest('form')?.getBoundingClientRect(),win=d.defaultView;
  if(!form||!win||!box.height)return;
  let visibleTop=form.top,visibleBottom=form.bottom;
  try{
   const frame=win.frameElement,outer=frame?.getBoundingClientRect(),vp=(frame?frame.ownerDocument.defaultView:win).visualViewport;
   if(vp){const offset=outer?.top||0;visibleTop=Math.max(visibleTop,vp.offsetTop-offset);visibleBottom=Math.min(visibleBottom,vp.offsetTop+vp.height-offset);}
  }catch{}
  const above=box.top-visibleTop-5,below=visibleBottom-box.bottom-5;
  const up=preferUp&&above>=56||below<145&&above>below;
  menu.classList.toggle('crm-candidate-up',up);
  menu.style.maxHeight=Math.max(56,Math.min(170,up?above:below))+'px';
 }
 function close(hideForFocus=false){clearTimeout(pressTimer);forcedOpen=false;if(boundedMenu.get(d)===close)boundedMenu.delete(d);if(hideForFocus)dismissed=true;menu.hidden=true;dockInteraction=false;releaseDock();active=-1;input.removeAttribute('aria-activedescendant');input.setAttribute('aria-expanded','false');toggle?.setAttribute('aria-expanded','false');}
 function choose(index){
  const item=rows[index];if(!item||!enabled())return;
  picking=true;input.value=item.value;
  input.dispatchEvent(new Event('input',{bubbles:true}));
  input.dispatchEvent(new Event('change',{bubbles:true}));
  onPick(item);picking=false;close(true);afterPick(item);
 }
 function update(){
  const available=enabled();if(toggle)toggle.hidden=!available;
  if(!input.isConnected||!available||(!focus()&&!forcedOpen)||picking||composing||dismissed){if(!available)close();return;}
  setDock();
  const data=lookup(input.value)||{},options=data.rows||[];
  const next=JSON.stringify([options.map(x=>[x.value,x.label]),!!data.more,data.hint||'']);
  if(next===signature&&!menu.hidden){place();return;}
  if((docked||floating)&&!menu.hidden&&rows.length&&options.length===rows.length&&options.every((row,i)=>row.value===rows[i].value)){
   // Quantity labels may arrive while a finger is on a row. Keep the same
   // real button through its native click instead of removing the touch target.
   const nodes=[...menu.querySelectorAll('[role=option]')];
   nodes.forEach((node,i)=>{if(node.textContent!==options[i].label)node.textContent=options[i].label;});
   const hint=data.hint||(data.more?'還有更多，請多輸入幾個字。':'');
   let h=menu.querySelector('.crm-candidate-hint');
   if(!hint){h?.remove();}
   else{if(!h){h=d.createElement('div');h.className='crm-candidate-hint';menu.append(h);}h.textContent=hint;}
   signature=next;rows=options;return;
  }
  if(floating&&dockInteraction&&!menu.hidden)return;
  signature=next;rows=options;active=-1;
  input.removeAttribute('aria-activedescendant');menu.replaceChildren();
  for(let i=0;i<rows.length;i++){
   const choice=d.createElement(docked||floating?'button':'div');choice.id=id+'-'+i;choice.role='option';choice.setAttribute('aria-selected','false');choice.textContent=rows[i].label;
   if(docked||floating){
    choice.type='button';choice.tabIndex=-1;
    choice.addEventListener('mousedown',e=>e.preventDefault());
    // Keep the row in place until the native click is delivered. Selecting on
    // pointerup can remove the hit target before iOS sends its compatibility click.
    choice.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();choose(i);});
   }else usePress(choice,()=>choose(i));
   menu.append(choice);
  }
  if(data.more||data.hint){const n=d.createElement('div');n.className='crm-candidate-hint';n.textContent=data.hint||(data.more?'還有更多，請多輸入幾個字。':'');menu.append(n);}
  menu.hidden=!menu.childElementCount;input.setAttribute('aria-expanded',String(!menu.hidden));
  toggle?.setAttribute('aria-expanded',String(!menu.hidden));displayDock();place();
 }
 function usePress(node,press){
  let pointer=null,sawTouch=0;
  node.addEventListener('pointerdown',e=>{
   if(e.pointerType==='touch'){pointer={id:e.pointerId,x:e.clientX,y:e.clientY};return;}
   e.preventDefault();
  });
  node.addEventListener('pointercancel',()=>{pointer=null;});
  node.addEventListener('pointerup',e=>{
   const start=pointer;pointer=null;
   if(!start||e.pointerType!=='touch'||start.id!==e.pointerId||
      Math.hypot(e.clientX-start.x,e.clientY-start.y)>10)return;
   sawTouch=Date.now();e.preventDefault();e.stopPropagation();press();
  });
  node.addEventListener('mousedown',e=>e.preventDefault());
  node.addEventListener('click',e=>{
   e.preventDefault();e.stopPropagation();
   if(Date.now()-sawTouch<800)return;
   press();
  });
 }
 const open=()=>{
  dismissed=false;
  if(enabled()){
   if(bounded){const prior=boundedMenu.get(d);if(prior&&prior!==close)prior(true);boundedMenu.set(d,close);}
   onOpen();update();
  }
 };
 const type=()=>{if(!picking&&!composing)open();};
 const blur=()=>{clearTimeout(blurTimer);if(forcedOpen||(docked||floating)&&dockInteraction)return;if((inline||bounded)&&outsidePointer)blurTimer=setTimeout(()=>{outsidePointer=false;if(!focus())close();},350);else close();};
 menu.addEventListener('pointerdown',e=>{if(docked||floating&&e.target.closest('[role=option]')){clearTimeout(pressTimer);dockInteraction=true;}},{capture:true});
 if(floating){
  const release=delay=>{clearTimeout(pressTimer);pressTimer=setTimeout(()=>{dockInteraction=false;if(focus())update();else close();},delay);};
  menu.addEventListener('pointerup',()=>release(350));
  menu.addEventListener('pointercancel',()=>release(0));
 }
 const begin=()=>{composing=true;close();};
 const end=()=>{composing=false;type();};
 const isOutside=e=>{const path=e.composedPath();return !path.includes(input)&&!path.includes(menu)&&!path.includes(toggle);};
 const outside=e=>{
  if(!isOutside(e))return;
  // The dock occupies physical space: do not move an outside tap target
  // (for example 'load older lots') between pointerdown and its click.
  if(docked&&!menu.hidden){dockInteraction=false;outsidePointer=true;return;}
  if(inline){outsidePointer=true;return;}
  close(true);
 };
 const afterClick=e=>{if(!(inline||bounded)||!outsidePointer)return;outsidePointer=false;clearTimeout(blurTimer);if(isOutside(e))close(true);};
 const keys=e=>{
  if(composing||e.isComposing||!enabled())return;
  if(e.key==='Escape'&&!menu.hidden){e.preventDefault();close(true);return;}
  if(e.key==='Enter'&&!menu.hidden&&active>=0){e.preventDefault();choose(active);return;}
  if(!['ArrowDown','ArrowUp'].includes(e.key))return;
  if(menu.hidden)open();if(!rows.length||menu.hidden)return;
  e.preventDefault();active=active<0?(e.key==='ArrowDown'?0:rows.length-1):(active+(e.key==='ArrowDown'?1:-1)+rows.length)%rows.length;
  [...menu.querySelectorAll('[role=option]')].forEach((n,i)=>n.setAttribute('aria-selected',String(i===active)));
  input.setAttribute('aria-activedescendant',id+'-'+active);
  const selection=menu.querySelector('[aria-selected=true]');
  if(bounded&&selection){
   const pos=selection.getBoundingClientRect(),box=menu.getBoundingClientRect();
   if(pos.top<box.top)menu.scrollTop+=pos.top-box.top;
   else if(pos.bottom>box.bottom)menu.scrollTop+=pos.bottom-box.bottom;
  }else selection?.scrollIntoView({block:'nearest'});
 };
 for(const [name,fn] of [['focus',open],['click',open],['blur',blur],['input',type],['keydown',keys],['compositionstart',begin],['compositionend',end]])input.addEventListener(name,fn);
 if(toggle)usePress(toggle,()=>{if(!menu.hidden){close(true);return;}forcedOpen=true;open();});
 let viewport;
 try{const win=d.defaultView;viewport=(win.frameElement?win.parent:win).visualViewport;}catch{}
 if(bounded)viewport?.addEventListener('resize',place);
 if(floating){
  viewport?.addEventListener('scroll',place);
  d.defaultView?.addEventListener('scroll',place,true);
 }
 d.addEventListener('pointerdown',outside,true);d.addEventListener('click',afterClick,true);
 Object.entries({role:'combobox','aria-autocomplete':'list','aria-expanded':'false','aria-controls':id,autocomplete:'off'}).forEach(([k,v])=>input.setAttribute(k,v));
 return {refresh:update,close,dispose(){close();for(const [name,fn] of [['focus',open],['click',open],['blur',blur],['input',type],['keydown',keys],['compositionstart',begin],['compositionend',end]])input.removeEventListener(name,fn);d.removeEventListener('pointerdown',outside,true);d.removeEventListener('click',afterClick,true);clearTimeout(blurTimer);if(bounded)viewport?.removeEventListener('resize',place);if(floating){viewport?.removeEventListener('scroll',place);d.defaultView?.removeEventListener('scroll',place,true);}toggle?.remove();menu.remove();}};
}
