import { Loader2 } from "lucide-react";

const VARIANT_CLASSES = {
  primary:
    "bg-accent text-bg border border-accent hover:bg-[#c8fa78] active:bg-[#a9e847]",
  secondary:
    "bg-elevated text-ink border border-line hover:border-muted/60 hover:bg-[#202721]",
  ghost:
    "bg-transparent text-muted border border-transparent hover:text-ink hover:bg-elevated",
  danger:
    "bg-danger/10 text-danger border border-danger/30 hover:bg-danger/20",
};

const SIZE_CLASSES = {
  sm: "h-8 px-3 text-xs gap-1.5",
  md: "h-10 px-4 text-sm gap-2",
  lg: "h-12 px-5 text-sm font-semibold gap-2",
};

export default function Button({
  children,
  variant = "primary",
  size = "md",
  loading = false,
  disabled = false,
  fullWidth = false,
  className = "",
  type = "button",
  ...props
}) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center rounded-md font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        VARIANT_CLASSES[variant] || VARIANT_CLASSES.primary
      } ${SIZE_CLASSES[size] || SIZE_CLASSES.md} ${
        fullWidth ? "w-full" : ""
      } ${className}`}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}
