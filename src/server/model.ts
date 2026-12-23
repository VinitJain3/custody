/** Generated from prisma/schema.prisma: field defaults and relations for the in-browser store. */
export type Model = { fields: Record<string, unknown>; auto: [string, string] | null; updatedAt: string | null; relations?: Record<string, [string, boolean, string, string]> };
export const MODELS: Record<string, Model> = {
 "Role": {
  "fields": {
   "key": null,
   "name": null
  },
  "auto": null,
  "updatedAt": null,
  "relations": {
   "users": [
    "User",
    true,
    "key",
    "roleKey"
   ]
  }
 },
 "Team": {
  "fields": {
   "id": null,
   "name": null,
   "managerId": null,
   "backupTeamId": null
  },
  "auto": [
   "id",
   "id"
  ],
  "updatedAt": null,
  "relations": {
   "manager": [
    "User",
    false,
    "managerId",
    "id"
   ],
   "members": [
    "User",
    true,
    "id",
    "teamId"
   ]
  }
 },
 "User": {
  "fields": {
   "id": null,
   "name": null,
   "email": null,
   "passwordHash": null,
   "roleKey": "REQUESTER",
   "teamId": null,
   "employed": true,
   "demoListed": false
  },
  "auto": [
   "id",
   "id"
  ],
  "updatedAt": null,
  "relations": {
   "role": [
    "Role",
    false,
    "roleKey",
    "key"
   ],
   "team": [
    "Team",
    false,
    "teamId",
    "id"
   ],
   "managerOf": [
    "Team",
    true,
    "id",
    "managerId"
   ],
   "sessions": [
    "Session",
    true,
    "id",
    "userId"
   ]
  }
 },
 "Session": {
  "fields": {
   "tokenHash": null,
   "userId": null,
   "expiresAt": null
  },
  "auto": null,
  "updatedAt": null,
  "relations": {
   "user": [
    "User",
    false,
    "userId",
    "id"
   ]
  }
 },
 "Tool": {
  "fields": {
   "id": null,
   "name": null,
   "adminId": null,
   "backupAdminId": null,
   "lastCheckedAt": null
  },
  "auto": [
   "id",
   "id"
  ],
  "updatedAt": null,
  "relations": {
   "resources": [
    "Resource",
    true,
    "id",
    "toolId"
   ]
  }
 },
 "Resource": {
  "fields": {
   "key": null,
   "toolId": null,
   "name": null,
   "sensitivity": null,
   "serious": false,
   "minPermission": null,
   "minReach": null,
   "templateKey": null,
   "access": null,
   "confirmText": null,
   "ownerTeam": null
  },
  "auto": null,
  "updatedAt": null,
  "relations": {
   "tool": [
    "Tool",
    false,
    "toolId",
    "id"
   ]
  }
 },
 "AccessTemplate": {
  "fields": {
   "key": null,
   "name": null,
   "resourceKey": null,
   "permission": null,
   "reach": null,
   "maxDays": null,
   "autoApprove": false
  },
  "auto": null,
  "updatedAt": null
 },
 "Credential": {
  "fields": {
   "id": null,
   "keyId": null,
   "connects": null,
   "capability": null,
   "accessLevel": null,
   "toolId": null,
   "resourceKey": null,
   "teamId": null,
   "environment": "Production",
   "creatorName": null,
   "creatorEmployed": null,
   "purpose": null,
   "ownerId": null,
   "lastUsedAt": null,
   "turnOffImpact": null,
   "notice": null,
   "sharedOutput": null,
   "sensitivity": null,
   "reach": null,
   "riskLevel": null,
   "recommendedPermission": null,
   "critical": false,
   "status": "ACTIVE",
   "source": null,
   "createdAt": null,
   "expiresAt": null,
   "reviewDate": null,
   "pendingBorrowerId": null,
   "transferDueAt": null,
   "reviewStage": 0,
   "pauseDueAt": null,
   "confirmRun": false
  },
  "auto": [
   "id",
   "id"
  ],
  "updatedAt": null
 },
 "Request": {
  "fields": {
   "id": null,
   "publicId": null,
   "type": "NEW",
   "loanId": null,
   "state": "DRAFT",
   "step": 0,
   "requesterId": null,
   "borrowerId": null,
   "teamId": null,
   "leadId": null,
   "backupTeamId": null,
   "transferRoute": "",
   "toolId": null,
   "environment": "Production",
   "application": "",
   "resourceKey": null,
   "action": "",
   "process": "",
   "permission": "",
   "reach": "",
   "resourceDetail": "",
   "sensitivity": "",
   "consequence": "",
   "frequency": "",
   "durationDays": 90,
   "reviewDate": null,
   "expiryDate": null,
   "offSwitch": "",
   "turnOffImpact": "",
   "recallPlan": "",
   "rollbackPlan": "",
   "emergency": false,
   "incidentId": "",
   "reason": "",
   "neededBy": null,
   "sourceText": null,
   "sourceSubmitted": null,
   "matchChecked": false,
   "matchCredId": null,
   "shareStatus": null,
   "diffReason": "",
   "riskLevel": null,
   "risk": null,
   "asked": null,
   "granted": null,
   "blockedReason": null,
   "submittedAt": null,
   "round": 0,
   "createdAt": null,
   "updatedAt": null
  },
  "auto": [
   "id",
   "id"
  ],
  "updatedAt": "updatedAt"
 },
 "Approval": {
  "fields": {
   "id": null,
   "requestId": null,
   "round": null,
   "slot": null,
   "approverId": null,
   "status": "PENDING",
   "reason": null,
   "conditions": null,
   "narrowed": false,
   "dueAt": null,
   "escalateAt": null,
   "escalated": false,
   "decidedAt": null
  },
  "auto": [
   "id",
   "id"
  ],
  "updatedAt": null
 },
 "Loan": {
  "fields": {
   "id": null,
   "publicId": null,
   "requestId": null,
   "credentialId": null,
   "borrowerId": null,
   "backupTeamId": null,
   "leadId": null,
   "purpose": null,
   "permission": null,
   "reach": null,
   "accessLimit": null,
   "templateKey": null,
   "frequency": "",
   "offSwitch": "",
   "turnOffImpact": "",
   "recallPlan": "",
   "rollbackPlan": "",
   "status": "ACTIVE",
   "emergency": false,
   "fullRecordDueAt": null,
   "fullRecordAt": null,
   "nextDayReviewAt": null,
   "reviewDone": false,
   "reviewReminded": false,
   "startedAt": null
  },
  "auto": [
   "id",
   "id"
  ],
  "updatedAt": null
 },
 "Incident": {
  "fields": {
   "id": null,
   "reference": null,
   "requestId": null,
   "summary": null,
   "kind": null,
   "openedAt": null
  },
  "auto": [
   "id",
   "id"
  ],
  "updatedAt": null
 },
 "IssuanceJob": {
  "fields": {
   "id": null,
   "requestId": null,
   "credentialId": null,
   "kind": null,
   "status": "QUEUED",
   "attempts": 0,
   "error": null,
   "reference": null,
   "runAfter": null
  },
  "auto": [
   "id",
   "id"
  ],
  "updatedAt": null
 },
 "Notification": {
  "fields": {
   "id": null,
   "userId": null,
   "title": null,
   "body": null,
   "link": null,
   "read": false,
   "createdAt": null
  },
  "auto": [
   "id",
   "id"
  ],
  "updatedAt": null
 },
 "AuditEvent": {
  "fields": {
   "id": null,
   "actorId": null,
   "actorName": null,
   "role": null,
   "action": null,
   "category": "workflow",
   "subjectType": null,
   "subjectId": null,
   "reason": null,
   "previousState": null,
   "newState": null,
   "simulated": false,
   "at": null
  },
  "auto": [
   "id",
   "int"
  ],
  "updatedAt": null
 },
 "Setting": {
  "fields": {
   "id": 1,
   "demoAnchor": null,
   "realAnchor": null,
   "failNext": false
  },
  "auto": null,
  "updatedAt": null
 }
} as never;
