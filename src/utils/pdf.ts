import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface RenderedPdfPage {
  pageNumber: number;
  totalPages: number;
  fileName: string;
  mimeType: string;
  dataUrl: string;
}

export interface PdfSplitProgress {
  fileName: string;
  currentPage: number;
  totalPages: number;
}

function stripPdfExtension(fileName: string): string {
  return fileName.replace(/\.pdf$/i, '').trim() || 'Register';
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function renderPdfToPageImages(
  source: File | string | ArrayBuffer | Uint8Array,
  originalFileName: string,
  options?: {
    maxDim?: number;
    quality?: number;
    onProgress?: (progress: PdfSplitProgress) => void;
  },
): Promise<RenderedPdfPage[]> {
  const maxDim = options?.maxDim ?? 2000;
  const quality = options?.quality ?? 0.86;
  const baseName = stripPdfExtension(originalFileName);

  let data: Uint8Array;
  if (source instanceof Uint8Array) {
    data = source;
  } else if (source instanceof ArrayBuffer) {
    data = new Uint8Array(source);
  } else if (typeof source === 'string') {
    data = dataUrlToUint8Array(source);
  } else {
    const buffer = await source.arrayBuffer();
    data = new Uint8Array(buffer);
  }

  const loadingTask = pdfjsLib.getDocument({data});
  const pdf = await loadingTask.promise;
  const totalPages = pdf.numPages;
  const padWidth = Math.max(2, String(totalPages).length);
  const renderedPages: RenderedPdfPage[] = [];

  try {
    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      options?.onProgress?.({
        fileName: originalFileName,
        currentPage: pageNum,
        totalPages,
      });

      const page = await pdf.getPage(pageNum);
      try {
        const baseViewport = page.getViewport({scale: 1});
        const maxSide = Math.max(baseViewport.width, baseViewport.height, 1);
        // Aim for crisp readability on handwritten lines without blowing up payload size
        const targetScale = Math.min(3, Math.max(1.25, maxDim / maxSide));
        const viewport = page.getViewport({scale: targetScale});

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error(`Could not create canvas context for PDF page ${pageNum}.`);
        }

        // White background so transparent scans render cleanly into JPEG
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({
          canvas,
          viewport,
        }).promise;

        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        const pageLabel = String(pageNum).padStart(padWidth, '0');
        const fileName =
          totalPages === 1
            ? `${baseName}.jpg`
            : `${baseName}_p${pageLabel}.jpg`;

        renderedPages.push({
          pageNumber: pageNum,
          totalPages,
          fileName,
          mimeType: 'image/jpeg',
          dataUrl,
        });

        // Release canvas memory promptly on multi-page PDFs
        canvas.width = 0;
        canvas.height = 0;
      } finally {
        page.cleanup();
      }
    }
  } finally {
    await loadingTask.destroy();
  }

  return renderedPages;
}
