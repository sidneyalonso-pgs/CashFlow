import type { IconeNome } from "@/lib/navigation/config";

const CAMINHOS: Record<IconeNome | "search" | "panelLeft" | "panelRight" | "chevR" | "chevD" | "star" | "plus" | "menu" | "x" | "arrow", string> = {
  home: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  check: "M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM8 12l3 3 5-6",
  chart: "M3 19h18M5 15l5-5 4 3 6-8M15 5h5v5",
  up: "M6 18 18 6M7 6h11v11",
  down: "M18 6 6 18M6 7v11h11",
  swap: "M3 7h17l-4-4M21 17H4l4 4",
  bank: "m3 10 9-6 9 6H3ZM5 10v8m5-8v8m4-8v8m5-8v8M3 20h18",
  receipt: "M6 3h12v18l-3-2-3 2-3-2-3 2V3ZM9 8h6m-6 4h6m-6 4h4",
  wallet: "M3 8a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3zM21 10h-6a2 2 0 0 0 0 4h6",
  pie: "M12 3v9h9a9 9 0 1 1-9-9ZM15 3.5a9 9 0 0 1 5.5 5.5H15Z",
  settings:
    "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm8-3a8 8 0 0 0-.15-1.5l2-1.5-2-3.4-2.3.9a8 8 0 0 0-2.6-1.5L14.5 2h-5l-.45 2.5a8 8 0 0 0-2.6 1.5l-2.3-.9-2 3.4 2 1.5A8 8 0 0 0 4 12a8 8 0 0 0 .15 1.5l-2 1.5 2 3.4 2.3-.9a8 8 0 0 0 2.6 1.5L9.5 22h5l.45-2.5a8 8 0 0 0 2.6-1.5l2.3.9 2-3.4-2-1.5A8 8 0 0 0 20 12Z",
  search: "M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM16 16l4 4",
  panelLeft: "M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM9 4v16m7-11-3 3 3 3",
  panelRight: "M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM9 4v16m4-11 3 3-3 3",
  chevR: "m9 18 6-6-6-6",
  chevD: "m6 9 6 6 6-6",
  star: "m12 3 2.8 5.8 6.4.9-4.6 4.5 1.1 6.3-5.7-3-5.7 3 1.1-6.3-4.6-4.5 6.4-.9Z",
  plus: "M12 5v14M5 12h14",
  menu: "M4 7h16M4 12h16M4 17h16",
  x: "M6 6l12 12M18 6 6 18",
  arrow: "M5 12h14m-6-6 6 6-6 6",
};

export type IconeId = keyof typeof CAMINHOS;

export function Icon({ name, className = "w-[19px] h-[19px]", fill = false }: { name: IconeId; className?: string; fill?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" fill={fill ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className={`${className} shrink-0`} aria-hidden="true" focusable="false">
      <path d={CAMINHOS[name]} />
    </svg>
  );
}
