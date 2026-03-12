import { endOfMonth, eachDayOfInterval, format, formatISO, getDay, isSameDay, parseISO, startOfMonth } from "date-fns";
import { useEffect, useMemo, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { Panel } from "../components/Panel";
import { StatusBadge } from "../components/StatusBadge";
import { apiFetch, ApiError } from "../lib/api";
import { useAuth } from "../lib/auth";
import type { BookingRecord, CalendarDaySetting, CustomerRecord } from "@shared/contracts";

type EmployeeDirectoryItem = {
  id: string;
  fullName: string;
  role: string;
  canAssign: boolean;
};

type BookingFormState = {
  id?: string;
  customerId: string;
  assignedUserId: string;
  date: string;
  startTime: string;
  durationHours: number;
  description: string;
  status: "PLANNED" | "COMPLETED" | "CANCELLED";
  inlineCustomer: {
    enabled: boolean;
    name: string;
    contactPerson: string;
    phone: string;
    email: string;
  };
};

const createEmptyForm = (userId: string, date: string): BookingFormState => ({
  customerId: "",
  assignedUserId: userId,
  date,
  startTime: "08:00",
  durationHours: 2,
  description: "",
  status: "PLANNED",
  inlineCustomer: {
    enabled: false,
    name: "",
    contactPerson: "",
    phone: "",
    email: ""
  }
});

const bookingToForm = (booking: BookingRecord): BookingFormState => ({
  id: booking.id,
  customerId: booking.customerId,
  assignedUserId: booking.assignedUserId,
  date: booking.date,
  startTime: booking.startTime,
  durationHours: booking.durationHours,
  description: booking.description,
  status: booking.status,
  inlineCustomer: {
    enabled: false,
    name: "",
    contactPerson: "",
    phone: "",
    email: ""
  }
});

export const BookingsPage = () => {
  const { user } = useAuth();
  const today = formatISO(new Date(), { representation: "date" });
  const [selectedMonth, setSelectedMonth] = useState(today.slice(0, 7));
  const [selectedDate, setSelectedDate] = useState(today);
  const [selectedUserId, setSelectedUserId] = useState(user?.id ?? "");
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [employees, setEmployees] = useState<EmployeeDirectoryItem[]>([]);
  const [calendarSettings, setCalendarSettings] = useState<CalendarDaySetting[]>([]);
  const [form, setForm] = useState<BookingFormState>(createEmptyForm(user?.id ?? "", today));
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [delegateUserId, setDelegateUserId] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const canView = user?.permissions.some((permission) => ["BOOKINGS_VIEW", "BOOKINGS_MANAGE"].includes(permission));
  const canManage = user?.permissions.includes("BOOKINGS_MANAGE");
  const canAssign = user?.permissions.includes("BOOKINGS_ASSIGN");

  const selectedBooking = useMemo(() => bookings.find((booking) => booking.id === form.id) ?? null, [bookings, form.id]);
  const bookingsForSelectedDate = useMemo(
    () => bookings.filter((booking) => booking.date === selectedDate),
    [bookings, selectedDate]
  );

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [bookingPayload, customerPayload, employeePayload, metaPayload] = await Promise.all([
        apiFetch<BookingRecord[]>(`/api/bookings?month=${selectedMonth}${selectedUserId ? `&assignedUserId=${selectedUserId}` : ""}`),
        apiFetch<CustomerRecord[]>("/api/customers"),
        apiFetch<EmployeeDirectoryItem[]>("/api/employees/directory"),
        apiFetch<{ calendar: CalendarDaySetting[] }>("/api/bookings/meta")
      ]);
      setBookings(bookingPayload);
      setCustomers(customerPayload);
      setEmployees(employeePayload);
      setCalendarSettings(metaPayload.calendar);
      if (!selectedUserId && employeePayload.length > 0) {
        setSelectedUserId(employeePayload[0].id);
      }
      if (!delegateUserId && employeePayload.length > 0) {
        setDelegateUserId(employeePayload[0].id);
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : "Kunde inte ladda bokningar.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user?.id && !selectedUserId) {
      setSelectedUserId(user.id);
      setForm(createEmptyForm(user.id, today));
    }
  }, [selectedUserId, today, user]);

  useEffect(() => {
    if (canView) {
      void loadData();
    } else {
      setLoading(false);
    }
  }, [canView, selectedMonth, selectedUserId]);

  const bookingMap = useMemo(() => {
    const map = new Map<string, BookingRecord[]>();
    for (const booking of bookings) {
      const items = map.get(booking.date) ?? [];
      items.push(booking);
      map.set(booking.date, items);
    }
    return map;
  }, [bookings]);

  const monthDate = useMemo(() => new Date(`${selectedMonth}-01T00:00:00`), [selectedMonth]);
  const monthDays = useMemo(
    () => eachDayOfInterval({ start: startOfMonth(monthDate), end: endOfMonth(monthDate) }),
    [monthDate]
  );

  const capacityMap = useMemo(() => {
    const map = new Map<number, CalendarDaySetting>();
    for (const setting of calendarSettings) {
      map.set(setting.weekday, setting);
    }
    return map;
  }, [calendarSettings]);

  const resetForm = (date = selectedDate) => {
    setForm(createEmptyForm(canAssign ? selectedUserId || user?.id || "" : user?.id || "", date));
    setSelectedFiles([]);
    setSuccessMessage(null);
  };

  const saveBooking = async (event: FormEvent) => {
    event.preventDefault();
    if (!canManage) {
      return;
    }

    setSaving(true);
    setError(null);
    setSuccessMessage(null);
    try {
      const payload = form.inlineCustomer.enabled
        ? {
            assignedUserId: canAssign ? form.assignedUserId : user!.id,
            date: form.date,
            startTime: form.startTime,
            durationHours: Number(form.durationHours),
            description: form.description,
            status: form.status,
            newCustomer: {
              name: form.inlineCustomer.name,
              contactPerson: form.inlineCustomer.contactPerson,
              phone: form.inlineCustomer.phone,
              email: form.inlineCustomer.email,
              installations: []
            }
          }
        : {
            customerId: form.customerId,
            assignedUserId: canAssign ? form.assignedUserId : user!.id,
            date: form.date,
            startTime: form.startTime,
            durationHours: Number(form.durationHours),
            description: form.description,
            status: form.status
          };

      const saved = form.id
        ? await apiFetch<BookingRecord>(`/api/bookings/${form.id}`, { method: "PUT", body: JSON.stringify(payload) })
        : await apiFetch<BookingRecord>("/api/bookings", { method: "POST", body: JSON.stringify(payload) });

      if (selectedFiles.length > 0) {
        const filePayload = new FormData();
        for (const file of selectedFiles) {
          filePayload.append("images", file);
        }
        await apiFetch<BookingRecord>(`/api/bookings/${saved.id}/images`, { method: "POST", body: filePayload });
      }

      await loadData();
      setForm(bookingToForm(saved));
      setSelectedDate(saved.date);
      setSelectedFiles([]);
      setSuccessMessage(form.id ? "Bokningen uppdaterades." : "Bokningen skapades.");
    } catch (error) {
      setError(error instanceof ApiError ? error.message : "Kunde inte spara bokningen.");
    } finally {
      setSaving(false);
    }
  };

  const deleteBooking = async () => {
    if (!form.id) {
      return;
    }
    const approved = window.confirm("Radera bokningen?");
    if (!approved) {
      return;
    }
    await apiFetch<void>(`/api/bookings/${form.id}`, { method: "DELETE", skipJson: true });
    resetForm(selectedDate);
    await loadData();
  };

  const duplicateBooking = async () => {
    if (!form.id) return;
    const duplicate = await apiFetch<BookingRecord>(`/api/bookings/${form.id}/duplicate`, { method: "POST", body: JSON.stringify({}) });
    await loadData();
    setForm(bookingToForm(duplicate));
    setSelectedDate(duplicate.date);
  };

  const delegateBooking = async (mode: "delegate" | "copy") => {
    if (!form.id || !delegateUserId) return;
    const result = await apiFetch<BookingRecord>(`/api/bookings/${form.id}/delegate`, {
      method: "POST",
      body: JSON.stringify({ assignedUserId: delegateUserId, mode })
    });
    await loadData();
    setForm(bookingToForm(result));
  };

  const removeImage = async (imageId: string) => {
    if (!form.id) return;
    await apiFetch<void>(`/api/bookings/${form.id}/images/${imageId}`, { method: "DELETE", skipJson: true });
    await loadData();
  };

  if (!canView) {
    return <Panel title="Bokningar">Du har inte behörighet att se bokningskalendern.</Panel>;
  }

  return (
    <div className="page-grid page-grid-wide">
      <div className="columns-2 bookings-layout">
        <Panel title="Kalender" actions={<button className="secondary-button" onClick={() => { setSelectedMonth(today.slice(0, 7)); setSelectedDate(today); }}>Aktuell månad</button>}>
          <div className="toolbar-grid compact-grid">
            <input type="month" value={selectedMonth} onChange={(event) => setSelectedMonth(event.target.value)} />
            <select value={selectedUserId} onChange={(event) => { setSelectedUserId(event.target.value); resetForm(selectedDate); }}>
              {employees.map((employee) => (
                <option key={employee.id} value={employee.id}>{employee.fullName}</option>
              ))}
            </select>
          </div>

          {loading ? <div className="empty-state">Laddar kalender...</div> : null}
          {error ? <div className="error-banner">{error}</div> : null}

          <div className="calendar-grid">
            {["Mån", "Tis", "Ons", "Tor", "Fre", "Lör", "Sön"].map((label) => (
              <div key={label} className="calendar-head">{label}</div>
            ))}
            {monthDays.map((day) => {
              const weekday = getDay(day);
              const normalizedWeekday = weekday === 0 ? 0 : weekday;
              const dateKey = formatISO(day, { representation: "date" });
              const dayBookings = bookingMap.get(dateKey) ?? [];
              const loadHours = dayBookings.reduce((sum, booking) => sum + booking.durationHours, 0);
              const setting = capacityMap.get(normalizedWeekday) ?? { weekday: normalizedWeekday, capacityHours: 8, isBookable: true };
              const state = !setting.isBookable || setting.capacityHours === 0 ? "closed" : loadHours === 0 ? "free" : loadHours < setting.capacityHours ? "partial" : "full";
              return (
                <button
                  type="button"
                  key={dateKey}
                  className={`calendar-day day-${state} ${selectedDate === dateKey ? "selected" : ""}`}
                  onClick={() => { setSelectedDate(dateKey); if (!form.id) { resetForm(dateKey); } }}
                >
                  <span>{format(day, "d")}</span>
                  <small>{loadHours}/{setting.capacityHours} h</small>
                </button>
              );
            })}
          </div>

          <div className="subsection-header">
            <h4>{selectedDate}</h4>
            <button className="ghost-button" onClick={() => resetForm(selectedDate)}>Ny bokning denna dag</button>
          </div>
          <div className="stack-list">
            {bookingsForSelectedDate.length === 0 ? <div className="empty-state">Inga bokningar denna dag.</div> : null}
            {bookingsForSelectedDate.map((booking) => (
              <article key={booking.id} className={`list-card clickable ${form.id === booking.id ? "selected-card" : ""}`} onClick={() => setForm(bookingToForm(booking))}>
                <div className="list-card-row">
                  <strong>{booking.customerName}</strong>
                  <StatusBadge status={booking.status} />
                </div>
                <div className="muted-text">{booking.assignedUserName} · {booking.startTime} · {booking.durationHours} h</div>
                <p>{booking.description}</p>
              </article>
            ))}
          </div>
        </Panel>

        <Panel title={form.id ? "Redigera bokning" : "Ny bokning"}>
          <form className="form-grid" onSubmit={saveBooking}>
            <div className="grid-2 compact-grid">
              <label>
                <span>Datum</span>
                <input type="date" value={form.date} onChange={(event) => setForm((current) => ({ ...current, date: event.target.value }))} disabled={!canManage} />
              </label>
              <label>
                <span>Starttid</span>
                <input type="time" value={form.startTime} onChange={(event) => setForm((current) => ({ ...current, startTime: event.target.value }))} disabled={!canManage} />
              </label>
              <label>
                <span>Tidsåtgång (h)</span>
                <input type="number" min="0.5" step="0.5" value={form.durationHours} onChange={(event) => setForm((current) => ({ ...current, durationHours: Number(event.target.value) }))} disabled={!canManage} />
              </label>
              <label>
                <span>Status</span>
                <select value={form.status} onChange={(event) => setForm((current) => ({ ...current, status: event.target.value as BookingFormState["status"] }))} disabled={!canManage}>
                  <option value="PLANNED">Planerad</option>
                  <option value="COMPLETED">Klar</option>
                  <option value="CANCELLED">Avbokad</option>
                </select>
              </label>
              <label>
                <span>Ansvarig medarbetare</span>
                <select value={canAssign ? form.assignedUserId : user?.id} onChange={(event) => setForm((current) => ({ ...current, assignedUserId: event.target.value }))} disabled={!canManage || !canAssign}>
                  {employees.map((employee) => (
                    <option key={employee.id} value={employee.id}>{employee.fullName}</option>
                  ))}
                </select>
              </label>
              <label className="checkbox-row">
                <input type="checkbox" checked={form.inlineCustomer.enabled} onChange={(event) => setForm((current) => ({ ...current, customerId: "", inlineCustomer: { ...current.inlineCustomer, enabled: event.target.checked } }))} disabled={!canManage} />
                <span>Skapa ny kund direkt i bokningen</span>
              </label>
            </div>

            {form.inlineCustomer.enabled ? (
              <div className="sub-card">
                <div className="grid-2 compact-grid">
                  <label>
                    <span>Kundnamn</span>
                    <input value={form.inlineCustomer.name} onChange={(event) => setForm((current) => ({ ...current, inlineCustomer: { ...current.inlineCustomer, name: event.target.value } }))} disabled={!canManage} required />
                  </label>
                  <label>
                    <span>Kontaktperson</span>
                    <input value={form.inlineCustomer.contactPerson} onChange={(event) => setForm((current) => ({ ...current, inlineCustomer: { ...current.inlineCustomer, contactPerson: event.target.value } }))} disabled={!canManage} />
                  </label>
                  <label>
                    <span>Telefon</span>
                    <input value={form.inlineCustomer.phone} onChange={(event) => setForm((current) => ({ ...current, inlineCustomer: { ...current.inlineCustomer, phone: event.target.value } }))} disabled={!canManage} />
                  </label>
                  <label>
                    <span>E-post</span>
                    <input value={form.inlineCustomer.email} onChange={(event) => setForm((current) => ({ ...current, inlineCustomer: { ...current.inlineCustomer, email: event.target.value } }))} disabled={!canManage} />
                  </label>
                </div>
              </div>
            ) : (
              <label>
                <span>Kund</span>
                <select value={form.customerId} onChange={(event) => setForm((current) => ({ ...current, customerId: event.target.value }))} disabled={!canManage} required>
                  <option value="">Välj kund</option>
                  {customers.map((customer) => (
                    <option key={customer.id} value={customer.id}>{customer.name} · {customer.customerNumber}</option>
                  ))}
                </select>
              </label>
            )}

            <label>
              <span>Arbetsbeskrivning</span>
              <textarea rows={5} value={form.description} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} disabled={!canManage} required />
            </label>

            <label>
              <span>Bilder</span>
              <input type="file" accept="image/*" multiple onChange={(event: ChangeEvent<HTMLInputElement>) => setSelectedFiles(Array.from(event.target.files ?? []))} disabled={!canManage} />
            </label>
            {selectedFiles.length > 0 ? <div className="muted-text">{selectedFiles.length} fil(er) redo att laddas upp vid sparning.</div> : null}

            {selectedBooking?.images.length ? (
              <div className="stack-list">
                {selectedBooking.images.map((image) => (
                  <div key={image.id} className="list-card-row image-row">
                    <a href={image.url} target="_blank" rel="noreferrer">{image.originalName}</a>
                    {canManage ? <button className="ghost-button" type="button" onClick={() => void removeImage(image.id)}>Ta bort</button> : null}
                  </div>
                ))}
              </div>
            ) : null}

            {successMessage ? <div className="success-banner">{successMessage}</div> : null}
            <div className="toolbar-row">
              {canManage ? (
                <button className="primary-button" type="submit" disabled={saving}>
                  {saving ? "Sparar..." : form.id ? "Spara bokning" : "Skapa bokning"}
                </button>
              ) : null}
              {canManage && form.id ? <button className="secondary-button" type="button" onClick={() => void duplicateBooking()}>Duplicera</button> : null}
              {canManage && form.id ? <button className="danger-button" type="button" onClick={() => void deleteBooking()}>Radera</button> : null}
            </div>

            {canAssign && form.id ? (
              <div className="sub-card">
                <div className="subsection-header">
                  <h4>Delegera eller kopiera</h4>
                </div>
                <div className="toolbar-grid compact-grid">
                  <select value={delegateUserId} onChange={(event) => setDelegateUserId(event.target.value)}>
                    {employees.map((employee) => (
                      <option key={employee.id} value={employee.id}>{employee.fullName}</option>
                    ))}
                  </select>
                  <button className="secondary-button" type="button" onClick={() => void delegateBooking("delegate")}>Delegera</button>
                  <button className="secondary-button" type="button" onClick={() => void delegateBooking("copy")}>Kopiera</button>
                </div>
              </div>
            ) : null}
          </form>
        </Panel>
      </div>
    </div>
  );
};
