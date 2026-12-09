/**
 * Offene Geräte eines Kunden auf dem Hauptbildschirm – SPEC §3.1, §4.5–§4.12, §5.1, §7.2, §7.5.
 * Lädt die Altverträge des Kunden (Kandidaten aus der Vertragsliste, dann einzeln), hält berührte/fremde/angeheftete
 * Verträge, bucht Rückgaben und alle Vertragsaktionen (Alle zurück, Tauschen, Verlängern, Anpassen, Preis, Gutschrift,
 * Position stornieren, Verspätung erlassen, Rückgabe irrtümlich, Z-Wert) und hält alles live aktuell.
 * Entscheidungen (welcher Fall, welche Rückfrage) trifft der Aufrufer mit desk/scanRouter.js; Texte für Hinweise liefern
 * desk/contracts.js. Ohne JSX (Rückfragen mit Listen baut die Oberfläche).
 *
 * Zustand (alles nur für die Dauer des Vorgangs, Ids wandern beim Parken in den Entwurf – snapshot()/load({restore})):
 *   customer        geladener Kunde (oder null), walkin: Laufkunde (§1.7)
 *   contracts       Map id → Vertrag (loadRental-Form) – nur Verträge DIESES Kunden, die angezeigt werden (§3.2)
 *   touched         Set der eigenen Verträge, in denen in diesem Vorgang zurückgebucht wurde
 *   foreignTouched  Map id → Vertrag anderer Kunden, in denen in diesem Vorgang zurückgebucht wurde (Fall d/c)
 *   pinned          Set per Vertragsnummer/Deep-Link/Kachel angesprungener Verträge (auch geschlossen/storniert)
 *   waived          Set der Verträge mit erlassener Verspätung
 *   returnedNow     Map itemId → { rentalId, late } (für „Rückgabe irrtümlich“ und Fall e)
 *   reissued        Set der Positions-Ids, die irrtümlich zurückgebucht und neu ausgegeben wurden
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useLive, useLiveStatus } from '../lib/live.jsx';
import { fmtMoney, parseNum, round2, daysBetween } from '../lib/format.js';
import { beep, useToast, useConfirm } from '../components/ui.jsx';
import { itemText } from '../components/rental/leftOpen.js';
import { candidateIds, showContract, contractOrder, openIndex, pendingList, listOf, reconnected, foreignDone } from './contracts.js';
import { rowStillOpen } from './scanRouter.js';

const FILTERS = ['open', 'unpaid', 'closed'];
/** höchstens so viele GET /rentals/:id gleichzeitig (§5.1 Schritt 3) */
const PARALLEL = 4;
/** Live-Ereignisse bündeln (§7.5) */
const LIVE_MS = 300;
/** über dieser Schadensgebühr wird nachgefragt (wie Returns) */
export const DAMAGE_CHECK = 2000;

const empty = () => ({
  customer: null,
  walkin: false,
  loading: false,
  contracts: new Map(),
  touched: new Set(),
  foreignTouched: new Map(),
  pinned: new Set(),
  waived: new Set(),
  returnedNow: new Map(),
  reissued: new Set()
});

/** Verträge einzeln laden, höchstens PARALLEL gleichzeitig; nicht gefundene (404) fallen weg, andere Fehler werfen */
async function fetchRentals(ids) {
  const out = [];
  const queue = [...new Set(ids)];
  const worker = async () => {
    while (queue.length) {
      const id = queue.shift();
      try {
        out.push(await api.get(`/rentals/${id}`));
      } catch (e) {
        if (e?.status !== 404) throw e;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, queue.length) }, worker));
  return out;
}

/** Kandidaten-Ids (§5.1 Schritt 2) – die Liste lässt sich nicht nach Kunde filtern: Suche über den Nachnamen */
async function fetchCandidates(c) {
  const q = c.last_name || c.first_name || '';
  const [open, unpaid, closed] = await Promise.all(FILTERS.map((filter) => api.get('/rentals', { filter, q, limit: 2000 })));
  return candidateIds({ open, unpaid, closed }, c.id);
}

/**
 * onFlash(itemId): Zeile nach einer Buchung kurz hervorheben (Oberfläche). Ergebnis siehe return am Ende.
 */
export function useOpenDevices({ onFlash } = {}) {
  const toast = useToast();
  const confirm = useConfirm();
  const { can } = useAuth();
  const [st, setSt] = useState(empty);
  // aktueller Stand für asynchrone Abläufe – jede Änderung geht über commit() (Ref zuerst, dann Zeichnen)
  const ref = useRef(st);
  const commit = (fn) => {
    const next = { ...ref.current, ...fn(ref.current) };
    ref.current = next;
    setSt(next);
    return next;
  };
  // seq: jede eigene Buchung/Ladung macht laufende Live-Abfragen ungültig; loadSeq: eine spätere Ladung die frühere
  const seq = useRef(0);
  const loadSeq = useRef(0);
  const reissuing = useRef(false);

  /** gehört der Vertrag zu diesem Vorgang (eigener Kunde)? Laufkunde: nur schon angezeigte (§1.7) */
  const ownOf = (r, s = ref.current) => !!s.customer && (s.contracts.has(r.id) || (!s.walkin && r.customer_id === s.customer.id));

  /** Vertrag übernehmen (nach Buchung/Neuladen): eigener → contracts (touch: auch touched), fremder → foreignTouched */
  const put = (r, { touch = false, own } = {}) =>
    commit((s) => {
      const mine = own ?? ownOf(r, s);
      if (mine) {
        const contracts = new Map(s.contracts).set(r.id, r);
        const touched = touch ? new Set(s.touched).add(r.id) : s.touched;
        // nicht mehr anzuzeigen (z. B. geschlossen und bezahlt, nie berührt) → fällt weg
        if (!showContract(r, { touched, pinned: s.pinned, walkin: s.walkin })) contracts.delete(r.id);
        return { contracts, touched };
      }
      if (touch || s.foreignTouched.has(r.id)) return { foreignTouched: new Map(s.foreignTouched).set(r.id, r) };
      return {};
    });

  /**
   * Kunde + Altverträge laden (§5.1). c: Kunde (mindestens id, last_name). opts:
   *   walkin   Laufkunde – keine Kandidaten, nur berührte/angeheftete Verträge
   *   restore  { touched, foreignTouched, waived, pinned, returnedNow, reissued } (Ids, z. B. aus dem geparkten Entwurf oder
   *            beim Wechsel zu einem Kunden, dessen Vertrag vorher fremd zurückgebucht wurde: touched = pinned = diese Ids)
   * Ergebnis: Liste der angezeigten Verträge oder null (überholt/Fehler).
   */
  const load = async (c, { walkin = false, restore = {} } = {}) => {
    const my = ++loadSeq.current;
    seq.current++;
    const touched = new Set(restore.touched || []);
    const pinned = new Set(restore.pinned || []);
    commit(() => ({
      ...empty(),
      customer: c,
      walkin,
      loading: true,
      touched,
      pinned,
      waived: new Set(restore.waived || []),
      returnedNow: new Map(restore.returnedNow || []),
      reissued: new Set(restore.reissued || [])
    }));
    try {
      const ids = walkin ? [] : await fetchCandidates(c);
      const [rentals, foreign] = await Promise.all([fetchRentals([...ids, ...touched, ...pinned]), fetchRentals(restore.foreignTouched || [])]);
      if (my !== loadSeq.current) return null;
      const contracts = new Map();
      for (const r of rentals) if (r.customer_id === c.id && showContract(r, { touched, pinned, walkin })) contracts.set(r.id, r);
      const foreignTouched = new Map(foreign.filter((r) => r.customer_id !== c.id && !foreignDone(r)).map((r) => [r.id, r]));
      commit(() => ({ contracts, foreignTouched, loading: false }));
      return contractOrder(contracts);
    } catch (e) {
      if (my === loadSeq.current) {
        commit(() => ({ loading: false }));
        toast.error(e);
      }
      return null;
    }
  };

  /** alles vergessen (Leerzustand); fremde Verträge bleiben nur mit keepForeign (Vorgang ohne Kunde, Fall c „Nur zurückbuchen“) */
  const clear = ({ keepForeign = false } = {}) => {
    loadSeq.current++;
    seq.current++;
    commit((s) => ({ ...empty(), ...(keepForeign && { foreignTouched: s.foreignTouched, returnedNow: s.returnedNow }) }));
  };

  /** einen Vertrag frisch holen und einsortieren; 404 → aus contracts/foreignTouched entfernen. Ergebnis: Vertrag oder null */
  const reload = async (id) => {
    try {
      const r = await api.get(`/rentals/${id}`);
      put(r);
      return r;
    } catch (e) {
      if (e?.status === 404) {
        commit((s) => {
          const contracts = new Map(s.contracts);
          const foreignTouched = new Map(s.foreignTouched);
          contracts.delete(id);
          foreignTouched.delete(id);
          return { contracts, foreignTouched };
        });
      } else toast.error(e);
      return null;
    }
  };

  /**
   * Vertrag anheften (R2, /?vertrag=, Kachel T2): wird unabhängig vom Filter mit allen Positionen gezeigt (auch geschlossen
   * oder storniert). Fehlt er, wird er nachgeladen. Ergebnis: Vertrag oder null.
   */
  const pin = async (id) => {
    commit((s) => ({ pinned: new Set(s.pinned).add(id) }));
    const have = ref.current.contracts.get(id);
    if (have) return have;
    try {
      const r = await api.get(`/rentals/${id}`);
      if (ref.current.customer && r.customer_id === ref.current.customer.id) commit((s) => ({ contracts: new Map(s.contracts).set(r.id, r) }));
      return r;
    } catch (e) {
      toast.error(e);
      return null;
    }
  };

  /**
   * Alles neu laden (Live-Ereignis rentals/payments, Wiederverbindung §7.5): Kandidaten (neue/geschlossene Verträge erkennen)
   * + alle angezeigten + fremde Verträge. Eine eigene Buchung dazwischen verwirft das Ergebnis (seq).
   */
  const reloadAll = async () => {
    const s0 = ref.current;
    const mySeq = seq.current;
    const myLoad = loadSeq.current;
    if (!s0.customer && !s0.foreignTouched.size) return;
    try {
      const ids = s0.customer && !s0.walkin ? await fetchCandidates(s0.customer) : [];
      const [rentals, foreign] = await Promise.all([
        s0.customer ? fetchRentals([...ids, ...s0.contracts.keys(), ...s0.touched, ...s0.pinned]) : [],
        fetchRentals([...s0.foreignTouched.keys()])
      ]);
      if (mySeq !== seq.current || myLoad !== loadSeq.current) return; // eigene Buchung oder anderer Kunde dazwischen
      commit((s) => {
        const contracts = new Map();
        for (const r of rentals) if (r.customer_id === s.customer?.id && showContract(r, s)) contracts.set(r.id, r);
        const foreignTouched = new Map();
        for (const r of foreign) if (!foreignDone(r)) foreignTouched.set(r.id, r);
        return { contracts, foreignTouched };
      });
    } catch {
      /* Live: still – der nächste Anlass lädt erneut, Buchungen prüfen ohnehin am Server */
    }
  };
  const reloadAllRef = useRef(reloadAll);
  reloadAllRef.current = reloadAll;
  const liveTimer = useRef(null);
  useLive(['rentals', 'payments'], () => {
    clearTimeout(liveTimer.current);
    liveTimer.current = setTimeout(() => reloadAllRef.current(), LIVE_MS);
  });
  useEffect(() => () => clearTimeout(liveTimer.current), []);
  // Verbindung war weg: verpasste Ereignisse liefert der Server nicht nach – einmal alles neu (nicht beim ersten Verbinden)
  const { connected } = useLiveStatus();
  const wasConnected = useRef(undefined);
  useEffect(() => {
    if (reconnected(wasConnected.current, connected)) reloadAllRef.current();
    wasConnected.current = connected;
  }, [connected]);

  /* ---------- Rückgabe ---------- */

  /**
   * Rückgabe buchen (§4.5). opts:
   *   damage        { note, fee } – Schaden (Gebühr > 2000 → Rückfrage, Standard „Korrigieren“)
   *   expectRental  Vertrag, bei dem der Router die Position sah (Fall a/b/c/d) – Abweichung = Rennen → Warnung
   *   own           Entscheidung des Routers (eigener Vertrag ja/nein) für expectRental
   * Ergebnis { ok, … }:
   *   ok: true   → { rental, item, late, closed, own, mismatch }
   *   corrected  → Schadensgebühr soll korrigiert werden (nichts gebucht, Fokus ins Gebührfeld)
   *   gone       → 404: schon zurück (Fall h; Vertrag expectRental wurde neu geladen)
   *   error      → anderer Fehler (Toast gezeigt, Vertrag neu geladen)
   */
  const returnScan = async (barcode, { damage = null, expectRental = null, own = null } = {}) => {
    const body = { barcode };
    if (damage) {
      const fee = parseNum(damage.fee);
      if (fee > DAMAGE_CHECK && !(await confirm({ title: 'Schadensgebühr prüfen', message: `Schadensgebühr ${fmtMoney(fee)} – stimmt das?`, ok: 'Stimmt, buchen', cancel: 'Korrigieren', focusCancel: true })))
        return { ok: false, corrected: true };
      Object.assign(body, { damage_note: String(damage.note || '').trim() || 'Schaden', damage_fee: fee, to_service: true });
    }
    if (expectRental != null && ref.current.waived.has(expectRental)) body.waive_late_fee = true;
    seq.current++;
    let res;
    try {
      res = await api.post('/rentals/return', body);
    } catch (e) {
      if (expectRental != null) await reload(expectRental);
      if (e?.status === 404) return { ok: false, gone: true };
      toast.error(e);
      return { ok: false, error: e };
    }
    const r = res.rental;
    const mismatch = expectRental != null && r.id !== expectRental;
    const mine = !mismatch && own != null ? own : ownOf(r);
    put(r, { touch: true, own: mine });
    commit((s) => ({ returnedNow: new Map(s.returnedNow).set(res.item.id, { rentalId: r.id, late: Number(res.late_fee) || 0 }) }));
    const item = r.items.find((i) => i.id === res.item.id) || { ...res.item, barcode };
    if (mismatch) beep(220, 300);
    else beep(res.rental_status === 'closed' ? 1318 : 1046);
    if (damage) toast.warn(`${itemText(item)} (${barcode}) als Schaden erfasst – Artikel in Werkstatt`);
    onFlash?.(item.id);
    return { ok: true, rental: r, item, late: Number(res.late_fee) || 0, closed: res.rental_status === 'closed', own: mine, mismatch };
  };

  /**
   * Zeilenaktion „Zurück“ / „Zurück mit Schaden“ (§4.3): erst den Artikel beim Server prüfen – nur wenn die Position noch
   * offen beim selben Vertrag ist, wird gebucht. Sonst Vertrag neu laden und { ok: false, redo: Artikel } zurückgeben:
   * der Aufrufer bestimmt den Scan-Fall neu (decideArticle) – nie aus dem Zeilenkontext buchen.
   */
  const returnRow = async ({ rentalId, item }, { damage = null } = {}) => {
    let a = null;
    try {
      a = await api.get(`/articles/barcode/${encodeURIComponent(item.barcode)}`);
    } catch (e) {
      if (e?.status !== 404) {
        toast.error(e);
        return { ok: false, error: e };
      }
    }
    if (rowStillOpen(a, rentalId)) return returnScan(item.barcode, { damage, expectRental: rentalId, own: true });
    await reload(rentalId);
    return { ok: false, redo: a };
  };

  /** Alle zurück für einen Vertrag (§4.9; Rückfrage mit Liste macht die Oberfläche). Ergebnis: Vertrag oder null */
  const returnAll = async (id) => {
    seq.current++;
    try {
      const r = await api.post(`/rentals/${id}/return-all`, ref.current.waived.has(id) ? { waive_late_fee: true } : {});
      put(r, { touch: true });
      beep(r.status === 'closed' ? 1318 : 1046);
      return r;
    } catch (e) {
      toast.error(e);
      await reload(id);
      return null;
    }
  };

  /** Kachel „Alle zurück“: nacheinander je Vertrag; ein Fehler stoppt, Gebuchtes bleibt. Ergebnis { done: [Vertrag], failed } */
  const returnAllMany = async (ids) => {
    const done = [];
    for (const id of ids) {
      const r = await returnAll(id);
      if (!r) return { done, failed: id };
      done.push(r);
    }
    return { done, failed: null };
  };

  /* ---------- Vertragsaktionen ---------- */

  /** Antwort einer Vertragsaktion übernehmen; Fehler → Toast, Vertrag neu laden, null */
  const act = async (id, fn, { touch = false } = {}) => {
    seq.current++;
    try {
      const res = await fn();
      const r = res?.rental || res;
      put(r, { touch });
      return r;
    } catch (e) {
      toast.error(e);
      await reload(id);
      return null;
    }
  };

  /** Tauschen (§4.8): alte Position item_id gegen neuen Artikel barcode. Ergebnis { rental, item (neu) } oder null */
  const swap = async (rentalId, itemId, barcode) => {
    const r = await act(rentalId, () => api.post(`/rentals/${rentalId}/swap`, { item_id: itemId, barcode }));
    if (!r) return null;
    const item = r.items.find((i) => i.swapped_from === itemId) || r.items.find((i) => i.barcode === barcode && !i.returned_at) || null;
    beep(1046);
    if (item) onFlash?.(item.id);
    return { rental: r, item };
  };

  /** Verlängern/Verkürzen (ExtendModal) */
  const extend = (rentalId, end_at) => act(rentalId, () => api.post(`/rentals/${rentalId}/extend`, { end_at }));
  /** Anpassen (AdjustModal): nur geänderte Felder senden (Rabatt > 20 % nur Leitung – sonst bricht der Server alles ab) */
  const adjust = (rentalId, body) => act(rentalId, () => api.put(`/rentals/${rentalId}`, body));

  /** Preis einer Altposition (§5.5) – nur Leitung (der Server prüft hier keine Rolle) */
  const setPrice = async (rentalId, itemId, price) => {
    if (!can('manager')) {
      toast.error('Nur Leitung');
      return null;
    }
    return act(rentalId, () => api.put(`/rentals/${rentalId}`, { prices: [{ id: itemId, price: round2(price) }] }));
  };

  /**
   * Gutschrift vorzeitige Rückgabe (§5.5, alle Rollen) – Vorschlag: Listenpreis für die genutzten Tage.
   * Ergebnis { suggest, booked, usedDays, bookedDays, credit } oder null (Quote fehlgeschlagen). credit ≤ 0 → keine Gutschrift.
   */
  const creditSuggest = async (rental, item) => {
    try {
      const q = await api.post('/quote', { category_ids: [item.category_id], start_at: rental.start_at, end_at: item.returned_at });
      const suggest = round2(Number(q.prices?.[item.category_id]) || 0);
      return { suggest, booked: round2(item.price), usedDays: daysBetween(rental.start_at, item.returned_at), bookedDays: rental.days, credit: round2(item.price - suggest) };
    } catch (e) {
      toast.error(e);
      return null;
    }
  };
  /** Gutschrift buchen: Positionspreis auf den Vorschlag senken */
  const credit = (rentalId, itemId, suggest) => act(rentalId, () => api.put(`/rentals/${rentalId}`, { prices: [{ id: itemId, price: round2(suggest) }] }));

  /** Position stornieren (nur Leitung; Rückfrage danger macht die Oberfläche) */
  const removeItem = async (rentalId, itemId) => {
    if (!can('manager')) {
      toast.error('Nur Leitung');
      return null;
    }
    seq.current++;
    try {
      await api.del(`/rentals/${rentalId}/items/${itemId}`);
    } catch (e) {
      toast.error(e);
    }
    return reload(rentalId);
  };

  /**
   * Verspätung erlassen (§4.6): gebuchte Verspätung auf 0, alle weiteren Rückgaben dieses Vertrags ohne Verspätung.
   * Ergebnis true/false.
   */
  const waive = async (rentalId) => {
    const r = ref.current.contracts.get(rentalId) || ref.current.foreignTouched.get(rentalId);
    if (r && Number(r.late_fee) > 0) {
      const ok = await act(rentalId, () => api.put(`/rentals/${rentalId}`, { late_fee: 0 }));
      if (!ok) return false;
    }
    commit((s) => ({ waived: new Set(s.waived).add(rentalId) }));
    return true;
  };

  /**
   * Rückgabe irrtümlich – wieder ausgeben (§4.11). item: zurückgegebene Position (heute, ohne Schaden, nicht getauscht).
   * Ergebnis { ok, … }:
   *   ok: true → { rental, item (neue Position), lateUnknown (Verspätung bitte prüfen), fixFailed (Preis/Verspätung nicht korrigiert) }
   *   closed   → Vertrag schon geschlossen (Hinweis + Knopf „Als neue Position“ macht die Oberfläche; rental mitgegeben)
   *   cancelled, article (inzwischen anders vergeben: { status, current }), error
   */
  const reissue = async (item, rentalId) => {
    if (reissuing.current) return { ok: false, busy: true };
    reissuing.current = true;
    seq.current++;
    try {
      const rental = await api.get(`/rentals/${rentalId}`);
      if (rental.status === 'closed') return { ok: false, closed: true, rental };
      if (rental.status === 'cancelled') return { ok: false, cancelled: true, rental };
      const a = await api.get(`/articles/barcode/${encodeURIComponent(item.barcode)}`);
      if (a.status !== 'available' || a.current) return { ok: false, article: a };
      let r = await api.post(`/rentals/${rentalId}/items`, { article_id: a.id, person_id: item.person_id, price: item.price });
      put(r);
      const fresh = r.items.find((i) => i.article_id === a.id && !i.returned_at && i.id !== item.id) || null;
      const known = ref.current.returnedNow.get(item.id);
      const body = { prices: [{ id: item.id, price: 0 }] };
      if (known) body.late_fee = Math.max(0, round2(Number(rental.late_fee) - known.late));
      let fixFailed = false;
      try {
        r = await api.put(`/rentals/${rentalId}`, body);
        put(r);
      } catch {
        fixFailed = true;
      }
      commit((s) => ({ reissued: new Set(s.reissued).add(item.id) }));
      beep(1046);
      if (fresh) onFlash?.(fresh.id);
      return { ok: true, rental: r, item: fresh, lateUnknown: !known, fixFailed };
    } catch (e) {
      toast.error(e);
      await reload(rentalId);
      return { ok: false, error: e };
    } finally {
      reissuing.current = false;
    }
  };

  /**
   * Z-Wert korrigieren (§4.12): PUT persons IMMER mit din (sonst setzt der Server null) und nur mit einer Zahl.
   * Ergebnis { rental, old, din } oder null.
   */
  const fixDin = async (rentalId, personId, din) => {
    const n = Number(din);
    if (din === '' || din == null || !Number.isFinite(n)) {
      toast.error('Z-Wert fehlt');
      return null;
    }
    const before = ref.current.contracts.get(rentalId)?.persons?.find((p) => p.id === personId)?.din ?? null;
    const r = await act(rentalId, () => api.put(`/rentals/${rentalId}`, { persons: [{ id: personId, din: n }] }));
    if (!r) return null;
    beep(1046);
    return { rental: r, old: before, din: n };
  };

  /* ---------- abgeleitet ---------- */
  const index = useMemo(() => openIndex(st.contracts), [st.contracts]);
  const shown = useMemo(
    () => contractOrder(st.contracts).map((r) => ({ rental: r, mode: showContract(r, st) })).filter((x) => x.mode),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [st.contracts, st.touched, st.pinned, st.walkin]
  );
  const pending = useMemo(() => pendingList(st), [st]);

  /** Ids für den geparkten Entwurf (§7.2 s.desk) */
  const snapshot = () => {
    const s = ref.current;
    return {
      customerId: s.customer?.id ?? null,
      touched: [...s.touched],
      foreignTouched: [...s.foreignTouched.keys()],
      waived: [...s.waived],
      pinned: [...s.pinned],
      returnedNow: [...s.returnedNow],
      reissued: [...s.reissued]
    };
  };

  return {
    ...st,
    sRef: ref,
    list: listOf(st.contracts),
    shown,
    index,
    pending,
    load,
    clear,
    reload,
    reloadAll,
    pin,
    put,
    returnScan,
    returnRow,
    returnAll,
    returnAllMany,
    swap,
    extend,
    adjust,
    setPrice,
    creditSuggest,
    credit,
    removeItem,
    waive,
    reissue,
    fixDin,
    snapshot
  };
}
