import type { ReactNode } from "react";

function inline(s: string): ReactNode[] {
  return s.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((p, i) => {
    if (p.startsWith("**") && p.endsWith("**") && p.length > 4)
      return (
        <strong key={i} className="font-semibold text-white">
          {p.slice(2, -2)}
        </strong>
      );
    if (p.startsWith("`") && p.endsWith("`") && p.length > 2)
      return (
        <code key={i} className="rounded bg-slate-800 px-1 py-0.5 font-mono text-[0.85em] text-cyan-200">
          {p.slice(1, -1)}
        </code>
      );
    return <span key={i}>{p}</span>;
  });
}

/** Tiny markdown-ish renderer: **bold**, `code`, ``` fences, "- " bullets, "1. " lists. */
export default function Rich({ text }: { text: string }) {
  const blocks = text.split(/```/);
  return (
    <div className="space-y-2 text-sm leading-relaxed">
      {blocks.map((b, bi) =>
        bi % 2 === 1 ? (
          <pre key={bi} className="overflow-x-auto rounded-md bg-slate-950 p-3 font-mono text-xs text-emerald-200 ring-1 ring-slate-800">
            {b.replace(/^\w*\n/, "").trim()}
          </pre>
        ) : (
          b.split("\n").map((line, li) => {
            if (!line.trim()) return <div key={`${bi}-${li}`} className="h-1" />;
            if (/^\s*-\s+/.test(line))
              return (
                <div key={`${bi}-${li}`} className="flex gap-2 pl-2">
                  <span className="text-cyan-400">•</span>
                  <span>{inline(line.replace(/^\s*-\s+/, ""))}</span>
                </div>
              );
            const n = /^\s*(\d+)\.\s+(.*)$/.exec(line);
            if (n)
              return (
                <div key={`${bi}-${li}`} className="flex gap-2 pl-2">
                  <span className="w-4 shrink-0 text-cyan-400">{n[1]}.</span>
                  <span>{inline(n[2])}</span>
                </div>
              );
            return <p key={`${bi}-${li}`}>{inline(line)}</p>;
          })
        ),
      )}
    </div>
  );
}
