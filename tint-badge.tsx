type Size = "sm" | "md" | "lg";

/**
 * "Powered by Tint" attribution pill.
 * Yellow card + clean wordmark. No external image — fully self-contained
 * so it always renders crisply at any size.
 */
export function TintBadge({ size = "sm", className = "" }: { size?: Size; className?: string }) {
  const sizing = {
    sm: { pad: "px-2 py-0.5", powered: "text-[8px]", word: "text-[11px]" },
    md: { pad: "px-2.5 py-1", powered: "text-[9px]", word: "text-[13px]" },
    lg: { pad: "px-3 py-1.5", powered: "text-[10px]", word: "text-[15px]" },
  }[size];

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md bg-yellow-300 ${sizing.pad} ${className}`}
      data-testid="badge-tint"
      title="Cargo coverage powered by Tint"
    >
      <span className={`${sizing.powered} font-semibold text-black/60 uppercase tracking-wider leading-none`}>
        Powered by
      </span>
      <span
        className={`${sizing.word} font-extrabold text-black leading-none lowercase tracking-tight`}
        style={{ fontFamily: "ui-sans-serif, -apple-system, system-ui, sans-serif" }}
      >
        tint<span className="text-black/70">.</span>
      </span>
    </span>
  );
}
