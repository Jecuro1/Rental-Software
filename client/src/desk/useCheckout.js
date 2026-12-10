/**
 * Kassieren am Hauptbildschirm – SPEC §6.2 (Dialogzustand: Plan + Auswahl) und §6.3 (Ausführung runCheckout mit Ref-Sperre
 * checkoutRef, Teilfehler-Protokoll, Netzfehler-Nachprüfung, Druck in ein vorab geöffnetes Fenster).
 * Rechenregeln und Schrittfolge stehen rein in desk/checkout.js; hier nur Abfolge, Rückfragen und API-Aufrufe. Ohne JSX –
 * der Dialog selbst (Zeilen, Umschalter, eigener F9-Handler, Protokoll „Kassieren unvollständig“) ist Oberfläche (Schritt 7).
 *
 * Parameter:
 *   draft         useRentalDraft (neuer Verleih: s, totals, days, preflight, reservationOk, syncCustomer, showSynced, reset …)
 *   devices       useOpenDevices (Altverträge: list, sRef, put, load, clear, snapshot)
 *   cust          useDeskCustomer (Band: loaded, isNew, changedOf, createCustomer, saveCustomer, reset)
 *   lateRest      Map id → rest|null (useLateSoonMany) – Warnzeile „Verspätung kommt bei Rückgabe dazu“ und payEarly-Rückfrage
 *   walkin        Laufkunde (§1.7: nur Karte/Bar, kein Kundenstamm)
 *   focusScan     Fokus zurück ins Scanfeld
 *   onDone        ({ customer, walkin, rentalId, contractNo, text, foreignLeft }) nach vollem Erfolg (foreignLeft: fremde Verleihe
 *                 mit offenem Geld, die mit dem Leeren aus dem Blick gehen – die Oberfläche meldet sie) – Schirm geht in den Leerzustand (G9),
 *                 die Oberfläche bietet „Wieder öffnen“ an
 *   onPartial     (bericht) bei Teilfehler statt des eigenen Neuladens – die Oberfläche lädt Kunde + Verträge (Schirm bleibt beim
 *                 Kunden, auch wenn der Entwurf schon gespeichert und geleert ist)
 *   onConflict    (fehler) bei 409 „bereits verliehen“ aus POST /rentals – betroffene Zeile markieren (§7.5)
 *   askOpenWanted (liste) → Promise<'keep'|'drop'|null> – eigene Rückfrage; ohne Angabe confirm mit drei Knöpfen
 *   askWalkin     () → Promise<bool> – „Als Laufkunde verbuchen?“ (§1.7), true = Laufkunde ist jetzt Kunde des Entwurfs
 */
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { fmtMoney } from '../lib/format.js';
import { rentalPayload } from '../lib/rental/money.js';
import { freshCustomer } from '../lib/rental/useRentalDraft.jsx';
import { useToast, useConfirm } from '../components/ui.jsx';
import {
  buildCheckout, initialSelection, resolveSelection, withMethod, withOld, withDeposit, cashMath, needsPrint, stepsFor, staleIds, planMatches,
  printTarget, logLine, resultText, openWantedList, restReservationBody, lostRentalCandidate, sameItems, stepBooked, METHOD_KEY, STORED_METHODS,
  NOTHING, changedRows, carrySelection
} from './checkout.js';
import { pendingList, leftBehindText } from './contracts.js';

const EPS = 0.009;
const tick = () => new Promise((r) => setTimeout(r, 0));
const PRINT_WINDOW = 'alpinrent-print';
/** so lange ist der Knopf nach einer Änderung im offenen Dialog gesperrt (§7.5: nicht auf altem Stand kassieren) */
const LOCK_MS = 1000;
const storedMethod = () => {
  try {
    return localStorage.getItem(METHOD_KEY);
  } catch {
    return null;
  }
};

/** Neuer Verleih des Entwurfs für buildCheckout (null ohne Positionen) */
export function draftForPlan(d) {
  const items = (d?.s?.persons || []).flatMap((p) => p.items);
  return items.length ? { items, totals: d.totals, days: d.days, deposit: d.s.deposit, notes: d.s.notes } : null;
}

export function useCheckout({ draft, devices, cust, lateRest, walkin = false, focusScan, onDone, onPartial, onConflict, askOpenWanted, askWalkin } = {}) {
  const toast = useToast();
  const confirm = useConfirm();
  // neuester Stand für die Zeit nach einem await (Kunde angelegt → Entwurf hat neu gerechnet)
  const live = useRef({});
  live.current = { draft, devices, cust, lateRest, walkin };
  const checkoutRef = useRef(false);
  const [dialog, setDialog] = useState(null); // { plan, sel }
  const dialogRef = useRef(null);
  dialogRef.current = dialog;
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState(null); // Teilfehler: { lines, newId, paidIds, customer }
  const [changed, setChanged] = useState(() => new Set()); // Zeilen „geändert – neu geladen“ (§7.5)
  const [locked, setLocked] = useState(false);
  const lockRef = useRef(0);
  const lockTimer = useRef(null);
  useEffect(() => () => clearTimeout(lockTimer.current), []);

  // angezeigte Altverträge (§3.2) – fremde Verträge (foreignTouched) kommen nie in den Plan
  const shownOf = (v) => (v?.shown ? v.shown.map((x) => x.rental) : v?.list || []);
  const planNow = () => {
    const l = live.current;
    return buildCheckout({ contracts: shownOf(l.devices), draft: draftForPlan(l.draft), lateRest: l.lateRest, waived: l.devices?.waived, walkin: l.walkin });
  };

  /**
   * Plan bei offenem Dialog neu bauen (§7.5 Live-Änderung an einem Vertrag, „Erlassen“, Verspätungsschätzung): Auswahl
   * übertragen, geänderte Zeilen markieren und den Knopf kurz sperren. Ohne Änderung bleibt alles, wie es ist.
   */
  const refresh = () => {
    const cur = dialogRef.current;
    if (!cur || checkoutRef.current) return;
    const plan = planNow();
    const diff = changedRows(cur.plan, plan);
    const sameWarn = plan.old.every((o) => cur.plan.old.find((x) => x.id === o.id)?.lateComing === o.lateComing);
    if (!diff.size && sameWarn) return;
    if (plan.empty) {
      dialogRef.current = null;
      setDialog(null);
      toast.info(NOTHING);
      focusScan?.();
      return;
    }
    const next = { plan, sel: carrySelection(cur.plan, cur.sel, plan) };
    dialogRef.current = next;
    setDialog(next);
    if (!diff.size) return;
    setChanged(diff);
    lockRef.current = Date.now() + LOCK_MS;
    setLocked(true);
    clearTimeout(lockTimer.current);
    lockTimer.current = setTimeout(() => {
      setLocked(false);
      setChanged(new Set());
    }, LOCK_MS + 20);
  };
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  // Verträge des Vorgangs haben sich geändert (Live, eigene Aktion wie „Erlassen“) → Plan neu, solange der Dialog offen ist
  const shownKey = devices?.shown || devices?.list;
  const lateKey = lateRest;
  useEffect(() => {
    if (dialogRef.current) refreshRef.current();
  }, [shownKey, lateKey]);

  /**
   * F9 / Knopf „Kassieren“: Plan bauen und Dialog öffnen. Nichts zu kassieren → Toast. Kommt für offene Altpositionen noch
   * Verspätung dazu, erst die Rückfrage „Teilbetrag jetzt kassieren?“ (Fokus „Weiter scannen“, wie Rückgabe payEarly).
   * opts.ask = false: ohne Rückfrage (Dialog mit neuem Plan wieder öffnen).
   */
  const open = async ({ ask = true } = {}) => {
    if (checkoutRef.current) return null;
    const plan = planNow();
    if (plan.empty) {
      toast.info(NOTHING);
      focusScan?.();
      return null;
    }
    const early = plan.old.filter((o) => o.kind === 'pay' && o.lateComing);
    if (ask && early.length) {
      const n = early.reduce((t, o) => t + (live.current.devices?.list || []).filter((r) => r.id === o.id).flatMap((r) => (r.items || []).filter((i) => !i.returned_at)).length, 0);
      const ok = await confirm({
        title: 'Teilbetrag jetzt kassieren?',
        message: `Für ${n === 1 ? 'den offenen Artikel' : `die ${n} offenen Artikel`} kommt bei Rückgabe noch Verspätung dazu (${early.map((o) => o.contract_no).join(', ')}).`,
        ok: 'Trotzdem kassieren',
        cancel: 'Weiter scannen',
        focusCancel: true
      });
      if (!ok) {
        focusScan?.();
        return null;
      }
    }
    const next = { plan, sel: initialSelection(plan, storedMethod()) };
    dialogRef.current = next;
    setChanged(new Set());
    setDialog(next);
    return next;
  };

  const close = () => {
    if (checkoutRef.current) return;
    dialogRef.current = null;
    setDialog(null);
    focusScan?.();
  };

  /** Auswahl ändern: fn(plan, sel) → sel (z. B. (p, s) => withMethod(p, s, 'bar')) */
  const update = (fn) => {
    const cur = dialogRef.current;
    if (!cur || checkoutRef.current) return;
    const next = { ...cur, sel: fn(cur.plan, cur.sel) };
    dialogRef.current = next;
    setDialog(next);
  };
  const chooseMethod = (m) => update((p, s) => withMethod(p, s, m));
  const toggleOld = (id, on) => update((p, s) => withOld(p, s, id, on));
  const chooseDeposit = (id, v) => update((p, s) => withDeposit(p, s, id, v));
  const setSel = (patch) => update((p, s) => resolveSelection(p, { ...s, ...patch }));

  /** Rückfrage „Reservierung nicht vollständig abgeholt“ (Standard): 'keep' | 'drop' | null */
  const askWanted = async (list) => {
    const v = await confirm({
      title: 'Reservierung nicht vollständig abgeholt',
      message: `${list.length} reservierte${list.length === 1 ? 'r Platz' : ' Plätze'} ohne Artikel: ${list.join(', ')}`,
      ok: 'Rest als neue Reservierung behalten',
      alt: 'Plätze streichen',
      cancel: 'Zurück',
      focusCancel: true
    });
    return v === true ? 'keep' : v === 'alt' ? 'drop' : null;
  };

  /** Druckfenster synchron im Klick öffnen (Popup-Blocker nach await) */
  const openWindow = () => {
    try {
      return window.open('', PRINT_WINDOW, 'width=900,height=1000');
    } catch {
      return null;
    }
  };
  const sendPrint = (w, target) => {
    if (!target) {
      w?.close();
      return;
    }
    if (w && !w.closed) w.location.href = target;
    else if (!window.open(target, PRINT_WINDOW, 'width=900,height=1000')) toast.warn('Druckfenster wurde blockiert – bitte Popups für AlpinRent erlauben');
  };

  /**
   * Ausführung §6.3. Ergebnis: { ok: true, … } | { partial: true, lines } | null (abgebrochen, nichts gebucht).
   * Muss synchron aus dem Klick/Tastendruck aufgerufen werden (Druckfenster).
   */
  const run = async () => {
    if (checkoutRef.current) return null;
    const cur = dialogRef.current;
    if (!cur) return null;
    if (Date.now() < lockRef.current) return null; // eben geändert – erst ansehen (§7.5)
    checkoutRef.current = true;
    setBusy(true);
    const { plan, sel } = cur;
    let w = needsPrint(plan, sel) ? openWindow() : null;
    const abort = (closeDialog = false) => {
      w?.close();
      w = null;
      if (closeDialog) {
        dialogRef.current = null;
        setDialog(null);
      }
      return null;
    };
    const cash = cashMath(plan, sel);
    const l0 = live.current;
    // fremde Verleihe (Fall d) vor dem Buchen merken: sobald der neue Verleih gespeichert ist, leert der Schirm die Geräte
    const foreign0 = l0.devices?.sRef?.current?.foreignTouched;
    let who = l0.draft.s.customer || l0.cust?.loaded || null;
    try {
      /* 1. Vorprüfungen ohne Buchung */
      let keepRest = false;
      if (plan.newRental) {
        const d = l0.draft;
        const newCustomer = !l0.walkin && !l0.cust?.loaded && !!l0.cust?.isNew;
        if (!d.s.customer && !newCustomer && askWalkin) {
          if (!(await askWalkin())) return abort();
          await tick();
        }
        if (!(await live.current.draft.preflight({ newCustomer, server: false }))) return abort(true);
        const d1 = live.current.draft;
        if (d1.s.reservation && d1.openWanted > 0) {
          const v = await (askOpenWanted || askWanted)(openWantedList(d1.s.persons, (p, i) => d1.nameOf?.(p) || p.name || `Person ${i + 1}`));
          if (!v) return abort();
          keepRest = v === 'keep';
        }
        // Laufkunde zahlt sofort (§1.7): nie ein Teilbetrag (der Rest bliebe unsichtbar auf dem anonymen Konto)
        if (plan.walkin && (cash.later || cash.payNew < plan.newRental.toPay - EPS)) {
          toast.error('Laufkunde zahlt sofort – bitte den vollen Betrag mit Karte oder Bar kassieren');
          return abort();
        }
        if (cash.over > EPS) {
          const asCredit = await confirm({
            title: 'Mehr als zu zahlen',
            message: `Eingetragen sind ${fmtMoney(cash.payNew)}, zu zahlen ${fmtMoney(plan.newRental.toPay)}. Die ${fmtMoney(cash.over)} mehr als Guthaben des Kunden buchen?`,
            ok: 'Als Guthaben buchen',
            cancel: `Auf ${fmtMoney(plan.newRental.toPay)} korrigieren`,
            danger: true
          });
          if (!asCredit) {
            abort();
            checkoutRef.current = false;
            setSel({ payNew: null });
            return null;
          }
        }
      }

      /* 2. Kunde speichern (Neukunde anlegen bzw. geänderte Felder) */
      const c0 = live.current.cust;
      if (!l0.walkin && c0) {
        if (!c0.loaded && c0.isNew) {
          const r = await c0.createCustomer();
          if (!r) return abort();
          if (r.adopted) {
            toast.warn(`Bestehender Kunde ${r.customer.customer_no} übernommen – Angaben prüfen, dann erneut kassieren`);
            return abort(true);
          }
        } else if (c0.loaded && c0.changedOf().length) {
          if (!(await c0.saveCustomer())) return abort();
        }
        await tick();
      }
      // Kunde des Vorgangs (nach dem Anlegen): Entwurf und Kundenband werden beim Speichern geleert
      who = live.current.draft.s.customer || live.current.cust?.loaded || who;
      if (plan.newRental) {
        const d = live.current.draft;
        const c = d.s.customer;
        if (!c) {
          toast.error('Bitte zuerst einen Kunden wählen');
          return abort(true);
        }
        if (!l0.walkin) {
          const synced = await freshCustomer(c.id).then(d.syncCustomer, () => null);
          if (synced) {
            d.showSynced(synced);
            focusScan?.();
            return abort(true);
          }
        }
        /* 2a. Plan-Prüfung */
        await tick();
        const d2 = live.current.draft;
        const ids = d2.s.persons.flatMap((p) => p.items).map((i) => i.id);
        if (!planMatches(plan, d2.totals, ids)) {
          toast.warn('Betrag hat sich geändert – bitte prüfen');
          abort(true);
          checkoutRef.current = false;
          await open({ ask: false });
          return null;
        }
        /* 3. Reservierung beim Server nachprüfen */
        if (d2.s.reservation && !(await d2.reservationOk())) {
          focusScan?.();
          return abort(true);
        }
      }

      /* 4.–7. Buchen */
      const steps = stepsFor(plan, sel, { keepRest });
      const log = [];
      const before = new Map();
      let newId = null;
      let contractNo = null;
      const paidIds = [];
      const depositsBack = [];
      const extra = [];
      let failed = false;
      let rest = null; // { reservation, persons, customerId } für die Restreservierung (vor dem Leeren des Entwurfs)
      const devs = () => live.current.devices;

      for (const step of steps) {
        if (step.kind === 'stale') {
          const fresh = await Promise.all(step.ids.map((id) => api.get(`/rentals/${id}`).catch((e) => (e?.status === 404 ? null : Promise.reject(e)))));
          const byId = new Map(step.ids.map((id, i) => [id, fresh[i]]));
          const bad = staleIds(plan, step.ids, byId);
          if (bad.length) {
            for (const r of fresh) if (r) devs()?.put(r);
            toast.error('Saldo hat sich geändert (andere Kasse) – nichts gebucht, bitte prüfen');
            return abort(true);
          }
          for (const [id, r] of byId) before.set(id, r);
        } else if (step.kind === 'rental') {
          const d = live.current.draft;
          const body = { ...rentalPayload(d.s, d.totals), payment: step.payment };
          const articleIds = d.s.persons.flatMap((p) => p.items).map((i) => i.id);
          rest = { reservation: d.s.reservation, persons: d.s.persons, customerId: d.s.customer.id };
          let r = null;
          let checked = false;
          try {
            r = await api.post('/rentals', body);
          } catch (e) {
            if (e?.status === 0) {
              // Netzfehler: wurde trotzdem gespeichert?
              try {
                const rows = await api.get('/rentals', { filter: 'open', q: d.s.customer.last_name || d.s.customer.first_name || '', limit: 200 });
                const id = lostRentalCandidate(rows, { customerId: body.customer_id, start: body.start_at, count: articleIds.length, knownIds: (devs()?.list || []).map((x) => x.id) });
                const found = id ? await api.get(`/rentals/${id}`) : null;
                if (found && sameItems(found, articleIds)) {
                  r = found;
                  checked = true;
                }
              } catch {
                /* weiter unten gemeldet */
              }
              if (!r) {
                toast.error('Verbindung unterbrochen – nicht sicher gespeichert, bitte unter Verleihe prüfen');
                return abort();
              }
            } else {
              if (e?.status === 409) onConflict?.(e);
              toast.error(e);
              return abort();
            }
          }
          newId = r.id;
          contractNo = r.contract_no;
          log.push({ kind: 'rental', ok: true, contract_no: r.contract_no, checked });
          // Entwurf ist gespeichert – sofort leeren (auch wenn ein späterer Schritt scheitert)
          await live.current.draft.reset(false);
        } else if (step.kind === 'restReservation') {
          if (!rest?.reservation) continue;
          const body = restReservationBody({ customerId: rest.customerId, reservation: rest.reservation, persons: rest.persons, contractNo });
          if (!body.lines.length) continue;
          try {
            let res;
            try {
              res = await api.post('/reservations', body);
            } catch (e) {
              if (e?.status !== 409) throw e;
              const force = await confirm({
                title: 'Rest nicht ausreichend verfügbar',
                message: `Für den Rest aus ${rest.reservation.reservation_no} sind nicht genug Artikel frei. Trotzdem reservieren?`,
                ok: 'Trotzdem reservieren',
                cancel: 'Nicht reservieren',
                focusCancel: true
              });
              res = force ? await api.post('/reservations', { ...body, force: true }) : null;
            }
            if (res) {
              log.push({ kind: 'restReservation', ok: true, contract_no: res.reservation_no });
              extra.push(`Rest als ${res.reservation_no} reserviert`);
            }
          } catch (e) {
            log.push({ kind: 'restReservation', ok: false, contract_no: 'Restreservierung', error: e?.message || String(e) });
            failed = true;
            break;
          }
        } else if (step.kind === 'pay' || step.kind === 'deposit') {
          const url = step.kind === 'pay' ? `/rentals/${step.id}/pay` : `/rentals/${step.id}/deposit-return`;
          let r = null;
          let checked = false;
          try {
            r = step.kind === 'pay' ? await api.post(url, { amount: step.amount, method: step.method }) : await api.post(url);
          } catch (e) {
            if (e?.status === 0) {
              const after = await api.get(`/rentals/${step.id}`).catch(() => null);
              if (stepBooked(step, before.get(step.id), after)) {
                r = after;
                checked = true;
              }
            }
            if (!r) {
              log.push({ kind: step.kind, ok: false, contract_no: step.contract_no, amount: step.amount, error: e?.message || String(e) });
              failed = true;
              break;
            }
          }
          devs()?.put(r, { touch: true });
          log.push({ kind: step.kind, ok: true, contract_no: step.contract_no, amount: step.amount, checked });
          if (step.kind === 'pay') paidIds.push(step.id);
          else depositsBack.push(step.contract_no);
        }
      }

      /* 8. Druck (nur gelungene Schritte) */
      sendPrint(w, printTarget({ newId, paidIds, contract: !!sel.printContract, invoice: !!sel.printInvoice }));
      w = null;
      if (STORED_METHODS.includes(sel.method)) {
        try {
          localStorage.setItem(METHOD_KEY, sel.method);
        } catch {
          /* privater Modus: Vorgabe nur für diese Sitzung */
        }
      }
      dialogRef.current = null;
      setDialog(null);
      const customer = who || live.current.draft.s.customer || live.current.cust?.loaded || null;

      if (failed) {
        /* Teilfehler: stoppen, Kunde + Verträge neu laden, Protokoll zeigen */
        const lines = log.map(logLine);
        const rep = { lines, newId, paidIds, customer, walkin: l0.walkin };
        if (onPartial) onPartial(rep);
        else if (customer) {
          const snap = devs()?.snapshot?.() || {};
          devs()?.load(customer, {
            walkin: l0.walkin,
            restore: { ...snap, touched: [...(snap.touched || []), ...paidIds, ...(newId ? [newId] : [])] }
          });
        }
        setReport(rep);
        return { partial: true, ...rep };
      }

      /* 9. Erfolg → Leerzustand */
      const paidAll = cash.oldPaid.length === paidIds.length;
      const text = [
        resultText({
          contractNo,
          zuZahlen: paidAll ? cash.zuZahlen : 0,
          later: cash.later,
          depositsBack,
          depositsKept: plan.deposits.filter((x) => sel.deposits?.[x.id] !== 'back').map((x) => x.contract_no)
        }),
        ...extra
      ].join(' · ');
      // Fremde Verleihe mit offenem Geld (Fall d, Q15: dort wird kassiert) gehen mit dem Leeren aus dem Blick – die Oberfläche
      // meldet sie wie beim Schließen je Verleih (leftBehind, mit „Zu <Name> wechseln“)
      const foreignLeft = pendingList({ foreignTouched: foreign0 });
      if (!onDone) {
        toast(text, 6000); // sonst zeigt die Oberfläche den Text (mit „Wieder öffnen“)
        foreignLeft.forEach((r) => toast.warn(leftBehindText(r)));
      }
      devs()?.clear();
      live.current.cust?.reset();
      const result = { ok: true, customer, walkin: l0.walkin, rentalId: newId, contractNo, paidIds, text, foreignLeft };
      onDone?.(result);
      return result;
    } catch (e) {
      toast.error(e);
      abort();
      return null;
    } finally {
      checkoutRef.current = false;
      setBusy(false);
    }
  };

  /** Knöpfe im Protokoll „Kassieren unvollständig“ (öffnen synchron im Klick ein neues Fenster) */
  const printContract = () => report?.newId && window.open(printTarget({ newId: report.newId }), '_blank', 'width=900,height=1000');
  const printReceipts = () => report?.paidIds?.length && window.open(printTarget({ paidIds: report.paidIds }), '_blank', 'width=900,height=1000');
  const closeReport = () => {
    setReport(null);
    focusScan?.();
  };

  const cash = dialog ? cashMath(dialog.plan, dialog.sel) : null;
  return {
    dialog,
    plan: dialog?.plan || null,
    sel: dialog?.sel || null,
    cash,
    busy,
    running: checkoutRef,
    report,
    changed,
    locked,
    refresh,
    open,
    close,
    update,
    chooseMethod,
    toggleOld,
    chooseDeposit,
    setSel,
    run,
    printContract,
    printReceipts,
    closeReport
  };
}
