-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "RoleKey" AS ENUM ('REQUESTER', 'MANAGER', 'TOOL_ADMIN', 'SECURITY');

-- CreateEnum
CREATE TYPE "RequestState" AS ENUM ('DRAFT', 'SUBMITTED', 'VALIDATING', 'BLOCKED', 'AWAITING_APPROVAL', 'CHANGES_REQUESTED', 'APPROVED', 'REJECTED', 'ISSUING', 'ISSUE_FAILED', 'FULFILLED', 'RESOLVED_WITHOUT_KEY', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "RequestType" AS ENUM ('NEW', 'RENEWAL');

-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CHANGES', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "CredentialStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'REVOKED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "LoanStatus" AS ENUM ('ACTIVE', 'IN_REVIEW', 'SUSPENDED', 'EXPIRED', 'REVOKED', 'ENDED');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('QUEUED', 'SUCCEEDED', 'FAILED');

-- CreateTable
CREATE TABLE "Role" (
    "key" "RoleKey" NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "Role_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "Team" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "managerId" TEXT,
    "backupTeamId" TEXT,

    CONSTRAINT "Team_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT,
    "roleKey" "RoleKey" NOT NULL DEFAULT 'REQUESTER',
    "teamId" TEXT NOT NULL,
    "employed" BOOLEAN NOT NULL DEFAULT true,
    "demoListed" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "tokenHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("tokenHash")
);

-- CreateTable
CREATE TABLE "Tool" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "backupAdminId" TEXT NOT NULL,

    CONSTRAINT "Tool_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Resource" (
    "key" TEXT NOT NULL,
    "toolId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sensitivity" TEXT NOT NULL,
    "serious" BOOLEAN NOT NULL DEFAULT false,
    "minPermission" TEXT NOT NULL,
    "minReach" TEXT NOT NULL,
    "templateKey" TEXT,
    "access" TEXT NOT NULL,
    "confirmText" TEXT,

    CONSTRAINT "Resource_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "AccessTemplate" (
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "resourceKey" TEXT NOT NULL,
    "permission" TEXT NOT NULL,
    "reach" TEXT NOT NULL,
    "maxDays" INTEGER NOT NULL,
    "autoApprove" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "AccessTemplate_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "Credential" (
    "id" TEXT NOT NULL,
    "keyId" TEXT NOT NULL,
    "connects" TEXT NOT NULL,
    "capability" TEXT NOT NULL,
    "accessLevel" TEXT NOT NULL,
    "toolId" TEXT NOT NULL,
    "resourceKey" TEXT,
    "teamId" TEXT,
    "environment" TEXT NOT NULL DEFAULT 'Production',
    "creatorName" TEXT,
    "creatorEmployed" BOOLEAN,
    "purpose" TEXT,
    "ownerId" TEXT,
    "lastUsedAt" TIMESTAMP(3),
    "turnOffImpact" TEXT,
    "notice" TEXT,
    "sharedOutput" TEXT,
    "sensitivity" TEXT NOT NULL,
    "reach" TEXT NOT NULL,
    "riskLevel" TEXT NOT NULL,
    "recommendedPermission" TEXT,
    "critical" BOOLEAN NOT NULL DEFAULT false,
    "status" "CredentialStatus" NOT NULL DEFAULT 'ACTIVE',
    "source" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "reviewDate" TIMESTAMP(3),
    "pendingBorrowerId" TEXT,
    "transferDueAt" TIMESTAMP(3),

    CONSTRAINT "Credential_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Request" (
    "id" TEXT NOT NULL,
    "publicId" TEXT NOT NULL,
    "type" "RequestType" NOT NULL DEFAULT 'NEW',
    "loanId" TEXT,
    "state" "RequestState" NOT NULL DEFAULT 'DRAFT',
    "step" INTEGER NOT NULL DEFAULT 0,
    "requesterId" TEXT NOT NULL,
    "borrowerId" TEXT NOT NULL,
    "teamId" TEXT,
    "leadId" TEXT,
    "backupTeamId" TEXT,
    "transferRoute" TEXT NOT NULL DEFAULT '',
    "toolId" TEXT,
    "environment" TEXT NOT NULL DEFAULT 'Production',
    "application" TEXT NOT NULL DEFAULT '',
    "resourceKey" TEXT,
    "action" TEXT NOT NULL DEFAULT '',
    "process" TEXT NOT NULL DEFAULT '',
    "permission" TEXT NOT NULL DEFAULT '',
    "reach" TEXT NOT NULL DEFAULT '',
    "resourceDetail" TEXT NOT NULL DEFAULT '',
    "sensitivity" TEXT NOT NULL DEFAULT '',
    "consequence" TEXT NOT NULL DEFAULT '',
    "frequency" TEXT NOT NULL DEFAULT '',
    "durationDays" INTEGER NOT NULL DEFAULT 90,
    "reviewDate" TIMESTAMP(3),
    "expiryDate" TIMESTAMP(3),
    "offSwitch" TEXT NOT NULL DEFAULT '',
    "turnOffImpact" TEXT NOT NULL DEFAULT '',
    "recallPlan" TEXT NOT NULL DEFAULT '',
    "rollbackPlan" TEXT NOT NULL DEFAULT '',
    "emergency" BOOLEAN NOT NULL DEFAULT false,
    "incidentId" TEXT NOT NULL DEFAULT '',
    "reason" TEXT NOT NULL DEFAULT '',
    "neededBy" TIMESTAMP(3),
    "sourceText" TEXT,
    "sourceSubmitted" TIMESTAMP(3),
    "matchChecked" BOOLEAN NOT NULL DEFAULT false,
    "matchCredId" TEXT,
    "diffReason" TEXT NOT NULL DEFAULT '',
    "riskLevel" TEXT,
    "risk" JSONB,
    "asked" JSONB,
    "granted" JSONB,
    "blockedReason" TEXT,
    "submittedAt" TIMESTAMP(3),
    "round" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Request_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Approval" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "round" INTEGER NOT NULL,
    "slot" TEXT NOT NULL,
    "approverId" TEXT NOT NULL,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "reason" TEXT,
    "conditions" TEXT,
    "narrowed" BOOLEAN NOT NULL DEFAULT false,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "escalateAt" TIMESTAMP(3),
    "escalated" BOOLEAN NOT NULL DEFAULT false,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "Approval_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Loan" (
    "id" TEXT NOT NULL,
    "publicId" TEXT NOT NULL,
    "requestId" TEXT,
    "credentialId" TEXT NOT NULL,
    "borrowerId" TEXT NOT NULL,
    "backupTeamId" TEXT,
    "leadId" TEXT,
    "purpose" TEXT NOT NULL,
    "permission" TEXT NOT NULL,
    "reach" TEXT NOT NULL,
    "accessLimit" TEXT NOT NULL,
    "templateKey" TEXT,
    "frequency" TEXT NOT NULL DEFAULT '',
    "offSwitch" TEXT NOT NULL DEFAULT '',
    "turnOffImpact" TEXT NOT NULL DEFAULT '',
    "recallPlan" TEXT NOT NULL DEFAULT '',
    "rollbackPlan" TEXT NOT NULL DEFAULT '',
    "status" "LoanStatus" NOT NULL DEFAULT 'ACTIVE',
    "emergency" BOOLEAN NOT NULL DEFAULT false,
    "fullRecordDueAt" TIMESTAMP(3),
    "fullRecordAt" TIMESTAMP(3),
    "nextDayReviewAt" TIMESTAMP(3),
    "reviewDone" BOOLEAN NOT NULL DEFAULT false,
    "reviewReminded" BOOLEAN NOT NULL DEFAULT false,
    "startedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Loan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Incident" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "requestId" TEXT,
    "summary" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "openedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Incident_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IssuanceJob" (
    "id" TEXT NOT NULL,
    "requestId" TEXT,
    "credentialId" TEXT,
    "kind" TEXT NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "reference" TEXT,
    "runAfter" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IssuanceJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "link" TEXT NOT NULL,
    "read" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" SERIAL NOT NULL,
    "actorId" TEXT,
    "actorName" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'workflow',
    "subjectType" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "reason" TEXT,
    "previousState" TEXT,
    "newState" TEXT,
    "simulated" BOOLEAN NOT NULL DEFAULT false,
    "at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Setting" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "demoAnchor" TIMESTAMP(3) NOT NULL,
    "realAnchor" TIMESTAMP(3) NOT NULL,
    "failNext" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "Setting_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Team_name_key" ON "Team"("name");

-- CreateIndex
CREATE UNIQUE INDEX "User_name_key" ON "User"("name");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Tool_name_key" ON "Tool"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Credential_keyId_key" ON "Credential"("keyId");

-- CreateIndex
CREATE INDEX "Credential_toolId_resourceKey_idx" ON "Credential"("toolId", "resourceKey");

-- CreateIndex
CREATE INDEX "Credential_ownerId_idx" ON "Credential"("ownerId");

-- CreateIndex
CREATE INDEX "Credential_status_idx" ON "Credential"("status");

-- CreateIndex
CREATE UNIQUE INDEX "Request_publicId_key" ON "Request"("publicId");

-- CreateIndex
CREATE INDEX "Request_requesterId_idx" ON "Request"("requesterId");

-- CreateIndex
CREATE INDEX "Request_borrowerId_idx" ON "Request"("borrowerId");

-- CreateIndex
CREATE INDEX "Request_state_idx" ON "Request"("state");

-- CreateIndex
CREATE INDEX "Approval_approverId_status_idx" ON "Approval"("approverId", "status");

-- CreateIndex
CREATE INDEX "Approval_requestId_idx" ON "Approval"("requestId");

-- CreateIndex
CREATE UNIQUE INDEX "Loan_publicId_key" ON "Loan"("publicId");

-- CreateIndex
CREATE UNIQUE INDEX "Loan_credentialId_key" ON "Loan"("credentialId");

-- CreateIndex
CREATE INDEX "Loan_borrowerId_idx" ON "Loan"("borrowerId");

-- CreateIndex
CREATE INDEX "Loan_status_idx" ON "Loan"("status");

-- CreateIndex
CREATE INDEX "IssuanceJob_status_idx" ON "IssuanceJob"("status");

-- CreateIndex
CREATE INDEX "Notification_userId_read_idx" ON "Notification"("userId", "read");

-- CreateIndex
CREATE INDEX "AuditEvent_subjectType_subjectId_idx" ON "AuditEvent"("subjectType", "subjectId");

-- AddForeignKey
ALTER TABLE "Team" ADD CONSTRAINT "Team_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_roleKey_fkey" FOREIGN KEY ("roleKey") REFERENCES "Role"("key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Resource" ADD CONSTRAINT "Resource_toolId_fkey" FOREIGN KEY ("toolId") REFERENCES "Tool"("id") ON DELETE CASCADE ON UPDATE CASCADE;

