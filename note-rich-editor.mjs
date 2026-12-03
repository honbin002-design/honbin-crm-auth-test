// Store structured blocks in the existing note content string, alongside
// unchanged attachment markers. Never interpret stored content as HTML.
const PREFIX='🗂CRM1 ';
const colors=['','red','blue','green','orange','purple'];
const marks=value=>({bold:value?.bold===true,underline:value?.underline===true,
 color:colors.includes(value?.color)?value.color:'',highlight:value?.highlight===true});
const cell=value=>({text:typeof value?.text==='string'?value.text:'',...marks(value)});
function decode(line){
 if(!line.startsWith(PREFIX))return null;
 try{
  const value=JSON.parse(line.slice(PREFIX.length));
  if(value.type==='text'&&typeof value.text==='string')return {type:'text',...cell(value)};
  if(value.type==='table'&&Array.isArray(value.rows)&&value.rows.length&&value.rows.length<=300){
   const width=value.rows[0]?.length;
   if(width>=1&&width<=20&&value.rows.every(row=>Array.isArray(row)&&row.length===width))
    return {type:'table',rows:value.rows.map(row=>row.map(cell))};
  }
 }catch{}
 return null;
}
export function parseNote(content,isAttachment=()=>false){
 const blocks=[];let plain=[];
 const flush=()=>{if(plain.length){blocks.push({type:'text',...cell({text:plain.join('\n')})});plain=[]}};
 for(const line of String(content||'').split('\n')){
  const rich=decode(line);
  if(rich||isAttachment(line)){flush();blocks.push(rich||{type:'attachment',line})}
  else plain.push(line);
 }
 flush();return blocks;
}
export function serializeNote(blocks){
 const compact=value=>({text:value.text,...(value.bold?{bold:true}:{}),...(value.underline?{underline:true}:{}),...(value.color?{color:value.color}:{}),...(value.highlight?{highlight:true}:{})});
 return blocks.map((block,index)=>{
  if(block.type==='attachment')return block.line;
  if(block.type==='text'&&!block.bold&&!block.underline&&!block.color&&!block.highlight&&blocks[index-1]?.type!=='text'&&blocks[index+1]?.type!=='text'&&!block.text.split('\n').some(line=>line.startsWith(PREFIX)))return block.text;
  return PREFIX+JSON.stringify(block.type==='table'?{type:'table',rows:block.rows.map(row=>row.map(compact))}:{type:'text',...compact(block)});
 }).join('\n');
}
export function richNotePlainText(content,isAttachment=()=>false){
 return parseNote(content,isAttachment).map(block=>block.type==='table'?block.rows.map(row=>row.map(c=>c.text).join(' | ')).join('\n'):block.type==='text'?block.text:'').join('\n').trim();
}
function element(tag,cls,text){
 const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=text;return node;
}
function style(node,value){
 node.classList.toggle('rn-bold',!!value.bold);
 node.classList.toggle('rn-underline',!!value.underline);
 node.classList.toggle('rn-highlight',!!value.highlight);
 node.dataset.color=value.color||'';
}
function tableNode(block,makeCell){
 const wrap=element('div','rn-table-wrap'),table=element('table','rn-table'),tbody=element('tbody');
 block.rows.forEach((row,r)=>{
  const tr=element('tr');row.forEach((value,c)=>{
   const td=element('td');td.append(makeCell(value,r,c));tr.append(td);
  });tbody.append(tr);
 });table.append(tbody);wrap.append(table);return wrap;
}
export function renderRichBlock(body,block){
 if(block.type==='table'){
  body.append(tableNode(block,value=>{const span=element('div','rn-value',value.text);style(span,value);return span}));
 }else if(block.type==='text'){
  const p=element('div','rn-text rn-value',block.text);style(p,block);body.append(p);
 }
}
export function createRichEditor({root,source,onChange,isAttachment,attachmentLabel}){
 let blocks=[],active=null,selected=null;
 const toolbar=element('div','rn-toolbar'),canvas=element('div','rn-canvas'),status=element('div','hint rn-status');
 status.setAttribute('role','status');root.append(toolbar,canvas,status);
 function sync(){
  source.value=serializeNote(blocks);
  status.textContent=source.value.length>30000?'內容超過 30000 字，請縮短後再儲存。':'';
  onChange();
 }
 function button(label,action,title=label){
  const b=element('button','alt',label);b.type='button';b.title=title;
  b.addEventListener('click',action);toolbar.append(b);return b;
 }
 function target(){return active?.value||null}
 function applyMark(name,value){
  const item=target();if(!item)return;
  item[name]=value===undefined?!item[name]:value;
  if(selected)style(selected,item);sync();updateTools();
 }
 function addBlock(block){
  const index=active?blocks.indexOf(active.block)+1:blocks.length;
  // Insert after the current caret, preserving the remaining paragraph.
  if(active?.block.type==='text'&&selected&&block.type==='table'){
   const paragraph=active.block,position=selected.selectionEnd;
   if(position<paragraph.text.length){
    blocks.splice(index,0,{...paragraph,text:paragraph.text.slice(position)});
    paragraph.text=paragraph.text.slice(0,position);
   }
  }
  blocks.splice(index,0,block);active={block,value:block.type==='table'?block.rows[0][0]:block,r:0,c:0};
  render(true);sync();
 }
 button('＋文字',()=>addBlock({type:'text',...cell({text:''})}));
 button('▦ 表格',()=>addBlock({type:'table',rows:Array.from({length:2},()=>Array.from({length:3},()=>cell()))}));
 const bold=button('粗體',()=>applyMark('bold'));
 const underline=button('底線',()=>applyMark('underline'));
 const highlight=button('標示',()=>applyMark('highlight'));
 const select=element('select','rn-color');select.setAttribute('aria-label','文字顏色');
 ['預設色','紅色','藍色','綠色','橘色','紫色'].forEach((label,i)=>{const o=element('option','',label);o.value=colors[i];select.append(o)});
 select.addEventListener('change',()=>applyMark('color',select.value));toolbar.append(select);
 function modifyTable(kind){
  if(active?.block?.type!=='table')return;
  const {block,r,c}=active,rows=block.rows;
  if(kind==='row+') {if(rows.length>=300)return;rows.splice(r+1,0,rows[0].map(()=>cell()));active.r++}
  if(kind==='col+') {if(rows[0].length>=20)return;rows.forEach(row=>row.splice(c+1,0,cell()));active.c++}
  if(kind==='row-'){if(rows.length===1||!confirm('刪除這一列及內容？'))return;rows.splice(r,1);active.r=Math.min(r,rows.length-1)}
  if(kind==='col-'){if(rows[0].length===1||!confirm('刪除這一欄及內容？'))return;rows.forEach(row=>row.splice(c,1));active.c=Math.min(c,rows[0].length-1)}
  active.value=rows[active.r][active.c];render(true);sync();
 }
 const tableTools=[button('＋列',()=>modifyTable('row+')),button('＋欄',()=>modifyTable('col+')),button('−列',()=>modifyTable('row-')),button('−欄',()=>modifyTable('col-'))];
 function move(delta){
  if(!active)return;const at=blocks.indexOf(active.block),next=at+delta;
  if(next<0||next>=blocks.length)return;
  blocks.splice(at,1);blocks.splice(next,0,active.block);render(false);sync();
 }
 const up=button('上移',()=>move(-1)),down=button('下移',()=>move(1));
 const remove=button('移除',()=>{
  if(!active||!confirm('移除此內容區塊？'))return;
  blocks.splice(blocks.indexOf(active.block),1);if(!blocks.length)blocks.push({type:'text',...cell()});
  active=null;render(false);sync();
 });
 function updateTools(){
  const value=target(),table=active?.block?.type==='table';
  [bold,underline,highlight,select].forEach(b=>b.disabled=!value||active.block.type==='attachment');
  [[bold,'bold'],[underline,'underline'],[highlight,'highlight']].forEach(([b,k])=>b.setAttribute('aria-pressed',String(!!value?.[k])));
  select.value=value?.color||'';tableTools.forEach(b=>b.hidden=!table);
  [up,down,remove].forEach(b=>b.disabled=!active);
 }
 function resize(input){input.style.height='auto';input.style.height=Math.max(input.scrollHeight,36)+'px'}
 function inputFor(block,value,r=0,c=0){
  const input=element('textarea','rn-input');input.rows=1;input.value=value.text;
  input.setAttribute('aria-label',block.type==='table'?'第 '+(r+1)+' 列，第 '+(c+1)+' 欄':'記事文字');
  input.placeholder=block.type==='text'?'輸入記事內容':'';
  style(input,value);
  const activate=()=>{active={block,value,r,c};selected=input;updateTools()};
  input.addEventListener('focus',activate);
  input.addEventListener('input',()=>{value.text=input.value;resize(input);sync()});
  if(active?.value===value)selected=input;
  return input;
 }
 function render(focus){
  canvas.replaceChildren();selected=null;
  blocks.forEach(block=>{
   if(block.type==='table')canvas.append(tableNode(block,(value,r,c)=>inputFor(block,value,r,c)));
   else if(block.type==='attachment'){
    const b=element('button','alt rn-attachment',attachmentLabel(block.line));b.type='button';
    b.onclick=()=>{active={block,value:null};selected=null;updateTools()};canvas.append(b);
   }else canvas.append(inputFor(block,block));
  });
  updateTools();
  requestAnimationFrame(()=>{canvas.querySelectorAll('textarea').forEach(resize);if(focus&&selected)selected.focus({preventScroll:true})});
 }
 return {
  load(content){blocks=parseNote(content,isAttachment);if(!blocks.length)blocks=[{type:'text',...cell()}];active=null;render(false)},
  focus(){canvas.querySelector('textarea')?.focus({preventScroll:true})}
 };
}
