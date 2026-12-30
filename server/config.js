import 'dotenv/config';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  DEFAULT_GOOGLE_SHEET_ID,
  SHEET_GROUPS,
  SHEETS,
  SHEET_MAP,
} from '../shared/sheets.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ROOT_DIR = path.resolve(__dirname, '..');
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const UPLOADS_DIR = path.join(ROOT_DIR, 'uploads');
export const DIST_DIR = path.join(ROOT_DIR, 'dist');

export const CONFIG = {
  port: Number(process.env.PORT || 3000),
  teacherPassword: process.env.TEACHER_PASSWORD || 'giaovien2026',
  authSecret: process.env.AUTH_SECRET || 'thcs-binh-tan-html-portal-secret-2026',
  googleSheetId: process.env.GOOGLE_SHEET_ID || DEFAULT_GOOGLE_SHEET_ID,
  googleSheetsApiKey: (process.env.GOOGLE_SHEETS_API_KEY || '').trim(),
  googleAppsScriptUrl: (process.env.GOOGLE_APPS_SCRIPT_URL || '').trim(),
  googleAppsScriptSecret: (process.env.GOOGLE_APPS_SCRIPT_SECRET || '').trim(),
};

export { SHEET_GROUPS, SHEETS, SHEET_MAP };
