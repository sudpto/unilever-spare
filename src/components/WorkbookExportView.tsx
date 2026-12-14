import React, {useMemo, useState} from 'react';
import {Download, FileSpreadsheet} from 'lucide-react';
import {RegisterPage} from '../types';
import {exportDigitalWorkbook} from '../utils/excel';

interface WorkbookExportViewProps {
  pages: RegisterPage[];
  onSelectPageInWorkspace: (pageId: string) => void;
}

type ExportTab = 'entries' | 'summary' | 'exceptions';

export function WorkbookExportView({
  pages,
  onSelectPageInWorkspace,
}: WorkbookExportViewProps) {
  const [activeTab, setActiveTab] = useState<ExportTab>('entries');

  const allEntries = useMemo(() => pages.flatMap((p) => p.entries), [pages]);

  const stats = useMemo(() => {
    const total = allEntries.length;
    const verified = allEntries.filter((e) => e.verified).length;
    const matched = allEntries.filter((e) => e.matchConfidence !== 'unmatched').length;
    const exceptions = allEntries.filter(
      (e) => e.matchConfidence === 'unmatched' || !e.verified,
    ).length;
    return {total, verified, matched, exceptions};
  }, [allEntries]);

  const partSummary = useMemo(() => {
    const map = new Map<
      string,
      {
        partCode: string;
        partName: string;
        uom: string;
        issued: number;
        received: number;
        returned: number;
        lines: number;
      }
    >();

    allEntries.forEach((e) => {
      const partCode = e.matchedMasterCode || e.rawHandwrittenCode || 'UNMATCHED';
      const partName = e.matchedMasterName || e.rawHandwrittenPart || 'Unnamed Part';
      const key = `${partCode}::${partName}`;
      const cur = map.get(key) ?? {
        partCode,
        partName,
        uom: e.uom,
        issued: 0,
        received: 0,
        returned: 0,
        lines: 0,
      };
      const qty = Number.isFinite(e.quantity) ? e.quantity : 0;
      if (e.transactionType === 'Issue') cur.issued += qty;
      else if (e.transactionType === 'Receipt') cur.received += qty;
      else if (e.transactionType === 'Return') cur.returned += qty;
      cur.lines += 1;
      if (!cur.uom && e.uom) cur.uom = e.uom;
      map.set(key, cur);
    });

    return Array.from(map.values());
  }, [allEntries]);

  const exceptionEntries = useMemo(
    () =>
      allEntries.filter(
        (e) => e.matchConfidence === 'unmatched' || e.needsReview || !e.verified,
      ),
    [allEntries],
  );

  return (
    <div className="mx-auto max-w-6xl px-6 py-8 space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Consolidated Digital Workbook
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Preview all digitized register sheets together before exporting to multi-sheet Excel
            or CSV.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            disabled={allEntries.length === 0}
            onClick={() => exportDigitalWorkbook(pages, 'csv')}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            Download CSV
          </button>
          <button
            type="button"
            disabled={allEntries.length === 0}
            onClick={() => exportDigitalWorkbook(pages, 'xlsx')}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Export Multi-Sheet Excel
          </button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3.5">
          <div className="text-xs text-slate-500">Extracted Lines</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {stats.total}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3.5">
          <div className="text-xs text-slate-500">Master Matched</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {stats.matched}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3.5">
          <div className="text-xs text-slate-500">Verified Rows</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-emerald-700 tabular-nums">
            {stats.verified}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3.5">
          <div className="text-xs text-slate-500">Open Exceptions</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-amber-700 tabular-nums">
            {stats.exceptions}
          </div>
        </div>
      </div>

      {allEntries.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
          <h2 className="text-base font-semibold text-slate-900">
            No extracted rows yet
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Upload handwritten register pages and run extraction in the Workspace to populate your
            digital workbook.
          </p>
        </div>
      ) : (
        <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
            <div className="flex items-center gap-1 rounded-md bg-slate-100 p-0.5">
              {(
                [
                  {id: 'entries', label: `Register_Entries (${allEntries.length})`},
                  {id: 'summary', label: `Part_Summary (${partSummary.length})`},
                  {id: 'exceptions', label: `Review_Exceptions (${exceptionEntries.length})`},
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {activeTab === 'entries' && (
            <div className="max-h-[520px] overflow-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Page</th>
                    <th className="px-3 py-2.5 font-semibold">Date</th>
                    <th className="px-3 py-2.5 font-semibold">Type</th>
                    <th className="px-3 py-2.5 font-semibold">Master Code</th>
                    <th className="px-3 py-2.5 font-semibold">Part Description</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Qty</th>
                    <th className="px-3 py-2.5 font-semibold">UOM</th>
                    <th className="px-3 py-2.5 font-semibold">Line / Bin</th>
                    <th className="px-4 py-2.5 font-semibold">Verified</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {allEntries.map((e) => (
                    <tr
                      key={e.id}
                      onClick={() => onSelectPageInWorkspace(e.pageId)}
                      className="h-10 cursor-pointer hover:bg-slate-50"
                    >
                      <td className="px-4 py-2 text-slate-600 truncate max-w-[140px]">
                        {e.pageName}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-700 tabular-nums whitespace-nowrap">
                        {e.entryDate || '—'}
                      </td>
                      <td className="px-3 py-2 text-slate-700 whitespace-nowrap">
                        {e.transactionType}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] font-medium text-slate-900 tabular-nums whitespace-nowrap">
                        {e.matchedMasterCode || '—'}
                      </td>
                      <td className="px-3 py-2 text-slate-800">
                        {e.matchedMasterName || e.rawHandwrittenPart || '—'}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-medium text-slate-900 tabular-nums">
                        {e.quantity}
                      </td>
                      <td className="px-3 py-2 text-slate-600 whitespace-nowrap">
                        {e.uom || '—'}
                      </td>
                      <td className="px-3 py-2 text-slate-600">
                        {[e.machineOrLine, e.binLocation].filter(Boolean).join(' · ') || '—'}
                      </td>
                      <td className="px-4 py-2 whitespace-nowrap">
                        <span
                          className={`font-medium ${
                            e.verified ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {e.verified ? 'Verified' : 'Pending'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {activeTab === 'summary' && (
            <div className="max-h-[520px] overflow-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Part Code</th>
                    <th className="px-3 py-2.5 font-semibold">Part Name</th>
                    <th className="px-3 py-2.5 font-semibold">UOM</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Issued</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Received</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Returned</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Lines</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {partSummary.map((row) => (
                    <tr key={`${row.partCode}-${row.partName}`} className="h-10 hover:bg-slate-50">
                      <td className="px-4 py-2 font-mono text-[11px] font-medium text-slate-900 tabular-nums">
                        {row.partCode}
                      </td>
                      <td className="px-3 py-2 text-slate-800">{row.partName}</td>
                      <td className="px-3 py-2 text-slate-600">{row.uom || '—'}</td>
                      <td className="px-3 py-2 text-right font-mono text-slate-900 tabular-nums">
                        {row.issued}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-slate-900 tabular-nums">
                        {row.received}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-slate-900 tabular-nums">
                        {row.returned}
                      </td>
                      <td className="px-4 py-2 text-right font-mono text-slate-600 tabular-nums">
                        {row.lines}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {activeTab === 'exceptions' && (
            <div className="max-h-[520px] overflow-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Page</th>
                    <th className="px-3 py-2.5 font-semibold">Row</th>
                    <th className="px-3 py-2.5 font-semibold">Written Part</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Qty</th>
                    <th className="px-3 py-2.5 font-semibold">Issue</th>
                    <th className="px-4 py-2.5 font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {exceptionEntries.map((e) => (
                    <tr key={e.id} className="h-10 hover:bg-slate-50">
                      <td className="px-4 py-2 text-slate-700">{e.pageName}</td>
                      <td className="px-3 py-2 font-mono text-[11px] tabular-nums">
                        {e.rowNumber}
                      </td>
                      <td className="px-3 py-2 text-slate-800">
                        {e.rawHandwrittenPart || e.matchedMasterName || '—'}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {e.quantity}
                      </td>
                      <td className="px-3 py-2 text-amber-800">
                        {e.reviewNote ||
                          (e.matchConfidence === 'unmatched'
                            ? 'Not matched to Spare Master'
                            : 'Awaiting reviewer verification')}
                      </td>
                      <td className="px-4 py-2">
                        <button
                          type="button"
                          onClick={() => onSelectPageInWorkspace(e.pageId)}
                          className="text-xs font-medium text-blue-700 hover:text-blue-800"
                        >
                          Inspect Page
                        </button>
                      </td>
                    </tr>
                  ))}
                  {exceptionEntries.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-emerald-700">
                        All extracted rows are matched and verified.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
