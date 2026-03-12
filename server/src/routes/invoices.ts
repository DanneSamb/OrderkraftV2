import { Router } from "express";
import { addDays, formatISO } from "date-fns";
import { z } from "zod";
import { getDb } from "../db/database";
import { requirePermissions } from "../lib/access";
import { requireAuth, type RequestWithUser } from "../lib/auth";
import { logActivity } from "../lib/audit";
import { ApiError } from "../lib/errors";
import { getCustomerById, getInvoiceById, getInvoiceSettings, getLaborRates, getMaterials, listInvoices } from "../lib/records";
import { createId, nowIso } from "../lib/utils";
import type { InvoiceStatus } from "../../../shared/contracts";

const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

const lineItemSchema = z.object({
  id: z.string().optional(),
  lineType: z.enum(["LABOR", "MATERIAL", "CUSTOM"]),
  description: z.string().trim().min(1).max(300),
  quantity: z.number().positive(),
  unit: z.string().trim().min(1).max(20),
  unitPrice: z.number().nonnegative(),
  sortOrder: z.number().int().nonnegative().default(0)
});

const invoiceSchema = z.object({
  customerId: z.string().trim().min(1),
  status: z.enum(["DRAFT", "SUBMITTED", "APPROVED", "SENT", "PAID", "OVERDUE", "CANCELLED"]).default("DRAFT"),
  invoiceDate: z.string().regex(dateRegex),
  dueDate: z.string().regex(dateRegex).optional(),
  paymentTermsDays: z.number().int().min(0).max(365).optional(),
  reference: z.string().trim().max(120).optional(),
  customerNumber: z.string().trim().max(40).optional(),
  orderNumber: z.string().trim().max(60).optional(),
  lateFeePercent: z.number().min(0).max(100).optional(),
  vatPercent: z.number().min(0).max(100).optional(),
  notes: z.string().trim().max(4000).optional(),
  lineItems: z.array(lineItemSchema).min(1)
});

const statusSchema = z.object({
  status: z.enum(["DRAFT", "SUBMITTED", "APPROVED", "SENT", "PAID", "OVERDUE", "CANCELLED"]),
  note: z.string().trim().max(400).optional()
});

const allowedTransitions: Record<InvoiceStatus, InvoiceStatus[]> = {
  DRAFT: ["SUBMITTED", "CANCELLED"],
  SUBMITTED: ["DRAFT", "APPROVED", "CANCELLED"],
  APPROVED: ["SENT", "CANCELLED"],
  SENT: ["PAID", "CANCELLED", "OVERDUE"],
  OVERDUE: ["PAID", "CANCELLED"],
  PAID: [],
  CANCELLED: []
};

const nextInvoiceNumber = () => {
  const db = getDb();
  const row = db.prepare("SELECT invoice_number FROM invoices ORDER BY invoice_number DESC LIMIT 1").get() as { invoice_number: string } | undefined;
  if (!row) {
    return "INV-0001";
  }
  const numeric = Number(row.invoice_number.replace(/\D/g, "")) + 1;
  return `INV-${String(numeric).padStart(4, "0")}`;
};

const calculateTotals = (lineItems: Array<z.infer<typeof lineItemSchema>>, vatPercent: number) => {
  const materialTotal = lineItems.filter((line) => line.lineType === "MATERIAL").reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);
  const laborTotal = lineItems.filter((line) => line.lineType === "LABOR").reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);
  const customTotal = lineItems.filter((line) => line.lineType === "CUSTOM").reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);
  const subtotal = laborTotal + materialTotal + customTotal;
  const vatAmount = subtotal * (vatPercent / 100);
  return {
    subtotalLabor: Number(laborTotal.toFixed(2)),
    subtotalMaterial: Number(materialTotal.toFixed(2)),
    subtotalAmount: Number(subtotal.toFixed(2)),
    vatAmount: Number(vatAmount.toFixed(2)),
    totalAmount: Number((subtotal + vatAmount).toFixed(2))
  };
};

const replaceLineItems = (invoiceId: string, lineItems: Array<z.infer<typeof lineItemSchema>>) => {
  const db = getDb();
  db.prepare("DELETE FROM invoice_line_items WHERE invoice_id = ?").run(invoiceId);
  const insert = db.prepare(
    `INSERT INTO invoice_line_items (id, invoice_id, line_type, description, quantity, unit, unit_price, line_total, sort_order)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const transaction = db.transaction(() => {
    for (const [index, line] of lineItems.entries()) {
      const lineTotal = Number((line.quantity * line.unitPrice).toFixed(2));
      insert.run(line.id || createId("line"), invoiceId, line.lineType, line.description, line.quantity, line.unit, line.unitPrice, lineTotal, line.sortOrder || index);
    }
  });
  transaction();
};

const addHistory = (invoiceId: string, actorUserId: string, fromStatus: InvoiceStatus | null, toStatus: InvoiceStatus | null, note?: string) => {
  getDb().prepare(
    `INSERT INTO invoice_history (id, invoice_id, actor_user_id, from_status, to_status, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(createId("hist"), invoiceId, actorUserId, fromStatus, toStatus, note || null, nowIso());
};

const requireApprovalPermission = (permissions: string[], targetStatus: InvoiceStatus) => {
  if (["APPROVED", "SENT", "PAID", "OVERDUE", "CANCELLED"].includes(targetStatus) && !permissions.includes("INVOICES_APPROVE")) {
    throw new ApiError(403, "Du saknar rätt att utföra denna statusändring.");
  }
};

export const invoicesRouter = Router();
invoicesRouter.use(requireAuth);

invoicesRouter.get("/meta", requirePermissions("INVOICES_VIEW"), (_request, response) => {
  response.json({ settings: getInvoiceSettings(), materials: getMaterials(), laborRates: getLaborRates() });
});

invoicesRouter.get("/", requirePermissions("INVOICES_VIEW"), (request, response) => {
  const { status, search, customerId } = request.query as Record<string, string | undefined>;
  response.json(listInvoices({ status, search, customerId }));
});

invoicesRouter.get("/:id", requirePermissions("INVOICES_VIEW"), (request, response, next) => {
  const invoice = getInvoiceById(String(request.params.id));
  if (!invoice) {
    next(new ApiError(404, "Fakturan hittades inte."));
    return;
  }
  response.json(invoice);
});

invoicesRouter.post("/", requirePermissions("INVOICES_MANAGE"), (request, response, next) => {
  try {
    const payload = invoiceSchema.parse(request.body);
    const settings = getInvoiceSettings();
    const vatPercent = payload.vatPercent ?? settings.defaultVatPercent;
    const paymentTermsDays = payload.paymentTermsDays ?? settings.defaultPaymentTermsDays;
    const dueDate = payload.dueDate ?? formatISO(addDays(new Date(payload.invoiceDate), paymentTermsDays), { representation: "date" });
    const customer = getCustomerById(payload.customerId);
    if (!customer) {
      throw new ApiError(400, "Kunden hittades inte.");
    }

    const totals = calculateTotals(payload.lineItems, vatPercent);
    const invoiceId = createId("inv");
    const currentUser = (request as RequestWithUser).currentUser!;
    requireApprovalPermission(currentUser.permissions, payload.status);

    getDb().prepare(
      `INSERT INTO invoices (
        id, invoice_number, customer_id, created_by_user_id, status, invoice_date, due_date, payment_terms_days,
        reference, customer_number, order_number, late_fee_percent, vat_percent, notes,
        subtotal_labor, subtotal_material, subtotal_amount, vat_amount, total_amount, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      invoiceId,
      nextInvoiceNumber(),
      payload.customerId,
      currentUser.id,
      payload.status,
      payload.invoiceDate,
      dueDate,
      paymentTermsDays,
      payload.reference || settings.standardReference || null,
      payload.customerNumber || customer.customerNumber,
      payload.orderNumber || null,
      payload.lateFeePercent ?? settings.defaultLateFeePercent,
      vatPercent,
      payload.notes || null,
      totals.subtotalLabor,
      totals.subtotalMaterial,
      totals.subtotalAmount,
      totals.vatAmount,
      totals.totalAmount,
      nowIso(),
      nowIso()
    );

    replaceLineItems(invoiceId, payload.lineItems);
    addHistory(invoiceId, currentUser.id, null, "DRAFT", "Faktura skapad");
    if (payload.status !== "DRAFT") {
      addHistory(invoiceId, currentUser.id, "DRAFT", payload.status, "Initial status satt vid skapande");
    }

    logActivity({
      actorUserId: currentUser.id,
      entityType: "invoice",
      entityId: invoiceId,
      action: "created",
      message: `Faktura skapades för ${customer.name}`
    });

    response.status(201).json(getInvoiceById(invoiceId));
  } catch (error) {
    next(error);
  }
});

invoicesRouter.put("/:id", requirePermissions("INVOICES_MANAGE"), (request, response, next) => {
  try {
    const payload = invoiceSchema.parse(request.body);
    const invoice = getInvoiceById(String(request.params.id));
    if (!invoice) {
      throw new ApiError(404, "Fakturan hittades inte.");
    }
    if (["PAID", "CANCELLED"].includes(invoice.status)) {
      throw new ApiError(400, "Betalda eller makulerade fakturor kan inte redigeras.");
    }

    const customer = getCustomerById(payload.customerId);
    if (!customer) {
      throw new ApiError(400, "Kunden hittades inte.");
    }

    const settings = getInvoiceSettings();
    const vatPercent = payload.vatPercent ?? settings.defaultVatPercent;
    const paymentTermsDays = payload.paymentTermsDays ?? settings.defaultPaymentTermsDays;
    const dueDate = payload.dueDate ?? formatISO(addDays(new Date(payload.invoiceDate), paymentTermsDays), { representation: "date" });
    const totals = calculateTotals(payload.lineItems, vatPercent);

    getDb().prepare(
      `UPDATE invoices
       SET customer_id = ?, invoice_date = ?, due_date = ?, payment_terms_days = ?, reference = ?, customer_number = ?,
           order_number = ?, late_fee_percent = ?, vat_percent = ?, notes = ?, subtotal_labor = ?, subtotal_material = ?,
           subtotal_amount = ?, vat_amount = ?, total_amount = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      payload.customerId,
      payload.invoiceDate,
      dueDate,
      paymentTermsDays,
      payload.reference || settings.standardReference || null,
      payload.customerNumber || customer.customerNumber,
      payload.orderNumber || null,
      payload.lateFeePercent ?? settings.defaultLateFeePercent,
      vatPercent,
      payload.notes || null,
      totals.subtotalLabor,
      totals.subtotalMaterial,
      totals.subtotalAmount,
      totals.vatAmount,
      totals.totalAmount,
      nowIso(),
      String(request.params.id)
    );

    replaceLineItems(String(request.params.id), payload.lineItems);
    logActivity({
      actorUserId: (request as RequestWithUser).currentUser!.id,
      entityType: "invoice",
      entityId: String(request.params.id),
      action: "updated",
      message: `${invoice.invoiceNumber} uppdaterades`
    });

    response.json(getInvoiceById(String(request.params.id)));
  } catch (error) {
    next(error);
  }
});

invoicesRouter.post("/:id/status", requirePermissions("INVOICES_MANAGE"), (request, response, next) => {
  try {
    const payload = statusSchema.parse(request.body);
    const invoice = getInvoiceById(String(request.params.id));
    if (!invoice) {
      throw new ApiError(404, "Fakturan hittades inte.");
    }

    const currentUser = (request as RequestWithUser).currentUser!;
    requireApprovalPermission(currentUser.permissions, payload.status);

    if (!allowedTransitions[invoice.status].includes(payload.status)) {
      throw new ApiError(400, `Ogiltig statusövergång från ${invoice.status} till ${payload.status}.`);
    }

    getDb().prepare("UPDATE invoices SET status = ?, updated_at = ? WHERE id = ?").run(payload.status, nowIso(), invoice.id);
    addHistory(invoice.id, currentUser.id, invoice.status, payload.status, payload.note);
    logActivity({
      actorUserId: currentUser.id,
      entityType: "invoice",
      entityId: invoice.id,
      action: "status_changed",
      message: `${invoice.invoiceNumber} ändrades till ${payload.status.toLowerCase()}`
    });

    response.json(getInvoiceById(invoice.id));
  } catch (error) {
    next(error);
  }
});





