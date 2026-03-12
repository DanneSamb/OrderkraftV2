import { Router } from "express";
import { z } from "zod";
import { getDb } from "../db/database";
import { requirePermissions } from "../lib/access";
import { requireAuth, type RequestWithUser } from "../lib/auth";
import { logActivity } from "../lib/audit";
import { ApiError } from "../lib/errors";
import { getCustomerById, listCustomers } from "../lib/records";
import { createId, nowIso } from "../lib/utils";

const installationSchema = z.object({
  id: z.string().optional(),
  label: z.string().trim().min(1).max(120),
  installationType: z.string().trim().min(1).max(120),
  model: z.string().trim().max(120).optional(),
  serialNumber: z.string().trim().max(120).optional(),
  metadata: z.string().trim().max(500).optional()
});

const customerSchema = z.object({
  name: z.string().trim().min(2).max(160),
  contactPerson: z.string().trim().max(120).optional(),
  phone: z.string().trim().max(40).optional(),
  email: z.string().trim().email().or(z.literal("")).optional(),
  address: z.string().trim().max(160).optional(),
  postalCode: z.string().trim().max(20).optional(),
  city: z.string().trim().max(80).optional(),
  organizationNumber: z.string().trim().max(40).optional(),
  propertyDesignation: z.string().trim().max(80).optional(),
  assignedUserId: z.string().trim().optional().nullable(),
  notes: z.string().trim().max(2000).optional(),
  installations: z.array(installationSchema).default([])
});

const nextCustomerNumber = () => {
  const db = getDb();
  const row = db.prepare("SELECT customer_number FROM customers ORDER BY customer_number DESC LIMIT 1").get() as { customer_number: string } | undefined;
  if (!row) {
    return "K-0001";
  }
  const numeric = Number(row.customer_number.replace(/\D/g, "")) + 1;
  return `K-${String(numeric).padStart(4, "0")}`;
};

const replaceInstallations = (customerId: string, installations: Array<z.infer<typeof installationSchema>>) => {
  const db = getDb();
  db.prepare("DELETE FROM customer_installations WHERE customer_id = ?").run(customerId);
  const insert = db.prepare(
    `INSERT INTO customer_installations (id, customer_id, label, installation_type, model, serial_number, metadata, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const transaction = db.transaction(() => {
    for (const installation of installations) {
      insert.run(
        installation.id || createId("ins"),
        customerId,
        installation.label,
        installation.installationType,
        installation.model || null,
        installation.serialNumber || null,
        installation.metadata || null,
        nowIso()
      );
    }
  });
  transaction();
};

export const customersRouter = Router();
customersRouter.use(requireAuth);

customersRouter.get("/", requirePermissions("CUSTOMERS_VIEW"), (request, response) => {
  const { search, assignedUserId, installationType, city } = request.query as Record<string, string | undefined>;
  response.json(listCustomers({ search, assignedUserId, installationType, city }));
});

customersRouter.get("/emails", requirePermissions("CUSTOMERS_VIEW"), (request, response) => {
  const { assignedUserId, installationType, city } = request.query as Record<string, string | undefined>;
  const emails = listCustomers({ assignedUserId, installationType, city })
    .map((customer) => customer.email?.trim())
    .filter((email): email is string => Boolean(email));

  const uniqueEmails = Array.from(new Set(emails));
  response.json({ emails: uniqueEmails, joined: uniqueEmails.join(", ") });
});

customersRouter.get("/:id", requirePermissions("CUSTOMERS_VIEW"), (request, response, next) => {
  const customer = getCustomerById(String(request.params.id));
  if (!customer) {
    next(new ApiError(404, "Kunden hittades inte."));
    return;
  }
  response.json(customer);
});

customersRouter.post("/", requirePermissions("CUSTOMERS_MANAGE"), (request, response, next) => {
  try {
    const payload = customerSchema.parse(request.body);
    const db = getDb();
    const timestamp = nowIso();
    const customerId = createId("cus");

    db.prepare(
      `INSERT INTO customers (
        id, customer_number, name, contact_person, phone, email, address, postal_code, city, organization_number,
        property_designation, assigned_user_id, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      customerId,
      nextCustomerNumber(),
      payload.name,
      payload.contactPerson || null,
      payload.phone || null,
      payload.email || null,
      payload.address || null,
      payload.postalCode || null,
      payload.city || null,
      payload.organizationNumber || null,
      payload.propertyDesignation || null,
      payload.assignedUserId || null,
      payload.notes || null,
      timestamp,
      timestamp
    );

    replaceInstallations(customerId, payload.installations);
    logActivity({
      actorUserId: (request as RequestWithUser).currentUser!.id,
      entityType: "customer",
      entityId: customerId,
      action: "created",
      message: `${payload.name} skapades`
    });

    response.status(201).json(getCustomerById(customerId));
  } catch (error) {
    next(error);
  }
});

customersRouter.put("/:id", requirePermissions("CUSTOMERS_MANAGE"), (request, response, next) => {
  try {
    const payload = customerSchema.parse(request.body);
    const customerId = String(request.params.id);
    const existing = getCustomerById(customerId);
    if (!existing) {
      throw new ApiError(404, "Kunden hittades inte.");
    }

    const db = getDb();
    const timestamp = nowIso();
    db.prepare(
      `UPDATE customers
       SET name = ?, contact_person = ?, phone = ?, email = ?, address = ?, postal_code = ?, city = ?,
           organization_number = ?, property_designation = ?, assigned_user_id = ?, notes = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      payload.name,
      payload.contactPerson || null,
      payload.phone || null,
      payload.email || null,
      payload.address || null,
      payload.postalCode || null,
      payload.city || null,
      payload.organizationNumber || null,
      payload.propertyDesignation || null,
      payload.assignedUserId || null,
      payload.notes || null,
      timestamp,
      customerId
    );

    replaceInstallations(customerId, payload.installations);
    logActivity({
      actorUserId: (request as RequestWithUser).currentUser!.id,
      entityType: "customer",
      entityId: customerId,
      action: "updated",
      message: `${payload.name} uppdaterades`
    });

    response.json(getCustomerById(customerId));
  } catch (error) {
    next(error);
  }
});

customersRouter.delete("/:id", requirePermissions("CUSTOMERS_DELETE"), (request, response, next) => {
  try {
    const customer = getCustomerById(String(request.params.id));
    if (!customer) {
      throw new ApiError(404, "Kunden hittades inte.");
    }

    const db = getDb();
    db.prepare("DELETE FROM customers WHERE id = ?").run(String(request.params.id));
    logActivity({
      actorUserId: (request as RequestWithUser).currentUser!.id,
      entityType: "customer",
      entityId: String(request.params.id),
      action: "deleted",
      message: `${customer.name} raderades`
    });

    response.status(204).send();
  } catch (error) {
    next(error);
  }
});

