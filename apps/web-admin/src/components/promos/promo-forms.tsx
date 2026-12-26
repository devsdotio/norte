"use client";

import { centavosToPhp, PHASE1_BOGO, phpToCentavos } from "@norte/shared";
import { Ban, PartyPopper, Pencil, PiggyBank, Plus, Power, SlidersHorizontal, TicketPercent } from "lucide-react";
import { useId, useState } from "react";

import {
  createPromoCodeAction,
  disablePromoCodeAction,
  saveCampaignAction,
  setBudgetAction,
  setRulesAction,
  voidVoucherAction,
} from "@/app/(admin)/promos/actions";
import { Button } from "@/components/ui/button";
import { inputClass, labelClass } from "@/components/ui/field";
import { FormDialog } from "@/components/ui/modal";
import { ReasonField } from "@/components/ui/reason-field";
import type { CampaignRow } from "@/lib/admin/promos";
import {
  manilaDate,
  parseRulesForm,
  RULE_LABELS,
  VOID_REASON_MIN_CHARS,
  type RulesForm as RulesFormValues,
} from "@/lib/admin/promo-rows";

const MAX_PERCENT = PHASE1_BOGO.rewards.maxPercentOff;

const pesoNumber = (text: string) => {
  const n = Number.parseFloat(text.replace(/,/g, ""));
  return Number.isFinite(n) && n >= 0 ? n : null;
};
const wholeNumber = (text: string) => (/^\d+$/.test(text.trim()) ? Number.parseInt(text, 10) : null);

type BudgetProps = { month: string; monthName: string; initialCentavos: number };

/** Change one month's reward budget. Below what is already promised + spent, the server refuses. */
export function BudgetControl(props: BudgetProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" aria-label={`Edit the budget for ${props.monthName}`} onClick={() => setOpen(true)}>
        <Pencil aria-hidden />
        Edit
      </Button>
      {open ? <BudgetDialog {...props} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function BudgetDialog({ month, monthName, initialCentavos, onClose }: BudgetProps & { onClose: () => void }) {
  const id = useId();
  const [text, setText] = useState(String(centavosToPhp(initialCentavos)));
  const php = pesoNumber(text);
  return (
    <FormDialog
      icon={<PiggyBank />}
      title={`Budget for ${monthName}`}
      description="It can't go below what is already promised and spent."
      submitLabel="Save"
      canSubmit={php != null}
      action={async () => (php == null ? { error: "Enter the budget in pesos." } : setBudgetAction(month, phpToCentavos(php)))}
      success={`Budget for ${monthName} saved.`}
      onClose={onClose}
    >
      <label htmlFor={`${id}-b`} className={labelClass}>
        Budget (₱)
      </label>
      <input id={`${id}-b`} inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)}
        aria-invalid={php == null} className={inputClass} autoComplete="off" />
    </FormDialog>
  );
}

/** A new promo code. The server makes the code; a percent needs a running holiday campaign (≤ 50%). */
export function NewCodeControl({ campaigns }: { campaigns: CampaignRow[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <Plus aria-hidden />
        New code
      </Button>
      {open ? <CodeDialog campaigns={campaigns} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function CodeDialog({ campaigns, onClose }: { campaigns: CampaignRow[]; onClose: () => void }) {
  const id = useId();
  const [face, setFace] = useState("20");
  const [maxUses, setMaxUses] = useState("100");
  const [days, setDays] = useState("14");
  const [ends, setEnds] = useState("");
  const [newOnly, setNewOnly] = useState(false);
  const [campaignId, setCampaignId] = useState("");
  const [percent, setPercent] = useState("");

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
    <FormDialog
      size="lg"
      icon={<TicketPercent />}
      title="New promo code"
      description="Norte makes the code. Each customer can use it once."
      submitLabel="Create code"
      canSubmit={valid}
      problem={percentProblem}
      action={async () => {
        if (!valid || facePhp == null || uses == null || voucherDays == null) return { error: "Check the fields first." };
        return createPromoCodeAction({
          faceCentavos: phpToCentavos(facePhp),
          maxUses: uses,
          newCustomersOnly: newOnly,
          endsAt: new Date(`${ends}T23:59:59+08:00`).toISOString(),
          voucherDays,
          campaignId: campaign?.id ?? null,
          percentOff: pct,
        });
      }}
      success={(result) => `Created ${result.code}. Share it as written.`}
      onClose={onClose}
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
            className={inputClass} autoComplete="off" />
        </div>
      </div>
      <label className="mt-4 flex items-center gap-2 text-sm text-ink">
        <input type="checkbox" checked={newOnly} onChange={(e) => setNewOnly(e.target.checked)} />
        New customers only (no delivered order yet; once per phone)
      </label>
    </FormDialog>
  );
}

/** Turning a code off can't be undone, so it asks once. Vouchers already given from it still work. */
export function DisableCodeButton({ id, code }: { id: string; code: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="dangerOutline" onClick={() => setOpen(true)}>
        <Ban aria-hidden />
        Turn off
      </Button>
      {open ? (
        <FormDialog
          icon={<Power />}
          title={`Turn off ${code} for good?`}
          description="Nobody else can use it. Vouchers already given still work."
          submitLabel="Turn off"
          tone="danger"
          action={() => disablePromoCodeAction(id)}
          success={`${code} is off.`}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

type VoidProps = { id: string; summary: string };

/** Void one unused voucher; the reason is stored with who did it. */
export function VoidVoucherControl(props: VoidProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="dangerOutline" onClick={() => setOpen(true)}>
        <Ban aria-hidden />
        Void
      </Button>
      {open ? <VoidDialog {...props} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function VoidDialog({ id, summary, onClose }: VoidProps & { onClose: () => void }) {
  const [reason, setReason] = useState("");
  return (
    <FormDialog
      icon={<Ban />}
      title="Void this voucher?"
      description={
        <>
          <span className="font-semibold text-ink">{summary}</span>
          <br />
          The customer can&apos;t use it any more.
        </>
      }
      submitLabel="Void voucher"
      tone="danger"
      canSubmit={reason.trim().length >= VOID_REASON_MIN_CHARS}
      action={() => voidVoucherAction(id, reason.trim())}
      success="Voucher voided."
      onClose={onClose}
    >
      <ReasonField value={reason} onChange={setReason} label="Reason for voiding this voucher"
        placeholder="Why is it voided?" minChars={VOID_REASON_MIN_CHARS} />
    </FormDialog>
  );
}

/** Holiday campaign dates and the most it may give off (≤ 50%). */
export function NewCampaignControl() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <Plus aria-hidden />
        New campaign
      </Button>
      {open ? <CampaignDialog onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function CampaignDialog({ onClose }: { onClose: () => void }) {
  const id = useId();
  const [name, setName] = useState("");
  const [starts, setStarts] = useState("");
  const [ends, setEnds] = useState("");
  const [pct, setPct] = useState("50");
  const max = wholeNumber(pct);
  const valid = name.trim().length >= 2 && starts !== "" && ends !== "" && ends >= starts && max != null && max >= 1 &&
    max <= MAX_PERCENT;
  return (
    <FormDialog
      icon={<PartyPopper />}
      title="New holiday campaign"
      description="While it runs, promo codes may give a percent off."
      submitLabel="Save campaign"
      canSubmit={valid}
      problem={max != null && max > MAX_PERCENT ? `A holiday campaign can give at most ${MAX_PERCENT}% off.` : null}
      action={async () => {
        if (!valid || max == null) return { error: "Check the fields first." };
        return saveCampaignAction({
          id: null,
          name: name.trim(),
          startsAt: new Date(`${starts}T00:00:00+08:00`).toISOString(),
          endsAt: new Date(`${ends}T23:59:59+08:00`).toISOString(),
          maxPercentOff: max,
        });
      }}
      success="Campaign saved."
      onClose={onClose}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="sm:col-span-3">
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
            className={inputClass} autoComplete="off" />
        </div>
      </div>
    </FormDialog>
  );
}

type RulesProps = { zoneId: string; initial: RulesFormValues };

/** The zone's voucher rules. A save adds a new rules row; vouchers already given keep their amounts. */
export function RewardRulesControl(props: RulesProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" aria-label="Edit the voucher rules" onClick={() => setOpen(true)}>
        <Pencil aria-hidden />
        Edit
      </Button>
      {open ? <RulesDialog {...props} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function RulesDialog({ zoneId, initial, onClose }: RulesProps & { onClose: () => void }) {
  const id = useId();
  const [values, setValues] = useState(initial);
  const parsed = parseRulesForm(values);
  return (
    <FormDialog
      size="lg"
      icon={<SlidersHorizontal />}
      title="Voucher rules"
      description="Changes apply to vouchers given from now on."
      submitLabel="Save rules"
      canSubmit={parsed.rules != null}
      problem={parsed.error}
      action={() => setRulesAction(zoneId, values)}
      success="Rules saved. New vouchers use them."
      onClose={onClose}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {RULE_LABELS.map(([key, label]) => (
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
    </FormDialog>
  );
}
