import { useSyncExternalStore } from 'react';
import { customerName } from './format.js';

/**
 * Angefangene, nicht abgeschlossene Verleihe („In Arbeit“).
 * Nur im Speicher dieses Arbeitsplatzes: bleibt beim Maskenwechsel erhalten, nicht beim Neuladen.
 * Je Benutzer getrennt: nach dem Abmelden sieht der nächste Benutzer die Entwürfe nicht.
 * Die Theke (pages/Desk.jsx über useRentalDraft) schreibt hierher; Heute-Liste der Theke und Menüzeile lesen nur die Kurzfassung.
 */
let entries = []; // [{ id, uid, s, prices, at }]
let active = null; // id des Verleihs, der gerade auf der Theke offen ist
let owner = null; // angemeldeter Benutzer – jeder sieht nur seine eigenen Entwürfe
const mine = () => entries.filter((e) => e.uid === owner);
let snap = { list: [], active: null };
const subs = new Set();

function summary(e) {
  const { customer, persons, reservation } = e.s;
  const items = persons.reduce((n, p) => n + p.items.length, 0);
  return {
    id: e.id,
    at: e.at,
    customer_id: customer?.id ?? null,
    name: customer ? customerName(customer) : (e.s.cust?.isNew && customerName(e.s.cust.form)) || persons[0]?.name || 'Ohne Kunde',
    items,
    persons: persons.length,
    reservation_no: reservation?.reservation_no || null,
    // offenes Geld aus Rückgaben im Stand beim Parken (§7.2, Desk schreibt s.desk.pending): { due, credit, deposit, doc? }
    pending: e.s.desk?.pending || null
  };
}

/** neue Kurzfassung nur bei echter Änderung – sonst würden Menüzeile & Co. bei jedem Tastendruck neu zeichnen */
function publish() {
  const next = { list: mine().map(summary), active };
  if (JSON.stringify(next) === JSON.stringify(snap)) return;
  snap = next;
  subs.forEach((fn) => fn());
}

export const getDraft = (id) => mine().find((e) => e.id === id) || null;
/** erster Verleih in Arbeit, dessen Zustand passt – z. B. (s) => s.customer?.id === 5 */
export const findDraft = (match) => mine().find((e) => match(e.s)) || null;

export function putDraft(id, data) {
  const old = entries.find((x) => x.id === id);
  const e = { id, uid: old ? old.uid : owner, at: old?.at || Date.now(), ...data };
  entries = old ? entries.map((x) => (x.id === id ? e : x)) : [...entries, e];
  publish();
}

export function dropDraft(id) {
  if (!entries.some((e) => e.id === id)) return;
  entries = entries.filter((e) => e.id !== id);
  publish();
}

/** beim An- und Abmelden: Entwürfe anderer Benutzer bleiben liegen, sind aber nicht sichtbar */
export function setDraftOwner(id) {
  if (owner === (id ?? null)) return;
  owner = id ?? null;
  active = null;
  publish();
}

export function setActiveDraft(id) {
  active = id;
  publish();
}

const subscribe = (fn) => {
  subs.add(fn);
  return () => subs.delete(fn);
};

/** { list: [{ id, name, items, persons, reservation_no, at, customer_id, pending }], active } */
export const useDrafts = () => useSyncExternalStore(subscribe, () => snap);
