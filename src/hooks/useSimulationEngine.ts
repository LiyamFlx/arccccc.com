import { useState, useMemo } from "react";
import {
  SKUEconomics,
  SlimParameters,
  POTerms,
  ReceiptSchedule,
  MonthlyState,
  Scenario,
  SimulationSummary,
  AdvisoryAlert,
  SensitivityPoint
} from "../types";
import {
  DEFAULT_ECONOMICS,
  DEFAULT_SLIM_PARAMS,
  DEFAULT_PO_TERMS,
  DEFAULT_RECEIPT_SCHEDULE,
  MONTH_LABELS,
  calculateEngine,
  getSummaryStats,
  runSensitivitySweep,
  generateDynamicAdvisories,
  calculateSlimDemand
} from "../utils/engine";

export function useSimulationEngine() {
  const [mode, setMode] = useState<"slim" | "extensive">("slim");
  const [economics, setEconomics] = useState<SKUEconomics>({ ...DEFAULT_ECONOMICS });
  const [slimParams, setSlimParams] = useState<SlimParameters>({ ...DEFAULT_SLIM_PARAMS });
  const [poTerms, setPoTerms] = useState<POTerms>({ ...DEFAULT_PO_TERMS });
  const [receiptSchedule, setReceiptSchedule] = useState<ReceiptSchedule>({ ...DEFAULT_RECEIPT_SCHEDULE });
  const [poSize, setPoSize] = useState<number>(17000);

  // Pre-seed extensive cells with defaults
  const baseSlimDemands = useMemo(() => calculateSlimDemand(DEFAULT_SLIM_PARAMS), []);
  const baseReceipts = useMemo(() => {
    const receipts = new Array(12).fill(0);
    receipts[DEFAULT_RECEIPT_SCHEDULE.batch1MonthIndex] = Math.round(17000 * DEFAULT_RECEIPT_SCHEDULE.batch1Rate);
    receipts[DEFAULT_RECEIPT_SCHEDULE.batch2MonthIndex] = Math.round(17000 * DEFAULT_RECEIPT_SCHEDULE.batch2Rate);
    receipts[DEFAULT_RECEIPT_SCHEDULE.batch3MonthIndex] = Math.round(17000 * DEFAULT_RECEIPT_SCHEDULE.batch3Rate);
    return receipts;
  }, []);

  const [extensiveDemand, setExtensiveDemand] = useState<number[]>(baseSlimDemands);
  const [extensiveReceipts, setExtensiveReceipts] = useState<number[]>(baseReceipts);

  // --- PLAN OF RECORD BASELINE ---
  const porStates = useMemo(() => {
    return calculateEngine(
      "slim",
      DEFAULT_ECONOMICS,
      DEFAULT_SLIM_PARAMS,
      [],
      [],
      17000,
      DEFAULT_PO_TERMS,
      DEFAULT_RECEIPT_SCHEDULE
    );
  }, []);

  const porSummary = useMemo(() => getSummaryStats(porStates), [porStates]);

  // --- ENGINE RE-CALCULATION ---
  const states = useMemo(() => calculateEngine(
    mode,
    economics,
    slimParams,
    extensiveDemand,
    extensiveReceipts,
    poSize,
    poTerms,
    receiptSchedule
  ), [mode, economics, slimParams, extensiveDemand, extensiveReceipts, poSize, poTerms, receiptSchedule]);

  const summary = useMemo(() => getSummaryStats(states), [states]);
  
  const advisories = useMemo(() => generateDynamicAdvisories(states, summary, economics), [states, summary, economics]);
  
  const sweepData = useMemo(() => runSensitivitySweep(
    mode,
    economics,
    slimParams,
    extensiveDemand,
    extensiveReceipts,
    poTerms,
    receiptSchedule
  ), [mode, economics, slimParams, extensiveDemand, extensiveReceipts, poTerms, receiptSchedule]);

  // --- DRIFT / VARIANCE METRICS vs PoR ---
  const revVariance = useMemo(() => {
    const base = porSummary.totalRevenue;
    if (base === 0) return 0;
    return ((summary.totalRevenue - base) / base) * 100;
  }, [summary.totalRevenue, porSummary.totalRevenue]);

  const gpVariance = useMemo(() => {
    const base = porSummary.totalGrossProfit;
    if (base === 0) return 0;
    return ((summary.totalGrossProfit - base) / base) * 100;
  }, [summary.totalGrossProfit, porSummary.totalGrossProfit]);

  const troughVariance = useMemo(() => {
    const base = porSummary.cashTrough;
    if (base === 0) return 0;
    return ((summary.cashTrough - base) / Math.abs(base)) * 100;
  }, [summary.cashTrough, porSummary.cashTrough]);

  const endingCashVariance = useMemo(() => {
    const base = porSummary.endingCash;
    if (base === 0) return 0;
    return ((summary.endingCash - base) / base) * 100;
  }, [summary.endingCash, porSummary.endingCash]);

  const stockoutChange = summary.totalStockoutUnits - porSummary.totalStockoutUnits;

  return {
    // raw state
    mode, setMode,
    economics, setEconomics,
    slimParams, setSlimParams,
    poTerms, setPoTerms,
    receiptSchedule, setReceiptSchedule,
    poSize, setPoSize,
    extensiveDemand, setExtensiveDemand,
    extensiveReceipts, setExtensiveReceipts,
    
    // computed state
    states,
    summary,
    advisories,
    sweepData,
    
    // baseline & variances
    porStates,
    porSummary,
    revVariance,
    gpVariance,
    troughVariance,
    endingCashVariance,
    stockoutChange
  };
}