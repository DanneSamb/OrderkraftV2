import { addDays, formatISO } from "date-fns";
import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { Panel } from "../components/Panel";
import { StatusBadge } from "../components/StatusBadge";
import { apiFetch, ApiError } from "../lib/api";
import { useAuth } from "../lib/auth";
import type { CustomerRecord, InvoiceRecord, InvoiceSettings, LaborRateRecord, MaterialRecord } from "@shared/contracts";

type InvoiceFormState = {
  id?: string;
  customerId: string;
  invoiceDate: string;
  dueDate: string;
  paymentTermsDays: number;
  reference: string;
  customerNumber: string;
  orderNumber: string;
  lateFeePercent: number;
  vatPercent: number;
  notes: string;
  status: InvoiceRecord["status"];
  lineItems: Array<{
    id?: string;
    lineType: "LABOR" | "MATERIAL" | "CUSTOM";
    description: string;
    quantity: number;
    unit: string;
    unitPrice: number;
    sortOrder: number;
  }>;
};

const createEmptyForm = (settings: InvoiceSettings): InvoiceFormState => {
  const today = formatISO(new Date(), { representation: "date" });
  return {
    customerId: "",
    invoiceDate: today,
    dueDate: formatISO(addDays(new Date(), settings.defaultPaymentTermsDays), { representation: "date" }),
    paymentTermsDays: settings.defaultPaymentTermsDays,
    reference: settings.standardReference ?? "",
    customerNumber: "",
    orderNumber: "",
    lateFeePercent: settings.defaultLateFeePercent,
    vatPercent: settings.defaultVatPercent,
    notes: "",
    status: "DRAFT",
    lineItems: [
      {
        lineType: "LABOR",
        description: "Servicearbete",
        quantity: 1,
        unit: "tim",
        unitPrice: 0,
        sortOrder: 0
      }
    ]
  };
};

const invoiceToForm = (invoice: InvoiceRecord): InvoiceFormState => ({
  id: invoice.id,
  customerId: invoice.customerId,
  invoiceDate: invoice.invoiceDate,
  dueDate: invoice.dueDate,
  paymentTermsDays: invoice.paymentTermsDays,
  reference: invoice.reference ?? "",
  customerNumber: invoice.customerNumber ?? "",
  orderNumber: invoice.orderNumber ?? "",
  lateFeePercent: invoice.lateFeePercent,
  vatPercent: invoice.vatPercent,
  notes: invoice.notes ?? "",
  status: invoice.status,
  lineItems: invoice.lineItems.map((line) => ({
    id: line.id,
    lineType: line.lineType,
    description: line.description,
    quantity: line.quantity,
    unit: line.unit,
    unitPrice: line.unitPrice,
    sortOrder: line.sortOrder
  }))
});

const nextStatusActions: Record<InvoiceRecord["status"], Array<{ value: InvoiceRecord["status"]; label: string }>> = {
  DRAFT: [{ value: "SUBMITTED", label: "Skicka för godkännande" }, { value: "CANCELLED", label: "Makulera" }],
  SUBMITTED: [{ value: "APPROVED", label: "Godkänn" }, { value: "DRAFT", label: "Tillbaka till utkast" }, { value: "CANCELLED", label: "Makulera" }],
  APPROVED: [{ value: "SENT", label: "Markera som skickad" }, { value: "CANCELLED", label: "Makulera" }],
  SENT: [{ value: "PAID", label: "Markera som betald" }, { value: "CANCELLED", label: "Makulera" }],
  OVERDUE: [{ value: "PAID", label: "Markera som betald" }, { value: "CANCELLED", label: "Makulera" }],
  PAID: [],
  CANCELLED: []
};

export const InvoicesPage = () => {
  const { user } = useAuth();
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [materials, setMaterials] = useState<MaterialRecord[]>([]);
  const [laborRates, setLaborRates] = useState<LaborRateRecord[]>([]);
  const [settings, setSettings] = useState<InvoiceSettings>({
    defaultPaymentTermsDays: 30,
    defaultLateFeePercent: 8,
    defaultVatPercent: 25,
    standardReference: "",
    footerText: ""
  });
  const [filters, setFilters] = useState({ status: "ALL", search: "" });
  const [form, setForm] = useState<InvoiceFormState>(createEmptyForm(settings));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const canView = user?.permissions.some((permission) => ["INVOICES_VIEW", "INVOICES_MANAGE"].includes(permission));
  const canManage = user?.permissions.includes("INVOICES_MANAGE");
  const canApprove = user?.permissions.includes("INVOICES_APPROVE");
  const selectedInvoice = useMemo(() => invoices.find((invoice) => invoice.id === form.id) ?? null, [form.id, invoices]);

  const queryString = useMemo(() => {
    const params = new URLSearchParams();
    if (filters.status && filters.status !== "ALL") params.set("status", filters.status);
    if (filters.search) params.set("search", filters.search);
    return params.toString();
  }, [filters]);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [invoicePayload, customerPayload, metaPayload] = await Promise.all([
        apiFetch<InvoiceRecord[]>(`/api/invoices${queryString ? `?${queryString}` : ""}`),
        apiFetch<CustomerRecord[]>("/api/customers"),
        apiFetch<{ settings: InvoiceSettings; materials: MaterialRecord[]; laborRates: LaborRateRecord[] }>("/api/invoices/meta")
      ]);
      setInvoices(invoicePayload);
      setCustomers(customerPayload);
      setSettings(metaPayload.settings);
      setMaterials(metaPayload.materials);
      setLaborRates(metaPayload.laborRates);
      if (!form.id) {
        setForm((current) => ({ ...createEmptyForm(metaPayload.settings), customerId: current.customerId || "" }));
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : "Kunde inte ladda fakturor.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (canView) {
      void loadData();
    } else {
      setLoading(false);
    }
  }, [canView, queryString]);

  const totals = useMemo(() => {
    const subtotal = form.lineItems.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);
    const subtotalLabor = form.lineItems.filter((line) => line.lineType === "LABOR").reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);
    const subtotalMaterial = form.lineItems.filter((line) => line.lineType === "MATERIAL").reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);
    const vatAmount = subtotal * (form.vatPercent / 100);
    return {
      subtotal,
      subtotalLabor,
      subtotalMaterial,
      vatAmount,
      total: subtotal + vatAmount
    };
  }, [form.lineItems, form.vatPercent]);

  const resetForm = () => {
    setForm(createEmptyForm(settings));
    setSuccessMessage(null);
  };

  const saveInvoice = async (event: FormEvent) => {
    event.preventDefault();
    if (!canManage) return;

    setSaving(true);
    setError(null);
    setSuccessMessage(null);
    try {
      const payload = {
        customerId: form.customerId,
        status: form.id ? selectedInvoice?.status ?? form.status : form.status,
        invoiceDate: form.invoiceDate,
        dueDate: form.dueDate,
        paymentTermsDays: Number(form.paymentTermsDays),
        reference: form.reference,
        customerNumber: form.customerNumber,
        orderNumber: form.orderNumber,
        lateFeePercent: Number(form.lateFeePercent),
        vatPercent: Number(form.vatPercent),
        notes: form.notes,
        lineItems: form.lineItems.map((line, index) => ({ ...line, sortOrder: index }))
      };
      const saved = form.id
        ? await apiFetch<InvoiceRecord>(`/api/invoices/${form.id}`, { method: "PUT", body: JSON.stringify(payload) })
        : await apiFetch<InvoiceRecord>("/api/invoices", { method: "POST", body: JSON.stringify(payload) });
      await loadData();
      setForm(invoiceToForm(saved));
      setSuccessMessage(form.id ? "Fakturan uppdaterades." : "Fakturan skapades.");
    } catch (error) {
      setError(error instanceof ApiError ? error.message : "Kunde inte spara fakturan.");
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async (status: InvoiceRecord["status"]) => {
    if (!selectedInvoice) return;
    try {
      const updated = await apiFetch<InvoiceRecord>(`/api/invoices/${selectedInvoice.id}/status`, {
        method: "POST",
        body: JSON.stringify({ status })
      });
      await loadData();
      setForm(invoiceToForm(updated));
      setSuccessMessage(`Status ändrad till ${status.toLowerCase()}.`);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Kunde inte ändra status.");
    }
  };

  if (!canView) {
    return <Panel title="Fakturor">Du har inte behörighet att öppna fakturamodulen.</Panel>;
  }

  return (
    <div className="page-grid page-grid-wide">
      <div className="columns-2 invoices-layout">
        <Panel title="Fakturor" actions={<button className="secondary-button" onClick={resetForm}>Ny faktura</button>}>
          <div className="toolbar-grid compact-grid">
            <select value={filters.status} onChange={(event) => setFilters((current) => ({ ...current, status: event.target.value }))}>
              <option value="ALL">Alla statusar</option>
              <option value="DRAFT">Utkast</option>
              <option value="SUBMITTED">För granskning</option>
              <option value="APPROVED">Godkända</option>
              <option value="SENT">Skickade</option>
              <option value="OVERDUE">Förfallna</option>
              <option value="PAID">Betalda</option>
              <option value="CANCELLED">Makulerade</option>
            </select>
            <input placeholder="Sök faktura, kund eller ordernr" value={filters.search} onChange={(event) => setFilters((current) => ({ ...current, search: event.target.value }))} />
          </div>
          {loading ? <div className="empty-state">Laddar fakturor...</div> : null}
          {error ? <div className="error-banner">{error}</div> : null}
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Nummer</th>
                  <th>Kund</th>
                  <th>Status</th>
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                {invoices.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="empty-cell">Inga fakturor matchade filtret.</td>
                  </tr>
                ) : (
                  invoices.map((invoice) => (
                    <tr key={invoice.id} className={form.id === invoice.id ? "selected-row" : ""} onClick={() => setForm(invoiceToForm(invoice))}>
                      <td>
                        <strong>{invoice.invoiceNumber}</strong>
                        <div className="muted-text">{invoice.invoiceDate}</div>
                      </td>
                      <td>{invoice.customerName}</td>
                      <td><StatusBadge status={invoice.status} /></td>
                      <td>{invoice.totalAmount.toFixed(2)} kr</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel title={form.id ? "Fakturadetaljer" : "Ny faktura"}>
          <form className="form-grid" onSubmit={saveInvoice}>
            <div className="grid-2 compact-grid">
              <label>
                <span>Kund</span>
                <select value={form.customerId} onChange={(event) => {
                  const customer = customers.find((candidate) => candidate.id === event.target.value);
                  setForm((current) => ({
                    ...current,
                    customerId: event.target.value,
                    customerNumber: customer?.customerNumber ?? current.customerNumber
                  }));
                }} disabled={!canManage} required>
                  <option value="">Välj kund</option>
                  {customers.map((customer) => (
                    <option key={customer.id} value={customer.id}>{customer.name} · {customer.customerNumber}</option>
                  ))}
                </select>
              </label>
              <label>
                <span>Referens</span>
                <input value={form.reference} onChange={(event) => setForm((current) => ({ ...current, reference: event.target.value }))} disabled={!canManage} />
              </label>
              <label>
                <span>Fakturadatum</span>
                <input type="date" value={form.invoiceDate} onChange={(event) => setForm((current) => ({ ...current, invoiceDate: event.target.value }))} disabled={!canManage} />
              </label>
              <label>
                <span>Förfallodatum</span>
                <input type="date" value={form.dueDate} onChange={(event) => setForm((current) => ({ ...current, dueDate: event.target.value }))} disabled={!canManage} />
              </label>
              <label>
                <span>Betalningsvillkor (dagar)</span>
                <input type="number" value={form.paymentTermsDays} onChange={(event) => setForm((current) => ({ ...current, paymentTermsDays: Number(event.target.value) }))} disabled={!canManage} />
              </label>
              <label>
                <span>Ordernummer</span>
                <input value={form.orderNumber} onChange={(event) => setForm((current) => ({ ...current, orderNumber: event.target.value }))} disabled={!canManage} />
              </label>
              <label>
                <span>Kundnummer</span>
                <input value={form.customerNumber} onChange={(event) => setForm((current) => ({ ...current, customerNumber: event.target.value }))} disabled={!canManage} />
              </label>
              <label>
                <span>Dröjsmålsränta (%)</span>
                <input type="number" value={form.lateFeePercent} onChange={(event) => setForm((current) => ({ ...current, lateFeePercent: Number(event.target.value) }))} disabled={!canManage} />
              </label>
              <label>
                <span>Moms (%)</span>
                <input type="number" value={form.vatPercent} onChange={(event) => setForm((current) => ({ ...current, vatPercent: Number(event.target.value) }))} disabled={!canManage} />
              </label>
              {!form.id ? (
                <label>
                  <span>Initial status</span>
                  <select value={form.status} onChange={(event) => setForm((current) => ({ ...current, status: event.target.value as InvoiceFormState["status"] }))} disabled={!canManage}>
                    <option value="DRAFT">Utkast</option>
                    <option value="SUBMITTED">Skicka för granskning</option>
                  </select>
                </label>
              ) : (
                <div className="status-readout">
                  <span className="muted-text">Aktuell status</span>
                  <StatusBadge status={selectedInvoice?.status ?? form.status} />
                </div>
              )}
            </div>

            <label>
              <span>Noteringar</span>
              <textarea rows={4} value={form.notes} onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))} disabled={!canManage} />
            </label>

            <div className="subsection-header">
              <h4>Fakturarader</h4>
              {canManage ? (
                <button className="ghost-button" type="button" onClick={() => setForm((current) => ({
                  ...current,
                  lineItems: [...current.lineItems, { lineType: "CUSTOM", description: "Ny rad", quantity: 1, unit: "st", unitPrice: 0, sortOrder: current.lineItems.length }]
                }))}>
                  Lägg till rad
                </button>
              ) : null}
            </div>
            <div className="stack-list">
              {form.lineItems.map((line, index) => (
                <div key={line.id ?? index} className="sub-card">
                  <div className="grid-2 compact-grid">
                    <label>
                      <span>Typ</span>
                      <select value={line.lineType} onChange={(event) => setForm((current) => {
                        const next = [...current.lineItems];
                        next[index] = { ...line, lineType: event.target.value as typeof line.lineType };
                        return { ...current, lineItems: next };
                      })} disabled={!canManage}>
                        <option value="LABOR">Arbete</option>
                        <option value="MATERIAL">Material</option>
                        <option value="CUSTOM">Övrigt</option>
                      </select>
                    </label>
                    <label>
                      <span>Beskrivning</span>
                      <input value={line.description} onChange={(event) => setForm((current) => {
                        const next = [...current.lineItems];
                        next[index] = { ...line, description: event.target.value };
                        return { ...current, lineItems: next };
                      })} disabled={!canManage} />
                    </label>
                    <label>
                      <span>Antal</span>
                      <input type="number" step="0.1" value={line.quantity} onChange={(event) => setForm((current) => {
                        const next = [...current.lineItems];
                        next[index] = { ...line, quantity: Number(event.target.value) };
                        return { ...current, lineItems: next };
                      })} disabled={!canManage} />
                    </label>
                    <label>
                      <span>Enhet</span>
                      <input value={line.unit} onChange={(event) => setForm((current) => {
                        const next = [...current.lineItems];
                        next[index] = { ...line, unit: event.target.value };
                        return { ...current, lineItems: next };
                      })} disabled={!canManage} />
                    </label>
                    <label>
                      <span>Á-pris</span>
                      <input type="number" step="0.01" value={line.unitPrice} onChange={(event) => setForm((current) => {
                        const next = [...current.lineItems];
                        next[index] = { ...line, unitPrice: Number(event.target.value) };
                        return { ...current, lineItems: next };
                      })} disabled={!canManage} />
                    </label>
                    <div className="line-total-card">
                      <span>Radtotal</span>
                      <strong>{(line.quantity * line.unitPrice).toFixed(2)} kr</strong>
                    </div>
                  </div>
                  {canManage ? <button className="danger-button subtle-button" type="button" onClick={() => setForm((current) => ({ ...current, lineItems: current.lineItems.filter((_, lineIndex) => lineIndex !== index) }))}>Ta bort rad</button> : null}
                </div>
              ))}
            </div>

            <div className="columns-2">
              <div className="sub-card">
                <h4>Snabblägg till material</h4>
                <div className="stack-list compact-list">
                  {materials.slice(0, 5).map((material) => (
                    <button key={material.id} type="button" className="ghost-list-button" onClick={() => setForm((current) => ({
                      ...current,
                      lineItems: [...current.lineItems, {
                        lineType: "MATERIAL",
                        description: material.productName,
                        quantity: 1,
                        unit: "st",
                        unitPrice: Number((material.basePrice * (1 + material.markupPercent / 100)).toFixed(2)),
                        sortOrder: current.lineItems.length
                      }]
                    }))}>
                      {material.productName} · {material.basePrice.toFixed(2)} kr + {material.markupPercent}%
                    </button>
                  ))}
                </div>
              </div>
              <div className="sub-card">
                <h4>Snabblägg till timtaxa</h4>
                <div className="stack-list compact-list">
                  {laborRates.slice(0, 5).map((rate) => (
                    <button key={rate.id} type="button" className="ghost-list-button" onClick={() => setForm((current) => ({
                      ...current,
                      lineItems: [...current.lineItems, {
                        lineType: "LABOR",
                        description: rate.category,
                        quantity: 1,
                        unit: "tim",
                        unitPrice: rate.hourlyRate,
                        sortOrder: current.lineItems.length
                      }]
                    }))}>
                      {rate.category} · {rate.hourlyRate.toFixed(2)} kr/h
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {successMessage ? <div className="success-banner">{successMessage}</div> : null}
            <div className="toolbar-row">
              {canManage ? <button className="primary-button" type="submit" disabled={saving}>{saving ? "Sparar..." : form.id ? "Spara faktura" : "Skapa faktura"}</button> : null}
              {selectedInvoice && (canApprove || selectedInvoice.status === "DRAFT" || selectedInvoice.status === "SUBMITTED") ? (
                nextStatusActions[selectedInvoice.status].map((action) => (
                  <button key={action.value} className="secondary-button" type="button" onClick={() => void changeStatus(action.value)}>
                    {action.label}
                  </button>
                ))
              ) : null}
            </div>
          </form>
        </Panel>
      </div>

      <div className="columns-2">
        <Panel title="Förhandsvisning">
          <div className="preview-stack">
            <div className="preview-row"><span>Delsumma arbete</span><strong>{totals.subtotalLabor.toFixed(2)} kr</strong></div>
            <div className="preview-row"><span>Delsumma material</span><strong>{totals.subtotalMaterial.toFixed(2)} kr</strong></div>
            <div className="preview-row"><span>Delsumma totalt</span><strong>{totals.subtotal.toFixed(2)} kr</strong></div>
            <div className="preview-row"><span>Moms</span><strong>{totals.vatAmount.toFixed(2)} kr</strong></div>
            <div className="preview-row preview-total"><span>Att betala</span><strong>{totals.total.toFixed(2)} kr</strong></div>
          </div>
        </Panel>
        <Panel title="Historik">
          {selectedInvoice?.history.length ? (
            <div className="timeline-list">
              {selectedInvoice.history.map((historyItem) => (
                <article key={historyItem.id} className="timeline-item">
                  <div className="timeline-dot" />
                  <div>
                    <strong>{historyItem.note || `${historyItem.fromStatus ?? "-"} → ${historyItem.toStatus ?? "-"}`}</strong>
                    <div className="muted-text">{historyItem.actorName ?? "System"} · {new Date(historyItem.createdAt).toLocaleString("sv-SE")}</div>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="empty-state">Historik visas när en faktura är vald.</div>
          )}
        </Panel>
      </div>
    </div>
  );
};
