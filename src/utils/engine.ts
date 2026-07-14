/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  SKUEconomics,
  SlimParameters,
  POTerms,
  ReceiptSchedule,
  MonthlyState,
  SensitivityPoint,
  Scenario,
  AdvisoryAlert,
  SimulationSummary
} from "../types";

export const MONTH_LABELS = [
  "Jul '26", "Aug '26", "Sep '26", "Oct '26", "Nov '26", "Dec '26",
  "Jan '27", "Feb '27", "Mar '27", "Apr '27", "May '27", "Jun '27"
];

// Base seasonal factors representing the consumer electronics and holiday peak curves
export const BASE_SEASONAL_FACTORS = [
  0.85,  // Jul
  0.90,  // Aug
  1.05,  // Sep
  1.15,  // Oct
  1.00,  // Nov (will be scaled by Q4 Peak Multiplier)
  1.00,  // Dec (will be scaled by Q4 Peak Multiplier)
  1.00,  // Jan (will be scaled by Q1 Dip Multiplier)
  1.00,  // Feb (will be scaled by Q1 Dip Multiplier)
  1.00,  // Mar (will be scaled by Q1 Dip Multiplier)
  0.85,  // Apr
  1.00,  // May
  1.10   // Jun
];

// Default configurations matching the Product Charter
export const DEFAULT_ECONOMICS: SKUEconomics = {
  listPrice: 249.00,
  realizationRate: 0.88586, // Calibrated to yield exactly ~$220.58 ASP
  landedCost: 36.76,
  freightBuffer: 5.00,
  platformFeeRate: 0.15, // 15% channel commission
  fulfillmentCost: 15.00,
  marketingCost: 40.00,
  fixedBurnMonthly: 140000, // $1.68M annualized fixed burn
  startingCash: 110000,
  startingInventory: 2500
};

export const DEFAULT_SLIM_PARAMS: SlimParameters = {
  baseDemand: 1000,
  q4PeakMultiplier: 2.2, // holiday peak (Nov/Dec)
  q1DipMultiplier: 0.6,  // winter dip (Jan/Feb/Mar)
  momGrowthTrend: 0.02   // 2% MoM growth rate
};

export const DEFAULT_PO_TERMS: POTerms = {
  depositRate: 0.40,      // 40% paid on order placement (July)
  shipmentRate: 0.40,     // 40% paid on shipment (Sept)
  deliveryRate: 0.20,     // 20% paid on final delivery (Dec)
  depositMonthIndex: 0,   // Month 0 (July)
  shipmentMonthIndex: 2,  // Month 2 (September)
  deliveryMonthIndex: 5   // Month 5 (December)
};

export const DEFAULT_RECEIPT_SCHEDULE: ReceiptSchedule = {
  batch1Rate: 0.40,       // 40% of inventory arrives in Sept
  batch2Rate: 0.40,       // 40% of inventory arrives in Nov
  batch3Rate: 0.20,       // 20% of inventory arrives in Dec
  batch1MonthIndex: 2,    // Month 2 (September)
  batch2MonthIndex: 4,    // Month 4 (November)
  batch3MonthIndex: 5     // Month 5 (December)
};

/**
 * Generate monthly demands using Slim Mode formula:
 * Demand(t) = BaseDemand * SeasonalFactor(t) * (1 + MoM_Trend)^t
 */
export function calculateSlimDemand(params: SlimParameters): number[] {
  return MONTH_LABELS.map((_, t) => {
    let factor = BASE_SEASONAL_FACTORS[t];
    if (t === 4 || t === 5) {
      factor = factor * params.q4PeakMultiplier;
    } else if (t === 6 || t === 7 || t === 8) {
      factor = factor * params.q1DipMultiplier;
    }
    const growth = Math.pow(1 + params.momGrowthTrend, t);
    return Math.round(params.baseDemand * factor * growth);
  });
}

/**
 * Generate default receipts based on PO size and Receipt Schedule
 */
export function calculateReceipts(poSize: number, schedule: ReceiptSchedule): number[] {
  const receipts = new Array(12).fill(0);
  receipts[schedule.batch1MonthIndex] = Math.round(poSize * schedule.batch1Rate);
  receipts[schedule.batch2MonthIndex] = Math.round(poSize * schedule.batch2Rate);
  receipts[schedule.batch3MonthIndex] = Math.round(poSize * schedule.batch3Rate);
  
  // Clean up rounding mismatch if any
  const sum = receipts.reduce((a, b) => a + b, 0);
  const diff = poSize - sum;
  if (diff !== 0) {
    receipts[schedule.batch1MonthIndex] += diff;
  }
  return receipts;
}

/**
 * Run the core engine simulation and return full state metrics
 */
export function calculateEngine(
  mode: "slim" | "extensive",
  economics: SKUEconomics,
  slimParams: SlimParameters,
  extensiveDemand: number[],
  extensiveReceipts: number[],
  poSize: number,
  poTerms: POTerms,
  receiptSchedule: ReceiptSchedule
): MonthlyState[] {
  // 1. Establish demand array
  const demandList = mode === "slim" ? calculateSlimDemand(slimParams) : [...extensiveDemand];
  
  // 2. Establish receipt array
  const receiptList = mode === "slim" ? calculateReceipts(poSize, receiptSchedule) : [...extensiveReceipts];

  // ASP calculation
  const asp = economics.listPrice * economics.realizationRate;

  // Let's model historical June sales for lagged collections
  // Standard June sales are about 1,000 units
  const historicalJuneSales = 1000;
  const historicalJuneRev = historicalJuneSales * asp;

  // Pre-calculate supplier payments for the PO
  const poTotalCost = poSize * economics.landedCost;
  const supplierPaymentsList = new Array(12).fill(0);
  supplierPaymentsList[poTerms.depositMonthIndex] += poTotalCost * poTerms.depositRate;
  supplierPaymentsList[poTerms.shipmentMonthIndex] += poTotalCost * poTerms.shipmentRate;
  supplierPaymentsList[poTerms.deliveryMonthIndex] += poTotalCost * poTerms.deliveryRate;

  const states: MonthlyState[] = [];
  let currentInventory = economics.startingInventory;
  let currentCash = economics.startingCash;

  for (let t = 0; t < 12; t++) {
    const demand = demandList[t] || 0;
    const receipts = receiptList[t] || 0;
    const beginningInventory = currentInventory;
    const availableStock = beginningInventory + receipts;
    const soldUnits = Math.min(demand, availableStock);
    const stockoutUnits = Math.max(0, demand - availableStock);
    const endingInventory = availableStock - soldUnits;
    currentInventory = endingInventory;

    // Financial calculations
    const revenue = soldUnits * asp;
    const cogsLanded = soldUnits * economics.landedCost;
    const cogsFees = revenue * economics.platformFeeRate;
    const cogsShipping = soldUnits * economics.fulfillmentCost;
    const cogsMarketing = soldUnits * economics.marketingCost;
    const totalCOGS = cogsLanded + cogsFees + cogsShipping + cogsMarketing;
    const grossProfit = revenue - totalCOGS;
    const fixedBurn = economics.fixedBurnMonthly;
    const netProfit = grossProfit - fixedBurn;

    // Lagged collections: 40% current month, 60% previous month
    const prevMonthRevenue = t === 0 ? historicalJuneRev : states[t - 1].revenue;
    const cashCollections = (revenue * 0.40) + (prevMonthRevenue * 0.60);

    // Supplier payments (landed cost of factory order is paid per the terms schedule,
    // but shipping, platform fees, CAC are paid current month as they are operational)
    const factoryPayment = supplierPaymentsList[t] || 0;
    const otherOpexPaid = cogsFees + cogsShipping + cogsMarketing + fixedBurn;

    const netCashFlow = cashCollections - factoryPayment - otherOpexPaid;
    currentCash += netCashFlow;

    states.push({
      monthIndex: t,
      monthLabel: MONTH_LABELS[t],
      demand,
      receipts,
      beginningInventory,
      availableStock,
      soldUnits,
      stockoutUnits,
      endingInventory,
      asp,
      revenue,
      cogsLanded,
      cogsFees,
      cogsShipping,
      cogsMarketing,
      totalCOGS,
      grossProfit,
      fixedBurn,
      netProfit,
      cashCollections,
      supplierPayments: factoryPayment,
      netCashFlow,
      cumulativeCash: currentCash
    });
  }

  return states;
}

/**
 * Returns summary stats of the full fiscal year simulation
 */
export function getSummaryStats(states: MonthlyState[]): SimulationSummary {
  const totalRevenue = states.reduce((sum, s) => sum + s.revenue, 0);
  const totalCOGS = states.reduce((sum, s) => sum + s.totalCOGS, 0);
  const totalGrossProfit = totalRevenue - totalCOGS;
  const grossProfitMargin = totalRevenue > 0 ? (totalGrossProfit / totalRevenue) * 100 : 0;
  
  const totalDemand = states.reduce((sum, s) => sum + s.demand, 0);
  const totalSoldUnits = states.reduce((sum, s) => sum + s.soldUnits, 0);
  const totalStockoutUnits = states.reduce((sum, s) => sum + s.stockoutUnits, 0);
  const totalLostRevenue = totalStockoutUnits * (states[0]?.asp || 0);

  // Find the deepest cash trough and the month it occurs in
  let cashTrough = Infinity;
  let cashTroughMonthIndex = 0;
  states.forEach((s, idx) => {
    if (s.cumulativeCash < cashTrough) {
      cashTrough = s.cumulativeCash;
      cashTroughMonthIndex = idx;
    }
  });

  const endingCash = states[11]?.cumulativeCash || 0;
  const netCashChange = endingCash - states[0].beginningInventory; // rough net change
  const netFYCashChange = endingCash - states[0].cumulativeCash + states[0].netCashFlow; // true change across FY

  return {
    totalRevenue,
    totalCOGS,
    totalGrossProfit,
    grossProfitMargin,
    totalDemand,
    totalSoldUnits,
    totalStockoutUnits,
    totalLostRevenue,
    cashTrough,
    cashTroughMonth: MONTH_LABELS[cashTroughMonthIndex],
    endingCash,
    netFYCashChange
  };
}

/**
 * Sensitivity Analysis: Sweep across different PO sizes to see impact on trough, ending cash, and lost sales
 */
export function runSensitivitySweep(
  mode: "slim" | "extensive",
  economics: SKUEconomics,
  slimParams: SlimParameters,
  extensiveDemand: number[],
  extensiveReceipts: number[],
  poTerms: POTerms,
  receiptSchedule: ReceiptSchedule
): SensitivityPoint[] {
  const sweepPoints = [5000, 7500, 10000, 12500, 15000, 17000, 19000, 21000, 23000, 25000];
  return sweepPoints.map(size => {
    const customReceipts = calculateReceipts(size, receiptSchedule);
    const states = calculateEngine(
      mode,
      economics,
      slimParams,
      extensiveDemand,
      customReceipts, // receipts correspond to swept PO size
      size,
      poTerms,
      receiptSchedule
    );
    const summary = getSummaryStats(states);
    return {
      poSize: size,
      cashTrough: summary.cashTrough,
      cashTroughMonth: summary.cashTroughMonth,
      endingCash: summary.endingCash,
      stockoutUnits: summary.totalStockoutUnits,
      lostRevenue: summary.totalLostRevenue,
      totalRevenue: summary.totalRevenue
    };
  });
}

/**
 * Goal Seek Solver: Binary search or iterative solver to find:
 * 1. Max PO Size that keeps cash trough above target.
 * 2. Min PO Size that keeps stockout units under target.
 */
export function goalSeekMaxPO(
  targetTrough: number,
  mode: "slim" | "extensive",
  economics: SKUEconomics,
  slimParams: SlimParameters,
  extensiveDemand: number[],
  poTerms: POTerms,
  receiptSchedule: ReceiptSchedule
): number {
  let low = 0;
  let high = 40000;
  let bestPO = 0;

  for (let i = 0; i < 20; i++) {
    const mid = Math.round((low + high) / 2);
    const customReceipts = calculateReceipts(mid, receiptSchedule);
    const states = calculateEngine(
      mode,
      economics,
      slimParams,
      extensiveDemand,
      customReceipts,
      mid,
      poTerms,
      receiptSchedule
    );
    const summary = getSummaryStats(states);

    if (summary.cashTrough >= targetTrough) {
      bestPO = mid;
      low = mid + 1; // Try larger order
    } else {
      high = mid - 1; // Order is too expensive, try smaller
    }
  }

  return bestPO;
}

export function goalSeekMinPOForStockout(
  maxAllowedStockouts: number,
  mode: "slim" | "extensive",
  economics: SKUEconomics,
  slimParams: SlimParameters,
  extensiveDemand: number[],
  poTerms: POTerms,
  receiptSchedule: ReceiptSchedule
): number {
  let low = 0;
  let high = 40000;
  let bestPO = 40000;

  for (let i = 0; i < 20; i++) {
    const mid = Math.round((low + high) / 2);
    const customReceipts = calculateReceipts(mid, receiptSchedule);
    const states = calculateEngine(
      mode,
      economics,
      slimParams,
      extensiveDemand,
      customReceipts,
      mid,
      poTerms,
      receiptSchedule
    );
    const summary = getSummaryStats(states);

    if (summary.totalStockoutUnits <= maxAllowedStockouts) {
      bestPO = mid;
      high = mid - 1; // Try smaller order to see if it still suffices
    } else {
      low = mid + 1; // Needs more units
    }
  }

  return bestPO;
}

/**
 * Helper to generate CSV export string compatible with Excel/Sheets
 */
export function generateCSVExport(states: MonthlyState[], economics: SKUEconomics, poSize: number): string {
  const summary = getSummaryStats(states);
  let csv = "SCANMARKER MASTER ENGINE - WORKING CAPITAL PLAN RECORD\n";
  csv += `Export Timestamp,${new Date().toISOString()}\n`;
  csv += `Plan Mode,${states[0].demand !== calculateSlimDemand(DEFAULT_SLIM_PARAMS)[0] ? "Extensive" : "Slim"}\n`;
  csv += `PO Committed Size,${poSize} units\n`;
  csv += `Total FY27 Revenue,$${summary.totalRevenue.toFixed(2)}\n`;
  csv += `Total FY27 Gross Profit,$${summary.totalGrossProfit.toFixed(2)} (${summary.grossProfitMargin.toFixed(1)}% Margin)\n`;
  csv += `Deepest Cash Trough,$${summary.cashTrough.toFixed(2)} (${summary.cashTroughMonth})\n`;
  csv += `Ending Cash Balance,$${summary.endingCash.toFixed(2)}\n\n`;

  // Main table header
  csv += "Month,Demand (Units),Receipts (Units),Beginning Stock,Ending Stock,Units Sold,Stockouts,ASP ($),Revenue ($),Landed Cost Paid ($),Other OpEx Paid ($),Cash Collections ($),Supplier Payments ($),Monthly Net Cash Flow ($),Cumulative Cash Balance ($)\n";

  states.forEach(s => {
    csv += `${s.monthLabel},${s.demand},${s.receipts},${s.beginningInventory},${s.endingInventory},${s.soldUnits},${s.stockoutUnits},${s.asp.toFixed(2)},${s.revenue.toFixed(2)},${s.cogsLanded.toFixed(2)},${(s.totalCOGS - s.cogsLanded).toFixed(2)},${s.cashCollections.toFixed(2)},${s.supplierPayments.toFixed(2)},${s.netCashFlow.toFixed(2)},${s.cumulativeCash.toFixed(2)}\n`;
  });

  return csv;
}

/**
 * Creates the Markdown content for the AI Briefing (Clipboard generator)
 */
export function generateAIBriefingMarkdown(states: MonthlyState[], economics: SKUEconomics, poSize: number): string {
  const summary = getSummaryStats(states);
  const advisories = generateDynamicAdvisories(states, summary, economics);

  return `# SCANMARKER WORKING CAPITAL ENGINE - DECISION BRIEF

## Executive Summary
*   **Total committed PO Size**: ${poSize.toLocaleString()} units (@ $${economics.landedCost.toFixed(2)}/unit Landed Cost)
*   **FY27 Projected Revenue**: $${(summary.totalRevenue / 1000000).toFixed(2)}M
*   **FY27 Projected Gross Profit**: $${(summary.totalGrossProfit / 1000000).toFixed(2)}M (Margin: ${summary.grossProfitMargin.toFixed(1)}%)
*   **Deepest Cash Trough**: $${(summary.cashTrough / 1000).toFixed(0)}K in **${summary.cashTroughMonth}**
*   **FY Ending Cash**: $${(summary.endingCash / 1000).toFixed(0)}K (Net Change of $${((summary.endingCash - economics.startingCash) / 1000).toFixed(0)}K)
*   **Total Lost Sales (Stockouts)**: ${summary.totalStockoutUnits.toLocaleString()} units ($${(summary.totalLostRevenue / 1000).toFixed(0)}K lost revenue)

## Key Advisories
${advisories.map(a => `*   **[${a.type.toUpperCase()}] ${a.title}**: ${a.message}`).join("\n")}

## Per-SKU Assumptions
*   **List Price**: $${economics.listPrice.toFixed(2)}
*   **Realization Rate**: ${(economics.realizationRate * 100).toFixed(1)}%
*   **ASP**: $${(economics.listPrice * economics.realizationRate).toFixed(2)}
*   **Landed Cost + Freight Buffer**: $${economics.landedCost.toFixed(2)} + $${economics.freightBuffer.toFixed(2)}
*   **Monthly Fixed Burn**: $${economics.fixedBurnMonthly.toLocaleString()}/month ($${(economics.fixedBurnMonthly * 12 / 1000000).toFixed(2)}M Annualized)
*   **Starting Cash / Inventory**: $${economics.startingCash.toLocaleString()} / ${economics.startingInventory.toLocaleString()} units

## Month-by-Month Cash Flow Summary
| Month | Demand | Receipts | Sold | Stockout | Net Cash Flow | Cum. Cash |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
${states.map(s => `| ${s.monthLabel} | ${s.demand.toLocaleString()} | ${s.receipts.toLocaleString()} | ${s.soldUnits.toLocaleString()} | ${s.stockoutUnits.toLocaleString()} | $${(s.netCashFlow / 1000).toFixed(1)}K | $${(s.cumulativeCash / 1000).toFixed(1)}K |`).join("\n")}

---
*Generated by SCANMARKER Master Engine (Digital Twin v1.0). Ready for paste into Gemini, ChatGPT, or Lender briefs.*`;
}

/**
 * Generate dynamic advisory alerts based on current state
 */
export function generateDynamicAdvisories(
  states: MonthlyState[],
  summary: ReturnType<typeof getSummaryStats>,
  economics: SKUEconomics
): AdvisoryAlert[] {
  const alerts: AdvisoryAlert[] = [];

  // Cash Trough Alerts
  if (summary.cashTrough < 0) {
    alerts.push({
      id: "trough_negative",
      type: "risk",
      title: "Insolvency Risk - Cash Deficit Detected",
      message: `Your cash balance dips into a negative trough of -$${Math.abs(Math.round(summary.cashTrough)).toLocaleString()} in ${summary.cashTroughMonth}. You must secure financing of at least this size, increase starting cash, or reduce early supplier payment commitments.`,
      metric: `-$${Math.abs(Math.round(summary.cashTrough)).toLocaleString()}`
    });
  } else if (summary.cashTrough < 50000) {
    alerts.push({
      id: "trough_low",
      type: "warning",
      title: "Thin Liquidity Buffer",
      message: `Your cash trough dips to $${Math.round(summary.cashTrough).toLocaleString()} in ${summary.cashTroughMonth}, which represents less than half of your monthly fixed burn ($${economics.fixedBurnMonthly.toLocaleString()}). Any collection lag or shipping delay will trigger immediate cash strain.`,
      metric: `$${Math.round(summary.cashTrough).toLocaleString()}`
    });
  } else {
    alerts.push({
      id: "trough_healthy",
      type: "success",
      title: "Secure Liquidity Cushion",
      message: `Minimum cash trough of $${Math.round(summary.cashTrough).toLocaleString()} is held successfully in ${summary.cashTroughMonth}. The business maintains enough runway to absorb standard operational variations without external financing.`,
      metric: `$${Math.round(summary.cashTrough).toLocaleString()}`
    });
  }

  // Stockout Alerts
  if (summary.totalStockoutUnits > 0) {
    alerts.push({
      id: "stockout_risk",
      type: "risk",
      title: `Stockout Losses: ${summary.totalStockoutUnits.toLocaleString()} Units`,
      message: `Customer demand exceeds available inventory, causing $${Math.round(summary.totalLostRevenue).toLocaleString()} in lost gross revenue. Consider adjusting your PO batch receipts or bringing delivery forward to capture this stranded demand.`,
      metric: `-$${Math.round(summary.totalLostRevenue).toLocaleString()}`
    });
  } else {
    alerts.push({
      id: "stockout_clean",
      type: "success",
      title: "100% Demand Satisfaction",
      message: "Your inventory plan perfectly satisfies 100% of customer demand across the fiscal year. Zero revenue lost to stockouts.",
      metric: "0 Units"
    });
  }

  // Profitability/Burn Alerts
  const totalAnnualFixedBurn = economics.fixedBurnMonthly * 12;
  if (summary.totalGrossProfit < totalAnnualFixedBurn) {
    const gap = totalAnnualFixedBurn - summary.totalGrossProfit;
    alerts.push({
      id: "burn_shortfall",
      type: "warning",
      title: "Structural Deficit",
      message: `Your FY Gross Profit of $${Math.round(summary.totalGrossProfit).toLocaleString()} fails to cover your fixed burn of $${totalAnnualFixedBurn.toLocaleString()} by -$${Math.round(gap).toLocaleString()}. The primary bottleneck is operational overhead relative to product margins.`,
      metric: `-$${Math.round(gap).toLocaleString()}`
    });
  } else {
    const surplus = summary.totalGrossProfit - totalAnnualFixedBurn;
    alerts.push({
      id: "burn_covered",
      type: "success",
      title: "Self-Sustaining Operations",
      message: `Gross profit fully covers fixed overhead with a surplus of +$${Math.round(surplus).toLocaleString()} net profit. Cash generated is reinvestable.`,
      metric: `+$${Math.round(surplus).toLocaleString()}`
    });
  }

  // Inventory Efficiency Alerts
  const finalEndingStock = states[11]?.endingInventory || 0;
  if (finalEndingStock > 4000) {
    const parkedCash = finalEndingStock * economics.landedCost;
    alerts.push({
      id: "overstocked",
      type: "warning",
      title: "Parked Capital - Excess Inventory",
      message: `You close the fiscal year with ${finalEndingStock.toLocaleString()} units of unsold stock. This parks $${Math.round(parkedCash).toLocaleString()} in cash in the warehouse that could have been preserved as cash.`,
      metric: `${finalEndingStock.toLocaleString()} units`
    });
  }

  return alerts;
}

/**
 * Standard Scenarios from the Product Charter
 */
export const SCENARIOS: Scenario[] = [
  {
    id: "por",
    name: "Plan of Record (Optimal Defaults)",
    description: "The official FY27 plan: 17,000 unit PO with September & November receipts. Balances Holiday peak demand while hitting a -$339K August trough.",
    poSize: 17000,
    poLandedCost: 36.76,
    mode: "slim",
    economics: { ...DEFAULT_ECONOMICS },
    slimParams: { ...DEFAULT_SLIM_PARAMS },
    poTerms: { ...DEFAULT_PO_TERMS },
    receiptSchedule: { ...DEFAULT_RECEIPT_SCHEDULE }
  },
  {
    id: "underordered",
    name: "Conservative / Under-Ordered",
    description: "Orders only 10,000 units. Very safe cash trough (-$134K in August) but triggers massive stockouts (3,800+ units) and loses $840K+ in high-margin Holiday sales.",
    poSize: 10000,
    poLandedCost: 36.76,
    mode: "slim",
    economics: { ...DEFAULT_ECONOMICS },
    slimParams: { ...DEFAULT_SLIM_PARAMS },
    poTerms: { ...DEFAULT_PO_TERMS },
    receiptSchedule: { ...DEFAULT_RECEIPT_SCHEDULE }
  },
  {
    id: "aggressive",
    name: "Aggressive Scale Mode",
    description: "Orders 22,000 units to fully unlock high market demand. Eliminates all stockouts and maximizes net revenue, but drives the cash trough down to a deep -$520K in August.",
    poSize: 22000,
    poLandedCost: 36.76,
    mode: "slim",
    economics: { ...DEFAULT_ECONOMICS },
    slimParams: { ...DEFAULT_SLIM_PARAMS },
    poTerms: { ...DEFAULT_PO_TERMS },
    receiptSchedule: { ...DEFAULT_RECEIPT_SCHEDULE }
  },
  {
    id: "delayed",
    name: "Supply Chain / Delay Shock",
    description: "Simulates a 1-month delay in factory shipment (September receipt delayed to October). Worsens the cash trough and triggers severe stockouts in early Q4.",
    poSize: 17000,
    poLandedCost: 36.76,
    mode: "extensive",
    economics: { ...DEFAULT_ECONOMICS },
    slimParams: { ...DEFAULT_SLIM_PARAMS },
    poTerms: { ...DEFAULT_PO_TERMS },
    receiptSchedule: { ...DEFAULT_RECEIPT_SCHEDULE },
    // Delays September receipts to October/November
    extensiveDemand: calculateSlimDemand(DEFAULT_SLIM_PARAMS),
    extensiveReceipts: [0, 0, 0, 6800, 6800, 3400, 0, 0, 0, 0, 0, 0] // Delayed receipts schedule
  }
];
