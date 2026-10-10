import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "../lib/api";
import { ConfirmDialog } from "./ConfirmDialog";
import { LineIcon } from "./LineIcon";
import type { MeetingLocation } from "../lib/types";
import { t } from "../i18n";

// The address field for a meeting, a series or a group's default - picks
// from the group's saved venues instead of retyping an address. The list
// also edits, removes and adds venues (each in a Save/Cancel popup).
// `value` stays a plain address: picking a venue copies its address in,
// so editing or removing a venue later never changes meetings already
// set there. An address that isn't a saved venue (typed before venues
// existed) still shows, with a one-tap "Save as a location".
export function LocationPicker({
  chapterId,
  value,
  onChange,
  required,
  id,
}: {
  /** Empty until a group is chosen (NewMeeting.tsx) - the picker is
   *  disabled until then. */
  chapterId: string;
  value: string;
  onChange: (address: string) => void;
  required?: boolean;
  id?: string;
}) {
  const [locations, setLocations] = useState<MeetingLocation[] | null>(null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<MeetingLocation | "new" | null>(null);
  const [draft, setDraft] = useState({ name: "", address: "" });
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState<MeetingLocation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!chapterId) {
      setLocations(null);
      return;
    }
    api
      .listLocations(chapterId)
      .then(setLocations)
      .catch(() => setLocations([]));
  }, [chapterId]);

  // Closes on a click anywhere else or Escape - but not while one of its
  // own popups is open (those sit outside this element).
  useEffect(() => {
    if (!open || editing || removing) return;
    function onDown(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, editing, removing]);

  const selected = locations?.find((l) => l.address === value);

  function startEdit(location: MeetingLocation | "new", prefill?: string) {
    setError(null);
    setDraft(
      location === "new"
        ? { name: "", address: prefill ?? "" }
        : { name: location.name, address: location.address },
    );
    setEditing(location);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (!editing) return;
    setSaving(true);
    setError(null);
    try {
      const saved =
        editing === "new"
          ? await api.createLocation(chapterId, draft)
          : await api.updateLocation(chapterId, editing.id, draft);
      setLocations((list) =>
        [...(list ?? []).filter((l) => l.id !== saved.id), saved].sort((a, b) =>
          a.name.localeCompare(b.name),
        ),
      );
      // A new venue is picked straight away; an edited one stays picked
      // (with its new address) if it was the current choice.
      if (editing === "new" || (selected && selected.id === saved.id)) onChange(saved.address);
      setEditing(null);
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("locations.couldNotSave"));
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove() {
    if (!removing) return;
    try {
      await api.deleteLocation(chapterId, removing.id);
      setLocations((list) => (list ?? []).filter((l) => l.id !== removing.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("locations.couldNotSave"));
    } finally {
      setRemoving(null);
    }
  }

  return (
    <div className="location-picker" ref={rootRef}>
      <button
        type="button"
        id={id}
        className="location-picker-toggle"
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={!chapterId}
        onClick={() => setOpen((v) => !v)}
      >
        <LineIcon name="pin" />
        <span className="value">
          {selected ? (
            <>
              <strong>{selected.name}</strong>
              <span>{selected.address}</span>
            </>
          ) : value ? (
            <strong style={{ fontWeight: 500 }}>{value}</strong>
          ) : (
            <span>{chapterId ? t("locations.choose") : t("locations.chooseGroupFirst")}</span>
          )}
        </span>
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {/* Blocks submit while empty, like a required <input> would. */}
      {required && (
        <input
          tabIndex={-1}
          aria-hidden="true"
          required
          value={value}
          onChange={() => {}}
          style={{
            position: "absolute",
            opacity: 0,
            height: 1,
            width: 1,
            bottom: 0,
            left: 20,
            pointerEvents: "none",
          }}
        />
      )}

      {open && (
        <div className="location-menu" role="listbox">
          {locations === null && (
            <p className="loading" style={{ padding: 10 }}>
              {t("common.loading")}
            </p>
          )}
          {locations && locations.length === 0 && !value && (
            <p className="empty">{t("locations.none")}</p>
          )}
          <ul>
            {value && !selected && (
              <li className="selected">
                <span className="location-option" style={{ cursor: "default" }}>
                  <strong>{value}</strong>
                  <span>{t("locations.notSaved")}</span>
                </span>
                <button
                  type="button"
                  className="mute-btn"
                  style={{ padding: "0 10px" }}
                  onClick={() => startEdit("new", value)}
                >
                  {t("locations.saveAsLocation")}
                </button>
              </li>
            )}
            {locations?.map((l) => (
              <li key={l.id} className={l.id === selected?.id ? "selected" : undefined}>
                <button
                  type="button"
                  role="option"
                  aria-selected={l.id === selected?.id}
                  className="location-option"
                  onClick={() => {
                    onChange(l.address);
                    setOpen(false);
                  }}
                >
                  <strong>{l.name}</strong>
                  <span>{l.address}</span>
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={t("locations.editNamed", { name: l.name })}
                  onClick={() => startEdit(l)}
                >
                  <LineIcon name="edit" />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={t("locations.removeNamed", { name: l.name })}
                  onClick={() => setRemoving(l)}
                >
                  <LineIcon name="trash" />
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="add-location" onClick={() => startEdit("new")}>
            {t("locations.add")}
          </button>
        </div>
      )}

      {/* Portaled: the page's own <form> wraps this picker, and a form
          can't sit inside another one. */}
      {editing &&
        createPortal(
          <div className="modal-backdrop" onClick={() => setEditing(null)}>
            <div
              className="modal-card"
              role="dialog"
              aria-modal="true"
              aria-label={editing === "new" ? t("locations.addTitle") : t("locations.editTitle")}
              onClick={(e) => e.stopPropagation()}
            >
              <h3 style={{ marginTop: 0 }}>
                {editing === "new" ? t("locations.addTitle") : t("locations.editTitle")}
              </h3>
              {/* Its own form, not nested in the page's (which would submit too). */}
              <form className="form-grid" onSubmit={handleSave}>
                <label>
                  {t("locations.name")}
                  <input
                    value={draft.name}
                    placeholder={t("locations.namePlaceholder")}
                    onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                    required
                    autoFocus
                  />
                </label>
                <label>
                  {t("form.address")}
                  <input
                    value={draft.address}
                    placeholder={t("form.addressPlaceholder")}
                    onChange={(e) => setDraft((d) => ({ ...d, address: e.target.value }))}
                    required
                  />
                </label>
                {error && <p className="error">{error}</p>}
                <div className="modal-actions">
                  <button type="button" className="btn outline" onClick={() => setEditing(null)}>
                    {t("common.cancel")}
                  </button>
                  <button type="submit" className="btn" disabled={saving}>
                    {saving ? t("common.saving") : t("common.save")}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}

      {createPortal(
        <ConfirmDialog
          open={removing !== null}
          message={t("locations.removeConfirm", { name: removing?.name ?? "" })}
          confirmLabel={t("locations.remove")}
          danger
          onConfirm={handleRemove}
          onCancel={() => setRemoving(null)}
        />,
        document.body,
      )}
      {error && !editing && <p className="error">{error}</p>}
    </div>
  );
}
