import fs from "node:fs";
import path from "node:path";
import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { config } from "../config";
import { getDb } from "../db/database";
import { requirePermissions } from "../lib/access";
import { requireAuth, type RequestWithUser } from "../lib/auth";
import { logActivity } from "../lib/audit";
import { ApiError } from "../lib/errors";
import { getBookingById, getCalendarSettings, getCustomerById, listBookings } from "../lib/records";
import { createId, nowIso } from "../lib/utils";

const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
const timeRegex = /^\d{2}:\d{2}$/;

const installationSchema = z.object({
  label: z.string().trim().min(1).max(120),
  installationType: z.string().trim().min(1).max(120),
  model: z.string().trim().max(120).optional(),
  serialNumber: z.string().trim().max(120).optional(),
  metadata: z.string().trim().max(500).optional()
});

const inlineCustomerSchema = z.object({
  name: z.string().trim().min(2).max(160),
  contactPerson: z.string().trim().max(120).optional(),
  phone: z.string().trim().max(40).optional(),
  email: z.string().trim().email().or(z.literal("")).optional(),
  address: z.string().trim().max(160).optional(),
  postalCode: z.string().trim().max(20).optional(),
  city: z.string().trim().max(80).optional(),
  organizationNumber: z.string().trim().max(40).optional(),
  propertyDesignation: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(2000).optional(),
  installations: z.array(installationSchema).default([])
});

const bookingSchema = z.object({
  customerId: z.string().trim().optional(),
  newCustomer: inlineCustomerSchema.optional(),
  assignedUserId: z.string().trim().min(1),
  date: z.string().regex(dateRegex),
  startTime: z.string().regex(timeRegex),
  durationHours: z.number().positive().max(24),
  description: z.string().trim().min(2).max(2000),
  status: z.enum(["PLANNED", "COMPLETED", "CANCELLED"]).default("PLANNED")
}).refine((value) => Boolean(value.customerId || value.newCustomer), {
  message: "Välj kund eller skapa en ny kund i bokningen.",
  path: ["customerId"]
});

const delegateSchema = z.object({
  assignedUserId: z.string().trim().min(1),
  mode: z.enum(["delegate", "copy"]).default("delegate")
});

const storage = multer.diskStorage({
  destination: (_request, _file, callback) => {
    fs.mkdirSync(config.uploadDir, { recursive: true });
    callback(null, config.uploadDir);
  },
  filename: (_request, file, callback) => {
    const extension = path.extname(file.originalname);
    callback(null, `${createId("img")}${extension}`);
  }
});

const upload = multer({ storage, limits: { files: 5, fileSize: 5 * 1024 * 1024 } });

const nextCustomerNumber = () => {
  const db = getDb();
  const row = db.prepare("SELECT customer_number FROM customers ORDER BY customer_number DESC LIMIT 1").get() as { customer_number: string } | undefined;
  if (!row) {
    return "K-0001";
  }
  const numeric = Number(row.customer_number.replace(/\D/g, "")) + 1;
  return `K-${String(numeric).padStart(4, "0")}`;
};

const createInlineCustomer = (payload: z.infer<typeof inlineCustomerSchema>, assignedUserId?: string | null) => {
  const db = getDb();
  const customerId = createId("cus");
  const timestamp = nowIso();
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
    assignedUserId || null,
    payload.notes || null,
    timestamp,
    timestamp
  );

  const insertInstallation = db.prepare(
    `INSERT INTO customer_installations (id, customer_id, label, installation_type, model, serial_number, metadata, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const installation of payload.installations) {
    insertInstallation.run(
      createId("ins"),
      customerId,
      installation.label,
      installation.installationType,
      installation.model || null,
      installation.serialNumber || null,
      installation.metadata || null,
      timestamp
    );
  }

  return customerId;
};

export const bookingsRouter = Router();
bookingsRouter.use(requireAuth);

bookingsRouter.get("/meta", requirePermissions("BOOKINGS_VIEW"), (_request, response) => {
  response.json({ calendar: getCalendarSettings() });
});

bookingsRouter.get("/", requirePermissions("BOOKINGS_VIEW"), (request, response) => {
  const { assignedUserId, date, month } = request.query as Record<string, string | undefined>;
  response.json(listBookings({ assignedUserId, date, month }));
});

bookingsRouter.get("/:id", requirePermissions("BOOKINGS_VIEW"), (request, response, next) => {
  const booking = getBookingById(String(request.params.id));
  if (!booking) {
    next(new ApiError(404, "Bokningen hittades inte."));
    return;
  }
  response.json(booking);
});

bookingsRouter.post("/", requirePermissions("BOOKINGS_MANAGE"), (request, response, next) => {
  try {
    const payload = bookingSchema.parse(request.body);
    const currentUser = (request as RequestWithUser).currentUser!;
    if (payload.assignedUserId !== currentUser.id && !currentUser.permissions.includes("BOOKINGS_ASSIGN")) {
      throw new ApiError(403, "Du saknar rätt att boka åt andra användare.");
    }

    const db = getDb();
    const customerId = payload.customerId || createInlineCustomer(payload.newCustomer!, payload.assignedUserId);
    if (!getCustomerById(customerId)) {
      throw new ApiError(400, "Kunden hittades inte.");
    }

    const bookingId = createId("bok");
    const timestamp = nowIso();
    db.prepare(
      `INSERT INTO bookings (id, customer_id, assigned_user_id, created_by_user_id, date, start_time, duration_hours, description, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(bookingId, customerId, payload.assignedUserId, currentUser.id, payload.date, payload.startTime, payload.durationHours, payload.description, payload.status, timestamp, timestamp);

    const customer = getCustomerById(customerId)!;
    logActivity({
      actorUserId: currentUser.id,
      entityType: "booking",
      entityId: bookingId,
      action: "created",
      message: `Bokning skapades för ${customer.name}`
    });

    response.status(201).json(getBookingById(bookingId));
  } catch (error) {
    next(error);
  }
});

bookingsRouter.put("/:id", requirePermissions("BOOKINGS_MANAGE"), (request, response, next) => {
  try {
    const payload = bookingSchema.parse(request.body);
    const bookingId = String(request.params.id);
    const existing = getBookingById(bookingId);
    if (!existing) {
      throw new ApiError(404, "Bokningen hittades inte.");
    }

    const currentUser = (request as RequestWithUser).currentUser!;
    if (payload.assignedUserId !== currentUser.id && !currentUser.permissions.includes("BOOKINGS_ASSIGN")) {
      throw new ApiError(403, "Du saknar rätt att boka åt andra användare.");
    }

    const customerId = payload.customerId || createInlineCustomer(payload.newCustomer!, payload.assignedUserId);
    const db = getDb();
    db.prepare(
      `UPDATE bookings
       SET customer_id = ?, assigned_user_id = ?, date = ?, start_time = ?, duration_hours = ?, description = ?, status = ?, updated_at = ?
       WHERE id = ?`
    ).run(customerId, payload.assignedUserId, payload.date, payload.startTime, payload.durationHours, payload.description, payload.status, nowIso(), bookingId);

    logActivity({
      actorUserId: currentUser.id,
      entityType: "booking",
      entityId: bookingId,
      action: "updated",
      message: `Bokning ${existing.customerName} uppdaterades`
    });

    response.json(getBookingById(bookingId));
  } catch (error) {
    next(error);
  }
});

bookingsRouter.post("/:id/duplicate", requirePermissions("BOOKINGS_MANAGE"), (request, response, next) => {
  try {
    const existing = getBookingById(String(request.params.id));
    if (!existing) {
      throw new ApiError(404, "Bokningen hittades inte.");
    }

    const bookingId = createId("bok");
    const timestamp = nowIso();
    getDb().prepare(
      `INSERT INTO bookings (id, customer_id, assigned_user_id, created_by_user_id, date, start_time, duration_hours, description, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      bookingId,
      existing.customerId,
      existing.assignedUserId,
      (request as RequestWithUser).currentUser!.id,
      existing.date,
      existing.startTime,
      existing.durationHours,
      existing.description,
      existing.status,
      timestamp,
      timestamp
    );

    logActivity({
      actorUserId: (request as RequestWithUser).currentUser!.id,
      entityType: "booking",
      entityId: bookingId,
      action: "duplicated",
      message: `Bokning duplicerades för ${existing.customerName}`
    });

    response.status(201).json(getBookingById(bookingId));
  } catch (error) {
    next(error);
  }
});

bookingsRouter.post("/:id/delegate", requirePermissions("BOOKINGS_ASSIGN"), (request, response, next) => {
  try {
    const payload = delegateSchema.parse(request.body);
    const existing = getBookingById(String(request.params.id));
    if (!existing) {
      throw new ApiError(404, "Bokningen hittades inte.");
    }

    const db = getDb();
    if (payload.mode === "delegate") {
      db.prepare("UPDATE bookings SET assigned_user_id = ?, updated_at = ? WHERE id = ?").run(payload.assignedUserId, nowIso(), existing.id);
      logActivity({
        actorUserId: (request as RequestWithUser).currentUser!.id,
        entityType: "booking",
        entityId: existing.id,
        action: "delegated",
        message: `Bokning delegerades för ${existing.customerName}`
      });
      response.json(getBookingById(existing.id));
      return;
    }

    const bookingId = createId("bok");
    const timestamp = nowIso();
    db.prepare(
      `INSERT INTO bookings (id, customer_id, assigned_user_id, created_by_user_id, date, start_time, duration_hours, description, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(bookingId, existing.customerId, payload.assignedUserId, (request as RequestWithUser).currentUser!.id, existing.date, existing.startTime, existing.durationHours, existing.description, existing.status, timestamp, timestamp);

    logActivity({
      actorUserId: (request as RequestWithUser).currentUser!.id,
      entityType: "booking",
      entityId: bookingId,
      action: "copied",
      message: `Bokning kopierades till annan medarbetare för ${existing.customerName}`
    });

    response.status(201).json(getBookingById(bookingId));
  } catch (error) {
    next(error);
  }
});

bookingsRouter.post("/:id/images", requirePermissions("BOOKINGS_MANAGE"), upload.array("images", 5), (request, response, next) => {
  try {
    const booking = getBookingById(String(request.params.id));
    if (!booking) {
      throw new ApiError(404, "Bokningen hittades inte.");
    }

    const files = (request.files as Express.Multer.File[]) ?? [];
    const insert = getDb().prepare(
      `INSERT INTO booking_images (id, booking_id, file_name, original_name, mime_type, file_size, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    const transaction = getDb().transaction(() => {
      for (const file of files) {
        insert.run(createId("img"), booking.id, file.filename, file.originalname, file.mimetype, file.size, nowIso());
      }
    });
    transaction();

    logActivity({
      actorUserId: (request as RequestWithUser).currentUser!.id,
      entityType: "booking",
      entityId: booking.id,
      action: "images_uploaded",
      message: `${files.length} bild(er) lades till för ${booking.customerName}`
    });

    response.json(getBookingById(booking.id));
  } catch (error) {
    next(error);
  }
});

bookingsRouter.delete("/:bookingId/images/:imageId", requirePermissions("BOOKINGS_MANAGE"), (request, response, next) => {
  try {
    const db = getDb();
    const image = db.prepare("SELECT file_name FROM booking_images WHERE id = ? AND booking_id = ?").get(String(request.params.imageId), String(request.params.bookingId)) as { file_name: string } | undefined;
    if (!image) {
      throw new ApiError(404, "Bilden hittades inte.");
    }

    db.prepare("DELETE FROM booking_images WHERE id = ?").run(String(request.params.imageId));
    const filePath = path.join(config.uploadDir, image.file_name);
    if (fs.existsSync(filePath)) {
      fs.rmSync(filePath, { force: true });
    }
    response.status(204).send();
  } catch (error) {
    next(error);
  }
});

bookingsRouter.delete("/:id", requirePermissions("BOOKINGS_MANAGE"), (request, response, next) => {
  try {
    const booking = getBookingById(String(request.params.id));
    if (!booking) {
      throw new ApiError(404, "Bokningen hittades inte.");
    }

    getDb().prepare("DELETE FROM bookings WHERE id = ?").run(String(request.params.id));
    logActivity({
      actorUserId: (request as RequestWithUser).currentUser!.id,
      entityType: "booking",
      entityId: String(request.params.id),
      action: "deleted",
      message: `Bokning för ${booking.customerName} raderades`
    });
    response.status(204).send();
  } catch (error) {
    next(error);
  }
});



