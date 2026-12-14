import * as XLSX from 'xlsx';
import {
  MasterColumnMapping,
  MasterPart,
  RegisterEntry,
  RegisterPage,
} from '../types';

export interface ParsedWorkbookSheet {
  name: string;
  headers: string[];
  rows: Record<string, string>[];
}

export interface ParsedWorkbook {
  fileName: string;
  sheets: ParsedWorkbookSheet[];
}

function normalizeHeader(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export async function parseWorkbookFile(file: File): Promise<ParsedWorkbook> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, {type: 'array'});

  const sheets: ParsedWorkbookSheet[] = workbook.SheetNames.map((sheetName) => {
    const worksheet = workbook.Sheets[sheetName];
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
      header: 1,
      defval: '',
      raw: false,
    });

    if (!matrix || matrix.length === 0) {
      return {name: sheetName, headers: [], rows: []};
    }

    // Find the first non-empty row to treat as headers
    const headerRowIdx = matrix.findIndex(
      (row) => Array.isArray(row) && row.some((cell) => String(cell ?? '').trim() !== ''),
    );

    if (headerRowIdx === -1) {
      return {name: sheetName, headers: [], rows: []};
    }

    const rawHeaders = (matrix[headerRowIdx] as unknown[]).map((cell, idx) => {
      const text = String(cell ?? '').trim();
      return text || `Column ${idx + 1}`;
    });

    // Deduplicate identical header names cleanly
    const seen = new Map<string, number>();
    const headers = rawHeaders.map((h) => {
      const count = seen.get(h) ?? 0;
      seen.set(h, count + 1);
      return count === 0 ? h : `${h} (${count + 1})`;
    });

    const rows: Record<string, string>[] = [];
    for (let i = headerRowIdx + 1; i < matrix.length; i++) {
      const rowArr = matrix[i];
      if (!Array.isArray(rowArr)) continue;
      const record: Record<string, string> = {};
      let hasValue = false;
      headers.forEach((header, colIdx) => {
        const val = String(rowArr[colIdx] ?? '').trim();
        if (val) hasValue = true;
        record[header] = val;
      });
      if (hasValue) {
        rows.push(record);
      }
    }

    return {name: sheetName, headers, rows};
  }).filter((sheet) => sheet.headers.length > 0);

  return {
    fileName: file.name,
    sheets,
  };
}

export function inferColumnMapping(headers: string[]): MasterColumnMapping {
  const findMatch = (patterns: string[]): string => {
    for (const pattern of patterns) {
      const found = headers.find((h) => normalizeHeader(h) === pattern);
      if (found) return found;
    }
    for (const pattern of patterns) {
      const found = headers.find((h) => normalizeHeader(h).includes(pattern));
      if (found) return found;
    }
    return '';
  };

  const partCode = findMatch([
    'partcode',
    'materialcode',
    'sapcode',
    'itemcode',
    'sku',
    'partno',
    'partnumber',
    'materialno',
    'materialnumber',
    'materialid',
    'code',
    'id',
  ]);

  const partName = findMatch([
    'partname',
    'partdescription',
    'materialdescription',
    'itemdescription',
    'sparedescription',
    'description',
    'itemname',
    'sparename',
    'name',
    'particulars',
  ]);

  const uom = findMatch(['uom', 'unitofmeasure', 'baseunit', 'unit', 'measure']);
  const machineLine = findMatch([
    'machineline',
    'machine',
    'line',
    'equipment',
    'asset',
    'workcenter',
    'section',
    'department',
  ]);
  const binLocation = findMatch([
    'binlocation',
    'storagebin',
    'bin',
    'rack',
    'shelf',
    'location',
    'store',
  ]);
  const category = findMatch(['category', 'group', 'materialgroup', 'class', 'type']);

  return {
    partCode: partCode || headers[0] || '',
    partName: partName || headers[1] || headers[0] || '',
    uom,
    machineLine,
    binLocation,
    category,
  };
}

export function applyColumnMapping(
  rows: Record<string, string>[],
  mapping: MasterColumnMapping,
): MasterPart[] {
  const parts: MasterPart[] = [];
  const seenCodes = new Set<string>();

  rows.forEach((row, index) => {
    const partCode = (mapping.partCode ? row[mapping.partCode] : '')?.trim() ?? '';
    const partName = (mapping.partName ? row[mapping.partName] : '')?.trim() ?? '';
    if (!partCode && !partName) return;

    const dedupeKey = `${partCode.toLowerCase()}::${partName.toLowerCase()}`;
    if (seenCodes.has(dedupeKey)) return;
    seenCodes.add(dedupeKey);

    parts.push({
      id: `mp-${index + 1}`,
      partCode: partCode || `ROW-${index + 1}`,
      partName: partName || partCode,
      uom: (mapping.uom ? row[mapping.uom] : '')?.trim() ?? '',
      machineLine: (mapping.machineLine ? row[mapping.machineLine] : '')?.trim() ?? '',
      binLocation: (mapping.binLocation ? row[mapping.binLocation] : '')?.trim() ?? '',
      category: (mapping.category ? row[mapping.category] : '')?.trim() ?? '',
    });
  });

  return parts;
}

export function reconcileEntryWithMaster(
  entry: RegisterEntry,
  masterParts: MasterPart[],
): RegisterEntry {
  if (masterParts.length === 0) return entry;

  const targetCode = entry.matchedMasterCode.trim().toLowerCase();
  const targetName = entry.matchedMasterName.trim().toLowerCase();
  const rawCode = entry.rawHandwrittenCode.trim().toLowerCase();

  let matched: MasterPart | undefined;

  if (targetCode) {
    matched = masterParts.find((m) => m.partCode.trim().toLowerCase() === targetCode);
  }
  if (!matched && targetName) {
    matched = masterParts.find((m) => m.partName.trim().toLowerCase() === targetName);
  }
  if (!matched && rawCode) {
    matched = masterParts.find((m) => m.partCode.trim().toLowerCase() === rawCode);
  }

  if (!matched) {
    // If Gemini hallucinated a code that does not exist in Master, reset to unmatched
    if (entry.matchedMasterCode || entry.matchedMasterName) {
      return {
        ...entry,
        matchedMasterCode: '',
        matchedMasterName: '',
        matchConfidence: 'unmatched',
        needsReview: true,
        reviewNote:
          entry.reviewNote ||
          'Suggested part could not be verified against the uploaded Spare Master list.',
      };
    }
    return entry;
  }

  return {
    ...entry,
    matchedMasterCode: matched.partCode,
    matchedMasterName: matched.partName,
    uom: entry.uom || matched.uom,
    binLocation: entry.binLocation || matched.binLocation,
    machineOrLine: entry.machineOrLine || matched.machineLine,
  };
}

export function downloadSampleMasterTemplate() {
  const sampleRows = [
    {
      'Part Code': 'SP-BRG-6205',
      'Part Description': 'SKF Deep Groove Ball Bearing 6205-2RS',
      UOM: 'NOS',
      'Machine / Line': 'Bottling Line 02',
      'Bin Location': 'A-04-12',
      Category: 'Bearings',
    },
    {
      'Part Code': 'SP-BLT-420H',
      'Part Description': 'Timing Belt 420H-100 Neoprene',
      UOM: 'NOS',
      'Machine / Line': 'Cartoner M3',
      'Bin Location': 'B-02-05',
      Category: 'Belts & Pulleys',
    },
    {
      'Part Code': 'SP-SEN-P18',
      'Part Description': 'Omron Photoelectric Sensor E3Z-D61',
      UOM: 'PCS',
      'Machine / Line': 'Pouch Filler 01',
      'Bin Location': 'E-01-03',
      Category: 'Sensors & Controls',
    },
    {
      'Part Code': 'SP-SL-VIT35',
      'Part Description': 'Viton Oil Seal 35x52x7mm',
      UOM: 'NOS',
      'Machine / Line': 'Homogenizer H1',
      'Bin Location': 'C-06-08',
      Category: 'Seals & Gaskets',
    },
    {
      'Part Code': 'SP-VLV-SMC24',
      'Part Description': 'SMC 5/2 Solenoid Valve 24VDC SY5120',
      UOM: 'NOS',
      'Machine / Line': 'Case Packer 04',
      'Bin Location': 'P-03-01',
      Category: 'Pneumatics',
    },
  ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  XLSX.utils.book_append_sheet(wb, ws, 'Spare_Master');
  XLSX.writeFile(wb, 'FMCG_Spare_Master_Template.xlsx');
}

export function exportDigitalWorkbook(
  pages: RegisterPage[],
  format: 'xlsx' | 'csv',
) {
  const allEntries = pages.flatMap((p) => p.entries);

  const flatRows = allEntries.map((entry) => ({
    'Source Page': entry.pageName,
    'Row #': entry.rowNumber,
    Date: entry.entryDate,
    'Transaction Type': entry.transactionType,
    'Master Part Code': entry.matchedMasterCode,
    'Master Part Name': entry.matchedMasterName,
    Quantity: entry.quantity,
    UOM: entry.uom,
    'Machine / Line': entry.machineOrLine,
    'Bin Location': entry.binLocation,
    'Issued To / Remarks': entry.issuedToOrRemarks,
    'Raw Handwritten Code': entry.rawHandwrittenCode,
    'Raw Handwritten Part': entry.rawHandwrittenPart,
    'Match Status': entry.matchConfidence,
    Verified: entry.verified ? 'Yes' : 'No',
    'Review Note': entry.reviewNote,
  }));

  if (format === 'csv') {
    const ws = XLSX.utils.json_to_sheet(flatRows);
    const csv = XLSX.utils.sheet_to_csv(ws);
    const blob = new Blob([csv], {type: 'text/csv;charset=utf-8;'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `FMCG_Spare_Register_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    return;
  }

  const wb = XLSX.utils.book_new();
  const entriesSheet = XLSX.utils.json_to_sheet(flatRows);
  XLSX.utils.book_append_sheet(wb, entriesSheet, 'Register_Entries');

  // Build Part Summary sheet aggregated by Master Part Code or Raw Part Name
  const summaryMap = new Map<
    string,
    {
      partCode: string;
      partName: string;
      uom: string;
      issuedQty: number;
      receivedQty: number;
      returnedQty: number;
      entryCount: number;
    }
  >();

  allEntries.forEach((e) => {
    const code = e.matchedMasterCode || e.rawHandwrittenCode || 'UNMATCHED';
    const name = e.matchedMasterName || e.rawHandwrittenPart || 'Unnamed Part';
    const key = `${code}::${name}`;
    const existing = summaryMap.get(key) ?? {
      partCode: code,
      partName: name,
      uom: e.uom,
      issuedQty: 0,
      receivedQty: 0,
      returnedQty: 0,
      entryCount: 0,
    };

    const qty = Number.isFinite(e.quantity) ? e.quantity : 0;
    if (e.transactionType === 'Issue') existing.issuedQty += qty;
    else if (e.transactionType === 'Receipt') existing.receivedQty += qty;
    else if (e.transactionType === 'Return') existing.returnedQty += qty;
    existing.entryCount += 1;
    if (!existing.uom && e.uom) existing.uom = e.uom;
    summaryMap.set(key, existing);
  });

  const summaryRows = Array.from(summaryMap.values()).map((s) => ({
    'Part Code': s.partCode,
    'Part Name': s.partName,
    UOM: s.uom,
    'Total Issued': s.issuedQty,
    'Total Received': s.receivedQty,
    'Total Returned': s.returnedQty,
    'Net Movement': s.receivedQty + s.returnedQty - s.issuedQty,
    'Register Lines': s.entryCount,
  }));

  const summarySheet = XLSX.utils.json_to_sheet(summaryRows);
  XLSX.utils.book_append_sheet(wb, summarySheet, 'Part_Summary');

  const exceptionRows = flatRows.filter(
    (r) => r['Match Status'] === 'unmatched' || r.Verified === 'No',
  );
  const exceptionsSheet = XLSX.utils.json_to_sheet(
    exceptionRows.length > 0
      ? exceptionRows
      : [{'Status': 'All register rows matched and verified.'}],
  );
  XLSX.utils.book_append_sheet(wb, exceptionsSheet, 'Review_Exceptions');

  XLSX.writeFile(
    wb,
    `FMCG_Spare_Register_Workbook_${new Date().toISOString().slice(0, 10)}.xlsx`,
  );
}
