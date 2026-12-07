import test from 'node:test';
import assert from 'node:assert/strict';
import {parseNote,serializeNote,setSavedStockCompletion} from '../note-rich-editor.mjs';
const cell=(text,extra={})=>({text,...extra});
const h=['客戶名稱','進貨日期','銷貨日期','進貨數量','銷貨數量'].map(t=>cell(t));
const row=[cell('合成客戶',{complete:false}),cell(''),cell('12/07',{year:2026}),cell(''),cell('3')];
const table={type:'table',rows:[h,row],opening:'24',orders:{sales:[['合成客戶','2026-12-06','3']],purchase:[['2026-12-06','6']]}};
const content='前後未修改\n'+serializeNote([table])+'\n附件或其他說明';
test('quick completion updates only the intended cell and leaves adjacent original text',()=>{
 const result=setSavedStockCompletion(content,1,1,false,true);
 const t=parseNote(result)[1];
 assert.equal(t.rows[1][0].complete,true);assert.equal(t.opening,'24');assert.deepEqual(t.orders,table.orders);
 assert.ok(result.startsWith('前後未修改\n'));assert.ok(result.endsWith('\n附件或其他說明'));
 assert.throws(()=>setSavedStockCompletion(result,1,1,false,true),/重新開啟/);
 assert.throws(()=>setSavedStockCompletion(result,1,0,true,false));
});
test('ambiguous duplicated tables and empty rows fail closed',()=>{
 const both=serializeNote([table,table]);assert.throws(()=>setSavedStockCompletion(both,0,1,false,true),/唯一/);
 const empty=serializeNote([{...table,rows:[h,h.map(()=>cell(''))]}]);assert.throws(()=>setSavedStockCompletion(empty,0,1,true,false));
});
