import {attachmentLine,appendAttachment,MAX_ATTACHMENT_BYTES} from './crm-drive-client.mjs?v=20261208-lotmarks1';
export const MAX_TASK_ATTACHMENTS=5;
export function taskAttachments(text){return String(text||'').split('\n').map(attachmentLine).filter(Boolean);}
export function appendTaskAttachment(text,file){
 if(taskAttachments(text).some(x=>x.id===file.id))return String(text||'');
 if(taskAttachments(text).length>=MAX_TASK_ATTACHMENTS)throw Error('每項任務最多 5 個附件。');
 const result=appendAttachment(text,file);
 if(result.length>3000)throw Error('任務說明接近上限，請先縮短文字。');
 return result;
}
export function validateTaskFiles(input,before){
 const files=[...input];
 if(!files.length)throw Error('請先選擇照片或檔案。');
 if(files.length+taskAttachments(before).length>MAX_TASK_ATTACHMENTS)throw Error('每項任務最多 5 個附件。');
 if(files.some(x=>!x||!Number.isSafeInteger(x.size)||x.size<1||x.size>MAX_ATTACHMENT_BYTES))throw Error('每個附件須介於 1 byte 與 20 MB。');
 if(String(before||'').length+files.length*900>3000)throw Error('任務說明接近上限，請先縮短文字。');
 return files;
}
