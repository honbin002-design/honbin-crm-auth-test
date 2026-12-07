// Emulator-only contract fixture for the existing immutable note-service event.
// The checked-in legacy rules snapshot predates this service. Do not deploy
// this derived fixture or treat it as production rules readback.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
const path='.test-rules/firestore.emulator.rules';
let s=readFileSync(path,'utf8');
const start=s.indexOf('      match /notes/{noteId} {',s.indexOf('match /groups/{groupId}'));
assert.ok(start>=0);
const end=s.indexOf('// BEGIN ORDERS V1 ADDITIVE EXTENSION',start);
assert.ok(end>start);
const target=s.slice(start,end);
assert.match(target,/allow update: if canEditGroup\(groupId\) && safeNoteUpdate\(\)/);
const patch=target.replace(/allow update: if canEditGroup\(groupId\) && safeNoteUpdate\(\)/,`allow update: if canEditGroup(groupId)
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['title','content','version','updatedAt','lastNotificationEventId'])
          && request.resource.data.version == resource.data.version + 1
          && request.resource.data.updatedAt is timestamp
          && request.resource.data.title is string && request.resource.data.title.size() <= 120
          && request.resource.data.content is string && request.resource.data.content.size() <= 30000
          && resource.data.deleted == false
          && getAfter(/databases/$(database)/documents/groups/$(groupId)/notificationEvents/$(request.resource.data.lastNotificationEventId)).data.itemId == noteId
          && getAfter(/databases/$(database)/documents/groups/$(groupId)/notificationEvents/$(request.resource.data.lastNotificationEventId)).data.revision == request.resource.data.version`);
const event=`
      match /notificationEvents/{eventId} {
        allow get,list: if canViewGroup(groupId);
        allow create: if request.auth != null && request.auth.token.email_verified == true
          && request.resource.data.keys().hasOnly(['kind','itemId','revision','actorUid','changedAt'])
          && request.resource.data.actorUid == request.auth.uid
          && request.resource.data.changedAt is timestamp
          && ((request.resource.data.kind == 'SHARED_NOTE_UPDATED' && canEditGroup(groupId)
           && getAfter(/databases/$(database)/documents/groups/$(groupId)/notes/$(request.resource.data.itemId)).data.lastNotificationEventId == eventId
           && getAfter(/databases/$(database)/documents/groups/$(groupId)/notes/$(request.resource.data.itemId)).data.version == request.resource.data.revision)
          || (request.resource.data.kind in ['ORDER_CREATED','ORDER_UPDATED']
           && getAfter(/databases/$(database)/documents/groups/$(groupId)/orders/$(request.resource.data.itemId)).data.updatedBy == request.auth.uid
           && getAfter(/databases/$(database)/documents/groups/$(groupId)/orders/$(request.resource.data.itemId)).data.lastAuditId == eventId
           && getAfter(/databases/$(database)/documents/groups/$(groupId)/orders/$(request.resource.data.itemId)).data.revision == request.resource.data.revision));
        allow update,delete: if false;
      }
`;
assert.ok(!s.includes('match /notificationEvents/'));
s=s.slice(0,start)+patch+event+s.slice(end);writeFileSync(path,s);
console.log('SYNTHETIC_STOCK_EVENT_CONTRACT_ONLY');
