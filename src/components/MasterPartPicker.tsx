import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Check, ChevronDown, Search, X} from 'lucide-react';
import {MasterPart, MatchConfidence} from '../types';

interface MasterPartPickerProps {
  matchedCode: string;
  matchedName: string;
  rawHandwrittenCode: string;
  rawHandwrittenPart: string;
  matchConfidence: MatchConfidence;
  masterParts: MasterPart[];
  onSelectMasterPart: (part: MasterPart | null) => void;
}

export function MasterPartPicker({
  matchedCode,
  matchedName,
  rawHandwrittenCode,
  rawHandwrittenPart,
  matchConfidence,
  masterParts,
  onSelectMasterPart,
}: MasterPartPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return masterParts.slice(0, 60);
    return masterParts
      .filter(
        (p) =>
          p.partCode.toLowerCase().includes(q) ||
          p.partName.toLowerCase().includes(q) ||
          p.machineLine.toLowerCase().includes(q),
      )
      .slice(0, 60);
  }, [masterParts, query]);

  return (
    <div ref={containerRef} className="relative min-w-[230px]">
      <button
        type="button"
        onClick={() => masterParts.length > 0 && setOpen((prev) => !prev)}
        disabled={masterParts.length === 0}
        title={
          masterParts.length === 0
            ? 'Upload a Spare Master Excel file to pick from catalog'
            : 'Click to reassign Master Part'
        }
        className={`group flex w-full items-start justify-between gap-2 rounded px-2 py-1 text-left transition-colors ${
          masterParts.length > 0
            ? 'hover:bg-slate-100 cursor-pointer'
            : 'cursor-default'
        }`}
      >
        <div className="min-w-0 flex-1">
          {matchedCode ? (
            <>
              <div className="flex items-center gap-1.5 text-[11px] font-mono font-medium text-slate-900 tabular-nums truncate">
                <span>{matchedCode}</span>
                {matchConfidence === 'fuzzy' && (
                  <span className="font-sans text-[10px] font-medium text-amber-700">
                    (Fuzzy)
                  </span>
                )}
              </div>
              <div className="text-xs text-slate-800 truncate">{matchedName}</div>
            </>
          ) : (
            <div className="text-xs font-medium text-red-700 truncate">
              Unmatched · {rawHandwrittenPart || rawHandwrittenCode || 'Unspecified'}
            </div>
          )}
          {(rawHandwrittenPart || rawHandwrittenCode) && matchedCode && (
            <div className="text-[11px] text-slate-500 truncate">
              Written: {rawHandwrittenCode ? `${rawHandwrittenCode} — ` : ''}
              {rawHandwrittenPart}
            </div>
          )}
        </div>
        {masterParts.length > 0 && (
          <ChevronDown className="mt-1 h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-slate-700" />
        )}
      </button>

      {open && (
        <div className="absolute left-0 top-full z-40 mt-1 w-80 rounded-lg border border-slate-200 bg-white shadow-lg">
          <div className="flex items-center gap-2 border-b border-slate-200 px-3 py-2">
            <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search master part code or name..."
              className="w-full text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
            {matchedCode && (
              <button
                type="button"
                onClick={() => {
                  onSelectMasterPart(null);
                  setOpen(false);
                }}
                title="Clear master match"
                className="text-slate-400 hover:text-red-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
            {filtered.map((part) => {
              const isSelected =
                part.partCode.toLowerCase() === matchedCode.toLowerCase();
              return (
                <button
                  key={part.id}
                  type="button"
                  onClick={() => {
                    onSelectMasterPart(part);
                    setOpen(false);
                  }}
                  className={`flex w-full items-start justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-blue-50/60 ${
                    isSelected ? 'bg-blue-50' : ''
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-mono text-[11px] font-medium text-slate-900 tabular-nums">
                      {part.partCode}
                    </div>
                    <div className="text-slate-700 truncate">{part.partName}</div>
                    {(part.machineLine || part.binLocation) && (
                      <div className="text-[10px] text-slate-500 truncate">
                        {[part.machineLine, part.binLocation, part.uom]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    )}
                  </div>
                  {isSelected && (
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-700" />
                  )}
                </button>
              );
            })}
            {filtered.length === 0 && (
              <div className="px-3 py-6 text-center text-xs text-slate-500">
                No matching parts in Spare Master.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
