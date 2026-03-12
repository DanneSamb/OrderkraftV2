export const permissionSections = {
  dashboard: ["DASHBOARD_VIEW"],
  customers: ["CUSTOMERS_VIEW", "CUSTOMERS_MANAGE", "CUSTOMERS_DELETE"],
  invoices: ["INVOICES_VIEW", "INVOICES_MANAGE", "INVOICES_APPROVE"],
  bookings: ["BOOKINGS_VIEW", "BOOKINGS_MANAGE", "BOOKINGS_ASSIGN"],
  settings: ["SETTINGS_VIEW", "SETTINGS_MANAGE"],
  employees: ["EMPLOYEES_VIEW", "EMPLOYEES_MANAGE"]
} as const;

export const allPermissions = [
  "DASHBOARD_VIEW",
  "CUSTOMERS_VIEW",
  "CUSTOMERS_MANAGE",
  "CUSTOMERS_DELETE",
  "INVOICES_VIEW",
  "INVOICES_MANAGE",
  "INVOICES_APPROVE",
  "BOOKINGS_VIEW",
  "BOOKINGS_MANAGE",
  "BOOKINGS_ASSIGN",
  "SETTINGS_VIEW",
  "SETTINGS_MANAGE",
  "EMPLOYEES_VIEW",
  "EMPLOYEES_MANAGE"
] as const;

export const invoiceStatuses = [
  "DRAFT",
  "SUBMITTED",
  "APPROVED",
  "SENT",
  "PAID",
  "OVERDUE",
  "CANCELLED"
] as const;

export const bookingStatuses = ["PLANNED", "COMPLETED", "CANCELLED"] as const;

export const weekdays = [
  { value: 1, label: "Måndag" },
  { value: 2, label: "Tisdag" },
  { value: 3, label: "Onsdag" },
  { value: 4, label: "Torsdag" },
  { value: 5, label: "Fredag" },
  { value: 6, label: "Lördag" },
  { value: 0, label: "Söndag" }
] as const;
