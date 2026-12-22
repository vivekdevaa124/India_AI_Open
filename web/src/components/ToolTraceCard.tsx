import { useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronRight, ShieldAlert, Wrench } from 'lucide-react';
import type { ToolTraceEvent } from '../types';

export function ToolTraceCard({ trace }: { trace: ToolTraceEvent }) {
  const [open, setOpen] = useState(false);

  return (
    <div
      className={`rounded-xl border text-xs transition-all ${
        trace.ok
          ? 'border-zinc-200/80 bg-white/90 hover:border-orange-200'
          : 'border-rose-200 bg-rose-50/70'
      }`}
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 px-3 py-2 text-left"
      >
        {trace.ok ? (
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
        ) : (
          <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-rose-600" />
        )}
        <span className="inline-flex items-center gap-1 rounded-md bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] font-medium text-white">
          <Wrench className="h-2.5 w-2.5" />
          {trace.tool}
        </span>
        <span className="min-w-0 flex-1 truncate text-zinc-700">{trace.summary}</span>
        <span className="shrink-0 font-mono text-[10px] text-zinc-400">{trace.duration_ms}ms</span>
        {open ? (
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
        )}
      </button>

      {open && (
        <div className="border-t border-zinc-200/70 bg-zinc-50/80 p-3 font-mono text-[11px] space-y-2">
          <div>
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              MCP Arguments
            </div>
            <pre className="overflow-x-auto rounded-lg bg-zinc-900 p-2 text-emerald-300 scrollbar-thin">
              {JSON.stringify(trace.args, null, 2)}
            </pre>
          </div>
          <div>
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Structured Response
            </div>
            <pre className="max-h-48 overflow-auto rounded-lg bg-white p-2 text-zinc-700 border border-zinc-200 scrollbar-thin">
              {JSON.stringify(trace.result, null, 2)}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
