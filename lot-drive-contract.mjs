var HonbinLotContract = (function(){
 'use strict';
 var HEADER='schema,source_row_id,sales_date,customer,part_number,quantity,lot_no';
 var SCHEMA='HONBIN_CRM_OUT_LOT_V1', LIMIT=100;
 var STAMP=/^\d{4}-\d{2}-\d{2}$/;
 function day(v){if(typeof v!=='string'||!STAMP.test(v))throw Error('LOT_INVALID_DATE');var t=new Date(v+'T00:00:00Z');if(!isFinite(t.getTime())||t.toISOString().slice(0,10)!==v)throw Error('LOT_INVALID_DATE');return v;}
 function field(v,length){if(typeof v!=='string'||!v||v.length>length||v!==v.normalize('NFKC').trim()||/[\u0000-\u001F\u007F\u2028\u2029\u202A-\u202E\u2066-\u2069]/u.test(v))throw Error('LOT_INVALID_FIELD');return v;}
 function id(v){if(typeof v!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(v))throw Error('LOT_INVALID_ID');return v;}
 function amount(v){if(typeof v!=='string'||!/^(?:0|[1-9]\d{0,8})(?:\.\d{0,5}[1-9])?$/.test(v)||!/\d*[1-9]/.test(v))throw Error('LOT_INVALID_QTY');return v;}
 function clean(r){if(!r||typeof r!=='object')throw Error('LOT_INVALID_ROW');return {id:id(r.id),date:day(r.date),customer:field(r.customer,120),product:field(r.product,100),qty:amount(r.qty),lot:field(r.lot,120)};}
 function protectedText(v){return /^[=+\-@']/.test(v)?"'"+v:v;}
 function unprotect(v){return /^'[=+\-@']/.test(v)?v.slice(1):v;}
 function q(s){return '"'+s.replace(/"/g,'""')+'"';}
 function canonical(rows){
  if(!Array.isArray(rows)||!rows.length||rows.length>LIMIT)throw Error('LOT_ROW_LIMIT');
  var keys=new Set();
  var cleanRows=rows.map(clean).sort(function(a,b){return (a.date+'|'+a.id)<(b.date+'|'+b.id)?-1:1});
  cleanRows.forEach(function(r){var k=r.date+'|'+r.id;if(keys.has(k))throw Error('LOT_DUPLICATE_ROW');keys.add(k);});
  return cleanRows;
 }
 function write(rows){return HEADER+'\r\n'+canonical(rows).map(function(r){return [SCHEMA,r.id,r.date,protectedText(r.customer),protectedText(r.product),r.qty,protectedText(r.lot)].map(q).join(',');}).join('\r\n')+'\r\n';}
 function read(csv){
  if(typeof csv!=='string'||csv.length>85000||!csv.endsWith('\r\n'))throw Error('LOT_FILE_INVALID');
  var lines=csv.slice(0,-2).split('\r\n');if(lines.shift()!==HEADER)throw Error('LOT_FORMAT_UNKNOWN');
  var rows=lines.map(function(line){
   if(!/^(?:"(?:[^"]|"")*")(?:,"(?:[^"]|"")*"){6}$/.test(line))throw Error('LOT_INVALID_CSV_ROW');
   var a=Array.from(line.matchAll(/"((?:[^"]|"")*)"/g),function(m){return m[1].replace(/""/g,'"');});
   if(a.length!==7||a[0]!==SCHEMA)throw Error('LOT_FORMAT_UNKNOWN');
   return clean({id:a[1],date:a[2],customer:unprotect(a[3]),product:unprotect(a[4]),qty:a[5],lot:unprotect(a[6])});
  });
  if(write(rows)!==csv)throw Error('LOT_FILE_NOT_CANONICAL');
  return rows;
 }
 return Object.freeze({write:write,read:read,clean:clean,day:day,id:id,LIMIT:LIMIT});
})();
export default HonbinLotContract;
