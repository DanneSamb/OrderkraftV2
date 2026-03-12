import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let tempRoot = "";

const loadAgent = async () => {
  process.env.DATABASE_PATH = path.join(tempRoot, "test.db");
  process.env.UPLOAD_DIR = path.join(tempRoot, "uploads");
  process.env.CLIENT_URL = "http://localhost:5173";
  process.env.NODE_ENV = "test";
  process.env.SEED_ON_START = "false";

  vi.resetModules();
  const { ensureDefaultAdminUser } = await import("../server/src/db/seed");
  await ensureDefaultAdminUser();
  const { createApp } = await import("../server/src/app");
  return request.agent(createApp());
};

beforeEach(() => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "orderkraft-test-"));
});

afterEach(async () => {
  const { closeDb } = await import("../server/src/db/database");
  closeDb();
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

describe("Orderkraft API", () => {
  it("requires authentication for protected endpoints and returns the seeded admin session", async () => {
    const agent = await loadAgent();

    await agent.get("/api/dashboard").expect(401);
    await agent.post("/api/auth/login").send({ username: "admin", password: "admin1234" }).expect(200);
    const session = await agent.get("/api/auth/session").expect(200);

    expect(session.body.user.username).toBe("admin");
    expect(session.body.user.permissions).toContain("EMPLOYEES_MANAGE");
  });

  it("prevents employees from managing staff", async () => {
    const agent = await loadAgent();
    await agent.post("/api/auth/login").send({ username: "emma", password: "employee1234" }).expect(200);

    const response = await agent.post("/api/employees").send({
      username: "blocked.user",
      password: "password123",
      role: "EMPLOYEE",
      fullName: "Blocked User",
      email: "blocked@example.com",
      phone: "",
      title: "",
      isActive: true,
      permissions: ["CUSTOMERS_VIEW"]
    });

    expect(response.status).toBe(403);
  });

  it("creates a customer and an inline-customer booking", async () => {
    const agent = await loadAgent();
    await agent.post("/api/auth/login").send({ username: "admin", password: "admin1234" }).expect(200);
    const session = await agent.get("/api/auth/session").expect(200);
    const adminId = session.body.user.id as string;

    const customer = await agent.post("/api/customers").send({
      name: "Testkund AB",
      contactPerson: "Lisa Lund",
      phone: "0701234567",
      email: "lisa@testkund.se",
      city: "Stockholm",
      installations: [{ label: "VP", installationType: "Värmepump", model: "Nibe", serialNumber: "123", metadata: "{}" }]
    }).expect(201);

    expect(customer.body.name).toBe("Testkund AB");
    expect(customer.body.installations).toHaveLength(1);

    const booking = await agent.post("/api/bookings").send({
      assignedUserId: adminId,
      date: "2026-03-12",
      startTime: "09:00",
      durationHours: 2,
      description: "Ny kund bokad direkt från flödet",
      status: "PLANNED",
      newCustomer: {
        name: "Inline Customer",
        contactPerson: "Mia",
        phone: "0700000000",
        email: "mia@inline.se",
        installations: []
      }
    }).expect(201);

    expect(booking.body.customerName).toBe("Inline Customer");
    expect(booking.body.assignedUserId).toBe(adminId);
  });

  it("creates an invoice and supports the main status transitions", async () => {
    const agent = await loadAgent();
    await agent.post("/api/auth/login").send({ username: "admin", password: "admin1234" }).expect(200);

    const customer = await agent.post("/api/customers").send({
      name: "Faktura Kund AB",
      contactPerson: "Klara",
      phone: "0707654321",
      email: "klara@faktura.se",
      city: "Uppsala",
      installations: []
    }).expect(201);

    const invoice = await agent.post("/api/invoices").send({
      customerId: customer.body.id,
      status: "DRAFT",
      invoiceDate: "2026-03-12",
      paymentTermsDays: 30,
      reference: "Serviceuppdrag",
      customerNumber: customer.body.customerNumber,
      orderNumber: "ORD-9001",
      lateFeePercent: 8,
      vatPercent: 25,
      notes: "API-test",
      lineItems: [
        { lineType: "LABOR", description: "Service 2 timmar", quantity: 2, unit: "tim", unitPrice: 800, sortOrder: 0 },
        { lineType: "MATERIAL", description: "Filter", quantity: 1, unit: "st", unitPrice: 250, sortOrder: 1 }
      ]
    }).expect(201);

    expect(invoice.body.status).toBe("DRAFT");
    expect(invoice.body.totalAmount).toBe(2312.5);

    const submitted = await agent.post(`/api/invoices/${invoice.body.id}/status`).send({ status: "SUBMITTED" }).expect(200);
    const approved = await agent.post(`/api/invoices/${invoice.body.id}/status`).send({ status: "APPROVED" }).expect(200);
    const sent = await agent.post(`/api/invoices/${invoice.body.id}/status`).send({ status: "SENT" }).expect(200);

    expect(submitted.body.status).toBe("SUBMITTED");
    expect(approved.body.status).toBe("APPROVED");
    expect(sent.body.status).toBe("SENT");
    expect(sent.body.history.length).toBeGreaterThanOrEqual(4);
  });
});
