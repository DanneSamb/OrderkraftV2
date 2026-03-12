import { useEffect, useMemo, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { Panel } from "../components/Panel";
import { apiFetch, ApiError } from "../lib/api";
import { useAuth } from "../lib/auth";
import type { CustomerRecord } from "@shared/contracts";

type EmployeeDirectoryItem = {
  id: string;
  fullName: string;
  role: string;
  canAssign: boolean;
};

type CustomerFormState = {
  id?: string;
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  address: string;
  postalCode: string;
  city: string;
  organizationNumber: string;
  propertyDesignation: string;
  assignedUserId: string;
  notes: string;
  installations: Array<{
    id?: string;
    label: string;
    installationType: string;
    model: string;
    serialNumber: string;
    metadata: string;
  }>;
};

const createEmptyForm = (): CustomerFormState => ({
  name: "",
  contactPerson: "",
  phone: "",
  email: "",
  address: "",
  postalCode: "",
  city: "",
  organizationNumber: "",
  propertyDesignation: "",
  assignedUserId: "",
  notes: "",
  installations: []
});

const toFormState = (customer: CustomerRecord): CustomerFormState => ({
  id: customer.id,
  name: customer.name,
  contactPerson: customer.contactPerson ?? "",
  phone: customer.phone ?? "",
  email: customer.email ?? "",
  address: customer.address ?? "",
  postalCode: customer.postalCode ?? "",
  city: customer.city ?? "",
  organizationNumber: customer.organizationNumber ?? "",
  propertyDesignation: customer.propertyDesignation ?? "",
  assignedUserId: customer.assignedUserId ?? "",
  notes: customer.notes ?? "",
  installations: customer.installations.map((installation) => ({
    id: installation.id,
    label: installation.label,
    installationType: installation.installationType,
    model: installation.model ?? "",
    serialNumber: installation.serialNumber ?? "",
    metadata: installation.metadata ?? ""
  }))
});

export const CustomersPage = () => {
  const { user } = useAuth();
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [employees, setEmployees] = useState<EmployeeDirectoryItem[]>([]);
  const [filters, setFilters] = useState({ search: "", assignedUserId: "", installationType: "", city: "" });
  const [emailBundle, setEmailBundle] = useState<string>("");
  const [form, setForm] = useState<CustomerFormState>(createEmptyForm());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const canView = user?.permissions.some((permission) => ["CUSTOMERS_VIEW", "CUSTOMERS_MANAGE"].includes(permission));
  const canManage = user?.permissions.includes("CUSTOMERS_MANAGE");
  const canDelete = user?.permissions.includes("CUSTOMERS_DELETE");

  const queryString = useMemo(() => {
    const params = new URLSearchParams();
    if (filters.search) params.set("search", filters.search);
    if (filters.assignedUserId) params.set("assignedUserId", filters.assignedUserId);
    if (filters.installationType) params.set("installationType", filters.installationType);
    if (filters.city) params.set("city", filters.city);
    return params.toString();
  }, [filters]);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [customerPayload, employeePayload] = await Promise.all([
        apiFetch<CustomerRecord[]>(`/api/customers${queryString ? `?${queryString}` : ""}`),
        apiFetch<EmployeeDirectoryItem[]>("/api/employees/directory")
      ]);
      setCustomers(customerPayload);
      setEmployees(employeePayload);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Kunde inte ladda kunddata.");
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

  const fetchEmails = async () => {
    try {
      const payload = await apiFetch<{ joined: string }>(`/api/customers/emails${queryString ? `?${queryString}` : ""}`);
      setEmailBundle(payload.joined);
      if (payload.joined) {
        await navigator.clipboard.writeText(payload.joined);
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : "Kunde inte samla e-postadresser.");
    }
  };

  const selectCustomer = (customer: CustomerRecord) => {
    setForm(toFormState(customer));
    setSuccessMessage(null);
  };

  const updateField = <K extends keyof CustomerFormState>(key: K, value: CustomerFormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const submitForm = async (event: FormEvent) => {
    event.preventDefault();
    if (!canManage) {
      return;
    }

    setSaving(true);
    setError(null);
    setSuccessMessage(null);
    try {
      const payload = {
        ...form,
        assignedUserId: form.assignedUserId || null
      };
      const savedCustomer = form.id
        ? await apiFetch<CustomerRecord>(`/api/customers/${form.id}`, { method: "PUT", body: JSON.stringify(payload) })
        : await apiFetch<CustomerRecord>("/api/customers", { method: "POST", body: JSON.stringify(payload) });

      await loadData();
      setForm(toFormState(savedCustomer));
      setSuccessMessage(form.id ? "Kunden uppdaterades." : "Kunden skapades.");
    } catch (error) {
      setError(error instanceof ApiError ? error.message : "Kunde inte spara kunden.");
    } finally {
      setSaving(false);
    }
  };

  const deleteCustomer = async () => {
    if (!form.id || !canDelete) {
      return;
    }

    const approved = window.confirm("Radera kunden? Alla kopplade bokningar och data försvinner.");
    if (!approved) {
      return;
    }

    try {
      await apiFetch<void>(`/api/customers/${form.id}`, { method: "DELETE", skipJson: true });
      setForm(createEmptyForm());
      await loadData();
      setSuccessMessage("Kunden raderades.");
    } catch (error) {
      setError(error instanceof Error ? error.message : "Kunde inte radera kunden.");
    }
  };

  if (!canView) {
    return <Panel title="Kunder">Du har inte behörighet att öppna kundregistret.</Panel>;
  }

  return (
    <div className="page-grid page-grid-wide">
      <div className="columns-2 customers-layout">
        <Panel title="Kundregister" actions={<button className="secondary-button" onClick={() => setForm(createEmptyForm())}>Ny kund</button>}>
          <div className="toolbar-grid compact-grid">
            <input placeholder="Sök namn, kontakt eller kundnummer" value={filters.search} onChange={(event) => setFilters((current) => ({ ...current, search: event.target.value }))} />
            <input placeholder="Ort" value={filters.city} onChange={(event) => setFilters((current) => ({ ...current, city: event.target.value }))} />
            <input placeholder="Installationstyp" value={filters.installationType} onChange={(event) => setFilters((current) => ({ ...current, installationType: event.target.value }))} />
            <select value={filters.assignedUserId} onChange={(event) => setFilters((current) => ({ ...current, assignedUserId: event.target.value }))}>
              <option value="">Alla ansvariga</option>
              {employees.map((employee) => (
                <option key={employee.id} value={employee.id}>{employee.fullName}</option>
              ))}
            </select>
          </div>
          <div className="toolbar-row">
            <button className="secondary-button" onClick={() => void fetchEmails()}>Kopiera filtrerade e-postadresser</button>
            {emailBundle ? <span className="muted-text">{emailBundle.split(",").length} adresser kopierade</span> : null}
          </div>
          {loading ? <div className="empty-state">Laddar kunder...</div> : null}
          {error ? <div className="error-banner">{error}</div> : null}
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Kund</th>
                  <th>Kontakt</th>
                  <th>Ort</th>
                  <th>Ansvarig</th>
                </tr>
              </thead>
              <tbody>
                {customers.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="empty-cell">Inga kunder matchade filtret.</td>
                  </tr>
                ) : (
                  customers.map((customer) => (
                    <tr key={customer.id} className={form.id === customer.id ? "selected-row" : ""} onClick={() => selectCustomer(customer)}>
                      <td>
                        <strong>{customer.name}</strong>
                        <div className="muted-text">{customer.customerNumber}</div>
                      </td>
                      <td>{customer.contactPerson || customer.email || "-"}</td>
                      <td>{customer.city || "-"}</td>
                      <td>{customer.assignedUserName || "Ej satt"}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel title={form.id ? "Kundkort" : "Ny kund"}>
          <form className="form-grid" onSubmit={submitForm}>
            <div className="grid-2">
              <label>
                <span>Företagsnamn / namn</span>
                <input value={form.name} onChange={(event) => updateField("name", event.target.value)} disabled={!canManage} required />
              </label>
              <label>
                <span>Kontaktperson</span>
                <input value={form.contactPerson} onChange={(event) => updateField("contactPerson", event.target.value)} disabled={!canManage} />
              </label>
              <label>
                <span>Telefon</span>
                <input value={form.phone} onChange={(event) => updateField("phone", event.target.value)} disabled={!canManage} />
              </label>
              <label>
                <span>E-post</span>
                <input value={form.email} onChange={(event) => updateField("email", event.target.value)} disabled={!canManage} />
              </label>
              <label>
                <span>Adress</span>
                <input value={form.address} onChange={(event) => updateField("address", event.target.value)} disabled={!canManage} />
              </label>
              <label>
                <span>Postnummer</span>
                <input value={form.postalCode} onChange={(event) => updateField("postalCode", event.target.value)} disabled={!canManage} />
              </label>
              <label>
                <span>Ort</span>
                <input value={form.city} onChange={(event) => updateField("city", event.target.value)} disabled={!canManage} />
              </label>
              <label>
                <span>Organisationsnummer</span>
                <input value={form.organizationNumber} onChange={(event) => updateField("organizationNumber", event.target.value)} disabled={!canManage} />
              </label>
              <label>
                <span>Fastighetsbeteckning</span>
                <input value={form.propertyDesignation} onChange={(event) => updateField("propertyDesignation", event.target.value)} disabled={!canManage} />
              </label>
              <label>
                <span>Ansvarig användare</span>
                <select value={form.assignedUserId} onChange={(event) => updateField("assignedUserId", event.target.value)} disabled={!canManage}>
                  <option value="">Ingen vald</option>
                  {employees.map((employee) => (
                    <option key={employee.id} value={employee.id}>{employee.fullName}</option>
                  ))}
                </select>
              </label>
            </div>

            <label>
              <span>Anteckningar</span>
              <textarea rows={4} value={form.notes} onChange={(event) => updateField("notes", event.target.value)} disabled={!canManage} />
            </label>

            <div className="subsection-header">
              <h4>Anläggningar / installationsdata</h4>
              {canManage ? (
                <button
                  className="ghost-button"
                  type="button"
                  onClick={() => updateField("installations", [...form.installations, { label: "", installationType: "", model: "", serialNumber: "", metadata: "" }])}
                >
                  Lägg till anläggning
                </button>
              ) : null}
            </div>
            <div className="stack-list">
              {form.installations.length === 0 ? <div className="empty-state">Ingen anläggning registrerad ännu.</div> : null}
              {form.installations.map((installation, index) => (
                <div key={`${installation.id ?? "new"}-${index}`} className="sub-card">
                  <div className="grid-2 compact-grid">
                    <label>
                      <span>Etikett</span>
                      <input value={installation.label} onChange={(event) => {
                        const next = [...form.installations];
                        next[index] = { ...installation, label: event.target.value };
                        updateField("installations", next);
                      }} disabled={!canManage} />
                    </label>
                    <label>
                      <span>Typ</span>
                      <input value={installation.installationType} onChange={(event) => {
                        const next = [...form.installations];
                        next[index] = { ...installation, installationType: event.target.value };
                        updateField("installations", next);
                      }} disabled={!canManage} />
                    </label>
                    <label>
                      <span>Modell</span>
                      <input value={installation.model} onChange={(event) => {
                        const next = [...form.installations];
                        next[index] = { ...installation, model: event.target.value };
                        updateField("installations", next);
                      }} disabled={!canManage} />
                    </label>
                    <label>
                      <span>Serienummer</span>
                      <input value={installation.serialNumber} onChange={(event) => {
                        const next = [...form.installations];
                        next[index] = { ...installation, serialNumber: event.target.value };
                        updateField("installations", next);
                      }} disabled={!canManage} />
                    </label>
                  </div>
                  <label>
                    <span>Extra metadata</span>
                    <input value={installation.metadata} onChange={(event) => {
                      const next = [...form.installations];
                      next[index] = { ...installation, metadata: event.target.value };
                      updateField("installations", next);
                    }} disabled={!canManage} />
                  </label>
                  {canManage ? (
                    <button className="danger-button subtle-button" type="button" onClick={() => updateField("installations", form.installations.filter((_, installationIndex) => installationIndex !== index))}>
                      Ta bort anläggning
                    </button>
                  ) : null}
                </div>
              ))}
            </div>

            {successMessage ? <div className="success-banner">{successMessage}</div> : null}
            <div className="toolbar-row">
              {canManage ? (
                <button className="primary-button" type="submit" disabled={saving}>
                  {saving ? "Sparar..." : form.id ? "Spara kund" : "Skapa kund"}
                </button>
              ) : null}
              {canDelete && form.id ? (
                <button className="danger-button" type="button" onClick={() => void deleteCustomer()}>
                  Radera kund
                </button>
              ) : null}
            </div>
          </form>
        </Panel>
      </div>
    </div>
  );
};
