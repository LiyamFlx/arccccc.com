/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface SKUEconomics {
  listPrice: number;
  realizationRate: number; // e.g. 0.885 for 88.5%
  landedCost: number; // cost per unit paid to factory, e.g. 36.76
  freightBuffer: number; // shipping/buffer cost per unit, e.g. 5.00
  platformFeeRate: number; // e.g. 0.15 for 15%
  fulfillmentCost: number; // shipping & warehouse per unit, e.g. 15.00
  marketingCost: number; // ad spend per unit, e.g. 40.00
  fixedBurnMonthly: number; // fixed operational cost per month, e.g. 140,000
  startingCash: number; // seed cash, e.g. 110,000
  startingInventory: number; // seed stock, e.g. 2,500
}

export interface SlimParameters {
  baseDemand: number; // units per month, e.g. 1,000
  q4PeakMultiplier: number; // e.g. 2.2x
  q1DipMultiplier: number; // e.g. 0.6x
  momGrowthTrend: number; // MoM trend percentage, e.g. 0.02 for 2%
}

export interface POTerms {
  depositRate: number; // e.g. 0.40 for 40%
  shipmentRate: number; // e.g. 0.40 for 40%
  deliveryRate: number; // e.g. 0.20 for 20%
  depositMonthIndex: number; // Month index when deposit is paid (typically July/Month 0)
  shipmentMonthIndex: number; // Month index when second payment is paid (September/Month 2)
  deliveryMonthIndex: number; // Month index when final receipt payment is paid (December/Month 5)
}

export interface ReceiptSchedule {
  batch1Rate: number; // e.g. 0.40 for 40%
  batch2Rate: number; // e.g. 0.40 for 40%
  batch3Rate: number; // e.g. 0.20 for 20%
  batch1MonthIndex: number; // Month index when batch 1 arrives (September/Month 2)
  batch2MonthIndex: number; // Month index when batch 2 arrives (November/Month 4)
  batch3MonthIndex: number; // Month index when batch 3 arrives (December/Month 5)
}

export interface MonthlyState {
  monthIndex: number; // 0..11
  monthLabel: string; // "Jul '26", etc.
  demand: number; // unit demand
  receipts: number; // unit receipts
  beginningInventory: number; // start of month inventory
  availableStock: number; // beginningInventory + receipts
  soldUnits: number; // MIN(demand, availableStock)
  stockoutUnits: number; // MAX(0, demand - availableStock)
  endingInventory: number; // availableStock - soldUnits
  
  // Financial lines (all in USD)
  asp: number; // average selling price = listPrice * realizationRate
  revenue: number; // soldUnits * asp
  cogsLanded: number; // soldUnits * landedCost
  cogsFees: number; // revenue * platformFeeRate
  cogsShipping: number; // soldUnits * fulfillmentCost
  cogsMarketing: number; // soldUnits * marketingCost
  totalCOGS: number; // sum of above COGS
  grossProfit: number; // revenue - totalCOGS
  fixedBurn: number; // SKU fixed burn
  netProfit: number; // grossProfit - fixedBurn
  
  // Cash flow lines (lagged collections and scheduled factory pay)
  cashCollections: number;
  supplierPayments: number;
  netCashFlow: number;
  cumulativeCash: number;
}

export interface Scenario {
  id: string;
  name: string;
  description: string;
  poSize: number;
  poLandedCost: number;
  mode: "slim" | "extensive";
  economics: SKUEconomics;
  slimParams: SlimParameters;
  poTerms: POTerms;
  receiptSchedule: ReceiptSchedule;
  extensiveDemand?: number[];
  extensiveReceipts?: number[];
}

export interface AdvisoryAlert {
  id: string;
  type: "risk" | "info" | "success" | "warning";
  title: string;
  message: string;
  metric?: string;
}

export interface SensitivityPoint {
  poSize: number;
  cashTrough: number;
  cashTroughMonth: string;
  endingCash: number;
  stockoutUnits: number;
  lostRevenue: number;
  totalRevenue: number;
}

export interface SimulationSummary {
  totalRevenue: number;
  totalCOGS: number;
  totalGrossProfit: number;
  grossProfitMargin: number;
  totalDemand: number;
  totalSoldUnits: number;
  totalStockoutUnits: number;
  totalLostRevenue: number;
  cashTrough: number;
  cashTroughMonth: string;
  endingCash: number;
  netFYCashChange: number;
}

export interface ToastMessage {
  id: string;
  type: "success" | "error" | "info";
  message: string;
}

