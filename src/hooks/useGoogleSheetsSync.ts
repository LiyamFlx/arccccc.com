import { useState, useEffect } from "react";
import { User } from "firebase/auth";
import {
  initAuth,
  googleSignIn,
  logout,
  getAccessToken
} from "../services/authService";
import {
  listSpreadsheets,
  createSpreadsheet,
  exportPlanToSheet,
  importPlanFromSheet,
  SpreadsheetFile
} from "../services/sheetsService";
import { MonthlyState, SKUEconomics } from "../types";

export function useGoogleSheetsSync(
  addToast: (type: "success" | "error" | "info", message: string) => void,
  applyImport: (demand: number[], receipts: number[], economics: Partial<SKUEconomics>, poSize: number) => void
) {
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [googleToken, setGoogleToken] = useState<string | null>(null);
  const [isGoogleLoggingIn, setIsGoogleLoggingIn] = useState<boolean>(false);
  const [spreadsheets, setSpreadsheets] = useState<SpreadsheetFile[]>([]);
  const [isLoadingSpreadsheets, setIsLoadingSpreadsheets] = useState<boolean>(false);
  const [selectedSpreadsheetId, setSelectedSpreadsheetId] = useState<string>("");
  const [manualSpreadsheetId, setManualSpreadsheetId] = useState<string>("");
  const [exportTitle, setExportTitle] = useState<string>("Scanmarker Forecast Plan - " + new Date().toLocaleDateString());
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [isImporting, setIsImporting] = useState<boolean>(false);

  useEffect(() => {
    const unsubscribe = initAuth(
      (user, token) => {
        setGoogleUser(user);
        setGoogleToken(token);
        fetchRecentSpreadsheets(token);
      },
      () => {
        setGoogleUser(null);
        setGoogleToken(null);
      }
    );
    return () => unsubscribe();
  }, []);

  const fetchRecentSpreadsheets = async (token: string) => {
    setIsLoadingSpreadsheets(true);
    try {
      const list = await listSpreadsheets(token);
      setSpreadsheets(list);
      if (list.length > 0) {
        setSelectedSpreadsheetId(list[0].id);
      }
    } catch (err) {
      console.error("Error loading spreadsheets:", err);
    } finally {
      setIsLoadingSpreadsheets(false);
    }
  };

  const handleGoogleLogin = async () => {
    setIsGoogleLoggingIn(true);
    try {
      const res = await googleSignIn();
      if (res) {
        addToast("success", `Signed in successfully as ${res.user.displayName || res.user.email}`);
      }
    } catch (err: any) {
      addToast("error", "Google authentication failed: " + (err.message || ""));
    } finally {
      setIsGoogleLoggingIn(false);
    }
  };

  const handleGoogleLogout = async () => {
    try {
      await logout();
      addToast("info", "Signed out of Google.");
    } catch (err) {
      addToast("error", "Failed to sign out.");
    }
  };

  const handleExportNew = async (states: MonthlyState[], economics: SKUEconomics, poSize: number) => {
    if (!googleToken) {
      addToast("error", "Not authenticated with Google.");
      return;
    }
    setIsExporting(true);
    try {
      const sheetId = await createSpreadsheet(googleToken, exportTitle);
      await exportPlanToSheet(googleToken, sheetId, states, economics, poSize);
      addToast("success", "Successfully created and exported to new Google Sheet.");
      fetchRecentSpreadsheets(googleToken);
    } catch (err: any) {
      addToast("error", "Failed to export: " + (err.message || ""));
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportExisting = async (states: MonthlyState[], economics: SKUEconomics, poSize: number) => {
    if (!googleToken) {
      addToast("error", "Not authenticated with Google.");
      return;
    }
    
    let activeSheetId = selectedSpreadsheetId;
    if (manualSpreadsheetId) {
      activeSheetId = manualSpreadsheetId.trim();
    }

    if (!activeSheetId) {
      addToast("error", "Please select or provide a Spreadsheet ID to export to.");
      return;
    }

    setIsExporting(true);
    try {
      await exportPlanToSheet(googleToken, activeSheetId, states, economics, poSize);
      addToast("success", "Successfully exported data to existing Google Sheet.");
    } catch (err: any) {
      addToast("error", "Failed to export to spreadsheet: " + (err.message || ""));
    } finally {
      setIsExporting(false);
    }
  };

  const handleImport = async () => {
    if (!googleToken) {
      addToast("error", "Not authenticated with Google.");
      return;
    }

    let activeSheetId = selectedSpreadsheetId;
    if (manualSpreadsheetId) {
      activeSheetId = manualSpreadsheetId.trim();
    }

    if (!activeSheetId) {
      addToast("error", "Please select or provide a Spreadsheet ID to import from.");
      return;
    }

    setIsImporting(true);
    try {
      const imported = await importPlanFromSheet(googleToken, activeSheetId);
      
      applyImport(imported.demand, imported.receipts, imported.economics || {}, imported.poSize || 0);

      addToast("success", "Successfully imported plan from Google Sheet. Switch to Extensive Mode to see changes.");
    } catch (err: any) {
      addToast("error", "Import failed: " + (err.message || "Check spreadsheet tab names"));
    } finally {
      setIsImporting(false);
    }
  };

  const handleQuickSync = async (states: MonthlyState[], economics: SKUEconomics, poSize: number) => {
    setIsExporting(true);
    const executeSync = async (token: string, sheetId: string) => {
      try {
        await exportPlanToSheet(token, sheetId, states, economics, poSize);
        addToast("success", "Exported latest baseline to Master Forecast.");
        
        const imported = await importPlanFromSheet(token, sheetId);
        
        applyImport(imported.demand, imported.receipts, imported.economics || {}, imported.poSize || 0);

        addToast("success", "Refreshed calculations. Two-way sync complete.");
      } catch (err: any) {
        addToast("error", "Quick Sync execution failed: " + (err.message || "Please check sheet access."));
      }
    };

    try {
      if (!googleToken) {
        const res = await googleSignIn();
        if (res) {
          addToast("success", "Signed in for Sync. Initiating...");
          
          let targetSheetId = "";
          try {
            const list = await listSpreadsheets(res.accessToken);
            const existingMaster = list.find(s => s.name === "Scanmarker Master Forecast");
            if (existingMaster) {
              targetSheetId = existingMaster.id;
            } else {
              targetSheetId = await createSpreadsheet(res.accessToken, "Scanmarker Master Forecast");
            }
          } catch(e) {
            targetSheetId = await createSpreadsheet(res.accessToken, "Scanmarker Master Forecast");
          }
          await executeSync(res.accessToken, targetSheetId);
        } else {
          addToast("error", "Google auth failed: " + (""));
        }
      } else {
        let activeSheetId = selectedSpreadsheetId;
        if (manualSpreadsheetId) activeSheetId = manualSpreadsheetId.trim();

        if (!activeSheetId) {
          const list = await listSpreadsheets(googleToken);
          const existingMaster = list.find(s => s.name === "Scanmarker Master Forecast");
          if (existingMaster) {
            activeSheetId = existingMaster.id;
          } else {
            activeSheetId = await createSpreadsheet(googleToken, "Scanmarker Master Forecast");
          }
        }
        if (!activeSheetId) {
          addToast("error", "Failed to resolve active Google Sheet: ");
          return;
        }

        await executeSync(googleToken, activeSheetId);
      }
    } finally {
      setIsExporting(false);
    }
  };

  return {
    googleUser,
    googleToken,
    isGoogleLoggingIn,
    spreadsheets,
    isLoadingSpreadsheets,
    selectedSpreadsheetId,
    setSelectedSpreadsheetId,
    manualSpreadsheetId,
    setManualSpreadsheetId,
    exportTitle,
    setExportTitle,
    isExporting,
    isImporting,
    handleGoogleLogin,
    handleGoogleLogout,
    handleExportNew,
    handleExportExisting,
    handleImport,
    handleQuickSync
  };
}
