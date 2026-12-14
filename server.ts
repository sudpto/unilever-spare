import 'dotenv/config';
import express from 'express';
import path from 'path';
import {fileURLToPath} from 'url';
import {GoogleGenAI, Type} from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

interface MasterPartInput {
  partCode: string;
  partName: string;
  uom?: string;
  machineLine?: string;
  binLocation?: string;
}

interface ExtractRequestBody {
  imageBase64?: string;
  mimeType?: string;
  pageLabel?: string;
  strictMasterMode?: boolean;
  masterParts?: MasterPartInput[];
}

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
]);

async function callGeminiWithRetry(
  parts: Array<{inlineData?: {mimeType: string; data: string}; text?: string}>,
  systemInstruction: string,
) {
  const maxAttempts = 3;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {parts},
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              pageMetadata: {
                type: Type.OBJECT,
                properties: {
                  registerTitle: {type: Type.STRING},
                  dateRangeOrHeader: {type: Type.STRING},
                  departmentOrLine: {type: Type.STRING},
                  pageNumber: {type: Type.STRING},
                },
              },
              entries: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    rowNumber: {type: Type.INTEGER},
                    entryDate: {type: Type.STRING},
                    transactionType: {type: Type.STRING},
                    rawHandwrittenCode: {type: Type.STRING},
                    rawHandwrittenPart: {type: Type.STRING},
                    rawHandwrittenMachine: {type: Type.STRING},
                    matchedMasterCode: {type: Type.STRING},
                    matchedMasterName: {type: Type.STRING},
                    matchConfidence: {type: Type.STRING},
                    matchReason: {type: Type.STRING},
                    quantity: {type: Type.NUMBER},
                    uom: {type: Type.STRING},
                    binLocation: {type: Type.STRING},
                    machineOrLine: {type: Type.STRING},
                    issuedToOrRemarks: {type: Type.STRING},
                    needsReview: {type: Type.BOOLEAN},
                    reviewNote: {type: Type.STRING},
                  },
                },
              },
            },
          },
        },
      });
    } catch (error) {
      lastError = error;
      const msg = error instanceof Error ? error.message : String(error);
      const isRetryable =
        msg.includes('429') ||
        msg.includes('503') ||
        msg.includes('500') ||
        msg.includes('UNAVAILABLE');
      if (!isRetryable || attempt === maxAttempts) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 600 * attempt));
    }
  }

  throw lastError;
}

async function startServer() {
  const app = express();
  app.use(express.json({limit: '35mb'}));

  app.get('/api/health', (_req, res) => {
    res.json({status: 'ok'});
  });

  app.post('/api/extract-register', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          error:
            'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to run register extraction.',
        });
        return;
      }

      const body = req.body as ExtractRequestBody;
      const imageBase64 = body?.imageBase64?.trim();
      const mimeType = body?.mimeType?.trim();
      const strictMasterMode = Boolean(body?.strictMasterMode);
      const masterParts = Array.isArray(body?.masterParts) ? body.masterParts : [];

      if (!imageBase64 || !mimeType) {
        res.status(400).json({error: 'Missing register image or document payload.'});
        return;
      }

      if (!ALLOWED_MIME_TYPES.has(mimeType)) {
        res.status(400).json({
          error: `Unsupported file type "${mimeType}". Upload JPG, PNG, WebP, or PDF pages.`,
        });
        return;
      }

      // Cap master parts sent directly in prompt at 3500 rows to keep token usage fast & reliable
      const cappedMaster = masterParts.slice(0, 3500);
      const hasMaster = cappedMaster.length > 0;

      const masterCatalogBlock = hasMaster
        ? cappedMaster
            .map((p) => {
              const code = (p.partCode || '').replace(/\t|\n/g, ' ').trim();
              const name = (p.partName || '').replace(/\t|\n/g, ' ').trim();
              const uom = (p.uom || '').replace(/\t|\n/g, ' ').trim();
              const bin = (p.binLocation || '').replace(/\t|\n/g, ' ').trim();
              const line = (p.machineLine || '').replace(/\t|\n/g, ' ').trim();
              return `${code}\t${name}\t${uom}\t${bin}\t${line}`;
            })
            .join('\n')
        : '';

      const systemInstruction = [
        'You are an industrial maintenance data-entry engineer digitizing legacy handwritten spare parts registers for an FMCG manufacturing plant.',
        'Read every handwritten line item in the provided register page image or PDF from top to bottom.',
        'Watch closely for common handwriting issues: 0 vs O, 1 vs 7 vs I, 5 vs S, 8 vs B, ditto marks (") meaning repeat the line/date/machine above, and crossed-out corrections (use the final corrected value, and mention the cross-out in reviewNote if ambiguous).',
        'Set transactionType to one of: "Issue", "Receipt", "Return", "Stocktake", or "Unknown".',
        'For quantity, output a clean number (0 if illegible, and set needsReview=true).',
        hasMaster
          ? [
              'A SPARE MASTER CATALOG is provided below as tab-separated rows (partCode, partName, uom, binLocation, machineLine).',
              strictMasterMode
                ? 'STRICT MASTER MODE IS ON: You MUST constrain matchedMasterCode and matchedMasterName strictly to an entry from the SPARE MASTER CATALOG. Never invent a part code or alter a master part name. If a handwritten entry matches a catalog part despite shorthand, model-number abbreviation, or spelling variation, return the exact catalog partCode and partName, set matchConfidence="fuzzy", and explain why in matchReason. If no catalog entry matches reliably, set matchedMasterCode="", matchedMasterName="", matchConfidence="unmatched", needsReview=true, and explain in reviewNote.'
                : 'MATCHING MODE: Compare each handwritten line against the SPARE MASTER CATALOG. When a match exists, return the exact catalog partCode and partName with matchConfidence="exact" or "fuzzy". If no catalog item matches, leave matchedMasterCode="" and matchedMasterName="", set matchConfidence="unmatched", and preserve the handwritten text in rawHandwrittenPart/rawHandwrittenCode.',
              'When matched to a Master part, prefer the Master uom and binLocation unless the register explicitly specifies a different transaction unit/bin (note any mismatch in reviewNote).',
            ].join(' ')
          : 'No Spare Master catalog was uploaded yet. Transcribe all handwritten fields faithfully, set matchedMasterCode="", matchedMasterName="", and matchConfidence="unmatched".',
      ].join('\n');

      const promptParts: Array<{inlineData?: {mimeType: string; data: string}; text?: string}> = [
        {
          inlineData: {
            mimeType,
            data: imageBase64,
          },
        },
        {
          text: [
            `Digitize register page${body.pageLabel ? ` (${body.pageLabel})` : ''}.`,
            hasMaster
              ? `\nSPARE MASTER CATALOG (${cappedMaster.length} parts — format: partCode\\tpartName\\tuom\\tbinLocation\\tmachineLine):\n${masterCatalogBlock}`
              : '',
          ].join('\n'),
        },
      ];

      const response = await callGeminiWithRetry(promptParts, systemInstruction);
      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText);

      res.json({
        pageMetadata: parsed.pageMetadata ?? {
          registerTitle: '',
          dateRangeOrHeader: '',
          departmentOrLine: '',
          pageNumber: '',
        },
        entries: Array.isArray(parsed.entries) ? parsed.entries : [],
        masterCatalogTruncated: masterParts.length > cappedMaster.length,
        masterCatalogSentCount: cappedMaster.length,
      });
    } catch (error) {
      console.error('Register extraction failed:', error);
      const message =
        error instanceof Error ? error.message : 'Unexpected error during register extraction.';
      const statusCode = message.includes('403') || message.includes('PERMISSION_DENIED')
        ? 403
        : message.includes('429') || message.includes('RESOURCE_EXHAUSTED')
          ? 429
          : 500;
      res.status(statusCode).json({error: message});
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RegisterFlow server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
