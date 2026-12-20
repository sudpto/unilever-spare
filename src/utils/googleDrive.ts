export type DriveBrowseMode = 'register' | 'master';
export type DriveSource = 'my-drive' | 'shared-with-me' | 'shared-drives';

export interface DriveItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  iconLink?: string;
  thumbnailLink?: string;
  isFolder: boolean;
}

export interface SharedDrive {
  id: string;
  name: string;
}

export class DriveAuthError extends Error {
  constructor(message = 'Your Google Drive session expired. Please sign in again.') {
    super(message);
    this.name = 'DriveAuthError';
  }
}

export const FOLDER_MIME = 'application/vnd.google-apps.folder';
export const GOOGLE_SHEET_MIME = 'application/vnd.google-apps.spreadsheet';
export const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const MASTER_MIME_TYPES = new Set([
  XLSX_MIME,
  'application/vnd.ms-excel',
  'text/csv',
  'application/csv',
  GOOGLE_SHEET_MIME,
]);

export function isSupportedRegisterFile(mimeType: string): boolean {
  return mimeType.startsWith('image/') || mimeType === 'application/pdf';
}

export function isSupportedMasterFile(item: {mimeType: string; name: string}): boolean {
  if (MASTER_MIME_TYPES.has(item.mimeType)) return true;
  const lower = item.name.toLowerCase();
  return lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv');
}

function escapeQueryValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function driveFetch(url: string, accessToken: string): Promise<Response> {
  const res = await fetch(url, {
    headers: {Authorization: `Bearer ${accessToken}`},
  });

  if (res.status === 401) {
    throw new DriveAuthError();
  }

  if (!res.ok) {
    let detail = `Google Drive request failed (${res.status}).`;
    try {
      const json = await res.json();
      if (json?.error?.message) {
        detail = json.error.message;
      }
    } catch {
      // ignore JSON parse failure
    }
    throw new Error(detail);
  }

  return res;
}

export async function listSharedDrives(accessToken: string): Promise<SharedDrive[]> {
  const params = new URLSearchParams({
    pageSize: '50',
    fields: 'drives(id,name)',
  });
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/drives?${params.toString()}`,
    accessToken,
  );
  const data = await res.json();
  return Array.isArray(data.drives) ? (data.drives as SharedDrive[]) : [];
}

export async function listDriveItems(options: {
  accessToken: string;
  mode: DriveBrowseMode;
  source: DriveSource;
  folderId: string;
  searchQuery?: string;
  sharedDriveId?: string;
}): Promise<DriveItem[]> {
  const {accessToken, mode, source, folderId, searchQuery, sharedDriveId} = options;

  const trimmedQuery = searchQuery?.trim() ?? '';
  const conditions: string[] = ['trashed = false'];

  if (trimmedQuery) {
    conditions.push(`name contains '${escapeQueryValue(trimmedQuery)}'`);
  } else if (source === 'shared-with-me' && folderId === 'shared-root') {
    conditions.push('sharedWithMe = true');
  } else if (source === 'shared-drives' && sharedDriveId && folderId === sharedDriveId) {
    conditions.push(`'${escapeQueryValue(sharedDriveId)}' in parents`);
  } else {
    conditions.push(`'${escapeQueryValue(folderId)}' in parents`);
  }

  // Build MIME filter clause so Drive only returns folders + relevant files
  if (mode === 'register') {
    conditions.push(
      `(mimeType = '${FOLDER_MIME}' or mimeType contains 'image/' or mimeType = 'application/pdf')`,
    );
  } else {
    conditions.push(
      `(mimeType = '${FOLDER_MIME}' or mimeType = '${XLSX_MIME}' or mimeType = 'application/vnd.ms-excel' or mimeType = 'text/csv' or mimeType = 'application/csv' or mimeType = '${GOOGLE_SHEET_MIME}' or name contains '.xlsx' or name contains '.xls' or name contains '.csv')`,
    );
  }

  const params = new URLSearchParams({
    q: conditions.join(' and '),
    pageSize: '100',
    orderBy: 'folder,name',
    fields: 'files(id,name,mimeType,size,modifiedTime,thumbnailLink,iconLink)',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });

  if (source === 'shared-drives' && sharedDriveId) {
    params.set('corpora', 'drive');
    params.set('driveId', sharedDriveId);
  }

  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    accessToken,
  );
  const data = await res.json();
  const rawFiles: Array<Record<string, unknown>> = Array.isArray(data.files)
    ? data.files
    : [];

  return rawFiles
    .map((f): DriveItem => {
      const mimeType = String(f.mimeType ?? '');
      return {
        id: String(f.id ?? ''),
        name: String(f.name ?? 'Untitled'),
        mimeType,
        size: f.size !== undefined ? String(f.size) : undefined,
        modifiedTime: f.modifiedTime ? String(f.modifiedTime) : undefined,
        iconLink: f.iconLink ? String(f.iconLink) : undefined,
        thumbnailLink: f.thumbnailLink ? String(f.thumbnailLink) : undefined,
        isFolder: mimeType === FOLDER_MIME,
      };
    })
    .filter((item) => {
      if (item.isFolder) return true;
      return mode === 'register'
        ? isSupportedRegisterFile(item.mimeType)
        : isSupportedMasterFile(item);
    });
}

export async function downloadDriveFileAsBlob(
  item: DriveItem,
  accessToken: string,
): Promise<{blob: Blob; fileName: string; mimeType: string}> {
  if (item.mimeType === GOOGLE_SHEET_MIME) {
    const params = new URLSearchParams({mimeType: XLSX_MIME});
    const res = await driveFetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(item.id)}/export?${params.toString()}`,
      accessToken,
    );
    const blob = await res.blob();
    const safeName = item.name.toLowerCase().endsWith('.xlsx')
      ? item.name
      : `${item.name}.xlsx`;
    return {blob, fileName: safeName, mimeType: XLSX_MIME};
  }

  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(item.id)}?alt=media&supportsAllDrives=true`,
    accessToken,
  );
  const blob = await res.blob();
  return {
    blob,
    fileName: item.name,
    mimeType: item.mimeType || blob.type || 'application/octet-stream',
  };
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read downloaded file.'));
    reader.readAsDataURL(blob);
  });
}

export function formatBytes(bytesStr?: string): string {
  if (!bytesStr) return '—';
  const bytes = Number(bytesStr);
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatShortDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}
