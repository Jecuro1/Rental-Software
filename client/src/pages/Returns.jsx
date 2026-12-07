import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Check, FileText, X, CheckCheck, ScanLine, Repeat } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/hooks.js';
import { useLive } from '../lib/live.jsx';
import { useFKeys } from '../lib/fkeys.jsx';
import { useAuth } from '../lib/auth.jsx';
import { fmtMoney, customerName, parseNum, round2, STATUS } from '../lib/format.js';
import { setLeaveGuard } from '../lib/leaveGuard.js';
import { toDate, isoDay, dayTime, stamp, dueText, useNow } from '../lib/when.js';
import { Input, ScanInput, beep, useToast, useConfirm, PayMethodPicker, Segmented, Kbd, Avatar, MoneyInput, useScanGuard } from '../components/ui.jsx';
import TodayRow, { intoRows, rowKeys, openRow } from '../components/TodayRow.jsx';
import ItemLine, { groupByPerson } from '../components/ItemLine.jsx';
import { MoneyRows, DepositInfo, PaymentList, hasDeposit, depositType, useLateSoon, LATE_SOON, SALDO_SOON } from '../components/RentalMoney.jsx';

/** Schaden aus: kein Vermerk, keine Gebühr */
const NO_DMG = { on: false, note: '', fee: '' };

/** Artikel kurz: „Skischuhe · Atomic Hawx“ (ohne Marke/Modell nur die Kategorie) */
const itemText = (i) => {
  const model = [i.brand, i.model].filter(Boolean).join(' ');
  return `${i.category_name}${model ? ` · ${model}` : ''}`;
};

/** Was an einem Vertrag noch offen ist – leer heißt: fertig (alles zurück, bezahlt, Kaution erledigt) */
const leftOpen = (r) => {
  const n = r.items.filter((i) => !i.returned_at).length;
  return [
    n > 0 && `${n} Artikel offen`,
    r.balance > 0.009 && `${fmtMoney(r.balance)} offen`,
    r.balance < -0.009 && r.status !== 'cancelled' && `${fmtMoney(-r.balance)} Guthaben`,
    hasDeposit(r) && !r.deposit_returned && 'Kaution offen'
  ].filter(Boolean);
};

export default function Returns() {
  const toast = useToast();
  const confirm = useConfirm();
  const nav = useNavigate();
  const loc = useLocation();
  const now = useNow();
  const { settings } = useAuth();
  const scanRef = useRef(null);
  const [rental, setRentalState] = useState(null);
  // jede eigene Buchung macht ältere, noch laufende Live-Abfragen ungültig (sonst überschriebe ein alter Stand den neuen)
  const liveSeq = useRef(0);
  const setRental = (r) => {
    liveSeq.current++;
    setRentalState(r);
  };
  const [damage, setDamage] = useState(NO_DMG);
  // Verspätung erlassen (Kulanz): Vertrags-Id – solange gesetzt, bucht jeder weitere Artikel dieses Vertrags ohne Verspätung
  const [waived, setWaived] = useState(null);
  // Zeitpunkt von „Nächster Kunde“: ein zweites, prellendes F12 schaltet am Start nicht gleich „Schaden“ ein
  const leftAt = useRef(0);
  // Tauschen („Schuh drückt“): { item: null } = alten Artikel scannen, { item } = neuen Artikel scannen
  const [swap, setSwap] = useState(null);
  // Hinweis: gescannter Artikel gehörte zu einem anderen Vertrag, der vorige ist noch nicht fertig
  const [note, setNote] = useState(null);
  const [busy, setBusy] = useState(false);
  const [method, setMethod] = useState('karte');
  const [given, setGiven] = useState('');
  const [filter, setFilter] = useState('due');
  const [q, setQ] = useState('');
  const [flash, setFlash] = useState(null);

  const { data: openList } = useApi('/rentals', { filter: 'open', limit: 1000 }, ['rentals']);

  /* ---------- Vertrag: abgeleitete Werte ---------- */
  const items = rental?.items || [];
  const open = items.filter((i) => !i.returned_at);
  const back = items.length - open.length;
  const allBack = !!rental && open.length === 0;
  const due = rental ? Math.max(0, rental.balance) : 0;
  const refund = !!rental && rental.balance < -0.009 && rental.status !== 'cancelled';
  const depositOpen = hasDeposit(rental) && !rental.deposit_returned;
  // überfällig: Verspätung, die beim Zurückbuchen der offenen Artikel JETZT noch dazukommt (Server bucht sie je Artikel).
  // Der Kopf zeigt gleich den Saldo bei Rückgabe („≈“) – er bleibt beim Weiterscannen gleich, statt mit jedem Scan zu wachsen.
  const soon = useLateSoon(rental, now, settings, !rental || allBack || waived === rental.id);
  const lateSoon = !!soon && (soon.rest == null || soon.rest > 0.009); // rest null: Preise laden noch → vorsichtshalber „kommt“
  const rest = lateSoon && soon.rest != null ? soon.rest : 0;
  // genau EIN nächster Schritt ist betont: kassieren / erstatten → Kaution → nächster Kunde. Kommt noch Verspätung dazu,
  // ist der nächste Schritt „weiter scannen“ – kein Teilbetrag als Hauptknopf (F9 kassiert ihn nur nach Rückfrage)
  const next = !rental || lateSoon ? null : due > 0.009 ? 'pay' : refund ? 'refund' : allBack && depositOpen ? 'deposit' : allBack ? 'done' : null;
  // alles zurück, aber Geld oder Kaution offen → vor dem Verlassen nachfragen (Teilrückgabe: Weggehen ist normal, keine Frage)
  const pending = allBack && (due > 0.009 || refund || depositOpen);
  const change = method === 'bar' && given ? parseNum(given) - due : null;
  const groups = useMemo(() => groupByPerson(rental), [rental]);

  // anderer Vertrag → Zahlart, „Gegeben“ und „Verspätung erlassen“ wieder auf Anfang (nie die Wahl des vorigen Kunden übernehmen)
  useEffect(() => {
    setMethod('karte');
    setGiven('');
    setWaived(null);
  }, [rental?.id]);

  // offener Vertrag bleibt aktuell (z. B. andere Kasse kassiert) – still, ohne Fokus, „Gegeben“ oder Schadensfelder anzufassen
  useLive(['rentals', 'payments'], async () => {
    const id = rental?.id;
    if (!id) return;
    const n = ++liveSeq.current;
    try {
      const r = await api.get(`/rentals/${id}`);
      if (n === liveSeq.current) setRentalState((cur) => (cur && cur.id === r.id ? r : cur));
    } catch {
      /* still – die nächste Änderung lädt erneut */
    }
  });

  const [params, setParams] = useSearchParams();
  // Sperre nur gegen den doppelten Effektlauf derselben Navigation (StrictMode) – jede neue Navigation hat einen neuen Schlüssel,
  // derselbe Vertrag lässt sich also z. B. per Strg+K nach „Nächster Kunde“ wieder öffnen
  const handled = useRef('');
  useEffect(() => {
    const id = params.get('vertrag');
    const scan = params.get('scan');
    if (!id && !scan) return;
    setParams({}, { replace: true });
    if (handled.current === loc.key) return;
    handled.current = loc.key;
    (async () => {
      // Strg+K in der Rückgabe: anderer Vertrag/Artikel, dieser ist zurück, aber Geld/Kaution offen → erst fragen
      const asked = !!rental && String(rental.id) !== String(id) && pending;
      if (asked && !(await confirmLeave())) return refocus();
      // von der Theke gescannt: Artikel gleich zurückbuchen – der Vertrag kommt mit der Antwort
      if (scan) {
        returnBarcode(scan, asked)
          .then((it) => it !== false && toast(it ? `${itemText(it)} (${scan}) zurück` : `${scan} zurück`))
          .catch((e) => {
            toast.error(e);
            if (id) loadRental(id);
          });
      } else loadRental(id);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  // zuletzt zurückgebuchte Zeile in den sichtbaren Bereich holen (lange Familienverträge)
  useEffect(() => {
    if (flash) document.querySelector(`[data-il="${flash}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [flash]);

  const refocus = () => setTimeout(() => scanRef.current?.focus(), 30);
  const reset = () => {
    leftAt.current = Date.now();
    setRental(null);
    setDamage(NO_DMG);
    setSwap(null);
    setNote(null);
    setWaived(null);
    refocus();
  };

  const loadRental = async (id) => {
    // „Artikel tauschen“ vom Start bleibt beim Öffnen eines Vertrags an (alten Artikel scannen), ein gewählter Artikel nicht
    setSwap((s) => (s && !s.item ? s : null));
    setNote(null);
    try {
      setRental(await api.get(`/rentals/${id}`));
    } catch (e) {
      toast.error(e);
    }
    refocus();
  };

  /** Rückfrage, wenn alles zurück ist, aber Geld oder Kaution noch offen – Fokus auf „Zurück“ (Enter vom Scanner bucht nichts) */
  const confirmLeave = () =>
    confirm({
      title: 'Vertrag noch nicht erledigt',
      message: `${[
        due > 0.009 && `Noch ${fmtMoney(due)} offen`,
        refund && `Guthaben ${fmtMoney(-rental.balance)} noch nicht erstattet`,
        depositOpen && (rental.deposit_type === 'bar' && rental.deposit > 0 ? `Kaution ${fmtMoney(rental.deposit)} bar zurückgeben` : `${depositType(rental) || 'Kaution'} aushändigen`)
      ].filter(Boolean).join(' · ')} – trotzdem weiter?`,
      ok: 'Trotzdem weiter',
      cancel: 'Zurück',
      focusCancel: true
    });
  /** nach „Trotzdem weiter“: kurz sagen, was offen bleibt und wo der Vertrag steht (in der Rückgabe steht er nicht mehr) */
  const leftBehind = () => {
    const left = leftOpen(rental);
    if (left.length) toast.warn(`${rental.contract_no}: ${left.join(', ')} – ${due > 0.009 ? 'unter Verträge › Unbezahlt' : 'unter Verträge'}`);
  };
  /** Nächster Kunde (F12, Esc, X, Knopf) – bei offenem Geld oder offener Kaution erst nachfragen */
  const leave = async () => {
    if (pending) {
      if (!(await confirmLeave())) return refocus();
      leftBehind();
    }
    reset();
  };
  // dieselbe Rückfrage beim Wechsel in eine andere Maske (Menüzeile, F2–F8, Logo, „In Arbeit“, Suche, Abmelden):
  // registriert nur, solange alles zurück und Geld/Kaution offen ist; „Zurück“ lässt den Fokus im Scanfeld
  const leaveAsk = useRef(null);
  leaveAsk.current = async () => {
    const ok = await confirmLeave();
    if (ok) leftBehind();
    else refocus();
    return ok;
  };
  useEffect(() => (pending ? setLeaveGuard(() => leaveAsk.current()) : undefined), [pending]);

  /**
   * Artikel zurückbuchen; quiet: Wechsel in einen anderen Vertrag wurde schon bestätigt (kein Hinweisband).
   * dmg: Schadensangaben, wie sie wirklich gemeint sind – bei einem Scan in die Schadensfelder steht im Zustand dieses
   * Durchlaufs noch der Wert MIT den gescannten Zeichen („301008“), der bereinigte kommt so direkt mit.
   * Ergebnis: der zurückgebuchte Artikel, false = nichts gebucht (Rückfrage zur Gebühr mit „Korrigieren“ beantwortet).
   */
  const returnBarcode = async (code, quiet = false, dmg = damage) => {
    const prev = rental;
    const body = { barcode: code };
    if (dmg.on) {
      const fee = parseNum(dmg.fee);
      // unplausibel hohe Gebühr (Tippfehler, Scan ins Feld): nur nachfragen – Enter/Esc = Korrigieren, gebucht wird nichts
      if (fee > 2000 && !(await confirm({ title: 'Schadensgebühr prüfen', message: `Schadensgebühr ${fmtMoney(fee)} – stimmt das?`, ok: 'Stimmt, buchen', cancel: 'Korrigieren', focusCancel: true }))) {
        setTimeout(() => document.querySelector('.dmg-bar .dmg-fee input')?.focus(), 80);
        return false;
      }
      Object.assign(body, { damage_note: dmg.note || 'Schaden', damage_fee: fee, to_service: true });
    }
    // Verspätung dieses Vertrags erlassen → auch der nächste Artikel ohne Verspätung (nur Artikel dieses Vertrags)
    if (rental && waived === rental.id && open.some((i) => i.barcode === code)) body.waive_late_fee = true;
    const r = await api.post('/rentals/return', body);
    setRental(r.rental);
    const it = r.rental.items.find((i) => i.id === r.item?.id) || r.rental.items.find((i) => i.barcode === code);
    if (it) setFlash(it.id);
    setDamage(NO_DMG);
    setSwap(null);
    // Artikel gehörte zu einem anderen Vertrag und der vorige ist noch nicht fertig → deutlicher Hinweis mit Weg zurück.
    // War der vorige fertig, ist das der normale Weg zum nächsten Kunden – dann kein Hinweis.
    const left = prev && prev.id !== r.rental.id && !quiet ? leftOpen(prev) : [];
    if (left.length) {
      setNote({ code, to: r.rental, from: prev, left, other: r.rental.customer_id !== prev.customer_id });
      beep(660, 140);
      setTimeout(() => beep(660, 140), 200);
    } else {
      setNote(null);
      beep(r.rental_status === 'closed' ? 1318 : 1046);
    }
    // Schaden sichtbar bestätigen: der Artikel ist jetzt für den Verleih gesperrt
    if (dmg.on) toast.warn(`${it ? itemText(it) : code} (${code}) als Schaden erfasst – Artikel in Service`);
    return it;
  };

  /**
   * Verspätung erlassen (Kulanz): gebuchte Verspätung auf 0; weitere Artikel dieses Vertrags kommen ohne Verspätung zurück.
   * Vor dem ersten Scan ist noch nichts gebucht – dann genügt es, sich das für die folgenden Scans zu merken.
   */
  const waiveLate = async () => {
    const id = rental.id;
    if (!(rental.late_fee > 0)) {
      setWaived(id);
      toast('Verspätung erlassen');
      return refocus();
    }
    if (await act(() => api.put(`/rentals/${id}`, { late_fee: 0 }), 'Verspätung erlassen')) setWaived(id);
  };

  /** Scan ohne offene Position: ist es ein bekannter Artikel, sagen warum – sonst nach Vertrag / Kunde suchen */
  const notReturned = async (code) => {
    const a = await api.get(`/articles/barcode/${encodeURIComponent(code)}`).catch(() => null);
    if (a) {
      if (rental?.items.some((i) => i.barcode === a.barcode && i.returned_at)) return toast.info(`${a.barcode} ist schon zurück`);
      beep(300, 160);
      return toast.warn(
        a.status === 'available'
          ? `${itemText(a)} (${a.barcode}) ist nicht verliehen – Verleih an der Theke (F2)`
          : `${itemText(a)} (${a.barcode}) ist nicht verliehen · ${STATUS[a.status]?.[0] || a.status}`
      );
    }
    try {
      const list = await api.get('/rentals', { filter: 'open', q: code, limit: 20 });
      if (list.length === 1) await loadRental(list[0].id);
      else if (list.length > 1) {
        // Auswahl steht in der Liste des Startzustands
        if (rental) reset();
        setFilter('all');
        setQ(code);
        toast(`${list.length} Verträge gefunden – bitte unten wählen`);
      } else toast.error(`Nichts gefunden für „${code}“`);
    } catch (e) {
      toast.error(e);
    }
  };

  /** dmg: bereinigte Schadensangaben bei einem Scan in die Schadensfelder (siehe returnBarcode) */
  const onScan = async (code, dmg) => {
    if (swap) return swapScan(code);
    // Artikel eines anderen Vertrags, dieser hier ist zurück, aber Geld/Kaution offen → erst fragen, dann buchen
    let asked = false;
    if (rental && pending && !items.some((i) => i.barcode === code)) {
      if (!(await confirmLeave())) return refocus();
      asked = true;
    }
    try {
      // „Korrigieren“ bei der Gebühr: Fokus bleibt im Gebührfeld (returnBarcode setzt ihn), nicht zurück ins Scanfeld
      if ((await returnBarcode(code, asked, dmg || damage)) === false) return;
    } catch (e) {
      if (e.status === 404) await notReturned(code);
      else toast.error(e);
    }
    refocus();
  };

  /** Ergebnis einer Buchung übernehmen; liefert den neuen Vertrag oder null (Fehler / nichts gebucht) */
  const act = async (fn, msg) => {
    setBusy(true);
    try {
      const r = await fn();
      const nr = r.rental || r;
      setRental(nr);
      if (r.stale) return null;
      if (msg) toast(msg);
      return nr;
    } catch (e) {
      toast.error(e);
      return null;
    } finally {
      setBusy(false);
      refocus();
    }
  };

  const returnOne = async (code) => {
    setBusy(true);
    let r;
    try {
      r = await returnBarcode(code);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
      if (r !== false) refocus();
    }
  };

  /* ---------- Tauschen: alten Artikel wählen/scannen, neuen scannen – der alte wird nicht berechnet ---------- */
  const toggleSwap = () => {
    setSwap((s) => (s ? null : { item: null }));
    setDamage(NO_DMG);
    refocus();
  };
  const startSwap = (item) => {
    setSwap({ item });
    setDamage(NO_DMG);
    refocus();
  };
  const swapScan = async (code) => {
    if (!swap.item) {
      if (rental) {
        const it = open.find((i) => i.barcode === code);
        if (!it) {
          toast.error(items.some((i) => i.barcode === code) ? `${code} ist schon zurück – nichts zu tauschen` : `${code} gehört nicht zu diesem Vertrag`);
          return refocus();
        }
        setSwap({ item: it });
        beep(880);
        return refocus();
      }
      // Startzustand: Artikel nachschlagen und seinen Vertrag öffnen – zurückgebucht wird nichts
      try {
        const a = await api.get(`/articles/barcode/${encodeURIComponent(code)}`);
        if (!a.current) {
          beep(300, 160);
          toast.warn(`${itemText(a)} (${a.barcode}) ist nicht verliehen – nichts zu tauschen`);
          return refocus();
        }
        const r = await api.get(`/rentals/${a.current.rental_id}`);
        setRental(r);
        setNote(null);
        setSwap({ item: r.items.find((i) => i.id === a.current.item_id) || null });
        beep(880);
      } catch (e) {
        toast.error(e);
      }
      return refocus();
    }
    const old = swap.item;
    const r = await act(() => api.post(`/rentals/${rental.id}/swap`, { item_id: old.id, barcode: code }), `Getauscht: ${old.barcode} → ${code}`);
    if (!r) return; // z. B. neuer Artikel schon verliehen – Tauschen bleibt aktiv, nächsten scannen
    setSwap(null);
    const fresh = r.items.find((i) => i.barcode === code && !i.returned_at);
    if (fresh) setFlash(fresh.id);
    beep(1046);
  };

  /* ---------- Kasse ---------- */
  /** vor dem Kassieren den Saldo frisch lesen: hat inzwischen eine andere Kasse gebucht, nichts buchen und den neuen Stand zeigen */
  const checked = async (post) => {
    const f = await api.get(`/rentals/${rental.id}`);
    if (Math.abs(f.balance - rental.balance) > 0.009) {
      const txt = Math.abs(f.balance) <= 0.009 ? 'ist inzwischen bezahlt' : f.balance > 0 ? `jetzt ${fmtMoney(f.balance)} offen` : `jetzt ${fmtMoney(-f.balance)} Guthaben`;
      toast.warn(`Saldo hat sich geändert (andere Kasse): ${txt} – nichts gebucht, bitte prüfen`);
      return { rental: f, stale: true };
    }
    return post();
  };
  const pay = () => act(() => checked(() => api.post(`/rentals/${rental.id}/pay`, { amount: due, method })), `${fmtMoney(due)} kassiert`);
  const payBack = () => act(() => checked(() => api.post(`/rentals/${rental.id}/pay`, { amount: rental.balance, method })), 'Guthaben erstattet');
  /** F9, solange für offene Artikel noch Verspätung kommt: Teilbetrag nur nach Rückfrage (Fokus auf „Weiter scannen“) */
  const payEarly = async () => {
    const n = open.length;
    const ok = await confirm({
      title: refund ? 'Guthaben jetzt erstatten?' : 'Teilbetrag jetzt kassieren?',
      message: `Für ${n === 1 ? 'den offenen Artikel' : `die ${n} offenen Artikel`} kommt bei Rückgabe noch ${rest ? `≈\u00a0${fmtMoney(rest)} ` : ''}Verspätung dazu.`,
      ok: refund ? `${fmtMoney(-rental.balance)} jetzt erstatten` : `${fmtMoney(due)} jetzt kassieren`,
      cancel: 'Weiter scannen',
      focusCancel: true
    });
    if (!ok) return refocus();
    return refund ? payBack() : pay();
  };
  const depositBack = () => act(() => api.post(`/rentals/${rental.id}/deposit-return`), 'Kaution zurückgegeben');

  /** Alle zurück (F10): bucht ohne Scan – erst die nicht gescannten Teile zeigen, Fokus auf „Abbrechen“ */
  const returnAll = async () => {
    if (!rental || !open.length || busy) return;
    const per = groupByPerson({ ...rental, items: open });
    const shown = per.slice(0, 6);
    const ok = await confirm({
      title: `${open.length} Artikel ohne Scan zurückbuchen?`,
      message: (
        <>
          <ul className="confirm-list">
            {shown.map((g) => (
              <li key={g.id}>
                {per.length > 1 && <b>{g.name}: </b>}
                {g.items.map((i) => `${i.category_name} ${i.barcode}`).join(', ')}
              </li>
            ))}
            {per.length > shown.length && <li>+ {per.length - shown.length} weitere Personen</li>}
          </ul>
          {damage.on && <p className="confirm-warn"><AlertTriangle size={15} /> Schaden ist eingeschaltet – „Alle zurück“ erfasst keinen Schaden. Den beschädigten Artikel vorher einzeln scannen.</p>}
        </>
      ),
      ok: damage.on ? 'Ohne Schaden zurückbuchen' : 'Zurückbuchen',
      focusCancel: true
    });
    if (!ok) return refocus();
    setDamage(NO_DMG);
    setSwap(null);
    await act(() => api.post(`/rentals/${rental.id}/return-all`, waived === rental.id ? { waive_late_fee: true } : {}), 'Alle Artikel zurückgenommen');
  };

  const toggleDamage = () => {
    setDamage((d) => (d.on ? NO_DMG : { ...d, on: true }));
    setSwap(null);
    refocus();
  };

  useFKeys({
    F9: { label: refund ? 'Erstatten' : lateSoon ? 'Teilbetrag kassieren' : 'Kassieren', fn: lateSoon ? payEarly : refund ? payBack : pay, disabled: !rental || (due <= 0.009 && !refund) || busy, go: true },
    F10: { label: 'Alle zurück', fn: returnAll, disabled: !rental || !open.length || busy },
    F11: { label: 'Kaution zurück', fn: depositBack, disabled: !depositOpen || !allBack || busy },
    // Start: F12 = Schaden – aber nicht gleich nach „Nächster Kunde“ (doppelt gedrücktes F12); Ausschalten geht immer
    F12: rental
      ? { label: 'Nächster Kunde', fn: leave }
      : { label: damage.on ? 'Schaden AUS' : 'Schaden', fn: () => (damage.on || Date.now() - leftAt.current >= 800) && toggleDamage() },
  });

  useEffect(() => {
    const h = (e) => {
      // schon behandelt (Suche Strg+K, Dialog, Feld) → nichts zusätzlich tun
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('.modal-backdrop, .palette')) return;
      // Tauschen oder Schaden eingeschaltet → Esc schaltet nur das aus, der Vertrag bleibt offen
      if (swap || damage.on) {
        setSwap(null);
        setDamage(NO_DMG);
        refocus();
        return;
      }
      if (rental) leave();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });

  /* ---------- offene Verträge (Startzustand) ---------- */
  const lists = useMemo(() => {
    const all = (openList || []).slice().sort((a, b) => a.end_at.localeCompare(b.end_at) || String(a.contract_no).localeCompare(String(b.contract_no)));
    const t = isoDay(now);
    const over = (r) => toDate(r.end_at) < now;
    const today = (r) => r.end_at.slice(0, 10) === t;
    // „Fällig“ = Arbeitsliste bis heute (überfällig + heute); gezählt wird getrennt, damit nichts doppelt erscheint
    return { due: all.filter((r) => today(r) || over(r)), overdue: all.filter(over), today: all.filter((r) => today(r) && !over(r)), all };
  }, [openList, now]);
  // ist heute nichts mehr fällig → gleich alle offenen zeigen
  const autoAll = useRef(false);
  useEffect(() => {
    if (openList && !autoAll.current) {
      autoAll.current = true;
      if (!lists.due.length && lists.all.length) setFilter('all');
    }
  }, [openList, lists]);
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    const src = lists[filter] || [];
    if (!s) return src;
    return src.filter((r) => [r.contract_no, r.first_name, r.last_name, r.hotel, r.phone].some((v) => String(v || '').toLowerCase().includes(s)));
  }, [lists, filter, q]);
  const itemsOut = lists.all.reduce((t, r) => t + r.items_out, 0);

  /** ↓ aus dem leeren Feld in die Liste, Esc leert das Feld */
  const onFieldKey = (e) => {
    if (intoRows(e)) return;
    if (e.key === 'Escape' && q) {
      e.preventDefault();
      setQ('');
    }
  };

  if (!rental) {
    const dateLine = now.toLocaleDateString('de-AT', { weekday: 'long', day: 'numeric', month: 'long' });
    // „überfällig“ zählt schon das Segment daneben – rechts nur, was keinem Segment entspricht (heute fällig)
    const dueLine = !openList ? '' : lists.today.length ? ` · ${lists.today.length} heute fällig` : lists.overdue.length ? '' : ' · nichts mehr fällig';
    return (
      <div className="theke">
        {/* gleicher Aufbau wie der Start der Theke: EINE Zeile (Feld + Tauschen/Schaden), darunter sofort die offenen Verträge */}
        <div className="home start">
          <h1 className="sr-only">Rückgabe</h1>
          <div className="home-bar">
            <form className={`uni ${damage.on ? 'dmg' : swap ? 'swp' : ''}`} onSubmit={(e) => { e.preventDefault(); const code = q.trim(); if (!code) return; setQ(''); onScan(code); }} role="search">
              <ScanLine size={24} strokeWidth={2} className="uni-ico" />
              <input
                ref={scanRef}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={onFieldKey}
                autoFocus
                autoComplete="off"
                spellCheck={false}
                placeholder={damage.on ? 'Artikel MIT SCHADEN scannen …' : swap ? 'Artikel scannen, der getauscht wird …' : 'Artikel scannen – oder Vertrag, Name, Telefon'}
                title={swap ? 'Der Artikel wird nicht zurückgebucht – danach den neuen Artikel scannen' : 'Ein gescannter Artikel wird sofort zurückgebucht, der Vertrag öffnet sich'}
                aria-label="Artikel scannen oder Vertrag suchen"
              />
              {q ? <button type="button" className="uni-clear" onClick={() => setQ('')}>Leeren</button> : <Kbd>Enter</Kbd>}
            </form>
            {/* dieselben zwei Knöpfe wie im offenen Vertrag; eingeschaltet farbig, darunter das Band mit den Feldern */}
            <div className="quick">
              <button type="button" className={`quick-btn ${swap ? 'on-accent' : ''}`} aria-pressed={!!swap} onClick={toggleSwap} title="Artikel gegen einen anderen tauschen (z. B. Schuh drückt) – der alte wird nicht zurückgebucht und nicht berechnet">
                <Repeat size={18} /> Tauschen
              </button>
              <button type="button" className={`quick-btn ${damage.on ? 'on-warn' : ''}`} aria-pressed={damage.on} onClick={toggleDamage} title="Nächsten Artikel als beschädigt erfassen (F12)">
                <AlertTriangle size={18} /> {damage.on ? 'Schaden: an' : 'Schaden'} <Kbd>F12</Kbd>
              </button>
            </div>
          </div>
          {swap ? <SwapBar swap={swap} onCancel={toggleSwap} /> : damage.on && <DamageBar damage={damage} setDamage={setDamage} toggle={toggleDamage} onScan={onScan} refocus={refocus} />}

          <section className="today surface">
            <header className="td-head">
              <h2>Offene Verträge <span>· {q.trim() ? `Treffer für „${q.trim()}“` : `${itemsOut} Artikel unterwegs`}</span></h2>
              <Segmented value={filter} onChange={setFilter} items={[['due', 'Fällig', lists.due.length, null, null, 'Bis heute fällig: überfällige und heute fällige Verträge'], ['overdue', 'Überfällig', lists.overdue.length, 'red'], ['all', 'Alle', lists.all.length]]} />
              <span className="td-date" title={`${dateLine}${dueLine}`}><b>{dateLine}</b>{dueLine}</span>
            </header>
            <div className="td-body scroll-fade" onKeyDown={(e) => rowKeys(e, () => scanRef.current?.focus())}>
              {rows.map((r) => <TodayRow key={r.id} {...openRow(r, now)} go={() => loadRental(r.id)} />)}
              {openList && !rows.length && (
                <div className="td-empty">
                  <span className="td-ok"><Check size={18} strokeWidth={2.4} /></span>
                  <span>
                    <b>{q.trim() ? `Keine offenen Verträge zu „${q.trim()}“` : filter === 'due' ? 'Heute ist nichts mehr fällig' : filter === 'overdue' ? 'Nichts überfällig' : 'Nichts verliehen'}</b>
                    Artikel einfach scannen – der passende Vertrag öffnet sich.
                  </span>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    );
  }

  const late = !allBack && toDate(rental.end_at) < now;
  const persons = rental.persons?.length || 0;
  // Zuschläge nur benennen – Beträge stehen darunter in der Abrechnung
  const extra = [rental.late_fee > 0 && 'Verspätung', rental.damage_fee > 0 && 'Schaden'].filter(Boolean).join(' und ');
  const extraOnly = due <= (rental.late_fee || 0) + (rental.damage_fee || 0) + 0.009;
  // Saldo, wie er bei Rückgabe jetzt wäre (gebuchter Saldo + noch kommende Verspätung) – gleich im Vertragsdetail
  const atReturn = rest ? round2(rental.balance + rest) : null;
  const scanHint = damage.on
    ? 'Artikel MIT SCHADEN scannen …'
    : swap
      ? swap.item ? `Neuen Artikel scannen – ersetzt ${swap.item.barcode}` : 'Alten Artikel scannen (wird getauscht) …'
      : 'Nächsten Artikel scannen';

  return (
    <div className="theke rental">
      <div className="r-main">
        <header className="cbar surface">
          <div className="cbar-who">
            <Avatar name={customerName(rental.customer)} size={44} />
            <div className="cbar-name">
              <b title={customerName(rental.customer)}>{customerName(rental.customer)}</b>
              <span className="sr-no">{rental.contract_no}</span>
            </div>
            <div className="cbar-meta">
              {[rental.customer?.phone, rental.customer?.hotel, persons > 1 ? `${persons} Personen` : null].filter(Boolean).join('  ·  ') || 'keine Kontaktdaten'}
            </div>
            {rental.notes && <div className="cbar-note" title={rental.notes}><AlertTriangle size={14} /> <span>{rental.notes}</span></div>}
          </div>
          <div className="period">
            <div className="period-static">
              <span className="pb-l">Ausgabe {dayTime(rental.start_at, now)} · {rental.days} {rental.days === 1 ? 'Tag' : 'Tage'}</span>
              <span className={`pb-v ${allBack ? 'ok' : late ? 'danger' : ''}`}>
                {allBack ? `alles zurück${rental.closed_at ? ` · ${stamp(rental.closed_at, now)}` : ''}` : dueText(rental.end_at, now)}
              </span>
            </div>
            <button type="button" className="btn btn-soft" onClick={() => nav(`/vertraege/${rental.id}`)} title="Vertrag öffnen"><FileText size={16} /> Vertrag</button>
            <button type="button" className="icon-btn soft" onClick={leave} title="Schließen – nächster Kunde (Esc)"><X size={20} /></button>
          </div>
        </header>

        <section className="cart surface">
          <div className="cart-scan">
            <ScanInput ref={scanRef} big onScan={onScan} placeholder={scanHint} />
            <button type="button" className={`btn btn-soft btn-lg ${swap ? 'on-accent' : ''}`} onClick={toggleSwap} disabled={!open.length && !swap} title="Artikel gegen einen anderen tauschen (z. B. Schuh drückt) – der alte wird nicht zurückgebucht und nicht berechnet">
              <Repeat size={16} /> Tauschen
            </button>
            <button type="button" className={`btn btn-soft btn-lg ${damage.on ? 'on-warn' : ''}`} onClick={toggleDamage} title="Nächsten Artikel als beschädigt erfassen">
              <AlertTriangle size={16} /> {damage.on ? 'Schaden: an' : 'Schaden'}
            </button>
          </div>
          {note && (
            <div className={`scan-note ret-note ${note.other ? 'danger' : 'warn'}`} role="alert">
              <AlertTriangle size={16} />
              <span className="grow">
                <b>{note.code}</b> gehörte zu <b>{note.to.contract_no}</b>{note.other ? ` (${customerName(note.to.customer)})` : ''} – zurückgebucht, Vertrag gewechselt. <b>{note.from.contract_no}</b>: {note.left.join(', ')}.
              </span>
              <button type="button" className="btn btn-sm scan-note-go" onClick={() => loadRental(note.from.id)}>Zurück zu {note.from.contract_no}</button>
              <button type="button" className="icon-btn" onClick={() => { setNote(null); refocus(); }} title="Hinweis schließen"><X size={15} /></button>
            </div>
          )}
          {swap && <SwapBar swap={swap} onCancel={toggleSwap} inline />}
          {damage.on && <DamageBar damage={damage} setDamage={setDamage} onScan={onScan} refocus={refocus} inline />}

          {/* Fortschritt nur, solange etwas offen ist – „alles zurück“ sagen dann Kopf und Kasse */}
          {!allBack && (
            <div className="ret-progress">
              <div className="rp-txt"><b>{back} von {items.length}</b> zurück</div>
              <div className="rp-bar"><i style={{ width: `${items.length ? (back / items.length) * 100 : 0}%` }} /></div>
              <button type="button" className="btn btn-soft btn-sm" disabled={busy} onClick={returnAll} title={`Alle ${open.length} offenen Artikel ohne Scan zurücknehmen (F10)`}>
                <CheckCheck size={16} /> Alle zurück <kbd className="kbd">F10</kbd>
              </button>
            </div>
          )}

          <div className="cart-body ig-list scroll-fade fade-b">
            {groups.map((g) => {
              const n = g.items.filter((i) => i.returned_at).length;
              return (
                <section className="ig" key={g.id}>
                  <header className="ig-head">
                    <span className="ig-name">{g.name}</span>
                    {!allBack && <span className={`ig-meta ${n === g.items.length ? 'ok' : ''}`}>{n === g.items.length ? 'alles zurück' : `${n} von ${g.items.length} zurück`}</span>}
                  </header>
                  {g.items.map((i) => (
                    <ItemLine
                      key={i.id}
                      it={i}
                      now={now}
                      busy={busy}
                      flash={flash === i.id}
                      quiet={allBack}
                      closedAt={rental.closed_at}
                      onReturn={(x) => returnOne(x.barcode)}
                      actions={<button type="button" className="il-act" disabled={busy} title="Artikel tauschen – den alten nicht zurückbuchen" onClick={() => startSwap(i)}><Repeat size={14} /> Tausch</button>}
                    />
                  ))}
                </section>
              );
            })}
          </div>
        </section>
      </div>

      <aside className="checkout surface">
        <div className="co-top">
          <span className={`co-label ${next === 'done' ? 'ok' : ''}`}>
            {next === 'done' ? <><Check size={16} strokeWidth={2.6} /> Erledigt</> : atReturn != null ? (atReturn < -0.009 ? 'Guthaben bei Rückgabe jetzt' : SALDO_SOON) : refund ? 'Guthaben Kunde' : due > 0.009 ? 'Saldo offen' : 'Saldo'}
          </span>
          <div className={`co-amount ${atReturn != null || due > 0.009 || refund ? '' : 'zero'}`}>{atReturn != null ? `≈\u00a0${fmtMoney(Math.abs(atReturn))}` : fmtMoney(refund ? -rental.balance : due)}</div>
          {/* „alles bezahlt“ grün wie im Vertrag – gleiche Bedingung: nichts offen, kein Guthaben, keine Verspätung im Anmarsch */}
          <span className={`co-meta ${next === 'done' || (due <= 0.009 && !refund && !lateSoon) ? 'ok' : ''}`}>
            {next === 'done' ? 'Alles zurück und bezahlt'
              : atReturn != null ? LATE_SOON
              : lateSoon ? `${due > 0.009 ? 'zu kassieren' : refund ? 'Guthaben' : 'bisher bezahlt'} · ${LATE_SOON}`
              : due > 0.009 ? (!extra ? 'bei Rückgabe zu kassieren' : extraOnly ? `Nachzahlung für ${extra}` : `inkl. ${extra}`)
              : refund ? 'an den Kunden auszuzahlen'
              : waived === rental.id ? 'alles bezahlt · Verspätung erlassen'
              : 'alles bezahlt'}
          </span>
        </div>

        <div className="co-body scroll-fade">
          <MoneyRows r={rental} onWaive={waiveLate} busy={busy} late={rest} />

          {(due > 0.009 || refund) && (
            <div className="co-sec">
              {/* „Nachzahlung“ nur, wenn allein Zuschläge offen sind (wie der Text oben) – sonst ist es die normale Zahlung inkl. Zuschlag */}
              <div className="co-sec-l">{refund ? 'Erstattung' : extra && extraOnly ? 'Nachzahlung' : 'Zahlung'} · Zahlart</div>
              <PayMethodPicker value={method} onChange={setMethod} />
              {method === 'bar' && due > 0.009 && (
                <>
                  {/* Scan ins Feld (wie im Verleih): Betrag bleibt, der Artikel geht ans Scanfeld der Rückgabe */}
                  <label className="co-field"><span>Gegeben</span><MoneyInput value={given} placeholder="Betrag" onChange={setGiven} onScan={(code) => onScan(code)} /></label>
                  <div className="co-field"><span>Rückgeld</span><b className={`co-change ${change < 0 ? 'bad' : ''}`}>{change == null ? '–' : fmtMoney(change)}</b></div>
                </>
              )}
            </div>
          )}

          {hasDeposit(rental) && (
            <DepositInfo
              r={rental}
              note={!depositOpen ? null : !allBack ? 'Zurück, sobald alle Artikel da sind' : rental.deposit_type === 'bar' && rental.deposit > 0 ? `${fmtMoney(rental.deposit)} bar auszahlen` : `${depositType(rental) || 'Kaution'} aushändigen`}
            />
          )}

          <PaymentList payments={rental.payments} now={now} />
        </div>

        <div className="co-foot">
          {next === 'pay' && <button type="button" className="btn-cta" disabled={busy} onClick={pay}><span>{fmtMoney(due)} kassieren</span><kbd>F9</kbd></button>}
          {next === 'refund' && <button type="button" className="btn-cta" disabled={busy} onClick={payBack}><span>{fmtMoney(-rental.balance)} erstatten</span><kbd>F9</kbd></button>}
          {next === 'deposit' && <button type="button" className="btn-cta" disabled={busy} onClick={depositBack}><span>Kaution zurückgeben</span><kbd>F11</kbd></button>}
          {next === 'done' && <button type="button" className="btn-cta" onClick={reset}><span>Nächster Kunde</span><kbd>F12</kbd></button>}
          {!next && <div className="cta-reason">{open.length === 1 ? 'Noch 1 Artikel offen' : `Noch ${open.length} Artikel offen`} – bitte scannen</div>}
          {next !== 'done' && <button type="button" className="btn btn-next" onClick={leave}>Nächster Kunde <kbd>F12</kbd></button>}
        </div>
      </aside>
    </div>
  );
}

/**
 * Schaden erfassen (nur wenn eingeschaltet): kurzer Hinweis + Felder; am Start zusätzlich „Aus“.
 * Gewohnte Reihenfolge: Vermerk, Gebühr, dann scannen – landet der Scan noch in einem der Felder, behält das Feld seinen
 * Wert und der Artikel wird mit genau diesem Vermerk und dieser Gebühr als Schaden zurückgebucht.
 * Enter von Hand: im Vermerk weiter zur Gebühr, in der Gebühr zurück ins Scanfeld.
 */
function DamageBar({ damage, setDamage, toggle, inline, onScan, refocus }) {
  const guard = useScanGuard();
  const feeKey = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    refocus();
  };
  const noteKey = (e) => {
    const hit = guard(e);
    if (hit) {
      e.preventDefault();
      const d = { ...damage, note: hit.before };
      setDamage(d);
      onScan(hit.code, d);
      return;
    }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    e.currentTarget.closest('.dmg-bar')?.querySelector('.dmg-fee input')?.focus();
  };
  return (
    <div className={`dmg-bar ${inline ? 'inline' : ''}`}>
      <AlertTriangle size={17} />
      <span className="dmg-t">Nächster Scan wird als Schaden erfasst</span>
      <Input placeholder="Was ist kaputt?" aria-label="Was ist kaputt?" value={damage.note} onChange={(e) => setDamage({ ...damage, note: e.target.value })} onKeyDown={noteKey} />
      <MoneyInput className="dmg-fee" placeholder="Gebühr" ariaLabel="Schadensgebühr" value={damage.fee} onChange={(v) => setDamage({ ...damage, fee: v })}
        onScan={(code, before) => onScan(code, { ...damage, fee: before })} onKeyDown={feeKey} />
      {!inline && <button type="button" className="btn btn-soft" onClick={toggle}>Aus</button>}
    </div>
  );
}

/** Tauschen läuft: was als Nächstes zu scannen ist, Preisregel, Abbrechen (auch Esc) */
function SwapBar({ swap, onCancel, inline }) {
  const it = swap.item;
  return (
    <div className={`dmg-bar swap-bar ${inline ? 'inline' : ''}`} role="status">
      <Repeat size={17} />
      <span className="dmg-t">
        {it ? <>Neuen Artikel scannen – ersetzt <b>{it.barcode}</b> {itemText(it)}</> : 'Alten Artikel scannen – er wird getauscht, nicht zurückgebucht'}
      </span>
      <span className="swap-hint">Gleiche Kategorie: Preis bleibt</span>
      <button type="button" className="btn btn-soft" onClick={onCancel}>Abbrechen <kbd className="kbd">Esc</kbd></button>
    </div>
  );
}
