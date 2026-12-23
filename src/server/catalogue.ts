/**
 * Demo configuration that the workbook doesn't hold: accounts, tool resources, access templates and the
 * policy classification of each key (derived from its "What it can do" text, not from invented evidence).
 */
import type { RoleKey } from "@prisma/client";

const person = (name: string, team: string, role: RoleKey = "REQUESTER", listed = false, employed = true) => ({ name, team, role, listed, employed });

const teams = ["Product Analytics", "Mobile", "Marketing", "Finance Systems", "Engineering", "Security", "Platform", "Sales Analytics", "Finance", "Support Engineering", "People Ops", "Growth", "Data Engineering", "Infrastructure"];
const people = [
  person("Meera Joshi", "Product Analytics", "REQUESTER", true), person("Samir Patel", "Product Analytics", "MANAGER", true),
  person("Omar Haddad", "Mobile", "REQUESTER", true), person("Katrin Vogel", "Mobile", "MANAGER", true),
  person("Chloe Martin", "Marketing", "REQUESTER", true), person("Elena Rossi", "Marketing", "MANAGER", true),
  person("Grace Adeyemi", "Finance Systems", "REQUESTER", true), person("David Kim", "Finance Systems", "MANAGER", true),
  person("Tool Admin", "Engineering", "TOOL_ADMIN", true), person("Backup Admin", "Engineering", "TOOL_ADMIN", true),
  person("Security Admin", "Security", "SECURITY", true),
  person("Department Head", "Engineering", "MANAGER", true),
  person("Nadia Rahman", "Sales Analytics", "REQUESTER", true), person("Arjun Mehta", "Platform"), person("Lena Fischer", "Platform"), person("Tom Okafor", "Finance"),
  person("Wei Zhang", "Data Engineering"), person("Priya Nair", "Support Engineering"), person("Jonas Berg", "Support Engineering"), person("Hannah Weiss", "People Ops"), person("Ines Duarte", "Infrastructure"),
  person("Daniel Cruz", "Finance Systems", "REQUESTER", false, false), person("Sofia Lindqvist", "Platform", "REQUESTER", false, false),
  person("Marcus Bell", "Growth", "REQUESTER", false, false), person("Ravi Kulkarni", "Infrastructure", "REQUESTER", false, false),
];
const managers: Record<string, string> = { "Product Analytics": "Samir Patel", Mobile: "Katrin Vogel", Marketing: "Elena Rossi", "Finance Systems": "David Kim" };
const tools = ["Slack", "CRM", "Billing", "Code repository", "Data warehouse", "Ticketing", "Cloud platform"];

const res = (key: string, toolId: string, name: string, sensitivity: string, minPermission: string, minReach: string, access: string, more: { serious?: boolean; templateKey?: string; confirmText?: string } = {}) =>
  ({ key, toolId, name, sensitivity, minPermission, minReach, access, serious: false, templateKey: null as string | null, confirmText: null as string | null, ...more });
const resources = [
  res("dw.usage", "Data warehouse", "Product usage tables", "INTERNAL", "READ", "ONE", "Read-only product usage tables, no customer details", { templateKey: "DW-READ-USAGE" }),
  res("dw.finance", "Data warehouse", "Finance tables", "FINANCIAL", "READ", "ONE", "Read the named finance tables"),
  res("dw.customer", "Data warehouse", "Customer and renewal tables", "CUSTOMER", "READ", "SELECTED", "Read the named customer tables"),
  res("dw.load", "Data warehouse", "Table loading", "CUSTOMER", "WRITE", "SELECTED", "Write to the named tables only", { serious: true }),
  res("repo.review-settings", "Code repository", "Review settings on selected projects", "CODE", "WRITE", "SELECTED", "Change review settings on the 6 Mobile projects only", { templateKey: "REPO-SETTINGS-SELECTED" }),
  res("repo.code", "Code repository", "Project code", "CODE", "READ", "ONE", "Read code in one named project"),
  res("repo.build", "Code repository", "Builds and releases", "CODE", "WRITE", "SELECTED", "Read code and write build status", { serious: true }),
  res("crm.totals", "CRM", "Deals and sales totals", "CONFIDENTIAL", "READ", "ONE", "Read deals and sales totals only", { templateKey: "CRM-READ-TOTALS" }),
  res("crm.contacts", "CRM", "Contacts", "CUSTOMER", "READ", "SELECTED", "Read selected contacts"),
  res("billing.failed-payments", "Billing", "Failed payments (resend)", "FINANCIAL", "WRITE", "SELECTED", "Resend the failed payments from this incident only", { serious: true, templateKey: "BILLING-RESEND-FAILED", confirmText: "I have confirmed that resending cannot charge a customer twice." }),
  res("billing.refunds", "Billing", "Refunds", "FINANCIAL", "WRITE", "SELECTED", "Issue refunds on named payments", { serious: true }),
  res("billing.invoices", "Billing", "Customer invoices", "FINANCIAL", "WRITE", "SELECTED", "Create and send invoices", { serious: true }),
  res("billing.prices", "Billing", "Prices and plans", "INTERNAL", "READ", "ONE", "Read prices and plans"),
  res("slack.channel", "Slack", "One team channel", "INTERNAL", "POST", "ONE", "Post messages in one named channel", { templateKey: "SLACK-POST-ONE" }),
  res("slack.incidents", "Slack", "Incident channel", "INTERNAL", "POST", "ONE", "Post messages in the incident channel"),
  res("slack.read", "Slack", "Public channel messages", "CONFIDENTIAL", "READ", "SELECTED", "Read named public channels"),
  res("tickets.read", "Ticketing", "Support tickets", "CUSTOMER", "READ", "SELECTED", "Read selected support tickets"),
  res("tickets.write", "Ticketing", "Create and update tickets", "CUSTOMER", "WRITE", "SELECTED", "Create and update tickets in one queue"),
  res("cloud.cost", "Cloud platform", "Usage and cost data", "INTERNAL", "READ", "ONE", "Read usage and cost data"),
  res("cloud.servers", "Cloud platform", "Servers", "INTERNAL", "WRITE", "SELECTED", "Change named servers", { serious: true }),
  res("cloud.backups", "Cloud platform", "Backups", "CUSTOMER", "WRITE", "SELECTED", "Save and delete named backups", { serious: true }),
];
/** Who owns the business data. The workbook doesn't say, so this is a demo assumption. Unlisted data goes to Security. */
const dataOwners: Record<string, string> = { "billing.failed-payments": "Finance Systems", "billing.refunds": "Finance Systems", "billing.invoices": "Finance Systems", "dw.finance": "Finance Systems", "crm.totals": "Marketing", "crm.contacts": "Marketing" };
const tpl = (key: string, name: string, resourceKey: string, permission: string, reach: string, maxDays: number, autoApprove = false) => ({ key, name, resourceKey, permission, reach, maxDays, autoApprove });
const templates = [
  tpl("DW-READ-USAGE", "Read product usage tables", "dw.usage", "READ", "ONE", 365, true),
  tpl("SLACK-POST-ONE", "Post to one channel", "slack.channel", "POST", "ONE", 365, true),
  tpl("REPO-SETTINGS-SELECTED", "Review settings on selected projects", "repo.review-settings", "WRITE", "SELECTED", 7),
  tpl("CRM-READ-TOTALS", "Read sales totals", "crm.totals", "READ", "ONE", 90),
  tpl("BILLING-RESEND-FAILED", "Resend failed payments", "billing.failed-payments", "WRITE", "SELECTED", 1),
];

type KeyClass = { resource: string; reach: string; sensitivity?: string; output?: string; recommended?: string };
const k = (resource: string, reach = "ONE", more: Partial<KeyClass> = {}): KeyClass => ({ resource, reach, ...more });
const keys: Record<string, KeyClass> = {
  "K-01": k("slack.channel", "ONE", { output: "Deploy alerts in #deploys" }), "K-02": k("slack.channel"), "K-03": k("crm.totals", "ONE", { output: "Sales Dashboard" }),
  "K-04": k("crm.totals", "ALL", { sensitivity: "CUSTOMER", recommended: "READ" }), "K-05": k("billing.invoices", "SELECTED"), "K-06": k("repo.code", "ALL"),
  "K-07": k("tickets.write", "SELECTED"), "K-08": k("crm.contacts", "SELECTED"), "K-09": k("repo.build", "SELECTED"), "K-10": k("slack.read", "ALL"),
  "K-11": k("dw.load", "ALL"), "K-12": k("cloud.servers", "ALL"), "K-13": k("crm.contacts", "SELECTED"), "K-14": k("repo.code"),
  "K-15": k("tickets.read", "ALL"), "K-16": k("billing.refunds", "SELECTED"), "K-17": k("slack.channel"), "K-18": k("dw.customer", "ALL"),
  "K-19": k("repo.code", "SELECTED"), "K-20": k("cloud.cost"), "K-21": k("crm.contacts", "SELECTED"), "K-22": k("slack.channel", "ALL"),
  "K-23": k("dw.finance", "SELECTED"), "K-24": k("tickets.write", "SELECTED"), "K-25": k("cloud.backups", "SELECTED"), "K-26": k("repo.code", "ALL"),
  "K-27": k("billing.prices"), "K-28": k("slack.channel"), "K-29": k("dw.customer", "SELECTED"), "K-30": k("tickets.read", "ALL"),
  "K-31": k("repo.code", "ALL"), "K-32": k("crm.contacts", "SELECTED"),
};

/** The four requests, pre-filled from the workbook. The seed sends each one as its requester. */
const common = { offSwitch: "Tool admin", transferRoute: "Lead names a new borrower within 14 days", recallPlan: "The tool admin turns the key off in the tool, then tells the borrower.", rollbackPlan: "Issue a replacement with the same access and confirm the next run works." };
const requests: Record<string, { draft: Record<string, any> }> = {
  "R-1": { draft: { ...common, resourceKey: "dw.usage", application: "Feature usage dashboard", action: "reads product usage tables", process: "product feature reporting", permission: "READ", reach: "ONE", resourceDetail: "Product usage tables, no customer details", sensitivity: "INTERNAL", consequence: "A dashboard shows old numbers", frequency: "Daily", durationDays: 365, reviewDate: "2027-12-22", turnOffImpact: "The feature usage dashboard stops updating" } },
  "R-2": { draft: { ...common, resourceKey: "repo.review-settings", application: "Settings script", action: "applies the same review settings to six projects", process: "the Mobile team's code reviews", permission: "ADMIN", reach: "ALL", resourceDetail: "Every project in the code repository", sensitivity: "CODE", consequence: "Code or access on any project could be changed", frequency: "Once", durationDays: 90, reviewDate: "2027-01-15", turnOffImpact: "Review settings have to be changed by hand" } },
  "R-3": { draft: { ...common, resourceKey: "crm.totals", application: "Weekly sales summary", action: "reads deals and sales totals", process: "the weekly marketing review", permission: "READ", reach: "ONE", resourceDetail: "Deals and sales totals", sensitivity: "CONFIDENTIAL", consequence: "Sales figures could reach the wrong people", frequency: "Weekly", durationDays: 90, reviewDate: "2027-03-15", turnOffImpact: "The weekly summary has to be filled in by hand" } },
  // R-4 is the emergency form. The workbook has no incident ID, so a clearly made-up one is used.
  "R-4": { draft: { ...common, emergency: true, incidentId: "DEMO-INC-001", resourceKey: "billing.failed-payments", application: "Payment resend job", action: "resends the failed customer payments", process: "recovering failed customer payments", permission: "WRITE", reach: "SELECTED", resourceDetail: "The 212 failed payments", sensitivity: "FINANCIAL", consequence: "212 customer payments are affected", reason: "212 customer payments have failed since 13:30", durationDays: 1 } },
};

export default { teams, people, managers, tools, resources: resources.map((r) => ({ ...r, ownerTeam: dataOwners[r.key] ?? null })), templates, keys, requests };
