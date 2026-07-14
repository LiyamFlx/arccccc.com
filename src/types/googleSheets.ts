import { SpreadsheetFile } from "../services/sheetsService";
import { User } from "firebase/auth";

export interface GoogleSheetsState {
  googleUser: User | null;
  googleToken: string | null;
  isGoogleLoggingIn: boolean;
  spreadsheets: SpreadsheetFile[];
  isLoadingSpreadsheets: boolean;
  selectedSpreadsheetId: string;
  manualSpreadsheetId: string;
  exportTitle: string;
  isExporting: boolean;
  isImporting: boolean;
}

export type SpreadsheetCell = string | number | boolean;
export type SpreadsheetRow = SpreadsheetCell[];
