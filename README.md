# RegisterFlow — FMCG Spare Parts Digitizer

Convert legacy handwritten spare parts registers into structured digital Excel workbooks, validated against your plant's **Spare Master** catalog.

Built with React, TypeScript, Vite, Tailwind CSS, Express, SheetJS (`xlsx`), and the Google GenAI SDK (`@google/genai`).

---

## Features

- **Spare Master Excel Catalog (`Spare Master` tab)**
  - Upload `.xlsx`, `.xls`, or `.csv` master files (or download the included template).
  - Select any worksheet and map your **Part Code**, **Part Description**, **UOM**, **Machine / Line**, **Bin Location**, and **Category** columns.
  - Toggle between **Strict Master Only** (constrain matches strictly to approved catalog codes) and **Match + Keep Unlisted** (also preserve unlisted handwritten rows for review).
  - Master catalog is saved locally in your browser (`localStorage`).
- **Multiple Input Methods (`Workspace` tab)**
  - **Upload scans:** Drag and drop JPG, PNG, WebP, or PDF register pages.
  - **Multi-page Camera Capture:** Photograph physical logbooks directly from a phone or laptop camera with alignment guides, front/rear camera switching, 90° rotation, filmstrip review, and a native camera fallback.
  - **Google Drive Folders:** Browse **My Drive**, **Shared with me**, or **Shared Drives** (read-only) to import individual scans, an entire folder of register pages, or a Spare Master Excel file / Google Sheet.
- **Side-by-Side Verification & Editing**
  - Inspect original register scans (zoom and rotate) alongside an editable spreadsheet grid.
  - Reassign uncertain rows to any part from your Spare Master using the searchable picker.
  - Filter by **All**, **Needs Review**, **Matched**, or **Unmatched**, add/delete rows, and mark rows as verified.
- **Multi-Sheet Digital Workbook Export (`Digital Workbook` tab)**
  - Export to **`.xlsx`** with three worksheets:
    - `Register_Entries` — full normalized transaction lines with raw handwritten reference text
    - `Part_Summary` — aggregated Issue, Receipt, Return, and Net Movement totals per part
    - `Review_Exceptions` — unmatched or unverified rows for follow-up
  - Or export a flat **`.csv`** file.

---

## Getting Started

Each teammate should use **their own** free-tier `GEMINI_API_KEY` rather than sharing a single personal key.

### Option A: Run in Google AI Studio (Recommended)

1. Import this GitHub repository into your own Google AI Studio account.
2. Create your own free-tier Gemini API key in Google AI Studio.
3. Add it under **Settings > Secrets** as `GEMINI_API_KEY`.
4. Run the app in the preview or click **Publish** to create your own link.

### Option B: Run Locally

**Prerequisites:** Node.js 20+ and npm.

1. Clone the repository and install dependencies:
   ```bash
   git clone <your-repo-url>
   cd <repo-folder>
   npm install
   ```
2. Create your local environment file from `.env.example`:
   ```bash
   cp .env.example .env
   ```
   Open `.env` and set your own Gemini API key:
   ```env
   GEMINI_API_KEY="YOUR_GEMINI_API_KEY"
   ```
3. Start the full-stack server:
   ```bash
   npm run dev
   ```
4. Open `http://localhost:3000` in your browser.

> **Important:** Register extraction runs on the Express backend (`server.ts`) via `/api/extract-register` so your `GEMINI_API_KEY` never reaches the browser. Static-only hosts (such as GitHub Pages) cannot run the extraction endpoint on their own.

---

## Google Drive Integration Notes

- The **Google Drive** browser uses read-only access (`https://www.googleapis.com/auth/drive.readonly`) with client-side Firebase Authentication (`firebase-applet-config.json`).
- Access tokens are kept **in memory only** and cleared on sign-out.
- If collaborators want to use the Google Drive button on their own copy or domain:
  - The repository owner must add their Google email addresses under **Google Cloud Console → OAuth consent screen / Audience → Test Users** (or configure the app as **Internal** for the same organization domain).
  - Any new hosted URL must be added under **Firebase Console → Authentication → Settings → Authorized domains**.
- **Local file upload** and **camera capture** work out of the box without any Google Drive configuration.

---

## Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Starts the Express + Vite server on port `3000` (`tsx server.ts`) |
| `npm run build` | Builds the frontend bundle to `dist/` |
| `npm run lint` | Runs TypeScript type-checking (`tsc --noEmit`) |
| `npm run start` | Runs `server.ts` in production mode |

---

## Project Structure

```text
├── server.ts                         # Express server + Gemini /api/extract-register route
├── firebase-applet-config.json       # Firebase config for client-side Google Sign-In
├── .env.example                      # Template for required environment variables
└── src/
    ├── App.tsx                       # App shell, navigation, extraction workflow, state
    ├── types.ts                      # Shared TypeScript types
    ├── components/
    │   ├── RegisterWorkspace.tsx     # Page queue, scan viewer, editable grid
    │   ├── MasterCatalogView.tsx     # Spare Master importer, column mapper, catalog table
    │   ├── MasterPartPicker.tsx      # Searchable Master part reassignment dropdown
    │   ├── CameraCaptureModal.tsx    # Multi-page browser camera capture modal
    │   ├── GoogleDriveModal.tsx      # Read-only Google Drive folder browser & importer
    │   └── WorkbookExportView.tsx    # Multi-sheet workbook preview & export
    └── utils/
        ├── excel.ts                  # SheetJS parsing, mapping, reconciliation & export
        ├── googleAuth.ts             # Firebase Auth + in-memory Drive token cache
        └── googleDrive.ts            # Google Drive REST API v3 client
```

---

## Security & Repo Etiquette

- Never commit `.env` files or API keys to GitHub (`.gitignore` already excludes `.env*` while keeping `.env.example`).
- When contributing updates, create a feature branch and open a pull request into `main`.
