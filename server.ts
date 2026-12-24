import 'dotenv/config';
import express from 'express';
import path from 'path';
import {fileURLToPath} from 'url';
import {GoogleGenAI, ThinkingLevel, Type} from '@google/genai';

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
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.MEDIUM,
          },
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
  app.use(express.json({limit: '25mb'}));

  // Return clean JSON errors for oversized or malformed JSON request bodies
  app.use(
    (
      err: Error & {type?: string; status?: number},
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      if (err?.type === 'entity.too.large' || err?.status === 413) {
        res.status(413).json({
          error:
            'Upload was too large for the server (HTTP 413). Try cropping the image or splitting a large PDF into individual pages.',
        });
        return;
      }
      if (err instanceof SyntaxError && 'body' in err) {
        res.status(400).json({error: 'Malformed JSON request payload.'});
        return;
      }
      next(err);
    },
  );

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

      // Cap master parts sent in prompt at 2500 rows to stay fast and avoid proxy timeouts
      const cappedMaster = masterParts.slice(0, 2500);
      const hasMaster = cappedMaster.length > 0;

      const cleanCell = (value?: string) =>
        (value || '').replace(/\t|\r|\n/g, ' ').replace(/\s+/g, ' ').trim();

      const masterCatalogBlock = hasMaster
        ? cappedMaster
            .map((p) => {
              const fields = [
                cleanCell(p.partCode),
                cleanCell(p.partName),
                cleanCell(p.uom),
                cleanCell(p.binLocation),
                cleanCell(p.machineLine),
              ];
              while (fields.length > 2 && !fields[fields.length - 1]) {
                fields.pop();
              }
              return fields.join('\t');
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
      const rawText = (response.text ?? '{}')
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '');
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
      const rawMessage =
        error instanceof Error ? error.message : 'Unexpected error during register extraction.';

      let readableMessage = rawMessage;
      const jsonStart = rawMessage.indexOf('{');
      if (jsonStart !== -1) {
        try {
          const parsedErr = JSON.parse(rawMessage.slice(jsonStart)) as {
            error?: {message?: string; status?: string; code?: number};
          };
          if (parsedErr?.error?.message) {
            readableMessage = parsedErr.error.message;
          }
        } catch {
          // Keep raw message if not JSON
        }
      }

      const isPermissionOrKeyError =
        rawMessage.includes('403') ||
        rawMessage.includes('PERMISSION_DENIED') ||
        rawMessage.includes('API_KEY_INVALID');
      const isQuotaError =
        rawMessage.includes('429') || rawMessage.includes('RESOURCE_EXHAUSTED');

      const statusCode = isPermissionOrKeyError
        ? 403
        : isQuotaError
          ? 429
          : 500;

      if (isPermissionOrKeyError) {
        readableMessage = `${readableMessage} Please check or select a billing-enabled API key in Settings > Secrets.`;
      } else if (isQuotaError) {
        readableMessage = `${readableMessage} You can select a billing-enabled API key in Settings > Secrets to increase your quota.`;
      }

      res.status(statusCode).json({error: readableMessage});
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
