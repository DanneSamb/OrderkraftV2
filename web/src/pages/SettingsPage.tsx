import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { Panel } from "../components/Panel";
import { apiFetch, ApiError } from "../lib/api";
import { useAuth } from "../lib/auth";
import type { CalendarDaySetting, CompanySettings, EmployeeRecord, InvoiceSettings, LaborRateRecord, MaterialRecord } from "@shared/contracts";

type SettingsPayload = {
  company: CompanySettings;
  invoice: InvoiceSettings;
  calendar: CalendarDaySetting[];
  materials: MaterialRecord[];
  laborRates: LaborRateRecord[];
};

type EmployeeFormState = {
  id?: string;
  username: string;
  password: string;
  role: "ADMIN" | "EMPLOYEE";
  fullName: string;
  email: string;
  phone: string;
  title: string;
  isActive: boolean;
  permissions: string[];
};

const emptyEmployeeForm: EmployeeFormState = {
  username: "",
  password: "",
  role: "EMPLOYEE",
  fullName: "",
  email: "",
  phone: "",
  title: "",
  isActive: true,
  permissions: []
};

const tabs = [
  { id: "profile", label: "Mitt konto" },
  { id: "company", label: "Företag" },
  { id: "invoice", label: "Fakturamall" },
  { id: "calendar", label: "Kalender" },
  { id: "materials", label: "Material" },
  { id: "rates", label: "Timtaxor" },
  { id: "employees", label: "Anställda" }
] as const;

export const SettingsPage = () => {
  const { user, reloadSession } = useAuth();
  const [activeTab, setActiveTab] = useState<(typeof tabs)[number]["id"]>("profile");
  const [data, setData] = useState<SettingsPayload | null>(null);
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [employeeForm, setEmployeeForm] = useState<EmployeeFormState>(emptyEmployeeForm);
  const [profileForm, setProfileForm] = useState({
    fullName: user?.fullName ?? "",
    email: user?.email ?? "",
    phone: user?.phone ?? "",
    title: user?.title ?? "",
    password: ""
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const canSettings = user?.permissions.some((permission) => ["SETTINGS_VIEW", "SETTINGS_MANAGE"].includes(permission));
  const canManageSettings = user?.permissions.includes("SETTINGS_MANAGE");
  const canViewEmployees = user?.permissions.includes("EMPLOYEES_VIEW");
  const canManageEmployees = user?.permissions.includes("EMPLOYEES_MANAGE");

  const visibleTabs = useMemo(() => tabs.filter((tab) => {
    if (tab.id === "employees") return canViewEmployees || canManageEmployees;
    if (tab.id === "profile") return true;
    return canSettings;
  }), [canManageEmployees, canSettings, canViewEmployees]);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const requests: Promise<unknown>[] = [canSettings ? apiFetch<SettingsPayload>("/api/settings") : Promise.resolve(null)];
      if (canViewEmployees || canManageEmployees) {
        requests.push(apiFetch<EmployeeRecord[]>("/api/employees"));
      }
      const [settingsPayload, employeesPayload] = await Promise.all(requests);
      setData((settingsPayload as SettingsPayload | null) ?? null);
      setEmployees((employeesPayload as EmployeeRecord[] | undefined) ?? []);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Kunde inte ladda inställningar.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setProfileForm({
      fullName: user?.fullName ?? "",
      email: user?.email ?? "",
      phone: user?.phone ?? "",
      title: user?.title ?? "",
      password: ""
    });
  }, [user]);

  useEffect(() => {
    if (user) {
      void loadData();
    }
  }, [user, canSettings, canViewEmployees, canManageEmployees]);

  const updateCompany = async (event: FormEvent) => {
    event.preventDefault();
    if (!data) return;
    try {
      const company = await apiFetch<CompanySettings>("/api/settings/company", { method: "PUT", body: JSON.stringify(data.company) });
      setData((current) => current ? { ...current, company } : current);
      setSuccessMessage("Företagsuppgifter sparades.");
    } catch (error) {
      setError(error instanceof Error ? error.message : "Kunde inte spara företagsuppgifter.");
    }
  };

  const updateInvoiceSettings = async (event: FormEvent) => {
    event.preventDefault();
    if (!data) return;
    try {
      const invoice = await apiFetch<InvoiceSettings>("/api/settings/invoice", { method: "PUT", body: JSON.stringify(data.invoice) });
      setData((current) => current ? { ...current, invoice } : current);
      setSuccessMessage("Fakturamallen sparades.");
    } catch (error) {
      setError(error instanceof Error ? error.message : "Kunde inte spara fakturamallen.");
    }
  };

  const updateCalendar = async () => {
    if (!data) return;
    try {
      const calendar = await apiFetch<CalendarDaySetting[]>("/api/settings/calendar", { method: "PUT", body: JSON.stringify(data.calendar) });
      setData((current) => current ? { ...current, calendar } : current);
      setSuccessMessage("Kalenderinställningarna sparades.");
    } catch (error) {
      setError(error instanceof Error ? error.message : "Kunde inte spara kalenderinställningarna.");
    }
  };

  const saveProfile = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await apiFetch<{ ok: boolean }>("/api/settings/profile", { method: "PUT", body: JSON.stringify(profileForm) });
      await reloadSession();
      setProfileForm((current) => ({ ...current, password: "" }));
      setSuccessMessage("Ditt konto uppdaterades.");
    } catch (error) {
      setError(error instanceof Error ? error.message : "Kunde inte spara profiluppgifter.");
    }
  };

  const saveMaterial = async (material?: MaterialRecord) => {
    const payload = material ?? data?.materials[0];
    if (!payload || !data) return;
    const url = material?.id ? `/api/settings/materials/${material.id}` : "/api/settings/materials";
    const method = material?.id ? "PUT" : "POST";
    await apiFetch(url, { method, body: JSON.stringify(payload) });
    await loadData();
    setSuccessMessage("Materiallistan uppdaterades.");
  };

  const removeMaterial = async (materialId: string) => {
    await apiFetch<void>(`/api/settings/materials/${materialId}`, { method: "DELETE", skipJson: true });
    await loadData();
  };

  const saveRate = async (rate?: LaborRateRecord) => {
    const payload = rate ?? data?.laborRates[0];
    if (!payload || !data) return;
    const url = rate?.id ? `/api/settings/labor-rates/${rate.id}` : "/api/settings/labor-rates";
    const method = rate?.id ? "PUT" : "POST";
    await apiFetch(url, { method, body: JSON.stringify(payload) });
    await loadData();
    setSuccessMessage("Timtaxorna uppdaterades.");
  };

  const removeRate = async (rateId: string) => {
    await apiFetch<void>(`/api/settings/labor-rates/${rateId}`, { method: "DELETE", skipJson: true });
    await loadData();
  };

  const saveEmployee = async (event: FormEvent) => {
    event.preventDefault();
    try {
      const payload = { ...employeeForm };
      const url = payload.id ? `/api/employees/${payload.id}` : "/api/employees";
      const method = payload.id ? "PUT" : "POST";
      await apiFetch(url, { method, body: JSON.stringify(payload) });
      await loadData();
      setEmployeeForm(emptyEmployeeForm);
      setSuccessMessage(payload.id ? "Anställd uppdaterades." : "Anställd skapades.");
    } catch (error) {
      setError(error instanceof ApiError ? error.message : "Kunde inte spara anställd.");
    }
  };

  const deleteEmployee = async () => {
    if (!employeeForm.id) return;
    await apiFetch<void>(`/api/employees/${employeeForm.id}`, { method: "DELETE", skipJson: true });
    await loadData();
    setEmployeeForm(emptyEmployeeForm);
  };

  if (loading) {
    return <Panel title="Inställningar">Laddar inställningar...</Panel>;
  }

  return (
    <div className="page-grid page-grid-wide">
      <Panel>
        <div className="tab-strip">
          {visibleTabs.map((tab) => (
            <button key={tab.id} className={`tab-button ${activeTab === tab.id ? "active" : ""}`} onClick={() => setActiveTab(tab.id)}>
              {tab.label}
            </button>
          ))}
        </div>
      </Panel>
      {error ? <div className="error-banner">{error}</div> : null}
      {successMessage ? <div className="success-banner">{successMessage}</div> : null}

      {activeTab === "profile" ? (
        <Panel title="Mitt konto">
          <form className="form-grid" onSubmit={saveProfile}>
            <div className="grid-2 compact-grid">
              <label><span>Namn</span><input value={profileForm.fullName} onChange={(event) => setProfileForm((current) => ({ ...current, fullName: event.target.value }))} /></label>
              <label><span>E-post</span><input value={profileForm.email} onChange={(event) => setProfileForm((current) => ({ ...current, email: event.target.value }))} /></label>
              <label><span>Telefon</span><input value={profileForm.phone} onChange={(event) => setProfileForm((current) => ({ ...current, phone: event.target.value }))} /></label>
              <label><span>Titel</span><input value={profileForm.title} onChange={(event) => setProfileForm((current) => ({ ...current, title: event.target.value }))} /></label>
              <label><span>Nytt lösenord</span><input type="password" value={profileForm.password} onChange={(event) => setProfileForm((current) => ({ ...current, password: event.target.value }))} /></label>
            </div>
            <button className="primary-button" type="submit">Spara konto</button>
          </form>
        </Panel>
      ) : null}

      {activeTab === "company" && data ? (
        <Panel title="Företagsuppgifter">
          <form className="form-grid" onSubmit={updateCompany}>
            <div className="grid-2 compact-grid">
              <label><span>Företagsnamn</span><input value={data.company.companyName} onChange={(event) => setData((current) => current ? { ...current, company: { ...current.company, companyName: event.target.value } } : current)} disabled={!canManageSettings} /></label>
              <label><span>Org.nr</span><input value={data.company.organizationNumber ?? ""} onChange={(event) => setData((current) => current ? { ...current, company: { ...current.company, organizationNumber: event.target.value } } : current)} disabled={!canManageSettings} /></label>
              <label><span>Adress</span><input value={data.company.address ?? ""} onChange={(event) => setData((current) => current ? { ...current, company: { ...current.company, address: event.target.value } } : current)} disabled={!canManageSettings} /></label>
              <label><span>Postnummer</span><input value={data.company.postalCode ?? ""} onChange={(event) => setData((current) => current ? { ...current, company: { ...current.company, postalCode: event.target.value } } : current)} disabled={!canManageSettings} /></label>
              <label><span>Ort</span><input value={data.company.city ?? ""} onChange={(event) => setData((current) => current ? { ...current, company: { ...current.company, city: event.target.value } } : current)} disabled={!canManageSettings} /></label>
              <label><span>E-post</span><input value={data.company.email ?? ""} onChange={(event) => setData((current) => current ? { ...current, company: { ...current.company, email: event.target.value } } : current)} disabled={!canManageSettings} /></label>
              <label><span>Telefon</span><input value={data.company.phone ?? ""} onChange={(event) => setData((current) => current ? { ...current, company: { ...current.company, phone: event.target.value } } : current)} disabled={!canManageSettings} /></label>
              <label><span>Km-pris</span><input type="number" value={data.company.kmPrice} onChange={(event) => setData((current) => current ? { ...current, company: { ...current.company, kmPrice: Number(event.target.value) } } : current)} disabled={!canManageSettings} /></label>
              <label><span>Bankgiro</span><input value={data.company.bankgiro ?? ""} onChange={(event) => setData((current) => current ? { ...current, company: { ...current.company, bankgiro: event.target.value } } : current)} disabled={!canManageSettings} /></label>
              <label><span>Plusgiro</span><input value={data.company.plusgiro ?? ""} onChange={(event) => setData((current) => current ? { ...current, company: { ...current.company, plusgiro: event.target.value } } : current)} disabled={!canManageSettings} /></label>
              <label><span>VAT</span><input value={data.company.vatNumber ?? ""} onChange={(event) => setData((current) => current ? { ...current, company: { ...current.company, vatNumber: event.target.value } } : current)} disabled={!canManageSettings} /></label>
              <label><span>Swish</span><input value={data.company.swish ?? ""} onChange={(event) => setData((current) => current ? { ...current, company: { ...current.company, swish: event.target.value } } : current)} disabled={!canManageSettings} /></label>
              <label><span>Swift</span><input value={data.company.swift ?? ""} onChange={(event) => setData((current) => current ? { ...current, company: { ...current.company, swift: event.target.value } } : current)} disabled={!canManageSettings} /></label>
            </div>
            {canManageSettings ? <button className="primary-button" type="submit">Spara företagsuppgifter</button> : null}
          </form>
        </Panel>
      ) : null}

      {activeTab === "invoice" && data ? (
        <Panel title="Fakturamall">
          <form className="form-grid" onSubmit={updateInvoiceSettings}>
            <div className="grid-2 compact-grid">
              <label><span>Standard betalningsvillkor</span><input type="number" value={data.invoice.defaultPaymentTermsDays} onChange={(event) => setData((current) => current ? { ...current, invoice: { ...current.invoice, defaultPaymentTermsDays: Number(event.target.value) } } : current)} disabled={!canManageSettings} /></label>
              <label><span>Standard dröjsmålsränta</span><input type="number" value={data.invoice.defaultLateFeePercent} onChange={(event) => setData((current) => current ? { ...current, invoice: { ...current.invoice, defaultLateFeePercent: Number(event.target.value) } } : current)} disabled={!canManageSettings} /></label>
              <label><span>Standard moms</span><input type="number" value={data.invoice.defaultVatPercent} onChange={(event) => setData((current) => current ? { ...current, invoice: { ...current.invoice, defaultVatPercent: Number(event.target.value) } } : current)} disabled={!canManageSettings} /></label>
              <label><span>Standardreferens</span><input value={data.invoice.standardReference ?? ""} onChange={(event) => setData((current) => current ? { ...current, invoice: { ...current.invoice, standardReference: event.target.value } } : current)} disabled={!canManageSettings} /></label>
            </div>
            <label><span>Footertext</span><textarea rows={4} value={data.invoice.footerText ?? ""} onChange={(event) => setData((current) => current ? { ...current, invoice: { ...current.invoice, footerText: event.target.value } } : current)} disabled={!canManageSettings} /></label>
            {canManageSettings ? <button className="primary-button" type="submit">Spara fakturamall</button> : null}
          </form>
        </Panel>
      ) : null}

      {activeTab === "calendar" && data ? (
        <Panel title="Kalenderkapacitet">
          <div className="stack-list">
            {data.calendar.map((day) => (
              <div key={day.weekday} className="list-card-row">
                <strong>{["Sön", "Mån", "Tis", "Ons", "Tor", "Fre", "Lör"][day.weekday]}</strong>
                <input type="number" value={day.capacityHours} onChange={(event) => setData((current) => current ? {
                  ...current,
                  calendar: current.calendar.map((candidate) => candidate.weekday === day.weekday ? { ...candidate, capacityHours: Number(event.target.value) } : candidate)
                } : current)} disabled={!canManageSettings} />
                <label className="checkbox-row inline-checkbox"><input type="checkbox" checked={day.isBookable} onChange={(event) => setData((current) => current ? {
                  ...current,
                  calendar: current.calendar.map((candidate) => candidate.weekday === day.weekday ? { ...candidate, isBookable: event.target.checked } : candidate)
                } : current)} disabled={!canManageSettings} /><span>Bokningsbar</span></label>
              </div>
            ))}
          </div>
          {canManageSettings ? <button className="primary-button" onClick={() => void updateCalendar()}>Spara kalenderinställningar</button> : null}
        </Panel>
      ) : null}

      {activeTab === "materials" && data ? (
        <Panel title="Materiallista">
          <div className="stack-list">
            {data.materials.map((material) => (
              <div key={material.id} className="sub-card">
                <div className="grid-2 compact-grid">
                  <label><span>Artikelnummer</span><input value={material.articleNumber} onChange={(event) => setData((current) => current ? { ...current, materials: current.materials.map((candidate) => candidate.id === material.id ? { ...candidate, articleNumber: event.target.value } : candidate) } : current)} disabled={!canManageSettings} /></label>
                  <label><span>Produktnamn</span><input value={material.productName} onChange={(event) => setData((current) => current ? { ...current, materials: current.materials.map((candidate) => candidate.id === material.id ? { ...candidate, productName: event.target.value } : candidate) } : current)} disabled={!canManageSettings} /></label>
                  <label><span>Grossist</span><input value={material.supplier ?? ""} onChange={(event) => setData((current) => current ? { ...current, materials: current.materials.map((candidate) => candidate.id === material.id ? { ...candidate, supplier: event.target.value } : candidate) } : current)} disabled={!canManageSettings} /></label>
                  <label><span>Grundpris</span><input type="number" value={material.basePrice} onChange={(event) => setData((current) => current ? { ...current, materials: current.materials.map((candidate) => candidate.id === material.id ? { ...candidate, basePrice: Number(event.target.value) } : candidate) } : current)} disabled={!canManageSettings} /></label>
                  <label><span>Påslag (%)</span><input type="number" value={material.markupPercent} onChange={(event) => setData((current) => current ? { ...current, materials: current.materials.map((candidate) => candidate.id === material.id ? { ...candidate, markupPercent: Number(event.target.value) } : candidate) } : current)} disabled={!canManageSettings} /></label>
                </div>
                <div className="toolbar-row">
                  {canManageSettings ? <button className="secondary-button" onClick={() => void saveMaterial(material)}>Spara rad</button> : null}
                  {canManageSettings ? <button className="danger-button" onClick={() => void removeMaterial(material.id)}>Radera</button> : null}
                </div>
              </div>
            ))}
          </div>
          {canManageSettings ? <button className="ghost-button" onClick={() => setData((current) => current ? { ...current, materials: [...current.materials, { id: "", articleNumber: "", productName: "", supplier: "", basePrice: 0, markupPercent: 0, isActive: true }] } : current)}>Ny materialrad</button> : null}
        </Panel>
      ) : null}

      {activeTab === "rates" && data ? (
        <Panel title="Timtaxor">
          <div className="stack-list">
            {data.laborRates.map((rate) => (
              <div key={rate.id} className="sub-card">
                <div className="grid-2 compact-grid">
                  <label><span>Kategori</span><input value={rate.category} onChange={(event) => setData((current) => current ? { ...current, laborRates: current.laborRates.map((candidate) => candidate.id === rate.id ? { ...candidate, category: event.target.value } : candidate) } : current)} disabled={!canManageSettings} /></label>
                  <label><span>Timpris</span><input type="number" value={rate.hourlyRate} onChange={(event) => setData((current) => current ? { ...current, laborRates: current.laborRates.map((candidate) => candidate.id === rate.id ? { ...candidate, hourlyRate: Number(event.target.value) } : candidate) } : current)} disabled={!canManageSettings} /></label>
                </div>
                <div className="toolbar-row">
                  {canManageSettings ? <button className="secondary-button" onClick={() => void saveRate(rate)}>Spara rad</button> : null}
                  {canManageSettings ? <button className="danger-button" onClick={() => void removeRate(rate.id)}>Radera</button> : null}
                </div>
              </div>
            ))}
          </div>
          {canManageSettings ? <button className="ghost-button" onClick={() => setData((current) => current ? { ...current, laborRates: [...current.laborRates, { id: "", category: "", hourlyRate: 0, isActive: true }] } : current)}>Ny timtaxa</button> : null}
        </Panel>
      ) : null}

      {activeTab === "employees" ? (
        <div className="columns-2">
          <Panel title="Anställda">
            <div className="stack-list">
              {employees.map((employee) => (
                <article key={employee.id} className={`list-card clickable ${employeeForm.id === employee.id ? "selected-card" : ""}`} onClick={() => setEmployeeForm({
                  id: employee.id,
                  username: employee.username,
                  password: "",
                  role: employee.role,
                  fullName: employee.fullName,
                  email: employee.email ?? "",
                  phone: employee.phone ?? "",
                  title: employee.title ?? "",
                  isActive: employee.isActive,
                  permissions: employee.permissions
                })}>
                  <div className="list-card-row"><strong>{employee.fullName}</strong><span>{employee.role}</span></div>
                  <div className="muted-text">{employee.username} · {employee.permissions.length} behörigheter</div>
                </article>
              ))}
            </div>
          </Panel>
          <Panel title={employeeForm.id ? "Redigera anställd" : "Ny anställd"}>
            <form className="form-grid" onSubmit={saveEmployee}>
              <div className="grid-2 compact-grid">
                <label><span>Användarnamn</span><input value={employeeForm.username} onChange={(event) => setEmployeeForm((current) => ({ ...current, username: event.target.value }))} disabled={!canManageEmployees} /></label>
                <label><span>Lösenord</span><input type="password" value={employeeForm.password} onChange={(event) => setEmployeeForm((current) => ({ ...current, password: event.target.value }))} disabled={!canManageEmployees} /></label>
                <label><span>Roll</span><select value={employeeForm.role} onChange={(event) => setEmployeeForm((current) => ({ ...current, role: event.target.value as EmployeeFormState["role"] }))} disabled={!canManageEmployees}><option value="EMPLOYEE">Employee</option><option value="ADMIN">Admin</option></select></label>
                <label><span>Namn</span><input value={employeeForm.fullName} onChange={(event) => setEmployeeForm((current) => ({ ...current, fullName: event.target.value }))} disabled={!canManageEmployees} /></label>
                <label><span>E-post</span><input value={employeeForm.email} onChange={(event) => setEmployeeForm((current) => ({ ...current, email: event.target.value }))} disabled={!canManageEmployees} /></label>
                <label><span>Telefon</span><input value={employeeForm.phone} onChange={(event) => setEmployeeForm((current) => ({ ...current, phone: event.target.value }))} disabled={!canManageEmployees} /></label>
                <label><span>Titel</span><input value={employeeForm.title} onChange={(event) => setEmployeeForm((current) => ({ ...current, title: event.target.value }))} disabled={!canManageEmployees} /></label>
                <label className="checkbox-row"><input type="checkbox" checked={employeeForm.isActive} onChange={(event) => setEmployeeForm((current) => ({ ...current, isActive: event.target.checked }))} disabled={!canManageEmployees} /><span>Aktiv</span></label>
              </div>
              <div className="permission-grid">
                {user?.permissions.map((permission) => (
                  <label key={permission} className="checkbox-row inline-checkbox">
                    <input type="checkbox" checked={employeeForm.permissions.includes(permission)} onChange={(event) => setEmployeeForm((current) => ({
                      ...current,
                      permissions: event.target.checked ? [...current.permissions, permission] : current.permissions.filter((candidate) => candidate !== permission)
                    }))} disabled={!canManageEmployees} />
                    <span>{permission}</span>
                  </label>
                ))}
              </div>
              <div className="toolbar-row">
                {canManageEmployees ? <button className="primary-button" type="submit">{employeeForm.id ? "Spara anställd" : "Skapa anställd"}</button> : null}
                {canManageEmployees && employeeForm.id ? <button className="danger-button" type="button" onClick={() => void deleteEmployee()}>Radera</button> : null}
                <button className="secondary-button" type="button" onClick={() => setEmployeeForm(emptyEmployeeForm)}>Rensa</button>
              </div>
            </form>
          </Panel>
        </div>
      ) : null}
    </div>
  );
};
