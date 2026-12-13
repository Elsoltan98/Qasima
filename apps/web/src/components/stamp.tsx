import clsx from "clsx";

type Kind = "paid" | "overdue" | "void" | "refunded" | "draft";
const tones: Record<Kind, { label: string; color: string }> = {
  paid: { label: "Paid", color: "#4446d9" },
  overdue: { label: "Overdue", color: "#c4263b" },
  void: { label: "Void", color: "#8a93a8" },
  refunded: { label: "Refunded", color: "#4a5572" },
  draft: { label: "Draft", color: "#a15c07" },
};

/**
 * The rubber stamp pressed onto an invoice. Double border, rotated, with a slightly
 * worn ink texture from an SVG turbulence mask — the one loud element in the UI.
 */
export function Stamp({ kind, date, className, animate }: { kind: Kind; date?: string; className?: string; animate?: boolean }) {
  const { label, color } = tones[kind];
  const maskId = `stamp-wear-${kind}`;
  return (
    <div className={clsx("pointer-events-none select-none", animate && "stamp-press", className)} style={{ transform: "rotate(-9deg)" }} aria-label={`${label}${date ? `, ${date}` : ""}`} role="img">
      <svg width="0" height="0" className="absolute">
        <filter id={maskId}>
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" />
          <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.1 1.45" />
          <feComposite in="SourceGraphic" operator="in" />
        </filter>
      </svg>
      <div style={{ color, borderColor: color, filter: `url(#${maskId})` }} className="rounded-[12px] border-[4px] p-[4px]">
        <div style={{ borderColor: color }} className="rounded-[7px] border-2 px-6 py-2 text-center">
          <div className="text-[42px] font-black uppercase leading-none tracking-[0.1em]">{label}</div>
          {date && <div className="num mt-1.5 text-[13px] font-bold uppercase tracking-[0.16em]">{date}</div>}
        </div>
      </div>
    </div>
  );
}
