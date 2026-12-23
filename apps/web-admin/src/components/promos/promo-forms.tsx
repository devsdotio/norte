"use client";

import { centavosToPhp, PHASE1_BOGO, phpToCentavos } from "@norte/shared";
import { Ban, Plus, Save } from "lucide-react";
import { useId, useRef, useState, useTransition } from "react";

import {
  createPromoCodeAction,
  disablePromoCodeAction,
  saveCampaignAction,
  setBudgetAction,
  setRulesAction,
  voidVoucherAction,
} from "@/app/(admin)/promos/actions";
import { Button } from "@/components/ui/button";
import { ReasonField } from "@/components/ui/reason-field";
import type { CampaignRow } from "@/lib/admin/promos";
import { manilaDate, parseRulesForm, VOID_REASON_MIN_CHARS, type RulesForm as RulesFormValues } from "@/lib/admin/promo-rows";

const inputClass =
  "h-10 w-full rounded-xl border border-transparent bg-surface-muted px-3 text-sm text-ink shadow-well outline-none " +
  "transition duration-fast placeholder:text-ink-subtle focus:border-info focus:bg-surface-card focus:shadow-none " +
  "focus:ring-4 focus:ring-info/15 aria-[invalid=true]:border-danger";
const labelClass = "mb-1 block text-xs font-semibold text-ink";
const MAX_PERCENT = PHASE1_BOGO.rewards.maxPercentOff;

function useAction() {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // `pending` lags a frame behind the click; the ref stops an Enter-key double submit (two codes, two voids).
  const busy = useRef(false);
  function run(action: () => Promise<{ error?: string; code?: string }>, ok: (code?: string) => string) {
    if (busy.current) return;
    busy.current = true;
    setError(null);
    setDone(null);
    startTransition(async () => {
      try {
        const result = await action();
        if (result.error) setError(result.error);
        else setDone(ok(result.code));
      } finally {
        busy.current = false;
      }
    });
  }
  return { pending, error, done, run };
}

function Feedback({ error, done }: { error: string | null; done: string | null }) {
  return (
    <>
      {done ? (
        <p role="status" className="text-xs font-medium text-success">
          {done}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-xs font-medium text-danger">
          {error}
        </p>
      ) : null}
    </>
  );
}

const pesoNumber = (text: string) => {
  const n = Number.parseFloat(text.replace(/,/g, ""));
  return Number.isFinite(n) && n >= 0 ? n : null;
};
const wholeNumber = (text: string) => (/^\d+$/.test(text.trim()) ? Number.parseInt(text, 10) : null);

/** The month's reward budget (₱). Below what is already promised + spent, the server refuses. */
export function BudgetForm({ month, label, initialCentavos }: { month: string; label: string; initialCentavos: number }) {
  const id = useId();
  const [text, setText] = useState(String(centavosToPhp(initialCentavos)));
  const { pending, error, done, run } = useAction();
  const php = pesoNumber(text);
  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (php != null) run(() => setBudgetAction(month, phpToCentavos(php)), () => "Saved.");
      }}
    >
      <div className="max-w-xs">
        <label htmlFor={`${id}-b`} className={labelClass}>
          {label}
        </label>
        <input id={`${id}-b`} inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)}
          aria-invalid={php == null} className={inputClass} autoComplete="off" />
      </div>
      <div className="flex flex-wrap items-center justify-end gap-3">
        <Feedback error={error} done={done} />
        <Button type="submit" disabled={php == null} loading={pending}>
          <Save aria-hidden />
          Save
        </Button>
      </div>
    </form>
  );
}

/** A new promo code. The server makes the code; a percent needs a running holiday campaign (≤ 50%). */
export function PromoCodeForm({ campaigns }: { campaigns: CampaignRow[] }) {
  const id = useId();
  const [face, setFace] = useState("20");
  const [maxUses, setMaxUses] = useState("100");
  const [days, setDays] = useState("14");
  const [ends, setEnds] = useState("");
  const [newOnly, setNewOnly] = useState(false);
  const [campaignId, setCampaignId] = useState("");
  const [percent, setPercent] = useState("");
  const { pending, error, done, run } = useAction();

  const campaign = campaigns.find((c) => c.id === campaignId) ?? null;
  const facePhp = pesoNumber(face);
  const uses = wholeNumber(maxUses);
  const voucherDays = wholeNumber(days);
  const pct = percent.trim() === "" ? null : wholeNumber(percent);
  const percentProblem =
    pct != null && (!campaign || pct < 1 || pct > Math.min(campaign.maxPercentOff, MAX_PERCENT))
      ? campaign
        ? `This campaign allows 1–${campaign.maxPercentOff}% off.`
        : "Pick a holiday campaign for a percent-off code."
      : null;
  const valid =
    facePhp != null && facePhp >= 1 && uses != null && uses >= 1 && voucherDays != null && voucherDays >= 1 &&
    voucherDays <= 90 && ends !== "" && ends >= manilaDate() && percentProblem == null && (percent.trim() === "" || pct != null);

  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid || facePhp == null || uses == null || voucherDays == null) return;
        run(
          () =>
            createPromoCodeAction({
              faceCentavos: phpToCentavos(facePhp),
              maxUses: uses,
              newCustomersOnly: newOnly,
              endsAt: new Date(`${ends}T23:59:59+08:00`).toISOString(),
              voucherDays,
              campaignId: campaign?.id ?? null,
              percentOff: pct,
            }),
          (code) => `Created ${code}. Share it as written.`,
        );
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`${id}-f`} className={labelClass}>
            {pct != null ? "Up to (₱)" : "Off the delivery fee (₱)"}
          </label>
          <input id={`${id}-f`} inputMode="decimal" value={face} onChange={(e) => setFace(e.target.value)}
            className={inputClass} autoComplete="off" />
        </div>
        <div>
          <label htmlFor={`${id}-u`} className={labelClass}>
            Customers who can use it
          </label>
          <input id={`${id}-u`} inputMode="numeric" value={maxUses} onChange={(e) => setMaxUses(e.target.value)}
            className={inputClass} autoComplete="off" />
        </div>
        <div>
          <label htmlFor={`${id}-e`} className={labelClass}>
            Code works until
          </label>
          <input id={`${id}-e`} type="date" min={manilaDate()} value={ends} onChange={(e) => setEnds(e.target.value)}
            className={inputClass} />
        </div>
        <div>
          <label htmlFor={`${id}-d`} className={labelClass}>
            Voucher lasts (days)
          </label>
          <input id={`${id}-d`} inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)}
            className={inputClass} autoComplete="off" />
        </div>
        <div>
          <label htmlFor={`${id}-c`} className={labelClass}>
            Holiday campaign
          </label>
          <select id={`${id}-c`} value={campaignId} onChange={(e) => setCampaignId(e.target.value)} className={inputClass}>
            <option value="">None</option>
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} (up to {c.maxPercentOff}%)
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-p`} className={labelClass}>
            Percent off (holiday only)
          </label>
          <input id={`${id}-p`} inputMode="numeric" value={percent} placeholder="Blank: a fixed amount"
            onChange={(e) => setPercent(e.target.value)} aria-invalid={percentProblem != null}
            aria-describedby={percentProblem ? `${id}-pp` : undefined} className={inputClass}
            autoComplete="off" />
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm text-ink">
        <input type="checkbox" checked={newOnly} onChange={(e) => setNewOnly(e.target.checked)} />
        New customers only (no delivered order yet; once per phone)
      </label>
      <div className="flex flex-wrap items-center justify-end gap-3">
        {percentProblem ? <p id={`${id}-pp`} className="text-xs text-ink-muted">{percentProblem}</p> : null}
        <Feedback error={error} done={done} />
        <Button type="submit" disabled={!valid} loading={pending}>
          <Plus aria-hidden />
          Create code
        </Button>
      </div>
    </form>
  );
}

/** Turning a code off can't be undone, so it asks once. Vouchers already given from it still work. */
export function DisableCodeButton({ id, code }: { id: string; code: string }) {
  const [confirming, setConfirming] = useState(false);
  const { pending, error, run } = useAction();
  if (!confirming) {
    return (
      <Button size="sm" variant="dangerOutline" onClick={() => setConfirming(true)}>
        <Ban aria-hidden />
        Turn off
      </Button>
    );
  }
  return (
    <div className="flex flex-col items-end gap-1.5">
      <p className="max-w-56 text-right text-xs text-ink-muted">
        Turn off {code} for good? Vouchers already given still work.
      </p>
      <div className="flex gap-2">
        <Button size="sm" variant="quiet" onClick={() => setConfirming(false)} disabled={pending}>
          Keep
        </Button>
        <Button size="sm" variant="danger" loading={pending} onClick={() => run(() => disablePromoCodeAction(id), () => "")}>
          Turn off
        </Button>
      </div>
      <Feedback error={error} done={null} />
    </div>
  );
}

/** Void one unused voucher; the reason is stored with who did it. */
export function VoidVoucherControl({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const { pending, error, run } = useAction();
  const ok = reason.trim().length >= VOID_REASON_MIN_CHARS;
  if (!open) {
    return (
      <Button size="sm" variant="dangerOutline" onClick={() => setOpen(true)}>
        Void
      </Button>
    );
  }
  return (
    <div className="flex w-56 flex-col items-end gap-1.5">
      <ReasonField value={reason} onChange={setReason} label="Reason for voiding this voucher"
        placeholder="Why is it voided?" minChars={VOID_REASON_MIN_CHARS} rows={2} />
      <div className="flex gap-2">
        <Button size="sm" variant="quiet" onClick={() => setOpen(false)} disabled={pending}>
          Keep
        </Button>
        <Button size="sm" variant="danger" disabled={!ok} loading={pending}
          onClick={() => run(() => voidVoucherAction(id, reason.trim()), () => "")}>
          Void voucher
        </Button>
      </div>
      <Feedback error={error} done={null} />
    </div>
  );
}

/** Holiday campaign dates and the most it may give off (≤ 50%). */
export function CampaignForm() {
  const id = useId();
  const [name, setName] = useState("");
  const [starts, setStarts] = useState("");
  const [ends, setEnds] = useState("");
  const [pct, setPct] = useState("50");
  const { pending, error, done, run } = useAction();
  const max = wholeNumber(pct);
  const valid = name.trim().length >= 2 && starts !== "" && ends !== "" && ends >= starts && max != null && max >= 1 &&
    max <= MAX_PERCENT;
  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid || max == null) return;
        run(
          () =>
            saveCampaignAction({
              id: null,
              name: name.trim(),
              startsAt: new Date(`${starts}T00:00:00+08:00`).toISOString(),
              endsAt: new Date(`${ends}T23:59:59+08:00`).toISOString(),
              maxPercentOff: max,
            }),
          () => "Campaign saved.",
        );
      }}
    >
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="sm:col-span-2">
          <label htmlFor={`${id}-n`} className={labelClass}>Name</label>
          <input id={`${id}-n`} value={name} placeholder="Pasko 2026" onChange={(e) => setName(e.target.value)}
            className={inputClass} autoComplete="off" />
        </div>
        <div>
          <label htmlFor={`${id}-s`} className={labelClass}>Starts</label>
          <input id={`${id}-s`} type="date" min={manilaDate()} value={starts} onChange={(e) => setStarts(e.target.value)} className={inputClass} />
        </div>
        <div>
          <label htmlFor={`${id}-e`} className={labelClass}>Ends</label>
          <input id={`${id}-e`} type="date" min={starts || manilaDate()} value={ends} onChange={(e) => setEnds(e.target.value)}
            className={inputClass} />
        </div>
        <div>
          <label htmlFor={`${id}-p`} className={labelClass}>Most % off</label>
          <input id={`${id}-p`} inputMode="numeric" value={pct} onChange={(e) => setPct(e.target.value)}
            aria-invalid={max == null || max > MAX_PERCENT}
            aria-describedby={max != null && max > MAX_PERCENT ? `${id}-pm` : undefined} className={inputClass} autoComplete="off" />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-3">
        {max != null && max > MAX_PERCENT ? (
          <p id={`${id}-pm`} className="text-xs text-ink-muted">A holiday campaign can give at most {MAX_PERCENT}% off.</p>
        ) : null}
        <Feedback error={error} done={done} />
        <Button type="submit" disabled={!valid} loading={pending}>
          <Save aria-hidden />
          Save campaign
        </Button>
      </div>
    </form>
  );
}

const RULE_INPUTS: [keyof RulesFormValues, string][] = [
  ["welcomeFacePhp", "Welcome amount (₱)"],
  ["welcomeCount", "Welcome vouchers"],
  ["welcomeDays", "Welcome lasts (days)"],
  ["comeBackFacePhp", "Come-back amount (₱)"],
  ["comeBackDays", "Come-back lasts (days)"],
  ["everyTenthCapPhp", "Every 10th: most off (₱)"],
  ["everyTenthDays", "Every 10th lasts (days)"],
  ["minGoodsPhp", "Smallest Pabili that counts (₱)"],
  ["pairDailyLimit", "Counted per customer–rider pair a day"],
  ["riderDailyCountedLimit", "Counted per rider a day"],
  ["promoTriesPerHour", "Wrong codes per hour"],
];

/** The zone's voucher rules. A save adds a new rules row; vouchers already given keep their amounts. */
export function RewardRulesForm({ zoneId, initial }: { zoneId: string; initial: RulesFormValues }) {
  const id = useId();
  const [values, setValues] = useState(initial);
  const { pending, error, done, run } = useAction();
  const parsed = parseRulesForm(values);
  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (parsed.rules) run(() => setRulesAction(zoneId, values), () => "Rules saved. New vouchers use them.");
      }}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        {RULE_INPUTS.map(([key, label]) => (
          <div key={key}>
            <label htmlFor={`${id}-${key}`} className={labelClass}>
              {label}
            </label>
            <input id={`${id}-${key}`} inputMode={label.includes("₱") ? "decimal" : "numeric"} value={values[key]}
              onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))} className={inputClass}
              autoComplete="off" />
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-3">
        {parsed.error ? <p role="status" className="text-xs text-ink-muted">{parsed.error}</p> : null}
        <Feedback error={error} done={done} />
        <Button type="submit" disabled={parsed.rules == null} loading={pending}>
          <Save aria-hidden />
          Save rules
        </Button>
      </div>
    </form>
  );
}
