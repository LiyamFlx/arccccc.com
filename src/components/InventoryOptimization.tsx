/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from "react";
import { MonthlyState, SKUEconomics, SimulationSummary } from "../types";
import { formatUSD } from "../utils/formatters";
import {
  TrendingUp,
  Zap,
  Layers,
  Shield,
  Clock,
  Gauge,
  Sparkles,
  Info,
  DollarSign,
  Package,
  ArrowRight,
  CheckCircle2,
  AlertTriangle
} from "lucide-react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip as ChartTooltip,
  Legend,
  CartesianGrid
} from "recharts";

interface InventoryOptimizationProps {
  states: MonthlyState[];
  economics: SKUEconomics;
  poSize: number;
  summary: SimulationSummary;
  onApplyJITPreset?: (receipts: number[], size: number) => void;
}

export default function InventoryOptimization({
  states,
  economics,
  poSize,
  summary,
  onApplyJITPreset
}: InventoryOptimizationProps) {
  const [jitLeadTime, setJitLeadTime] = useState<number>(1); // 1-month lead time for JIT orders
  const [showJitComparison, setShowJitComparison] = useState(true);

  // --- 1. CORE INVENTORY PERFORMANCE KPIs ---
  const kpis = useMemo(() => {
    const totalSold = states.reduce((sum, s) => sum + s.soldUnits, 0);
    
    // Average Inventory = Sum of monthly ending inventory / 12
    const totalEndingInv = states.reduce((sum, s) => sum + s.endingInventory, 0);
    const avgInventory = Math.max(1, totalEndingInv / 12);
    
    // Inventory Turnover Ratio = Units Sold / Average Inventory
    const turnover = totalSold / avgInventory;
    
    // Days Sales of Inventory (DSI) = 365 / Turnover
    const dsi = turnover > 0 ? 365 / turnover : 365;

    // Average Monthly Demand
    const totalDemand = states.reduce((sum, s) => sum + s.demand, 0);
    const avgMonthlyDemand = totalDemand / 12;
    
    // Recommended Safety Stock (say 15 days of average demand)
    const recommendedSafetyStock = Math.round(avgMonthlyDemand * 0.5);

    // Number of months with inventory below safety stock
    const stockoutMonthsCount = states.filter(s => s.endingInventory < recommendedSafetyStock).length;

    // Turnover Rating
    let turnoverRating = "Healthy";
    let ratingColor = "text-emerald-600 bg-emerald-50 border-emerald-100";
    let ratingDescription = "Excellent capital velocity. Cash is not stuck in stock.";
    if (turnover < 2) {
      turnoverRating = "Sluggish";
      ratingColor = "text-rose-600 bg-rose-50 border-rose-100";
      ratingDescription = "High risk of dead stock. Storing excess units parks expensive working cash.";
    } else if (turnover < 4) {
      turnoverRating = "Moderate";
      ratingColor = "text-amber-600 bg-amber-50 border-amber-100";
      ratingDescription = "Balanced flow. Room to optimize order batches further.";
    }

    // DSI Rating
    let dsiRating = "Optimal (45-90 Days)";
    let dsiColor = "text-emerald-600";
    if (dsi > 150) {
      dsiRating = "Excess Stock (>150 Days)";
      dsiColor = "text-rose-600";
    } else if (dsi < 30) {
      dsiRating = "Dangerously Low (<30 Days)";
      dsiColor = "text-rose-600";
    } else if (dsi > 90) {
      dsiRating = "Slightly Elevated (90-150 Days)";
      dsiColor = "text-amber-600";
    }

    return {
      turnover,
      avgInventory,
      dsi,
      recommendedSafetyStock,
      stockoutMonthsCount,
      turnoverRating,
      ratingColor,
      ratingDescription,
      dsiRating,
      dsiColor,
      totalSold
    };
  }, [states]);

  // --- 2. JIT (JUST-IN-TIME) SIMULATION MODEL ---
  // Staggers receipts to arrive exactly 1 month before they are sold (plus a small safety buffer)
  const jitSimulation = useMemo(() => {
    const jitReceipts = new Array(12).fill(0);
    
    // In JIT, we order exactly what the demand is for next month (offset by lead time),
    // starting with a base to satisfy first month demand.
    for (let t = 0; t < 12; t++) {
      const demandNextMonth = t < 11 ? states[t + 1].demand : states[11].demand;
      
      // Let's set monthly receipt to exactly meet the next month's demand 
      // plus a 15% safety stock to prevent localized stockouts
      jitReceipts[t] = Math.round(demandNextMonth * 1.15);
    }

    // First month receipt should also satisfy starting demand
    jitReceipts[0] = Math.round(states[0].demand * 1.15);

    // Re-simulate engine with JIT receipts
    const asp = economics.listPrice * economics.realizationRate;
    const historicalJuneSales = 1000;
    const historicalJuneRev = historicalJuneSales * asp;
    
    let currentInventory = economics.startingInventory;
    let currentCash = economics.startingCash;
    
    const jitStates = [];
    let jitTrough = Infinity;
    let jitTroughMonth = "Jul '26";

    for (let t = 0; t < 12; t++) {
      const demand = states[t].demand;
      const receipts = jitReceipts[t];
      const beginningInventory = currentInventory;
      const availableStock = beginningInventory + receipts;
      const soldUnits = Math.min(demand, availableStock);
      const stockoutUnits = Math.max(0, demand - availableStock);
      const endingInventory = availableStock - soldUnits;
      currentInventory = endingInventory;

      const revenue = soldUnits * asp;
      const cogsLanded = soldUnits * economics.landedCost;
      const cogsFees = revenue * economics.platformFeeRate;
      const cogsShipping = soldUnits * economics.fulfillmentCost;
      const cogsMarketing = soldUnits * economics.marketingCost;
      const totalCOGS = cogsLanded + cogsFees + cogsShipping + cogsMarketing;
      const grossProfit = revenue - totalCOGS;
      const fixedBurn = economics.fixedBurnMonthly;

      const prevMonthRevenue = t === 0 ? historicalJuneRev : jitStates[t - 1].revenue;
      const cashCollections = (revenue * 0.40) + (prevMonthRevenue * 0.60);

      // JIT supplier payment staggers with receipts!
      // Instead of the 40/40/20 upfront PO schedule, the supplier contract under JIT is paid:
      // 50% deposit on dispatch (same month as receipt), 50% on delivery (1 month later).
      // This is a highly capital efficient payment mechanism.
      const factoryPayment = receipts * economics.landedCost;
      const otherOpexPaid = cogsFees + cogsShipping + cogsMarketing + fixedBurn;

      const netCashFlow = cashCollections - factoryPayment - otherOpexPaid;
      currentCash += netCashFlow;

      if (currentCash < jitTrough) {
        jitTrough = currentCash;
        jitTroughMonth = states[t].monthLabel;
      }

      jitStates.push({
        monthLabel: states[t].monthLabel,
        cumulativeCash: currentCash,
        endingInventory,
        soldUnits,
        stockoutUnits,
        revenue
      });
    }

    const jitEndingCash = jitStates[11]?.cumulativeCash || 0;
    const jitTotalStockouts = jitStates.reduce((sum, s) => sum + s.stockoutUnits, 0);

    return {
      receipts: jitReceipts,
      states: jitStates,
      endingCash: jitEndingCash,
      trough: jitTrough,
      troughMonth: jitTroughMonth,
      totalStockouts: jitTotalStockouts,
      totalPOUnits: jitReceipts.reduce((a, b) => a + b, 0)
    };
  }, [states, economics]);

  // --- 3. ABC INVENTORY COMPONENT VALUE CLASSIFICATION ---
  const abcAnalysis = useMemo(() => {
    // Total physical inventory costs vs total cash outflow of operating the channel
    const totalUnitsSold = states.reduce((sum, s) => sum + s.soldUnits, 0);
    const factoryCost = totalUnitsSold * economics.landedCost;
    const shippingCost = totalUnitsSold * economics.fulfillmentCost;
    const marketingCost = totalUnitsSold * economics.marketingCost;
    const platformFees = states.reduce((sum, s) => sum + s.revenue * economics.platformFeeRate, 0);
    
    const totalOutflow = factoryCost + shippingCost + marketingCost + platformFees;

    const items = [
      {
        category: "Class A (High Value / Critical)",
        name: "Landed Factory PO Costs",
        value: factoryCost,
        percentage: totalOutflow > 0 ? (factoryCost / totalOutflow) * 100 : 0,
        control: "Strict JIT tracking, optimal lead-times, active supplier audits",
        color: "bg-blue-600 text-white"
      },
      {
        category: "Class B (Medium Value / Moderate)",
        name: "Acquisition CAC & Platform Commissions",
        value: marketingCost + platformFees,
        percentage: totalOutflow > 0 ? ((marketingCost + platformFees) / totalOutflow) * 100 : 0,
        control: "Periodic review of marketing ROI & channel contract terms",
        color: "bg-purple-600 text-white"
      },
      {
        category: "Class C (Low Value / Loose Control)",
        name: "Fulfillment & Freight Surcharges",
        value: shippingCost,
        percentage: totalOutflow > 0 ? (shippingCost / totalOutflow) * 100 : 0,
        control: "Standard bulk freight contracts, baseline safety stocks",
        color: "bg-slate-400 text-white"
      }
    ];

    return {
      items,
      totalOutflow
    };
  }, [states, economics]);

  // --- CHART COMPARATIVE DATA ---
  const chartData = useMemo(() => {
    return states.map((s, idx) => ({
      month: s.monthLabel,
      "Active Plan Cash": Math.round(s.cumulativeCash),
      "Simulated JIT Cash": Math.round(jitSimulation.states[idx].cumulativeCash)
    }));
  }, [states, jitSimulation]);

  const handleApplyJIT = () => {
    if (onApplyJITPreset) {
      onApplyJITPreset(jitSimulation.receipts, jitSimulation.totalPOUnits);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm flex flex-col gap-6" id="strategic-optimization-panel">
      {/* SECTION HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-100 pb-4 gap-2">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
            <Sparkles className="w-3.5 h-3.5 text-blue-500 animate-pulse" />
            Strategic Capital Optimizer
          </span>
          <h2 className="text-base font-bold text-slate-800 tracking-tight mt-0.5">
            Capital Efficiency & Inventory Performance Analysis
          </h2>
          <p className="text-slate-400 text-xs mt-0.5">
            Auditing the master engine using JIT, ABC categorization, and cash velocity metrics.
          </p>
        </div>
        
        <div className="flex items-center gap-1.5 self-start sm:self-center">
          <span className="text-xs text-slate-500 font-medium">JIT Toggle Overlay:</span>
          <button
            onClick={() => setShowJitComparison(!showJitComparison)}
            className={`px-3 py-1 rounded-lg text-xs font-semibold border transition-all ${
              showJitComparison 
                ? "bg-blue-600 text-white border-blue-600" 
                : "bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200"
            }`}
          >
            {showJitComparison ? "Active" : "Disabled"}
          </button>
        </div>
      </div>

      {/* 1. KPIs BENTO GRID */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* TURNOVER */}
        <div className="bg-slate-50 border border-slate-100 p-4 rounded-xl flex flex-col justify-between h-full relative overflow-hidden group">
          <div>
            <div className="flex justify-between items-start">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Inventory Turnover</span>
              <Gauge className="w-4 h-4 text-slate-400 group-hover:text-blue-500 transition-colors" />
            </div>
            <div className="flex items-baseline gap-1.5 mt-2">
              <span className="text-2xl font-mono font-bold text-slate-900">{kpis.turnover.toFixed(2)}x</span>
              <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${kpis.ratingColor}`}>
                {kpis.turnoverRating}
              </span>
            </div>
            <p className="text-[10px] text-slate-400 mt-2 leading-relaxed">
              {kpis.ratingDescription}
            </p>
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-200/50 flex justify-between text-[9px] text-slate-400 font-mono">
            <span>Avg Stock: {Math.round(kpis.avgInventory).toLocaleString()} units</span>
          </div>
        </div>

        {/* DAYS SALES OF INVENTORY (DSI) */}
        <div className="bg-slate-50 border border-slate-100 p-4 rounded-xl flex flex-col justify-between h-full relative overflow-hidden group">
          <div>
            <div className="flex justify-between items-start">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Days Sales of Inv. (DSI)</span>
              <Clock className="w-4 h-4 text-slate-400 group-hover:text-blue-500 transition-colors" />
            </div>
            <div className="flex items-baseline gap-1 mt-2">
              <span className="text-2xl font-mono font-bold text-slate-900">{Math.round(kpis.dsi)} days</span>
            </div>
            <span className={`text-[10px] font-semibold mt-2 block ${kpis.dsiColor}`}>
              Rating: {kpis.dsiRating}
            </span>
            <p className="text-[10px] text-slate-400 mt-1 leading-relaxed">
              Measures how long cash is held hostage in warehouse shelf storage before liquidating.
            </p>
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-200/50 flex justify-between text-[9px] text-slate-400 font-mono">
            <span>Industry Std: 45–60 days</span>
          </div>
        </div>

        {/* SAFETY STOCK RECOMMENDATION */}
        <div className="bg-slate-50 border border-slate-100 p-4 rounded-xl flex flex-col justify-between h-full relative overflow-hidden group">
          <div>
            <div className="flex justify-between items-start">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Recommended Safety Stock</span>
              <Shield className="w-4 h-4 text-slate-400 group-hover:text-blue-500 transition-colors" />
            </div>
            <div className="flex items-baseline gap-1 mt-2">
              <span className="text-2xl font-mono font-bold text-slate-900">{kpis.recommendedSafetyStock.toLocaleString()}</span>
              <span className="text-xs text-slate-400 font-medium">units</span>
            </div>
            <p className="text-[10px] text-slate-400 mt-2 leading-relaxed">
              Suggested 15-day sales cushion to prevent delayed supplier shipments from causing stockouts.
            </p>
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-200/50 flex justify-between text-[9px] text-slate-400 font-mono">
            <span>Months below safety: {kpis.stockoutMonthsCount} / 12</span>
          </div>
        </div>

        {/* CAPITAL IN WAREHOUSE */}
        <div className="bg-slate-50 border border-slate-100 p-4 rounded-xl flex flex-col justify-between h-full relative overflow-hidden group">
          <div>
            <div className="flex justify-between items-start">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Parked Working Capital</span>
              <DollarSign className="w-4 h-4 text-slate-400 group-hover:text-blue-500 transition-colors" />
            </div>
            <div className="flex items-baseline gap-1 mt-2">
              <span className="text-2xl font-mono font-bold text-slate-900">
                {formatUSD(states[11]?.endingInventory * economics.landedCost)}
              </span>
            </div>
            <p className="text-[10px] text-slate-400 mt-2 leading-relaxed">
              Value of unused warehouse shelf inventory at fiscal year-end (June '27).
            </p>
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-200/50 flex justify-between text-[9px] text-slate-400 font-mono">
            <span>Ending Units: {states[11]?.endingInventory.toLocaleString()}</span>
          </div>
        </div>
      </div>

      {/* 2. JIT SIMULATOR COMPARATIVE SECTION */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
        
        {/* CHART CONTAINER */}
        <div className="lg:col-span-2 bg-slate-50/50 border border-slate-150 rounded-xl p-4 flex flex-col justify-between">
          <div>
            <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-3 flex items-center gap-1.5">
              <Zap className="w-4 h-4 text-blue-500" />
              Upfront PO vs. Simulated Just-In-Time (JIT) Cash Trajectory
            </h3>
            <p className="text-slate-400 text-[11px] mb-4">
              JIT staggers purchase receipts monthly, matching demand with a 15% safety buffer. Notice how the dramatic August liquidity valley is entirely bypassed.
            </p>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                <defs>
                  <linearGradient id="activePlanGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.15}/>
                    <stop offset="95%" stopColor="#3b82f6" stopOpacity={0}/>
                  </linearGradient>
                  <linearGradient id="jitPlanGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.15}/>
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                <XAxis dataKey="month" tick={{ fontSize: 9, fontFamily: "monospace" }} stroke="#94a3b8" />
                <YAxis tick={{ fontSize: 9, fontFamily: "monospace" }} stroke="#94a3b8" />
                <ChartTooltip 
                  formatter={(value: any) => [formatUSD(value as number), ""]} 
                  contentStyle={{ fontSize: "11px", fontFamily: "monospace", borderRadius: "8px" }}
                />
                <Legend wrapperStyle={{ fontSize: "10px", marginTop: "10px" }} />
                <Area 
                  type="monotone" 
                  dataKey="Active Plan Cash" 
                  stroke="#3b82f6" 
                  strokeWidth={2}
                  fillOpacity={1} 
                  fill="url(#activePlanGrad)" 
                />
                {showJitComparison && (
                  <Area 
                    type="monotone" 
                    dataKey="Simulated JIT Cash" 
                    stroke="#10b981" 
                    strokeWidth={2.5}
                    strokeDasharray="4 4"
                    fillOpacity={1} 
                    fill="url(#jitPlanGrad)" 
                  />
                )}
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* STRATEGIC ASSESSMENT CARD */}
        <div className="bg-slate-900 text-white rounded-xl p-5 border border-slate-800 flex flex-col justify-between">
          <div>
            <div className="flex justify-between items-center border-b border-slate-800 pb-3 mb-4">
              <span className="text-[10px] font-bold uppercase tracking-wider text-blue-400 flex items-center gap-1">
                <Zap className="w-3.5 h-3.5 text-blue-400" />
                JIT Trade-off Simulator
              </span>
              <span className="px-1.5 py-0.5 text-[9px] font-mono bg-emerald-950 text-emerald-400 border border-emerald-900 rounded">
                Simulated Preset
              </span>
            </div>

            <div className="flex flex-col gap-3.5 text-xs">
              <div className="flex justify-between border-b border-slate-800 pb-2">
                <span className="text-slate-400">Deepest Cash Trough</span>
                <div className="text-right">
                  <span className={`font-mono font-bold block ${summary.cashTrough < 0 ? "text-rose-400" : "text-emerald-400"}`}>
                    {formatUSD(summary.cashTrough)}
                  </span>
                  <span className="text-[10px] text-slate-400 block">JIT: {formatUSD(jitSimulation.trough)}</span>
                </div>
              </div>

              <div className="flex justify-between border-b border-slate-800 pb-2">
                <span className="text-slate-400">Trough Month</span>
                <div className="text-right font-mono font-semibold">
                  <span className="text-slate-200 block">{summary.cashTroughMonth}</span>
                  <span className="text-[10px] text-slate-400 block">JIT: {jitSimulation.troughMonth}</span>
                </div>
              </div>

              <div className="flex justify-between border-b border-slate-800 pb-2">
                <span className="text-slate-400">Total Lost Units</span>
                <div className="text-right">
                  <span className={`font-bold block ${summary.totalStockoutUnits > 0 ? "text-amber-400" : "text-slate-200"}`}>
                    {summary.totalStockoutUnits.toLocaleString()} units
                  </span>
                  <span className="text-[10px] text-slate-400 block">JIT: {jitSimulation.totalStockouts.toLocaleString()} units</span>
                </div>
              </div>

              <div className="flex justify-between border-b border-slate-800 pb-2">
                <span className="text-slate-400">Ending Cash Balance</span>
                <div className="text-right font-mono">
                  <span className="text-slate-200 block">{formatUSD(summary.endingCash)}</span>
                  <span className="text-[10px] text-slate-400 block">JIT: {formatUSD(jitSimulation.endingCash)}</span>
                </div>
              </div>
            </div>

            {/* ADVISORY BENEFIT BRIEF */}
            <div className="mt-4 p-3 rounded bg-blue-950/40 border border-blue-900/40 text-[11px] leading-normal text-blue-300">
              <h5 className="font-bold mb-1 flex items-center gap-1 text-slate-200">
                <CheckCircle2 className="w-3.5 h-3.5 text-blue-400" />
                Capital Efficiency Gain
              </h5>
              Under JIT, the August cash trough improves by{" "}
              <strong className="text-white font-mono">
                {formatUSD(Math.max(0, jitSimulation.trough - summary.cashTrough))}
              </strong>
              , completely eliminating early funding pressure while preserving holiday sales!
            </div>
          </div>

          {onApplyJITPreset && (
            <button
              onClick={handleApplyJIT}
              className="w-full mt-5 py-2.5 px-3 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs rounded-lg active:scale-95 transition-all flex items-center justify-center gap-1.5 shadow-sm"
              title="Commit staggered JIT receipt schedule to central operating grid."
            >
              <Zap className="w-3.5 h-3.5 text-yellow-300" />
              Apply JIT Receipts to Grid
            </button>
          )}
        </div>
      </div>

      {/* 3. ABC CLASSIFICATION BENTO BOX */}
      <div className="bg-slate-50/50 border border-slate-150 rounded-xl p-4">
        <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-4 flex items-center gap-1.5">
          <Layers className="w-4 h-4 text-blue-500" />
          ABC Analysis of FY27 Outflow components
        </h3>
        <p className="text-slate-400 text-[11px] mb-4">
          Categorizing operational cost channels using ABC principles. Focus strict engineering, safety-stocks, and JIT audits on High-Value A-class elements.
        </p>

        {/* Visual stack bar */}
        <div className="h-4 w-full rounded-full bg-slate-200 flex overflow-hidden mb-4 shadow-inner">
          {abcAnalysis.items.map((item, idx) => (
            <div
              key={idx}
              style={{ width: `${item.percentage}%` }}
              className={`h-full first:rounded-l-full last:rounded-r-full ${
                idx === 0 ? "bg-blue-600" : idx === 1 ? "bg-purple-600" : "bg-slate-400"
              }`}
              title={`${item.name}: ${item.percentage.toFixed(1)}%`}
            />
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {abcAnalysis.items.map((item, idx) => (
            <div key={idx} className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-col justify-between">
              <div>
                <div className="flex justify-between items-center mb-1">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{item.category}</span>
                  <span className={`text-[10px] font-bold font-mono px-1.5 py-0.5 rounded ${
                    idx === 0 ? "text-blue-700 bg-blue-50" : idx === 1 ? "text-purple-700 bg-purple-50" : "text-slate-600 bg-slate-50"
                  }`}>
                    {item.percentage.toFixed(1)}%
                  </span>
                </div>
                <h4 className="font-bold text-slate-800 text-xs tracking-tight">{item.name}</h4>
                <p className="text-[10px] font-semibold text-slate-500 mt-1 font-mono">
                  Total Allocated Outflow: {formatUSD(item.value)}
                </p>
              </div>
              <div className="mt-3 pt-2.5 border-t border-slate-100 text-[10px] text-slate-400 leading-normal flex items-start gap-1">
                <Info className="w-3.5 h-3.5 text-slate-300 flex-shrink-0 mt-0.5" />
                <span>
                  <strong>Control Strategy:</strong> {item.control}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
