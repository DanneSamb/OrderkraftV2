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
import { getCalendarSettings, getCompanySettings, getInvoiceSettings, getLaborRates, getMaterials } from "../lib/records";
import { hashPassword } from "../lib/security";
import { createId, nowIso } from "../lib/utils";

const companySchema = z.object({
  companyName: z.string().trim().min(2).max(160),
  organizationNumber: z.string().trim().max(40).optional(),
  address: z.string().trim().max(160).optional(),
  postalCode: z.string().trim().max(20).optional(),
  city: z.string().trim().max(80).optional(),
  email: z.string().trim().email().or(z.literal("")).optional(),
  phone: z.string().trim().max(40).optional(),
  bankgiro: z.string().trim().max(40).optional(),
  plusgiro: z.string().trim().max(40).optional(),
  vatNumber: z.string().trim().max(40).optional(),
  swish: z.string().trim().max(40).optional(),
  swift: z.string().trim().max(40).optional(),
  kmPrice: z.number().nonnegative()
});

const invoiceSettingsSchema = z.object({
  defaultPaymentTermsDays: z.number().int().min(0).max(365),
  defaultLateFeePercent: z.number().min(0).max(100),
  defaultVatPercent: z.number().min(0).max(100),
  standardReference: z.string().trim().max(120).optional(),
  footerText: z.string().trim().max(2000).optional()
});

const calendarSchema = z.array(
  z.object({
    weekday: z.number().int().min(0).max(6),
    capacityHours: z.number().min(0).max(24),
    isBookable: z.boolean()
  })
).length(7);

const materialSchema = z.object({
  articleNumber: z.string().trim().min(1).max(60),
  productName: z.string().trim().min(1).max(160),
  supplier: z.string().trim().max(120).optional(),
  basePrice: z.number().nonnegative(),
  markupPercent: z.number().min(0).max(1000),
  isActive: z.boolean().default(true)
});

const laborRateSchema = z.object({
  category: z.string().trim().min(1).max(120),
  hourlyRate: z.number().nonnegative(),
  isActive: z.boolean().default(true)
});

const profileSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().or(z.literal("")).optional(),
  phone: z.string().trim().max(40).optional(),
  title: z.string().trim().max(80).optional(),
  password: z.string().min(8).max(100).optional().or(z.literal(""))
});

const upload = multer({
  storage: multer.diskStorage({
    destination: (_request, _file, callback) => {
      fs.mkdirSync(config.uploadDir, { recursive: true });
      callback(null, config.uploadDir);
    },
    filename: (_request, file, callback) => {
      callback(null, `${createId("logo")}${path.extname(file.originalname)}`);
    }
  }),
  limits: { files: 1, fileSize: 5 * 1024 * 1024 }
});

export const settingsRouter = Router();
settingsRouter.use(requireAuth);

settingsRouter.get("/", requirePermissions("SETTINGS_VIEW"), (_request, response) => {
  response.json({
    company: getCompanySettings(),
    invoice: getInvoiceSettings(),
    calendar: getCalendarSettings(),
    materials: getMaterials(),
    laborRates: getLaborRates()
  });
});

settingsRouter.put("/company", requirePermissions("SETTINGS_MANAGE"), (request, response, next) => {
  try {
    const payload = companySchema.parse(request.body);
    getDb().prepare(
      `UPDATE company_settings
       SET company_name = ?, organization_number = ?, address = ?, postal_code = ?, city = ?, email = ?, phone = ?,
           bankgiro = ?, plusgiro = ?, vat_number = ?, swish = ?, swift = ?, km_price = ?, updated_at = ?
       WHERE id = 1`
    ).run(
      payload.companyName,
      payload.organizationNumber || null,
      payload.address || null,
      payload.postalCode || null,
      payload.city || null,
      payload.email || null,
      payload.phone || null,
      payload.bankgiro || null,
      payload.plusgiro || null,
      payload.vatNumber || null,
      payload.swish || null,
      payload.swift || null,
      payload.kmPrice,
      nowIso()
    );

    logActivity({
      actorUserId: (request as RequestWithUser).currentUser!.id,
      entityType: "settings",
      entityId: "company",
      action: "updated",
      message: "Företagsinställningar uppdaterades"
    });

    response.json(getCompanySettings());
  } catch (error) {
    next(error);
  }
});

settingsRouter.post("/company/logo", requirePermissions("SETTINGS_MANAGE"), upload.single("logo"), (request, response, next) => {
  try {
    const file = request.file;
    if (!file) {
      throw new ApiError(400, "Ingen logotyp laddades upp.");
    }

    const existing = getCompanySettings().logoPath;
    if (existing) {
      const existingFile = path.join(config.uploadDir, path.basename(existing));
      if (fs.existsSync(existingFile)) {
        fs.rmSync(existingFile, { force: true });
      }
    }

    const logoPath = `/uploads/${file.filename}`;
    getDb().prepare("UPDATE company_settings SET logo_path = ?, updated_at = ? WHERE id = 1").run(logoPath, nowIso());
    response.json(getCompanySettings());
  } catch (error) {
    next(error);
  }
});

settingsRouter.put("/invoice", requirePermissions("SETTINGS_MANAGE"), (request, response, next) => {
  try {
    const payload = invoiceSettingsSchema.parse(request.body);
    getDb().prepare(
      `UPDATE invoice_settings
       SET default_payment_terms_days = ?, default_late_fee_percent = ?, default_vat_percent = ?,
           standard_reference = ?, footer_text = ?, updated_at = ?
       WHERE id = 1`
    ).run(
      payload.defaultPaymentTermsDays,
      payload.defaultLateFeePercent,
      payload.defaultVatPercent,
      payload.standardReference || null,
      payload.footerText || null,
      nowIso()
    );

    response.json(getInvoiceSettings());
  } catch (error) {
    next(error);
  }
});

settingsRouter.put("/calendar", requirePermissions("SETTINGS_MANAGE"), (request, response, next) => {
  try {
    const payload = calendarSchema.parse(request.body);
    const update = getDb().prepare("UPDATE calendar_day_settings SET capacity_hours = ?, is_bookable = ?, updated_at = ? WHERE weekday = ?");
    const transaction = getDb().transaction(() => {
      for (const day of payload) {
        update.run(day.capacityHours, day.isBookable ? 1 : 0, nowIso(), day.weekday);
      }
    });
    transaction();

    response.json(getCalendarSettings());
  } catch (error) {
    next(error);
  }
});

settingsRouter.get("/materials", requirePermissions("SETTINGS_VIEW"), (_request, response) => {
  response.json(getMaterials());
});

settingsRouter.post("/materials", requirePermissions("SETTINGS_MANAGE"), (request, response, next) => {
  try {
    const payload = materialSchema.parse(request.body);
    const materialId = createId("mat");
    getDb().prepare(
      `INSERT INTO materials (id, article_number, product_name, supplier, base_price, markup_percent, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(materialId, payload.articleNumber, payload.productName, payload.supplier || null, payload.basePrice, payload.markupPercent, payload.isActive ? 1 : 0, nowIso(), nowIso());
    response.status(201).json(getMaterials().find((material) => material.id === materialId));
  } catch (error) {
    next(error);
  }
});

settingsRouter.put("/materials/:id", requirePermissions("SETTINGS_MANAGE"), (request, response, next) => {
  try {
    const payload = materialSchema.parse(request.body);
    getDb().prepare(
      `UPDATE materials
       SET article_number = ?, product_name = ?, supplier = ?, base_price = ?, markup_percent = ?, is_active = ?, updated_at = ?
       WHERE id = ?`
    ).run(payload.articleNumber, payload.productName, payload.supplier || null, payload.basePrice, payload.markupPercent, payload.isActive ? 1 : 0, nowIso(), String(request.params.id));
    response.json(getMaterials().find((material) => material.id === String(request.params.id)));
  } catch (error) {
    next(error);
  }
});

settingsRouter.delete("/materials/:id", requirePermissions("SETTINGS_MANAGE"), (request, response) => {
  getDb().prepare("DELETE FROM materials WHERE id = ?").run(String(request.params.id));
  response.status(204).send();
});

settingsRouter.get("/labor-rates", requirePermissions("SETTINGS_VIEW"), (_request, response) => {
  response.json(getLaborRates());
});

settingsRouter.post("/labor-rates", requirePermissions("SETTINGS_MANAGE"), (request, response, next) => {
  try {
    const payload = laborRateSchema.parse(request.body);
    const rateId = createId("rate");
    getDb().prepare(
      `INSERT INTO labor_rates (id, category, hourly_rate, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(rateId, payload.category, payload.hourlyRate, payload.isActive ? 1 : 0, nowIso(), nowIso());
    response.status(201).json(getLaborRates().find((rate) => rate.id === rateId));
  } catch (error) {
    next(error);
  }
});

settingsRouter.put("/labor-rates/:id", requirePermissions("SETTINGS_MANAGE"), (request, response, next) => {
  try {
    const payload = laborRateSchema.parse(request.body);
    getDb().prepare(
      `UPDATE labor_rates
       SET category = ?, hourly_rate = ?, is_active = ?, updated_at = ?
       WHERE id = ?`
    ).run(payload.category, payload.hourlyRate, payload.isActive ? 1 : 0, nowIso(), String(request.params.id));
    response.json(getLaborRates().find((rate) => rate.id === String(request.params.id)));
  } catch (error) {
    next(error);
  }
});

settingsRouter.delete("/labor-rates/:id", requirePermissions("SETTINGS_MANAGE"), (request, response) => {
  getDb().prepare("DELETE FROM labor_rates WHERE id = ?").run(String(request.params.id));
  response.status(204).send();
});

settingsRouter.put("/profile", (request, response, next) => {
  try {
    const payload = profileSchema.parse(request.body);
    const currentUser = (request as RequestWithUser).currentUser!;
    getDb().prepare(
      `UPDATE users
       SET full_name = ?, email = ?, phone = ?, title = ?, updated_at = ?
       WHERE id = ?`
    ).run(payload.fullName, payload.email || null, payload.phone || null, payload.title || null, nowIso(), currentUser.id);

    if (payload.password) {
      hashPassword(payload.password).then((passwordHash) => {
        getDb().prepare("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?").run(passwordHash, nowIso(), currentUser.id);
        response.json({ ok: true });
      }).catch(next);
      return;
    }

    response.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

