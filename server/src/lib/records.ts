import { endOfMonth, formatISO, startOfMonth } from "date-fns";
import type {
  ActivityItem,
  BookingRecord,
  CalendarDaySetting,
  CompanySettings,
  CustomerInstallation,
  CustomerRecord,
  DashboardPayload,
  EmployeeRecord,
  InvoiceHistoryItem,
  InvoiceLineItem,
  InvoiceRecord,
  InvoiceSettings,
  MaterialRecord,
  LaborRateRecord,
  Permission
} from "../../../shared/contracts";
import { getDb } from "../db/database";

const loadPermissionsByUserIds = (userIds: string[]) => {
  const db = getDb();
  const map = new Map<string, Permission[]>();
  if (userIds.length === 0) {
    return map;
  }

  const placeholders = userIds.map(() => "?").join(", ");
  const rows = db
    .prepare(`SELECT user_id, permission FROM user_permissions WHERE user_id IN (${placeholders}) ORDER BY permission ASC`)
    .all(...userIds) as Array<{ user_id: string; permission: string }>;

  for (const row of rows) {
    const current = map.get(row.user_id) ?? [];
    current.push(row.permission as Permission);
    map.set(row.user_id, current);
  }

  return map;
};

export const listEmployees = (): EmployeeRecord[] => {
  const db = getDb();
  const rows = db.prepare(
    `SELECT id, username, role, full_name, email, phone, title, is_active
     FROM users
     ORDER BY full_name ASC`
  ).all() as Array<{
    id: string;
    username: string;
    role: "ADMIN" | "EMPLOYEE";
    full_name: string;
    email: string | null;
    phone: string | null;
    title: string | null;
    is_active: number;
  }>;

  const permissionMap = loadPermissionsByUserIds(rows.map((row) => row.id));
  return rows.map((row) => ({
    id: row.id,
    username: row.username,
    role: row.role,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    title: row.title,
    isActive: row.is_active === 1,
    permissions: permissionMap.get(row.id) ?? []
  }));
};

export const getEmployeeById = (userId: string) => listEmployees().find((employee) => employee.id === userId) ?? null;

const loadInstallationsByCustomerIds = (customerIds: string[]) => {
  const db = getDb();
  const map = new Map<string, CustomerInstallation[]>();
  if (customerIds.length === 0) {
    return map;
  }

  const placeholders = customerIds.map(() => "?").join(", ");
  const rows = db
    .prepare(
      `SELECT id, customer_id, label, installation_type, model, serial_number, metadata
       FROM customer_installations
       WHERE customer_id IN (${placeholders})
       ORDER BY label ASC`
    )
    .all(...customerIds) as Array<{
      id: string;
      customer_id: string;
      label: string;
      installation_type: string;
      model: string | null;
      serial_number: string | null;
      metadata: string | null;
    }>;

  for (const row of rows) {
    const items = map.get(row.customer_id) ?? [];
    items.push({
      id: row.id,
      customerId: row.customer_id,
      label: row.label,
      installationType: row.installation_type,
      model: row.model,
      serialNumber: row.serial_number,
      metadata: row.metadata
    });
    map.set(row.customer_id, items);
  }

  return map;
};

const mapCustomers = (rows: Array<{
  id: string;
  customer_number: string;
  name: string;
  contact_person: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  postal_code: string | null;
  city: string | null;
  organization_number: string | null;
  property_designation: string | null;
  assigned_user_id: string | null;
  assigned_user_name: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}>): CustomerRecord[] => {
  const installations = loadInstallationsByCustomerIds(rows.map((row) => row.id));
  return rows.map((row) => ({
    id: row.id,
    customerNumber: row.customer_number,
    name: row.name,
    contactPerson: row.contact_person,
    phone: row.phone,
    email: row.email,
    address: row.address,
    postalCode: row.postal_code,
    city: row.city,
    organizationNumber: row.organization_number,
    propertyDesignation: row.property_designation,
    assignedUserId: row.assigned_user_id,
    assignedUserName: row.assigned_user_name,
    notes: row.notes,
    installations: installations.get(row.id) ?? [],
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }));
};

export const listCustomers = (filters: {
  search?: string;
  assignedUserId?: string;
  installationType?: string;
  city?: string;
} = {}): CustomerRecord[] => {
  const db = getDb();
  const clauses: string[] = [];
  const params: string[] = [];

  if (filters.search) {
    clauses.push("(c.name LIKE ? OR c.contact_person LIKE ? OR c.email LIKE ? OR c.customer_number LIKE ?)");
    const value = `%${filters.search}%`;
    params.push(value, value, value, value);
  }

  if (filters.assignedUserId) {
    clauses.push("c.assigned_user_id = ?");
    params.push(filters.assignedUserId);
  }

  if (filters.city) {
    clauses.push("c.city LIKE ?");
    params.push(`%${filters.city}%`);
  }

  if (filters.installationType) {
    clauses.push(
      `EXISTS (
         SELECT 1 FROM customer_installations ci
         WHERE ci.customer_id = c.id AND ci.installation_type LIKE ?
       )`
    );
    params.push(`%${filters.installationType}%`);
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const rows = db
    .prepare(
      `SELECT c.id, c.customer_number, c.name, c.contact_person, c.phone, c.email, c.address, c.postal_code,
              c.city, c.organization_number, c.property_designation, c.assigned_user_id, u.full_name AS assigned_user_name,
              c.notes, c.created_at, c.updated_at
       FROM customers c
       LEFT JOIN users u ON u.id = c.assigned_user_id
       ${whereSql}
       ORDER BY c.name ASC`
    )
    .all(...params) as Array<any>;

  return mapCustomers(rows);
};

export const getCustomerById = (customerId: string) => {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT c.id, c.customer_number, c.name, c.contact_person, c.phone, c.email, c.address, c.postal_code,
              c.city, c.organization_number, c.property_designation, c.assigned_user_id, u.full_name AS assigned_user_name,
              c.notes, c.created_at, c.updated_at
       FROM customers c
       LEFT JOIN users u ON u.id = c.assigned_user_id
       WHERE c.id = ?`
    )
    .get(customerId) as any;

  if (!row) {
    return null;
  }
  return mapCustomers([row])[0] ?? null;
};

const loadImagesByBookingIds = (bookingIds: string[]) => {
  const db = getDb();
  const map = new Map<string, BookingRecord["images"]>();
  if (bookingIds.length === 0) {
    return map;
  }

  const placeholders = bookingIds.map(() => "?").join(", ");
  const rows = db
    .prepare(
      `SELECT id, booking_id, file_name, original_name, mime_type, file_size
       FROM booking_images
       WHERE booking_id IN (${placeholders})
       ORDER BY created_at ASC`
    )
    .all(...bookingIds) as Array<{
      id: string;
      booking_id: string;
      file_name: string;
      original_name: string;
      mime_type: string;
      file_size: number;
    }>;

  for (const row of rows) {
    const images = map.get(row.booking_id) ?? [];
    images.push({
      id: row.id,
      bookingId: row.booking_id,
      fileName: row.file_name,
      originalName: row.original_name,
      mimeType: row.mime_type,
      fileSize: row.file_size,
      url: `/uploads/${row.file_name}`
    });
    map.set(row.booking_id, images);
  }

  return map;
};

const mapBookings = (rows: Array<any>): BookingRecord[] => {
  const images = loadImagesByBookingIds(rows.map((row) => row.id));
  return rows.map((row) => ({
    id: row.id,
    customerId: row.customer_id,
    customerName: row.customer_name,
    assignedUserId: row.assigned_user_id,
    assignedUserName: row.assigned_user_name,
    createdByUserId: row.created_by_user_id,
    date: row.date,
    startTime: row.start_time,
    durationHours: Number(row.duration_hours),
    description: row.description,
    status: row.status,
    images: images.get(row.id) ?? [],
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }));
};

export const listBookings = (filters: {
  assignedUserId?: string;
  date?: string;
  month?: string;
} = {}): BookingRecord[] => {
  const db = getDb();
  const clauses: string[] = [];
  const params: string[] = [];

  if (filters.assignedUserId) {
    clauses.push("b.assigned_user_id = ?");
    params.push(filters.assignedUserId);
  }

  if (filters.date) {
    clauses.push("b.date = ?");
    params.push(filters.date);
  }

  if (filters.month) {
    const yearText = filters.month.slice(0, 4);
    const monthText = filters.month.slice(5, 7);
    const year = Number(yearText);
    const month = Number(monthText);
    if (Number.isFinite(year) && Number.isFinite(month) && month >= 1 && month <= 12) {
      const from = formatISO(startOfMonth(new Date(year, month - 1, 1)), { representation: "date" });
      const to = formatISO(endOfMonth(new Date(year, month - 1, 1)), { representation: "date" });
      clauses.push("b.date BETWEEN ? AND ?");
      params.push(from, to);
    }
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const rows = db
    .prepare(
      `SELECT b.id, b.customer_id, c.name AS customer_name, b.assigned_user_id, u.full_name AS assigned_user_name,
              b.created_by_user_id, b.date, b.start_time, b.duration_hours, b.description, b.status, b.created_at, b.updated_at
       FROM bookings b
       INNER JOIN customers c ON c.id = b.customer_id
       INNER JOIN users u ON u.id = b.assigned_user_id
       ${whereSql}
       ORDER BY b.date ASC, b.start_time ASC`
    )
    .all(...params) as Array<any>;

  return mapBookings(rows);
};

export const getBookingById = (bookingId: string) => {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT b.id, b.customer_id, c.name AS customer_name, b.assigned_user_id, u.full_name AS assigned_user_name,
              b.created_by_user_id, b.date, b.start_time, b.duration_hours, b.description, b.status, b.created_at, b.updated_at
       FROM bookings b
       INNER JOIN customers c ON c.id = b.customer_id
       INNER JOIN users u ON u.id = b.assigned_user_id
       WHERE b.id = ?`
    )
    .get(bookingId) as any;

  if (!row) {
    return null;
  }

  return mapBookings([row])[0] ?? null;
};

const loadLineItemsByInvoiceIds = (invoiceIds: string[]) => {
  const db = getDb();
  const map = new Map<string, InvoiceLineItem[]>();
  if (invoiceIds.length === 0) {
    return map;
  }

  const placeholders = invoiceIds.map(() => "?").join(", ");
  const rows = db
    .prepare(
      `SELECT id, invoice_id, line_type, description, quantity, unit, unit_price, line_total, sort_order
       FROM invoice_line_items
       WHERE invoice_id IN (${placeholders})
       ORDER BY sort_order ASC`
    )
    .all(...invoiceIds) as Array<any>;

  for (const row of rows) {
    const items = map.get(row.invoice_id) ?? [];
    items.push({
      id: row.id,
      invoiceId: row.invoice_id,
      lineType: row.line_type,
      description: row.description,
      quantity: Number(row.quantity),
      unit: row.unit,
      unitPrice: Number(row.unit_price),
      lineTotal: Number(row.line_total),
      sortOrder: Number(row.sort_order)
    });
    map.set(row.invoice_id, items);
  }

  return map;
};

const loadInvoiceHistoryByInvoiceIds = (invoiceIds: string[]) => {
  const db = getDb();
  const map = new Map<string, InvoiceHistoryItem[]>();
  if (invoiceIds.length === 0) {
    return map;
  }

  const placeholders = invoiceIds.map(() => "?").join(", ");
  const rows = db
    .prepare(
      `SELECT h.id, h.invoice_id, h.actor_user_id, u.full_name AS actor_name, h.from_status, h.to_status, h.note, h.created_at
       FROM invoice_history h
       LEFT JOIN users u ON u.id = h.actor_user_id
       WHERE h.invoice_id IN (${placeholders})
       ORDER BY h.created_at DESC`
    )
    .all(...invoiceIds) as Array<any>;

  for (const row of rows) {
    const items = map.get(row.invoice_id) ?? [];
    items.push({
      id: row.id,
      invoiceId: row.invoice_id,
      actorUserId: row.actor_user_id,
      actorName: row.actor_name,
      fromStatus: row.from_status,
      toStatus: row.to_status,
      note: row.note,
      createdAt: row.created_at
    });
    map.set(row.invoice_id, items);
  }

  return map;
};

const mapInvoices = (rows: Array<any>): InvoiceRecord[] => {
  const lineItems = loadLineItemsByInvoiceIds(rows.map((row) => row.id));
  const history = loadInvoiceHistoryByInvoiceIds(rows.map((row) => row.id));
  return rows.map((row) => ({
    id: row.id,
    invoiceNumber: row.invoice_number,
    customerId: row.customer_id,
    customerName: row.customer_name,
    createdByUserId: row.created_by_user_id,
    createdByUserName: row.created_by_user_name,
    status: row.status,
    invoiceDate: row.invoice_date,
    dueDate: row.due_date,
    paymentTermsDays: Number(row.payment_terms_days),
    reference: row.reference,
    customerNumber: row.customer_number,
    orderNumber: row.order_number,
    lateFeePercent: Number(row.late_fee_percent),
    vatPercent: Number(row.vat_percent),
    notes: row.notes,
    subtotalLabor: Number(row.subtotal_labor),
    subtotalMaterial: Number(row.subtotal_material),
    subtotalAmount: Number(row.subtotal_amount),
    vatAmount: Number(row.vat_amount),
    totalAmount: Number(row.total_amount),
    lineItems: lineItems.get(row.id) ?? [],
    history: history.get(row.id) ?? [],
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }));
};

export const refreshOverdueInvoices = () => {
  const db = getDb();
  const today = formatISO(new Date(), { representation: "date" });
  db.prepare(
    `UPDATE invoices
     SET status = 'OVERDUE', updated_at = ?
     WHERE status = 'SENT' AND due_date < ?`
  ).run(new Date().toISOString(), today);
};

export const listInvoices = (filters: {
  status?: string;
  search?: string;
  customerId?: string;
} = {}): InvoiceRecord[] => {
  refreshOverdueInvoices();
  const db = getDb();
  const clauses: string[] = [];
  const params: string[] = [];

  if (filters.status && filters.status !== "ALL") {
    clauses.push("i.status = ?");
    params.push(filters.status);
  }

  if (filters.customerId) {
    clauses.push("i.customer_id = ?");
    params.push(filters.customerId);
  }

  if (filters.search) {
    clauses.push("(i.invoice_number LIKE ? OR c.name LIKE ? OR i.order_number LIKE ?)");
    const value = `%${filters.search}%`;
    params.push(value, value, value);
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const rows = db
    .prepare(
      `SELECT i.id, i.invoice_number, i.customer_id, c.name AS customer_name, i.created_by_user_id,
              u.full_name AS created_by_user_name, i.status, i.invoice_date, i.due_date, i.payment_terms_days,
              i.reference, i.customer_number, i.order_number, i.late_fee_percent, i.vat_percent, i.notes,
              i.subtotal_labor, i.subtotal_material, i.subtotal_amount, i.vat_amount, i.total_amount,
              i.created_at, i.updated_at
       FROM invoices i
       INNER JOIN customers c ON c.id = i.customer_id
       INNER JOIN users u ON u.id = i.created_by_user_id
       ${whereSql}
       ORDER BY i.invoice_date DESC, i.invoice_number DESC`
    )
    .all(...params) as Array<any>;

  return mapInvoices(rows);
};

export const getInvoiceById = (invoiceId: string) => {
  refreshOverdueInvoices();
  const db = getDb();
  const row = db
    .prepare(
      `SELECT i.id, i.invoice_number, i.customer_id, c.name AS customer_name, i.created_by_user_id,
              u.full_name AS created_by_user_name, i.status, i.invoice_date, i.due_date, i.payment_terms_days,
              i.reference, i.customer_number, i.order_number, i.late_fee_percent, i.vat_percent, i.notes,
              i.subtotal_labor, i.subtotal_material, i.subtotal_amount, i.vat_amount, i.total_amount,
              i.created_at, i.updated_at
       FROM invoices i
       INNER JOIN customers c ON c.id = i.customer_id
       INNER JOIN users u ON u.id = i.created_by_user_id
       WHERE i.id = ?`
    )
    .get(invoiceId) as any;

  if (!row) {
    return null;
  }
  return mapInvoices([row])[0] ?? null;
};

export const getMaterials = (): MaterialRecord[] => {
  const db = getDb();
  const rows = db.prepare(
    `SELECT id, article_number, product_name, supplier, base_price, markup_percent, is_active
     FROM materials
     ORDER BY product_name ASC`
  ).all() as Array<any>;

  return rows.map((row) => ({
    id: row.id,
    articleNumber: row.article_number,
    productName: row.product_name,
    supplier: row.supplier,
    basePrice: Number(row.base_price),
    markupPercent: Number(row.markup_percent),
    isActive: Number(row.is_active) === 1
  }));
};

export const getLaborRates = (): LaborRateRecord[] => {
  const db = getDb();
  const rows = db.prepare(
    `SELECT id, category, hourly_rate, is_active
     FROM labor_rates
     ORDER BY category ASC`
  ).all() as Array<any>;

  return rows.map((row) => ({
    id: row.id,
    category: row.category,
    hourlyRate: Number(row.hourly_rate),
    isActive: Number(row.is_active) === 1
  }));
};

export const getCompanySettings = (): CompanySettings => {
  const db = getDb();
  const row = db.prepare(
    `SELECT company_name, organization_number, address, postal_code, city, email, phone, bankgiro, plusgiro,
            vat_number, swish, swift, km_price, logo_path
     FROM company_settings WHERE id = 1`
  ).get() as any;

  return {
    companyName: row.company_name,
    organizationNumber: row.organization_number,
    address: row.address,
    postalCode: row.postal_code,
    city: row.city,
    email: row.email,
    phone: row.phone,
    bankgiro: row.bankgiro,
    plusgiro: row.plusgiro,
    vatNumber: row.vat_number,
    swish: row.swish,
    swift: row.swift,
    kmPrice: Number(row.km_price),
    logoPath: row.logo_path
  };
};

export const getInvoiceSettings = (): InvoiceSettings => {
  const db = getDb();
  const row = db.prepare(
    `SELECT default_payment_terms_days, default_late_fee_percent, default_vat_percent, standard_reference, footer_text
     FROM invoice_settings WHERE id = 1`
  ).get() as any;

  return {
    defaultPaymentTermsDays: Number(row.default_payment_terms_days),
    defaultLateFeePercent: Number(row.default_late_fee_percent),
    defaultVatPercent: Number(row.default_vat_percent),
    standardReference: row.standard_reference,
    footerText: row.footer_text
  };
};

export const getCalendarSettings = (): CalendarDaySetting[] => {
  const db = getDb();
  const rows = db.prepare(
    `SELECT weekday, capacity_hours, is_bookable
     FROM calendar_day_settings
     ORDER BY CASE weekday WHEN 1 THEN 1 WHEN 2 THEN 2 WHEN 3 THEN 3 WHEN 4 THEN 4 WHEN 5 THEN 5 WHEN 6 THEN 6 ELSE 7 END ASC`
  ).all() as Array<any>;

  return rows.map((row) => ({
    weekday: Number(row.weekday),
    capacityHours: Number(row.capacity_hours),
    isBookable: Number(row.is_bookable) === 1
  }));
};

export const getRecentActivity = (limit = 10): ActivityItem[] => {
  const db = getDb();
  const rows = db.prepare(
    `SELECT a.id, u.full_name AS actor_name, a.entity_type, a.action, a.message, a.created_at
     FROM activity_log a
     LEFT JOIN users u ON u.id = a.actor_user_id
     ORDER BY a.created_at DESC
     LIMIT ?`
  ).all(limit) as Array<any>;

  return rows.map((row) => ({
    id: row.id,
    actorName: row.actor_name,
    entityType: row.entity_type,
    action: row.action,
    message: row.message,
    createdAt: row.created_at
  }));
};

export const getDashboard = (userId: string): DashboardPayload => {
  refreshOverdueInvoices();
  const db = getDb();
  const today = formatISO(new Date(), { representation: "date" });
  const todayBookings = listBookings({ assignedUserId: userId, date: today });
  const counts = db.prepare(
    `SELECT
      SUM(CASE WHEN status = 'DRAFT' THEN 1 ELSE 0 END) AS draft,
      SUM(CASE WHEN status = 'SUBMITTED' THEN 1 ELSE 0 END) AS submitted,
      SUM(CASE WHEN status = 'APPROVED' THEN 1 ELSE 0 END) AS approved,
      SUM(CASE WHEN status = 'SENT' THEN 1 ELSE 0 END) AS sent,
      SUM(CASE WHEN status = 'OVERDUE' THEN 1 ELSE 0 END) AS overdue,
      SUM(CASE WHEN status = 'PAID' THEN 1 ELSE 0 END) AS paid
     FROM invoices`
  ).get() as Record<string, number | null>;

  return {
    todayBookings,
    invoiceStats: {
      draft: Number(counts.draft ?? 0),
      submitted: Number(counts.submitted ?? 0),
      approved: Number(counts.approved ?? 0),
      sent: Number(counts.sent ?? 0),
      overdue: Number(counts.overdue ?? 0),
      paid: Number(counts.paid ?? 0)
    },
    followUpInvoices: listInvoices().filter((invoice) => ["SUBMITTED", "OVERDUE"].includes(invoice.status)).slice(0, 6),
    recentActivity: getRecentActivity(8)
  };
};


