/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { MonthlyState, SKUEconomics } from "../types";
import { SpreadsheetRow } from "../types/googleSheets";

// --- DRIVE API FUNCTIONS ---

export interface SpreadsheetFile {
  id: string;
  name: string;
  modifiedTime: string;
}

export const listSpreadsheets = async (token: string): Promise<SpreadsheetFile[]> => {
  const query = encodeURIComponent("mimeType='application/vnd.google-apps.spreadsheet' and trashed=false");
  const response = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc&pageSize=15`,
    {
      headers: {
        Authorization: `Bearer ${token}`
      }
    }
  );
  if (!response.ok) {
    throw new Error("Failed to query Google Drive");
  }
  const data = await response.json();
  return data.files || [];
};

// --- SHEETS API FUNCTIONS ---

export const createSpreadsheet = async (token: string, title: string): Promise<string> => {
  const response = await fetch("https://www.googleapis.com/sheets/v4/spreadsheets", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      properties: {
        title: title
      },
      sheets: [
        {
          properties: {
            title: "Master Forecast Model"
          }
        },
        {
          properties: {
            title: "SKU Assumptions"
          }
        }
      ]
    })
  });

  if (!response.ok) {
    throw new Error("Failed to create Google Spreadsheet");
  }
  const data = await response.json();
  return data.spreadsheetId;
};

export const exportPlanToSheet = async (
  token: string,
  spreadsheetId: string,
  states: MonthlyState[],
  economics: SKUEconomics,
  poSize: number
): Promise<void> => {
  // Format data for Master Forecast Model sheet
  const forecastHeaders = [
    "Month",
    "Month Index",
    "Demand (Units)",
    "Receipts (Units)",
    "Beginning Inventory",
    "Ending Inventory",
    "Actual Sold (Units)",
    "Stockout Units",
    "Revenue (USD)",
    "Total COGS (USD)",
    "Net Cash Flow (USD)",
    "Cumulative Cash (USD)"
  ];

  const forecastRows = states.map((s) => [
    s.monthLabel,
    s.monthIndex,
    s.demand,
    s.receipts,
    s.beginningInventory,
    s.endingInventory,
    s.soldUnits,
    s.stockoutUnits,
    s.revenue,
    s.totalCOGS,
    s.netCashFlow,
    s.cumulativeCash
  ]);

  const forecastValues = [forecastHeaders, ...forecastRows];

  // Format data for SKU Assumptions sheet
  const assumptionValues = [
    ["Assumption Parameter Name", "Value", "Notes / Description"],
    ["List Price (MSRP)", economics.listPrice, "Target retail shelf price before channel discounts"],
    ["Realization Rate", economics.realizationRate, "Average net price percentage realized after coupons/returns"],
    ["Landed Cost", economics.landedCost, "Factory per-unit production cost"],
    ["Freight Buffer Cost", economics.freightBuffer, "Blended freight, duty, customs per unit cost"],
    ["Platform Channel Fee %", economics.platformFeeRate, "Channel commission percentage (e.g. 15%)"],
    ["Fulfillment Cost / unit", economics.fulfillmentCost, "Post-production localized picking, packing, warehousing"],
    ["Marketing CAC / unit", economics.marketingCost, "Customer Acquisition Cost advertising allocation"],
    ["Monthly Fixed Burn", economics.fixedBurnMonthly, "Corporate operational burn (salaries, leases) per month"],
    ["Starting Cash", economics.startingCash, "Initial bank capital at Month 0 (July 1, 2026)"],
    ["Starting Stock (Units)", economics.startingInventory, "Initial warehouse stock at Month 0"],
    ["Purchase Order Size", poSize, "Planned summer PO production volume"]
  ];

  // Write Master Forecast Model
  const responseForecast = await fetch(
    `https://www.googleapis.com/sheets/v4/spreadsheets/${spreadsheetId}/values/Master%20Forecast%20Model!A1:L13?valueInputOption=USER_ENTERED`,
    {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        values: forecastValues
      })
    }
  );

  // Write SKU Assumptions
  const responseAssumptions = await fetch(
    `https://www.googleapis.com/sheets/v4/spreadsheets/${spreadsheetId}/values/SKU%20Assumptions!A1:C13?valueInputOption=USER_ENTERED`,
    {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        values: assumptionValues
      })
    }
  );

  if (!responseForecast.ok || !responseAssumptions.ok) {
    throw new Error("Failed to write forecast data to Google Spreadsheet");
  }
};

export interface ImportedData {
  demand: number[];
  receipts: number[];
  economics?: Partial<SKUEconomics>;
  poSize?: number;
}

export const importPlanFromSheet = async (token: string, spreadsheetId: string): Promise<ImportedData> => {
  // Read Master Forecast Model (Rows A2 to D13 for months 0 to 11)
  const forecastRes = await fetch(
    `https://www.googleapis.com/sheets/v4/spreadsheets/${spreadsheetId}/values/Master%20Forecast%20Model!A2:D13`,
    {
      headers: {
        Authorization: `Bearer ${token}`
      }
    }
  );

  // Read SKU Assumptions (Rows B2 to B12)
  const assumptionsRes = await fetch(
    `https://www.googleapis.com/sheets/v4/spreadsheets/${spreadsheetId}/values/SKU%20Assumptions!A2:B12`,
    {
      headers: {
        Authorization: `Bearer ${token}`
      }
    }
  );

  if (!forecastRes.ok) {
    throw new Error("Failed to read Google Sheet. Make sure the sheets tabs match our template format.");
  }

  const forecastData = await forecastRes.json();
  const forecastRows = forecastData.values || [];

  if (forecastRows.length === 0) {
    throw new Error("No forecast data rows found in spreadsheet. Check Master Forecast Model tab.");
  }

  const demand: number[] = new Array(12).fill(0);
  const receipts: number[] = new Array(12).fill(0);

  forecastRows.forEach((row: any[], i: number) => {
    if (i < 12) {
      // row[1] is monthIndex, row[2] is demand, row[3] is receipts
      const mIdx = row[1] !== undefined ? parseInt(row[1]) : i;
      const targetIdx = isNaN(mIdx) || mIdx < 0 || mIdx > 11 ? i : mIdx;
      
      const demandVal = row[2] !== undefined ? parseInt(row[2].toString().replace(/,/g, "")) : 0;
      const receiptsVal = row[3] !== undefined ? parseInt(row[3].toString().replace(/,/g, "")) : 0;
      
      demand[targetIdx] = isNaN(demandVal) ? 0 : demandVal;
      receipts[targetIdx] = isNaN(receiptsVal) ? 0 : receiptsVal;
    }
  });

  const imported: ImportedData = { demand, receipts };

  if (assumptionsRes.ok) {
    const assumptionsData = await assumptionsRes.json();
    const assumptionsRows = assumptionsData.values || [];
    const econ: Partial<SKUEconomics> = {};
    
    assumptionsRows.forEach((row: any[]) => {
      if (row.length >= 2) {
        const name = row[0]?.toString().trim();
        const val = parseFloat(row[1]?.toString().replace(/,/g, "") || "0");
        if (isNaN(val)) return;

        switch (name) {
          case "List Price (MSRP)":
            econ.listPrice = val;
            break;
          case "Realization Rate":
            econ.realizationRate = val;
            break;
          case "Landed Cost":
            econ.landedCost = val;
            break;
          case "Freight Buffer Cost":
            econ.freightBuffer = val;
            break;
          case "Platform Channel Fee %":
            econ.platformFeeRate = val;
            break;
          case "Fulfillment Cost / unit":
            econ.fulfillmentCost = val;
            break;
          case "Marketing CAC / unit":
            econ.marketingCost = val;
            break;
          case "Monthly Fixed Burn":
            econ.fixedBurnMonthly = val;
            break;
          case "Starting Cash":
            econ.startingCash = val;
            break;
          case "Starting Stock (Units)":
            econ.startingInventory = val;
            break;
          case "Purchase Order Size":
            imported.poSize = val;
            break;
        }
      }
    });
    
    if (Object.keys(econ).length > 0) {
      imported.economics = econ;
    }
  }

  return imported;
};
