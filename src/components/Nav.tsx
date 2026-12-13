"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  { href: "/", label: "Copilot Chat", icon: "💬" },
  { href: "/diagnostics", label: "Diagnostics", icon: "🩺" },
  { href: "/incidents", label: "Incidents", icon: "🚨" },
  { href: "/knowledge", label: "Knowledge (RAG)", icon: "📚" },
  { href: "/evals", label: "Evals", icon: "✅" },
  { href: "/ops", label: "Ops & LLMOps", icon: "📈" },
];

export default function Nav() {
  const path = usePathname();
  return (
    <aside className="border-b border-slate-800 bg-slate-900/60 md:min-h-screen md:w-60 md:border-b-0 md:border-r">
      <div className="px-4 py-4">
        <div className="flex items-center gap-2">
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-cyan-500/15 text-xl ring-1 ring-cyan-400/40">🎙️</span>
          <div>
            <div className="text-sm font-semibold leading-tight">Atlas</div>
            <div className="text-[11px] leading-tight text-slate-400">Voice Agent Console copilot</div>
          </div>
        </div>
      </div>
      <nav className="flex gap-1 overflow-x-auto px-2 pb-3 md:flex-col md:overflow-visible">
        {ITEMS.map((i) => {
          const active = i.href === "/" ? path === "/" : path.startsWith(i.href);
          return (
            <Link
              key={i.href}
              href={i.href}
              className={`flex items-center gap-2 whitespace-nowrap rounded-md px-3 py-2 text-sm transition ${
                active ? "bg-cyan-500/15 text-cyan-200 ring-1 ring-cyan-400/30" : "text-slate-300 hover:bg-slate-800"
              }`}
            >
              <span>{i.icon}</span>
              {i.label}
            </Link>
          );
        })}
      </nav>
      <p className="hidden px-4 pb-4 text-[11px] leading-relaxed text-slate-500 md:block">
        Deterministic-first. LLM optional. Never claims a fix is verified without evidence.
      </p>
    </aside>
  );
}
