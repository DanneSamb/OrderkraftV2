import fs from "node:fs";
import { addDays, formatISO } from "date-fns";
import { allPermissions } from "../../../shared/constants";
import { getDb } from "./database";
import { runMigrations } from "./migrate";
import { hashPassword } from "../lib/security";
import { createId, nowIso } from "../lib/utils";

const insertPermissions = (userId: string, permissions: readonly string[]) => {
  const db = getDb();
  const statement = db.prepare("INSERT OR IGNORE INTO user_permissions (user_id, permission) VALUES (?, ?)");
  const transaction = db.transaction((items: readonly string[]) => {
    for (const permission of items) {
      statement.run(userId, permission);
    }
  });
  transaction(permissions);
};

const ensureSettings = () => {
  const db = getDb();
  const timestamp = nowIso();

  db.prepare(
    `INSERT OR IGNORE INTO company_settings (
      id, company_name, organization_number, address, postal_code, city, email, phone, bankgiro, plusgiro, vat_number, swish, swift, km_price, logo_path, updated_at
    ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    "Orderkraft Service AB",
    "556677-8899",
    "Industrigatan 4",
    "12345",
    "Stockholm",
    "info@orderkraft.local",
    "08-100 200",
    "123-4567",
    "",
    "SE556677889901",
    "123 456 7890",
    "OKSESS",
    48,
    null,
    timestamp
  );

  db.prepare(
    `INSERT OR IGNORE INTO invoice_settings (
      id, default_payment_terms_days, default_late_fee_percent, default_vat_percent, standard_reference, footer_text, updated_at
    ) VALUES (1, ?, ?, ?, ?, ?, ?)`
  ).run(30, 8, 25, "Serviceuppdrag", "Tack för ert förtroende.", timestamp);

  const insertCalendarDay = db.prepare(
    "INSERT OR IGNORE INTO calendar_day_settings (weekday, capacity_hours, is_bookable, updated_at) VALUES (?, ?, ?, ?)"
  );

  for (const weekday of [0, 1, 2, 3, 4, 5, 6]) {
    const isWeekend = weekday === 0 || weekday === 6;
    insertCalendarDay.run(weekday, isWeekend ? 0 : 8, isWeekend ? 0 : 1, timestamp);
  }
};

export const ensureDefaultAdminUser = async () => {
  runMigrations();
  const db = getDb();
  ensureSettings();

  const userCount = db.prepare("SELECT COUNT(*) AS count FROM users").get() as { count: number };
  if (userCount.count > 0) {
    return;
  }

  const now = nowIso();
  const adminId = createId("usr");
  const employeeId = createId("usr");
  const adminPasswordHash = await hashPassword("admin1234");
  const employeePasswordHash = await hashPassword("employee1234");

  db.prepare(
    `INSERT INTO users (id, username, password_hash, role, full_name, email, phone, title, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
  ).run(adminId, "admin", adminPasswordHash, "ADMIN", "Admin Orderkraft", "admin@orderkraft.local", "08-100 000", "Driftansvarig", now, now);

  db.prepare(
    `INSERT INTO users (id, username, password_hash, role, full_name, email, phone, title, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
  ).run(employeeId, "emma", employeePasswordHash, "EMPLOYEE", "Emma Servicetekniker", "emma@orderkraft.local", "08-100 111", "Servicetekniker", now, now);

  insertPermissions(adminId, allPermissions);
  insertPermissions(employeeId, [
    "DASHBOARD_VIEW",
    "CUSTOMERS_VIEW",
    "CUSTOMERS_MANAGE",
    "INVOICES_VIEW",
    "INVOICES_MANAGE",
    "BOOKINGS_VIEW",
    "BOOKINGS_MANAGE"
  ]);
};

export const seedDemoData = async () => {
  await ensureDefaultAdminUser();
  const db = getDb();
  const existingCustomers = db.prepare("SELECT COUNT(*) AS count FROM customers").get() as { count: number };
  if (existingCustomers.count > 0) {
    return;
  }

  const users = db.prepare("SELECT id, username FROM users ORDER BY username ASC").all() as Array<{ id: string; username: string }>;
  const admin = users.find((user) => user.username === "admin") ?? users[0];
  const employee = users.find((user) => user.username === "emma") ?? users[0];
  if (!admin || !employee) {
    throw new Error("Seed users missing.");
  }

  const now = nowIso();
  const today = formatISO(new Date(), { representation: "date" });
  const tomorrow = formatISO(addDays(new Date(), 1), { representation: "date" });
  const dueDate = formatISO(addDays(new Date(), 30), { representation: "date" });

  const customerA = createId("cus");
  const customerB = createId("cus");
  const bookingA = createId("bok");
  const bookingB = createId("bok");
  const invoiceA = createId("inv");
  const invoiceB = createId("inv");

  const customerInsert = db.prepare(
    `INSERT INTO customers (
      id, customer_number, name, contact_person, phone, email, address, postal_code, city, organization_number,
      property_designation, assigned_user_id, notes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  customerInsert.run(customerA, "K-0001", "Brf Eken", "Anna Fastighet", "070-111 22 33", "anna@eken.se", "Ekvägen 1", "11122", "Stockholm", "769600-1234", "Eken 4", employee.id, "Årlig service av värmepumpar", now, now);
  customerInsert.run(customerB, "K-0002", "Villa Solbacken", "Johan Lind", "070-444 55 66", "johan@solbacken.se", "Solstigen 8", "11455", "Stockholm", "", "Norrmalm 2:4", employee.id, "Akutjobb och löpande underhåll", now, now);

  const installationInsert = db.prepare(
    `INSERT INTO customer_installations (id, customer_id, label, installation_type, model, serial_number, metadata, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );

  installationInsert.run(createId("ins"), customerA, "VP källare", "Värmepump", "Nibe F750", "SN-12345", '{"medium":"frånluft"}', now);
  installationInsert.run(createId("ins"), customerB, "Garageanläggning", "Luft-vatten", "Bosch 7000i", "SN-67890", '{"effectKw":12}', now);

  const bookingInsert = db.prepare(
    `INSERT INTO bookings (id, customer_id, assigned_user_id, created_by_user_id, date, start_time, duration_hours, description, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  bookingInsert.run(bookingA, customerA, employee.id, admin.id, today, "08:00", 4, "Årlig service och filterbyte", "PLANNED", now, now);
  bookingInsert.run(bookingB, customerB, employee.id, admin.id, tomorrow, "13:00", 3, "Felsökning luft-vatten-system", "PLANNED", now, now);

  db.prepare(
    `INSERT INTO materials (id, article_number, product_name, supplier, base_price, markup_percent, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?), (?, ?, ?, ?, ?, ?, 1, ?, ?)`
  ).run(
    createId("mat"), "ART-100", "Filterpaket Nibe", "Ahlsell", 240, 18, now, now,
    createId("mat"), "ART-200", "Säkerhetsventil 15 mm", "Dahl", 175, 22, now, now
  );

  db.prepare(
    `INSERT INTO labor_rates (id, category, hourly_rate, is_active, created_at, updated_at)
     VALUES (?, ?, ?, 1, ?, ?), (?, ?, ?, 1, ?, ?)`
  ).run(
    createId("rate"), "Service", 795, now, now,
    createId("rate"), "Akututryckning", 995, now, now
  );

  db.prepare(
    `INSERT INTO invoices (
      id, invoice_number, customer_id, created_by_user_id, status, invoice_date, due_date, payment_terms_days, reference,
      customer_number, order_number, late_fee_percent, vat_percent, notes, subtotal_labor, subtotal_material, subtotal_amount,
      vat_amount, total_amount, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?),
             (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    invoiceA, "INV-0001", customerA, admin.id, "SUBMITTED", today, dueDate, 30, "Serviceuppdrag", "K-0001", "ORD-5001", 8, 25, "Service klar för godkännande", 3180, 283.2, 3463.2, 865.8, 4329, now, now,
    invoiceB, "INV-0002", customerB, admin.id, "SENT", today, dueDate, 30, "Felsökning", "K-0002", "ORD-5002", 8, 25, "Skickad till kund", 1990, 0, 1990, 497.5, 2487.5, now, now
  );

  const lineInsert = db.prepare(
    `INSERT INTO invoice_line_items (id, invoice_id, line_type, description, quantity, unit, unit_price, line_total, sort_order)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  lineInsert.run(createId("line"), invoiceA, "LABOR", "Service 4 timmar", 4, "tim", 795, 3180, 1);
  lineInsert.run(createId("line"), invoiceA, "MATERIAL", "Filterpaket Nibe", 1, "st", 283.2, 283.2, 2);
  lineInsert.run(createId("line"), invoiceB, "LABOR", "Felsökning 2 timmar", 2, "tim", 995, 1990, 1);

  const historyInsert = db.prepare(
    `INSERT INTO invoice_history (id, invoice_id, actor_user_id, from_status, to_status, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );

  historyInsert.run(createId("hist"), invoiceA, admin.id, null, "DRAFT", "Faktura skapad", now);
  historyInsert.run(createId("hist"), invoiceA, admin.id, "DRAFT", "SUBMITTED", "Skickad för granskning", now);
  historyInsert.run(createId("hist"), invoiceB, admin.id, null, "DRAFT", "Faktura skapad", now);
  historyInsert.run(createId("hist"), invoiceB, admin.id, "APPROVED", "SENT", "Skickad till kund", now);

  const activityInsert = db.prepare(
    `INSERT INTO activity_log (id, actor_user_id, entity_type, entity_id, action, message, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );

  activityInsert.run(createId("act"), admin.id, "customer", customerA, "created", "Brf Eken skapades", now);
  activityInsert.run(createId("act"), admin.id, "booking", bookingA, "created", "Bokning lades för Brf Eken", now);
  activityInsert.run(createId("act"), admin.id, "invoice", invoiceA, "submitted", "INV-0001 skickades för godkännande", now);
};

if (require.main === module) {
  seedDemoData()
    .then(() => {
      console.log("Seed completed.");
    })
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}


