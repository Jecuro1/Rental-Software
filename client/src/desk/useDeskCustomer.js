/**
 * Kunde im Formularband des Hauptbildschirms – SPEC §1.2: base (Serverstand) / form (Band) / changed / isNew, explizites
 * Speichern mit Konfliktprüfung (Knopf „Kunde speichern“, Strg+S, Schritt 2 von F9, Rückfrage beim Schließen – nie beim
 * Verlassen eines Feldes), Neukunde mit Dublettenprüfung, Live-Abgleich mit anderen Plätzen.
 * Rechenregeln stehen rein in desk/customer.js. Ohne JSX.
 *
 * Parameter:
 *   person          Kundenperson des Entwurfs (s.persons.find(p => p.is_customer)) – ihre Maße gehören zum Kundenstamm
 *   pickCustomer    useRentalDraft.pickCustomer – nach dem Anlegen/Übernehmen wird der Kunde dem Entwurf zugeordnet
 *   setPersonPatch  (patch) → Kundenperson ändern (für „Andere behalten“ bei Maß-Konflikten)
 *   onSaved         (kunde) → nach jedem Speichern/Anlegen (z. B. Entwurf abgleichen: useRentalDraft.customerEdited)
 *   focusField      (feld) → Fokus auf ein Bandfeld (bei fehlendem Nachnamen, unlesbarem Datum)
 *   askDuplicate    (treffer[]) → Promise<{ pick: kunde } | 'new' | null> – eigene Auswahlliste der Oberfläche; ohne Angabe
 *                   eine einfache Rückfrage zum ersten Treffer
 */
import { createElement, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { useLive } from '../lib/live.jsx';
import { customerName } from '../lib/format.js';
import { freshCustomer } from '../lib/rental/useRentalDraft.jsx';
import { useToast, useConfirm } from '../components/ui.jsx';
import {
  BAND_FIELDS, formFrom, baseFrom, changedFields, isNewOf, newModeOf, putBody, conflicts, conflictLine, afterSave, liveMerge, takeTheirs, createBody, dupQueries,
  dupMatches, mergeIntoExisting, saveProblem, FIELD_LABEL
} from './customer.js';

const blank = () => ({ loaded: null, walkin: false, chosen: false, form: formFrom({ country: 'AT' }), base: baseFrom({}), remote: {} });

export function useDeskCustomer({ person = null, pickCustomer, setPersonPatch, onSaved, focusField, askDuplicate } = {}) {
  const toast = useToast();
  const confirm = useConfirm();
  const [st, setSt] = useState(blank);
  const ref = useRef(st);
  const commit = (fn) => {
    const next = { ...ref.current, ...fn(ref.current) };
    ref.current = next;
    setSt(next);
    return next;
  };
  const personRef = useRef(person);
  personRef.current = person;
  const [dateBad, setDateBad] = useState(false);
  const dateBadRef = useRef(false);
  dateBadRef.current = dateBad;
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);

  const changedOf = (s = ref.current, p = personRef.current) => (s.walkin || !s.loaded ? [] : changedFields(s.form, s.base, p));
  const changed = changedOf(st, person);
  const isNew = !st.walkin && isNewOf(st.form, !!st.loaded);
  // Neukunde erfasst (§1.3): ein reiner Suchbegriff im Nachnamen ist noch keiner – erst ein weiteres Feld oder die Wahl
  const newMode = !st.walkin && newModeOf(st.form, !!st.loaded, st.chosen);

  /** Bandfeld ändern (Laufkunde: schreibgeschützt) */
  const setField = (k, v) => {
    if (ref.current.walkin) return;
    commit((s) => ({ form: { ...s.form, [k]: v } }));
  };
  /** mehrere Bandfelder auf einmal (z. B. „„Eingabe“ als neuen Kunden erfassen“ → newCustomerFrom) */
  const setForm = (patch) => {
    if (ref.current.walkin) return;
    commit((s) => ({ form: { ...s.form, ...patch } }));
  };
  /** Neukunde gewählt (§1.3: „… als neuen Kunden erfassen“, Werkzeug „Neuer Kunde“, Suche ohne Wahl verlassen) */
  const markNew = () => {
    if (ref.current.walkin || ref.current.loaded || ref.current.chosen) return;
    commit(() => ({ chosen: true }));
  };
  /** geladener Kunde (Laden, Fortsetzen, Anlegen); form optional (Fortsetzen mit Änderungen, Dublette übernehmen) */
  const loadFrom = (c, { walkin = false, form } = {}) =>
    commit(() => ({ loaded: c, walkin, chosen: false, form: form || formFrom(c), base: baseFrom(c), remote: {} }));
  /** Leerzustand */
  const reset = () => {
    setDateBad(false);
    commit(() => blank());
  };

  /** für den geparkten Entwurf (§1.2 s.cust) */
  const snapshot = () => {
    const s = ref.current;
    return { form: s.form, base: s.base, isNew: isNewOf(s.form, !!s.loaded), loadedId: s.loaded?.id ?? null, walkin: s.walkin, chosen: !!s.chosen };
  };
  /**
   * Fortsetzen (§7.2): Kunde frisch vom Server (fresh, oder null für Neukunde) + die geparkten Bandeingaben. Die Live-Regel
   * gilt: Felder, die beim Parken geändert waren, bleiben; fremde Änderungen daran werden markiert.
   */
  const restore = (cust, fresh) => {
    if (!cust) return;
    // ältere Entwürfe ohne chosen: ein geparkter Neukunde galt als erfasst
    if (!fresh) return commit(() => ({ ...blank(), chosen: !!(cust.chosen ?? cust.isNew), form: { ...blank().form, ...cust.form } }));
    const parked = { loaded: fresh, walkin: !!cust.walkin, form: { ...formFrom(fresh), ...cust.form }, base: { ...baseFrom(fresh), ...cust.base }, remote: {} };
    const ch = changedFields(parked.form, parked.base, personRef.current);
    const m = liveMerge(parked, fresh, ch);
    commit(() => ({ ...parked, ...m }));
  };

  /** Stand vom Server holen und nach der Live-Regel einarbeiten (andere Plätze, vor F9) */
  const refresh = async () => {
    const c = ref.current.loaded;
    if (!c) return null;
    try {
      const fresh = await freshCustomer(c.id);
      const s = ref.current;
      if (s.loaded?.id !== fresh.id) return null;
      const m = liveMerge(s, fresh, changedOf(s));
      commit(() => ({ ...m, loaded: { ...s.loaded, ...fresh } }));
      return fresh;
    } catch {
      return null;
    }
  };
  useLive(['customers'], () => {
    refresh();
  });

  /** Prüfung vor dem Speichern; Fehler → Toast + Fokus aufs Feld */
  const checkForm = () => {
    const problem = saveProblem(ref.current.form, { dateOk: !dateBadRef.current });
    if (!problem) return true;
    toast.error(problem.text);
    focusField?.(problem.field);
    return false;
  };

  /**
   * Bestehenden Kunden speichern (§1.2): nur geänderte Felder, vorher Konfliktprüfung gegen den Server.
   * Ergebnis: gespeicherter Kunde, der unveränderte Kunde (nichts zu speichern) oder null (abgebrochen/Fehler).
   */
  const saveCustomer = async () => {
    const c = ref.current.loaded;
    if (!c || ref.current.walkin) return c || null;
    if (saving.current) return null;
    if (!checkForm()) return null;
    let ch = changedOf();
    if (!ch.length) return c;
    saving.current = true;
    setBusy(true);
    try {
      const fresh = await api.get(`/customers/${c.id}`);
      const cf = conflicts(ch, ref.current.base, fresh, ref.current.form, personRef.current);
      if (cf.length) {
        const v = await confirm({
          title: 'An anderem Platz geändert',
          message: createElement('div', null, ...cf.map((x, i) => createElement('p', { key: i }, conflictLine(x)))),
          ok: 'Meine übernehmen',
          alt: 'Andere behalten',
          cancel: 'Zurück',
          focusCancel: true
        });
        if (v === false) return null;
        if (v === 'alt') {
          const fields = cf.map((x) => x.field);
          commit((s) => takeTheirs(s, fresh, fields));
          const measures = Object.fromEntries(fields.filter((k) => !BAND_FIELDS.includes(k)).map((k) => [k, fresh[k] ?? '']));
          if (Object.keys(measures).length) setPersonPatch?.(measures);
          ch = ch.filter((k) => !fields.includes(k));
        }
      }
      if (!ch.length) {
        commit((s) => ({ loaded: { ...s.loaded, ...fresh } }));
        toast('Kundendaten übernommen');
        onSaved?.(fresh);
        return fresh;
      }
      const body = putBody(ch, ref.current.form, personRef.current);
      const saved = await api.put(`/customers/${c.id}`, body);
      const sentBand = Object.fromEntries(Object.entries(body).filter(([k]) => BAND_FIELDS.includes(k)));
      commit((s) => {
        const a = afterSave(s.form, sentBand, saved);
        const remote = { ...s.remote };
        for (const k of ch) delete remote[k];
        return { ...a, remote, loaded: saved };
      });
      toast('Kundendaten gespeichert');
      onSaved?.(saved);
      return saved;
    } catch (e) {
      toast.error(e);
      return null;
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  /** Rückfrage „Kunde vielleicht schon vorhanden“ (einfach: erster Treffer) */
  const askFirst = async (hits) => {
    const h = hits[0];
    const v = await confirm({
      title: 'Kunde vielleicht schon vorhanden',
      message: hits.map((x) => [customerName(x), x.customer_no, x.city].filter(Boolean).join(' · ')).join(' | '),
      ok: `${customerName(h) || h.customer_no} übernehmen`,
      alt: 'Trotzdem neu anlegen',
      cancel: 'Zurück',
      focusCancel: true
    });
    return v === true ? { pick: h } : v === 'alt' ? 'new' : null;
  };

  /**
   * Neukunde anlegen (§1.2): Dublettenprüfung, dann POST /customers; Ergebnis wird der geladene Kunde (pickCustomer mit
   * keepDiscount). Ergebnis { customer, created } | { customer, adopted } (Dublette übernommen – Bandeingaben sind als
   * Änderungen eingetragen, nicht gespeichert) | null (abgebrochen/Fehler).
   */
  const createCustomer = async () => {
    if (ref.current.loaded || ref.current.walkin) return ref.current.loaded ? { customer: ref.current.loaded } : null;
    if (saving.current) return null;
    if (!checkForm()) return null;
    saving.current = true;
    setBusy(true);
    try {
      const form = ref.current.form;
      const lists = await Promise.all(dupQueries(form).map((p) => api.get('/customers', p)));
      const hits = dupMatches(lists, form);
      if (hits.length) {
        const v = await (askDuplicate || askFirst)(hits);
        if (!v) return null;
        if (v !== 'new' && v.pick) {
          const full = await freshCustomer(v.pick.id);
          loadFrom(full, { form: mergeIntoExisting(form, full) });
          await pickCustomer?.(full, { keepDiscount: true });
          return { customer: full, adopted: true };
        }
      }
      const saved = await api.post('/customers', createBody(form, personRef.current));
      loadFrom(saved);
      await pickCustomer?.(saved, { keepDiscount: true });
      toast(`Kunde ${saved.customer_no} angelegt`);
      onSaved?.(saved);
      return { customer: saved, created: true };
    } catch (e) {
      toast.error(e);
      return null;
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  /** Knopf „Kunde speichern“ / Strg+S: Neukunde anlegen oder Änderungen speichern */
  const save = () => (ref.current.loaded ? saveCustomer() : isNewOf(ref.current.form, false) ? createCustomer() : null);

  /** Feldliste für Rückfragen („Hotel, Mobil geändert. Speichern?“) */
  const changedText = (list = changedOf()) => list.map((k) => FIELD_LABEL[k] || k).join(', ');

  return {
    ...st,
    sRef: ref,
    changed,
    isNew,
    newMode,
    busy,
    dateBad,
    setDateBad,
    setField,
    setForm,
    markNew,
    loadFrom,
    reset,
    snapshot,
    restore,
    refresh,
    saveCustomer,
    createCustomer,
    save,
    changedText,
    changedOf
  };
}
