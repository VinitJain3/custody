export const PERMISSIONS = { READ: "Read", POST: "Post", WRITE: "Write", ADMIN: "Admin" } as const;
export const PERMISSION_HELP: Record<string, string> = { READ: "Can look, can't change anything", POST: "Can send messages", WRITE: "Can make changes", ADMIN: "Full control, including other people's access" };
export const REACH = { ONE: "One named item", SELECTED: "Several named items", ALL: "Everything in the tool", UNKNOWN: "Not sure" } as const;
export const SENSITIVITY = { INTERNAL: "Ordinary internal", CONFIDENTIAL: "Confidential business", CUSTOMER: "Customer", FINANCIAL: "Financial", CODE: "Private code", UNKNOWN: "Not sure" } as const;
export const FREQUENCIES = ["Continuously", "Hourly", "Daily", "Weekly", "Monthly", "Quarterly", "Once"];
export const ENVIRONMENTS = ["Production", "Test", "Unknown"];
export const DURATIONS: [number, string][] = [[1, "24 hours"], [7, "7 days"], [30, "30 days"], [90, "90 days"], [365, "12 months"]];
export const durationLabel = (d: number) => DURATIONS.find(([v]) => v === d)?.[1] ?? `${d} days`;
export const STATE_LABEL: Record<string, string> = {
  DRAFT: "Draft", SUBMITTED: "Submitted", VALIDATING: "Validating", BLOCKED: "Blocked", AWAITING_APPROVAL: "Awaiting approval",
  CHANGES_REQUESTED: "Changes requested", APPROVED: "Approved", REJECTED: "Declined", ISSUING: "Issuing", ISSUE_FAILED: "Issue failed",
  FULFILLED: "Fulfilled", RESOLVED_WITHOUT_KEY: "Resolved without key", WITHDRAWN: "Withdrawn",
  ACTIVE: "Active", IN_REVIEW: "In review", SUSPENDED: "Suspended", EXPIRED: "Expired", REVOKED: "Turned off", ENDED: "Ended",
  PENDING: "Pending", CHANGES: "Changes requested", SUPERSEDED: "Not needed", QUEUED: "Queued", SUCCEEDED: "Succeeded", FAILED: "Failed",
};
export const SLOT_LABEL: Record<string, string> = { TOOL_ADMIN: "Tool admin", OWNER: "Business owner", MANAGER: "Manager", SECURITY: "Security" };
export const ROLE_LABEL: Record<string, string> = { REQUESTER: "Requester", MANAGER: "Manager", TOOL_ADMIN: "Tool administrator", SECURITY: "Security" };
export const EDITABLE_STATES = ["DRAFT", "CHANGES_REQUESTED", "BLOCKED"];
