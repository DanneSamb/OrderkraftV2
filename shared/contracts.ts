import { allPermissions, bookingStatuses, invoiceStatuses } from "./constants";

export type Permission = (typeof allPermissions)[number];
export type InvoiceStatus = (typeof invoiceStatuses)[number];
export type BookingStatus = (typeof bookingStatuses)[number];
export type UserRole = "ADMIN" | "EMPLOYEE";

export type SessionUser = {
  id: string;
  username: string;
  role: UserRole;
  fullName: string;
  email: string | null;
  phone: string | null;
  title: string | null;
  permissions: Permission[];
};

export type CustomerInstallation = {
  id: string;
  customerId: string;
  label: string;
  installationType: string;
  model: string | null;
  serialNumber: string | null;
  metadata: string | null;
};

export type CustomerRecord = {
  id: string;
  customerNumber: string;
  name: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  postalCode: string | null;
  city: string | null;
  organizationNumber: string | null;
  propertyDesignation: string | null;
  assignedUserId: string | null;
  assignedUserName: string | null;
  notes: string | null;
  installations: CustomerInstallation[];
  createdAt: string;
  updatedAt: string;
};

export type BookingImage = {
  id: string;
  bookingId: string;
  fileName: string;
  originalName: string;
  mimeType: string;
  fileSize: number;
  url: string;
};

export type BookingRecord = {
  id: string;
  customerId: string;
  customerName: string;
  assignedUserId: string;
  assignedUserName: string;
  createdByUserId: string;
  date: string;
  startTime: string;
  durationHours: number;
  description: string;
  status: BookingStatus;
  images: BookingImage[];
  createdAt: string;
  updatedAt: string;
};

export type InvoiceLineType = "LABOR" | "MATERIAL" | "CUSTOM";

export type InvoiceLineItem = {
  id: string;
  invoiceId: string;
  lineType: InvoiceLineType;
  description: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  lineTotal: number;
  sortOrder: number;
};

export type InvoiceHistoryItem = {
  id: string;
  invoiceId: string;
  actorUserId: string | null;
  actorName: string | null;
  fromStatus: InvoiceStatus | null;
  toStatus: InvoiceStatus | null;
  note: string | null;
  createdAt: string;
};

export type InvoiceRecord = {
  id: string;
  invoiceNumber: string;
  customerId: string;
  customerName: string;
  createdByUserId: string;
  createdByUserName: string;
  status: InvoiceStatus;
  invoiceDate: string;
  dueDate: string;
  paymentTermsDays: number;
  reference: string | null;
  customerNumber: string | null;
  orderNumber: string | null;
  lateFeePercent: number;
  vatPercent: number;
  notes: string | null;
  subtotalLabor: number;
  subtotalMaterial: number;
  subtotalAmount: number;
  vatAmount: number;
  totalAmount: number;
  lineItems: InvoiceLineItem[];
  history: InvoiceHistoryItem[];
  createdAt: string;
  updatedAt: string;
};

export type MaterialRecord = {
  id: string;
  articleNumber: string;
  productName: string;
  supplier: string | null;
  basePrice: number;
  markupPercent: number;
  isActive: boolean;
};

export type LaborRateRecord = {
  id: string;
  category: string;
  hourlyRate: number;
  isActive: boolean;
};

export type CalendarDaySetting = {
  weekday: number;
  capacityHours: number;
  isBookable: boolean;
};

export type CompanySettings = {
  companyName: string;
  organizationNumber: string | null;
  address: string | null;
  postalCode: string | null;
  city: string | null;
  email: string | null;
  phone: string | null;
  bankgiro: string | null;
  plusgiro: string | null;
  vatNumber: string | null;
  swish: string | null;
  swift: string | null;
  kmPrice: number;
  logoPath: string | null;
};

export type InvoiceSettings = {
  defaultPaymentTermsDays: number;
  defaultLateFeePercent: number;
  defaultVatPercent: number;
  standardReference: string | null;
  footerText: string | null;
};

export type EmployeeRecord = {
  id: string;
  username: string;
  role: UserRole;
  fullName: string;
  email: string | null;
  phone: string | null;
  title: string | null;
  isActive: boolean;
  permissions: Permission[];
};

export type ActivityItem = {
  id: string;
  actorName: string | null;
  entityType: string;
  action: string;
  message: string;
  createdAt: string;
};

export type DashboardPayload = {
  todayBookings: BookingRecord[];
  invoiceStats: {
    draft: number;
    submitted: number;
    approved: number;
    sent: number;
    overdue: number;
    paid: number;
  };
  followUpInvoices: InvoiceRecord[];
  recentActivity: ActivityItem[];
};
