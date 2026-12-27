import { useEffect, useRef, useState } from "react";

export default function Dropdown({ trigger, items = [], align = "right" }) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    const handleEscape = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, []);

  return (
    <div ref={containerRef} className="relative inline-block">
      <div
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
      >
        {trigger}
      </div>
      {open && (
        <div
          className={`absolute z-40 mt-2 min-w-[180px] animate-fade-up rounded-md border border-line bg-elevated py-1 ${
            align === "left" ? "left-0" : "right-0"
          }`}
          role="menu"
        >
          {items.map((item, idx) =>
            item.divider ? (
              <div key={`div-${idx}`} className="my-1 border-t border-line" />
            ) : (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  item.onClick?.();
                }}
                className={`flex w-full items-center gap-2 px-3.5 py-2 text-left text-sm transition-colors hover:bg-surface ${
                  item.danger ? "text-danger" : "text-ink"
                }`}
              >
                {item.icon && <item.icon className="h-4 w-4 opacity-80" />}
                {item.label}
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
}
