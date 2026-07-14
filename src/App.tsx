/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  calculateEngine,
  getSummaryStats,
  runSensitivitySweep,
  goalSeekMaxPO,
  goalSeekMinPOForStockout,
  generateCSVExport,
  generateAIBriefingMarkdown,
  generateDynamicAdvisories,
  DEFAULT_ECONOMICS,
  DEFAULT_SLIM_PARAMS,
  DEFAULT_PO_TERMS,
  DEFAULT_RECEIPT_SCHEDULE,
  SCENARIOS,
  MONTH_LABELS,
  calculateReceipts
} from "./utils/engine";
import { SKUEconomics, SlimParameters, POTerms, ReceiptSchedule, MonthlyState, Scenario, ToastMessage } from "./types";
import { SankeyDiagram } from "./components/SankeyDiagram";
import { Toast } from "./components/Toast";
import { Tooltip } from "./components/Tooltip";
import { Sparkline } from "./components/Sparkline";
import InventoryOptimization from "./components/InventoryOptimization";
import {
  TrendingUp,
  AlertTriangle,
  FileSpreadsheet,
  Cpu,
  RefreshCw,
  BookOpen,
  Clipboard,
  ChevronLeft,
  ChevronRight,
  Play,
  Pause,
  Download,
  Sliders,
  DollarSign,
  Package,
  Layers,
  Save,
  Plus,
  Trash2,
  Lock,
  ArrowRight,
  Home,
  Calendar,
  CreditCard,
  Sparkles,
  Percent,
  ShieldAlert
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import {
  initAuth,
  googleSignIn,
  logout,
  getAccessToken
} from "./services/authService";
import {
  listSpreadsheets,
  createSpreadsheet,
  exportPlanToSheet,
  importPlanFromSheet,
  SpreadsheetFile
} from "./services/sheetsService";
import { User } from "firebase/auth";

import { useSimulationEngine } from "./hooks/useSimulationEngine";
import { useGoogleSheetsSync } from "./hooks/useGoogleSheetsSync";
import { useStorywalk } from "./hooks/useStorywalk";

export default function App() {

  // --- INTERACTION STATES ---
  const [currentTab, setCurrentTab] = useState<"home" | "plan" | "story" | "studio">("home");
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const addToast = (type: "success" | "error" | "info", message: string) => {
    const id = Math.random().toString(36).substring(2, 9);
    setToasts((prev) => [...prev, { id, type, message }]);
  };

  const removeToast = (id: string) => {
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
  };

  const [customScenarios, setCustomScenarios] = useState<Scenario[]>([]);
  const [newScenarioName, setNewScenarioName] = useState<string>("");
  const [showEconomicsSettings, setShowEconomicsSettings] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // --- GOAL SEEK STATES ---
  const [targetTrough, setTargetTrough] = useState<number>(0);
  const [targetStockouts, setTargetStockouts] = useState<number>(0);
  const [returnRate, setReturnRate] = useState<number>(2.0); // 2.0% default return rate

  const engine = useSimulationEngine();
  const {
    mode, setMode,
    economics, setEconomics,
    slimParams, setSlimParams,
    poTerms, setPoTerms,
    receiptSchedule, setReceiptSchedule,
    poSize, setPoSize,
    extensiveDemand, setExtensiveDemand,
    extensiveReceipts, setExtensiveReceipts,
    states, summary, advisories, sweepData,
    porStates, porSummary, revVariance, gpVariance, troughVariance, endingCashVariance, stockoutChange
  } = engine;

  const sheetsSync = useGoogleSheetsSync(
    addToast,
    (demand, receipts, importedEconomics, importedPoSize) => {
      setMode("extensive");
      setExtensiveDemand(demand);
      setExtensiveReceipts(receipts);
      if (importedPoSize !== undefined && importedPoSize > 0) {
        setPoSize(importedPoSize);
      } else {
        const sum = receipts.reduce((a, b) => a + b, 0);
        setPoSize(sum);
      }
      if (importedEconomics && Object.keys(importedEconomics).length > 0) {
        setEconomics(prev => ({ ...prev, ...importedEconomics }));
      }
    }
  );

  const {
    googleUser, googleToken, isGoogleLoggingIn, spreadsheets, isLoadingSpreadsheets,
    selectedSpreadsheetId, setSelectedSpreadsheetId, manualSpreadsheetId, setManualSpreadsheetId,
    exportTitle, setExportTitle, isExporting, isImporting,
    handleGoogleLogin, handleGoogleLogout, handleExportNew, handleExportExisting, handleImport, handleQuickSync
  } = sheetsSync;

    // Render helper for drift badges
  const renderVarianceBadge = (variance: number, labelSuffix = " vs PoR") => {
    const isZero = Math.abs(variance) < 0.01;
    const isPositive = variance > 0;
    
    let colorClass = "text-slate-500 bg-slate-100/80 border border-slate-200/50";
    let sign = "";
    
    if (!isZero) {
      if (isPositive) {
        colorClass = "text-emerald-700 bg-emerald-50 border border-emerald-200/50";
        sign = "+";
      } else {
        colorClass = "text-rose-700 bg-rose-50 border border-rose-200/50";
      }
    }
    
    return (
      <span className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded-md flex items-center gap-0.5 select-none ${colorClass}`}>
        {isZero ? "0.0%" : `${sign}${variance.toFixed(1)}%`}{labelSuffix}
      </span>
    );
  };

  // Sync mode transitions
  const handleModeChange = (newMode: "slim" | "extensive") => {
    if (newMode === "extensive" && mode === "slim") {
      // Pre-seed Extensive cells with current Slim formulas
      const calculatedSlimDemands = MONTH_LABELS.map((_, t) => {
        let factor = 1.0;
        if (t === 4 || t === 5) factor = slimParams.q4PeakMultiplier;
        else if (t === 6 || t === 7 || t === 8) factor = slimParams.q1DipMultiplier;
        const growth = Math.pow(1 + slimParams.momGrowthTrend, t);
        return Math.round(slimParams.baseDemand * factor * growth);
      });
      const calculatedSlimReceipts = new Array(12).fill(0);
      calculatedSlimReceipts[receiptSchedule.batch1MonthIndex] = Math.round(poSize * receiptSchedule.batch1Rate);
      calculatedSlimReceipts[receiptSchedule.batch2MonthIndex] = Math.round(poSize * receiptSchedule.batch2Rate);
      calculatedSlimReceipts[receiptSchedule.batch3MonthIndex] = Math.round(poSize * receiptSchedule.batch3Rate);
      
      const sum = calculatedSlimReceipts.reduce((a, b) => a + b, 0);
      const diff = poSize - sum;
      if (diff !== 0) calculatedSlimReceipts[receiptSchedule.batch1MonthIndex] += diff;

      setExtensiveDemand(calculatedSlimDemands);
      setExtensiveReceipts(calculatedSlimReceipts);
      addToast("success", "Slim model formula seeded into Extensive cells.");
    }
    setMode(newMode);
  };

  const handleApplyJITPreset = (receipts: number[], size: number) => {
    setMode("extensive");
    setPoSize(size);
    // Freeze current active demands into grid
    setExtensiveDemand(states.map((s) => s.demand));
    setExtensiveReceipts(receipts);
    addToast("success", "Just-In-Time (JIT) staggered receipt schedule applied to central Grid!");
  };

  // --- STORYWALK PLAYER CONTROLS ---
  const { activeStep, setActiveStep, isAutoPlay, setIsAutoPlay } = useStorywalk(12);

  const STORY_STEPS = [

    {
      title: "July 2026 · Placing the PO",
      month: "Jul '26",
      metric: "Cumulative Cash: " + new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(states[0]?.cumulativeCash || 0),
      commentary: "We kick off the fiscal year by placing a 17,000 unit order to secure Q4 peak stock. Per terms, the 40% factory deposit ($250K) goes out immediately, starting our steep working capital descent.",
      focus: "Beginning inventory stands at 2,500 units. Cash reserves decline."
    },
    {
      title: "August 2026 · The Cash Trough",
      month: "Aug '26",
      metric: "Cumulative Cash: " + new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(states[1]?.cumulativeCash || 0),
      commentary: "This is the working capital crisis point. Factory deposit has cleared, monthly fixed operating burn of $140K continues, but zero new inventory has arrived yet. Cash hits the lowest valley of the year.",
      focus: "August represents the maximum liquidity threat (-$339K trough under default POR)."
    },
    {
      title: "September 2026 · Batch 1 Arrival & Payment",
      month: "Sep '26",
      metric: "Receipts: 6,800 units",
      commentary: "The first major cargo batch of 6,800 units clears the port, triggering the second 40% factory payment ($250K). Crucially, warehouse stock rises to support customer deliveries.",
      focus: "Inventory available climbs to support upcoming peak sales demand."
    },
    {
      title: "November 2026 · Holiday Peak Sales",
      month: "Nov '26",
      metric: "Monthly Revenue: " + new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(states[4]?.revenue || 0),
      commentary: "Black Friday demand spikes to 2,200+ units. Because of our proactive September and November batch receipts, warehouse shelves are stocked. We capture maximum retail volume without stockouts.",
      focus: "Customer sales are maximized at an average realized price of $220/unit."
    },
    {
      title: "December 2026 · Batch 3 & Final Supplier Pay",
      month: "Dec '26",
      metric: "Cumulative Cash: " + new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(states[5]?.cumulativeCash || 0),
      commentary: "The final 20% receipt arrives. We pay the remaining $125K supplier balance. Strong sales revenue collected over the holidays starts replenishing our bank balances.",
      focus: "Supplier accounts are fully settled; cash collections accelerate."
    },
    {
      title: "June 2027 · Fiscal Year Closing",
      month: "Jun '27",
      metric: "Ending Cash Balance: " + new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(states[11]?.cumulativeCash || 0),
      commentary: "The cash cycle fully completes. Outstanding customer balances have been collected. Net cumulative cash recovers to a positive +$73K, validating our risk-mitigated working capital plan.",
      focus: "Final performance metrics: $3.75M revenue, $1.65M gross profit achieved."
    }
  ];


  // --- ACTIONS ---
  const handleResetToOptimal = () => {
    setMode("slim");
    setEconomics({ ...DEFAULT_ECONOMICS });
    setSlimParams({ ...DEFAULT_SLIM_PARAMS });
    setPoTerms({ ...DEFAULT_PO_TERMS });
    setReceiptSchedule({ ...DEFAULT_RECEIPT_SCHEDULE });
    setPoSize(17000);
    
    // Sync pre-seeds
    const defaultSlimDemands = MONTH_LABELS.map((_, t) => {
      let factor = 1.0;
      if (t === 4 || t === 5) factor = DEFAULT_SLIM_PARAMS.q4PeakMultiplier;
      else if (t === 6 || t === 7 || t === 8) factor = DEFAULT_SLIM_PARAMS.q1DipMultiplier;
      const growth = Math.pow(1 + DEFAULT_SLIM_PARAMS.momGrowthTrend, t);
      return Math.round(DEFAULT_SLIM_PARAMS.baseDemand * factor * growth);
    });
    const defaultReceipts = new Array(12).fill(0);
    defaultReceipts[DEFAULT_RECEIPT_SCHEDULE.batch1MonthIndex] = Math.round(17000 * DEFAULT_RECEIPT_SCHEDULE.batch1Rate);
    defaultReceipts[DEFAULT_RECEIPT_SCHEDULE.batch2MonthIndex] = Math.round(17000 * DEFAULT_RECEIPT_SCHEDULE.batch2Rate);
    defaultReceipts[DEFAULT_RECEIPT_SCHEDULE.batch3MonthIndex] = Math.round(17000 * DEFAULT_RECEIPT_SCHEDULE.batch3Rate);

    setExtensiveDemand(defaultSlimDemands);
    setExtensiveReceipts(defaultReceipts);

    addToast("success", "Engine reset successfully to Plan of Record (Optimal defaults).");
  };

  const handleExportCSV = () => {
    const csvContent = generateCSVExport(states, economics, poSize);
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `Scanmarker_Master_Engine_Plan_${mode}_${poSize}u.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    addToast("success", "Working capital plan exported to Excel/Sheets CSV format.");
  };

  const handleAIBriefingCopy = () => {
    const markdown = generateAIBriefingMarkdown(states, economics, poSize);
    navigator.clipboard.writeText(markdown)
      .then(() => {
        addToast("success", "Boardroom briefing markdown copied to clipboard successfully!");
      })
      .catch(() => {
        addToast("error", "Failed to write briefing to clipboard.");
      });
  };

  const handleRecalibrate = () => {
    // Recalibrate optimal PO to eliminate stockouts with minimum overstock
    const solvedPO = goalSeekMinPOForStockout(0, mode, economics, slimParams, extensiveDemand, poTerms, receiptSchedule);
    setPoSize(solvedPO);
    
    if (mode === "extensive") {
      const optimalReceipts = calculateReceipts(solvedPO, receiptSchedule);
      setExtensiveReceipts(optimalReceipts);
    }
    
    addToast("success", `Recalibration complete: Adjusted July PO Size to ${solvedPO.toLocaleString()} units to satisfy 100% of demand.`);
  };

  // --- GOAL SEEK CONTROLS ---
  const handleSolveMaxPOForTrough = () => {
    const solved = goalSeekMaxPO(targetTrough, mode, economics, slimParams, extensiveDemand, poTerms, receiptSchedule);
    setPoSize(solved);
    
    if (mode === "extensive") {
      const optimalReceipts = calculateReceipts(solved, receiptSchedule);
      setExtensiveReceipts(optimalReceipts);
    }

    addToast("success", `Goal Seek Met: Placed maximum July PO of ${solved.toLocaleString()} units without breaching target cash limit.`);
  };

  const handleSolveMinPOForStockouts = () => {
    const solved = goalSeekMinPOForStockout(targetStockouts, mode, economics, slimParams, extensiveDemand, poTerms, receiptSchedule);
    setPoSize(solved);
    
    if (mode === "extensive") {
      const optimalReceipts = calculateReceipts(solved, receiptSchedule);
      setExtensiveReceipts(optimalReceipts);
    }

    addToast("success", `Goal Seek Met: Solved minimum July PO size of ${solved.toLocaleString()} units to achieve stockout threshold.`);
  };

  // --- SCENARIO MANAGEMENT ---
  const handleLoadScenario = (sc: Scenario) => {
    setMode(sc.mode);
    setEconomics({ ...sc.economics });
    setSlimParams({ ...sc.slimParams });
    setPoTerms({ ...sc.poTerms });
    setReceiptSchedule({ ...sc.receiptSchedule });
    setPoSize(sc.poSize);

    if (sc.extensiveDemand) {
      setExtensiveDemand([...sc.extensiveDemand]);
    } else {
      const list = MONTH_LABELS.map((_, t) => {
        let factor = 1.0;
        if (t === 4 || t === 5) factor = sc.slimParams.q4PeakMultiplier;
        else if (t === 6 || t === 7 || t === 8) factor = sc.slimParams.q1DipMultiplier;
        const growth = Math.pow(1 + sc.slimParams.momGrowthTrend, t);
        return Math.round(sc.slimParams.baseDemand * factor * growth);
      });
      setExtensiveDemand(list);
    }

    if (sc.extensiveReceipts) {
      setExtensiveReceipts([...sc.extensiveReceipts]);
    } else {
      const receipts = calculateReceipts(sc.poSize, sc.receiptSchedule);
      setExtensiveReceipts(receipts);
    }

    addToast("success", `Scenario loaded: "${sc.name}" successfully applied.`);
  };

  const handleSaveCustomScenario = () => {
    if (!newScenarioName.trim()) {
      addToast("error", "Please provide a valid name for your custom scenario.");
      return;
    }
    const newSc: Scenario = {
      id: "custom_" + Math.random().toString(36).substring(2, 9),
      name: newScenarioName,
      description: "Custom user-generated scenario at " + new Date().toLocaleTimeString(),
      poSize,
      poLandedCost: economics.landedCost,
      mode,
      economics: { ...economics },
      slimParams: { ...slimParams },
      poTerms: { ...poTerms },
      receiptSchedule: { ...receiptSchedule },
      extensiveDemand: [...extensiveDemand],
      extensiveReceipts: [...extensiveReceipts]
    };

    setCustomScenarios((prev) => [...prev, newSc]);
    setNewScenarioName("");
    addToast("success", `Scenario "${newSc.name}" saved in browser local memory.`);
  };

  const handleDeleteScenario = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setCustomScenarios((prev) => prev.filter((sc) => sc.id !== id));
    addToast("info", "Scenario removed.");
  };

  const handleExportScenariosJSON = () => {
    const allScenarios = [...SCENARIOS, ...customScenarios];
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(allScenarios, null, 2));
    const downloadAnchor = document.createElement("a");
    downloadAnchor.setAttribute("href", dataStr);
    downloadAnchor.setAttribute("download", "Scanmarker_Scenarios_Export.json");
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    document.body.removeChild(downloadAnchor);
    addToast("success", "Scenarios exported to JSON file.");
  };

  const handleImportScenariosJSON = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileReader = new FileReader();
    if (e.target.files && e.target.files[0]) {
      fileReader.readAsText(e.target.files[0], "UTF-8");
      fileReader.onload = (event) => {
        try {
          const parsed = JSON.parse(event.target?.result as string);
          if (Array.isArray(parsed)) {
            // Validate basic structure
            const valid = parsed.every((s) => s.name && s.poSize !== undefined && s.economics);
            if (valid) {
              setCustomScenarios((prev) => [...prev, ...parsed]);
              addToast("success", `Imported ${parsed.length} scenarios successfully.`);
            } else {
              addToast("error", "Invalid file structure. Make sure it is a valid Scenario array.");
            }
          } else {
            addToast("error", "Invalid scenario format. Must be a JSON array.");
          }
        } catch (err) {
          addToast("error", "Error parsing JSON file.");
        }
      };
    }
  };

  // Grid Cell updates (Extensive Mode)
  const handleUpdateDemandCell = (idx: number, val: string) => {
    const num = Math.max(0, parseInt(val) || 0);
    const updated = [...extensiveDemand];
    updated[idx] = num;
    setExtensiveDemand(updated);
  };

  const handleUpdateReceiptCell = (idx: number, val: string) => {
    const num = Math.max(0, parseInt(val) || 0);
    const updated = [...extensiveReceipts];
    updated[idx] = num;
    setExtensiveReceipts(updated);

    // Sync PO size with sum of receipts
    const sum = updated.reduce((a, b) => a + b, 0);
    setPoSize(sum);
  };

  // --- RENDERING CONSTANTS ---
  const formatUSD = (val: number) => {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 0
    }).format(val);
  };

  const formatShortUSD = (val: number) => {
    if (Math.abs(val) >= 1000000) {
      return `$${(val / 1000000).toFixed(2)}M`;
    }
    if (Math.abs(val) >= 1000) {
      return `$${(val / 1000).toFixed(0)}K`;
    }
    return `$${val}`;
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans antialiased selection:bg-blue-100 flex flex-col">
      {/* HEADER BANNER */}
      <header className="bg-slate-900 text-white border-b border-slate-800 shadow-lg px-6 py-5 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-gradient-to-tr from-blue-600 to-sky-400 rounded-xl shadow-inner">
              <Cpu className="w-6 h-6 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-bold tracking-tight">SCANMARKER Master Engine</h1>
                <span className="px-1.5 py-0.5 text-[10px] font-mono bg-slate-800 text-slate-400 border border-slate-700 rounded">v1.0 SSOT</span>
              </div>
              <p className="text-slate-400 text-xs mt-0.5">Boardroom Capital Simulator & Operational Twin</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={handleQuickSync}
              disabled={isExporting || isImporting}
              className={`flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg transition-all active:scale-95 border cursor-pointer ${
                googleUser 
                  ? "bg-emerald-950/80 hover:bg-emerald-900 border-emerald-600 text-emerald-300 hover:text-emerald-100 shadow-md shadow-emerald-950/20" 
                  : "bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-300 hover:text-white"
              }`}
              title={googleUser ? `Quick Bidirectional Sync to sheet: ${spreadsheets.find(s => s.id === (manualSpreadsheetId.trim() || selectedSpreadsheetId))?.name || "selected sheet"}` : "Connect & Quick Sync with Google Sheets"}
            >
              <FileSpreadsheet className={`w-3.5 h-3.5 ${isExporting || isImporting ? "animate-spin text-emerald-400" : googleUser ? "text-emerald-400" : ""}`} />
              {isExporting || isImporting ? "Syncing..." : googleUser ? "Quick Sync" : "Sheets Quick Sync"}
              {googleUser && (
                <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block animate-pulse"></span>
              )}
            </button>
            <button
              onClick={handleResetToOptimal}
              className="flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-300 hover:text-white bg-slate-800 border border-slate-700 rounded-lg hover:bg-slate-700 transition-all active:scale-95 cursor-pointer"
              title="Reset all simulation values to original optimal plan of record"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Reset Plan
            </button>
            <button
              onClick={handleExportCSV}
              className="flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-300 hover:text-white bg-slate-800 border border-slate-700 rounded-lg hover:bg-slate-700 transition-all active:scale-95 cursor-pointer"
              title="Download planning data for MS Excel or Google Sheets"
            >
              <Download className="w-3.5 h-3.5" />
              Excel Export
            </button>
            <button
              onClick={handleAIBriefingCopy}
              className="flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-500 hover:shadow-md transition-all active:scale-95 cursor-pointer"
              title="Generate privacy-safe briefing markdown and copy to clipboard"
            >
              <Clipboard className="w-3.5 h-3.5" />
              AI Briefing
            </button>
          </div>
        </div>
      </header>

      {/* STICKY KPI STRIP */}
      {currentTab !== "home" && (
        <section className="bg-white border-b border-slate-200 py-4 px-6 sticky top-[81px] z-30 shadow-sm" id="sticky-kpi-strip">
          <div className="max-w-7xl mx-auto grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 flex items-center justify-between gap-3">
              <div className="flex flex-col justify-between h-full">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                  FY27 Revenue
                  <Tooltip content="Total expected collections from unit sales recognized at ASP across the 12-month period." />
                </span>
                <div className="flex items-baseline gap-1.5 mt-1.5 flex-wrap">
                  <span className="text-lg font-mono font-bold text-slate-900">{formatUSD(summary.totalRevenue)}</span>
                  {renderVarianceBadge(revVariance)}
                </div>
              </div>
              <div className="flex-shrink-0 self-end pb-1 pr-1" title="12-month Revenue trajectory">
                <Sparkline data={states.map((s) => s.revenue)} color="#3b82f6" width={75} height={28} />
              </div>
            </div>

            <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 flex items-center justify-between gap-3">
              <div className="flex flex-col justify-between h-full">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                  Gross Profit
                  <Tooltip content="Sales revenue minus all COGS components (factory landed cost, freight/buffer, 15% platform fee, warehouse shipping, marketing spend)." />
                </span>
                <div className="flex items-baseline gap-1.5 mt-1.5 flex-wrap">
                  <span className="text-lg font-mono font-bold text-slate-900">{formatUSD(summary.totalGrossProfit)}</span>
                  <span className="text-xs text-slate-500 mr-1">({summary.grossProfitMargin.toFixed(1)}%)</span>
                  {renderVarianceBadge(gpVariance)}
                </div>
              </div>
              <div className="flex-shrink-0 self-end pb-1 pr-1" title="12-month Gross Profit trajectory">
                <Sparkline data={states.map((s) => s.grossProfit)} color="#8b5cf6" width={75} height={28} />
              </div>
            </div>

            <div className={`p-3 rounded-xl border flex items-center justify-between gap-3 transition-colors duration-200 ${
              summary.cashTrough < 0 ? "bg-rose-50 border-rose-200 text-rose-900" : "bg-emerald-50 border-emerald-200 text-emerald-900"
            }`}>
              <div className="flex flex-col justify-between h-full">
                <span className="text-[10px] font-bold uppercase tracking-wider opacity-60 flex items-center gap-1">
                  Cash Trough
                  <Tooltip content="The absolute lowest valley point of cumulative cash balance during the year. Negative values represent operational insolvency risk." />
                </span>
                <div className="flex items-baseline gap-1.5 mt-1.5 flex-wrap">
                  <span className="text-lg font-mono font-bold">{formatUSD(summary.cashTrough)}</span>
                  <span className="text-xs font-semibold uppercase mr-1">{summary.cashTroughMonth}</span>
                  {renderVarianceBadge(troughVariance)}
                </div>
              </div>
              <div className="flex-shrink-0 self-end pb-1 pr-1" title="12-month Cumulative Cash trajectory">
                <Sparkline data={states.map((s) => s.cumulativeCash)} color={summary.cashTrough < 0 ? "#f43f5e" : "#10b981"} width={75} height={28} />
              </div>
            </div>

            <div className={`p-3 rounded-xl border flex items-center justify-between gap-3 transition-colors duration-200 ${
              summary.endingCash < 0 ? "bg-rose-50 border-rose-200 text-rose-900" : "bg-slate-50 border-slate-100 text-slate-900"
            }`}>
              <div className="flex flex-col justify-between h-full">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                  Ending FY Cash
                  <Tooltip content="The projected cumulative cash reserve at the close of Month 12 (June 2027) after paying all operational and supplier costs." />
                </span>
                <div className="flex items-baseline gap-1.5 mt-1.5 flex-wrap">
                  <span className="text-lg font-mono font-bold">{formatUSD(summary.endingCash)}</span>
                  <span className={`text-[10px] font-semibold px-1 rounded mr-1 ${summary.endingCash >= economics.startingCash ? "text-emerald-600 bg-emerald-50" : "text-rose-600 bg-rose-50"}`}>
                    {summary.endingCash >= economics.startingCash ? "+" : ""}{formatShortUSD(summary.endingCash - economics.startingCash)}
                  </span>
                  {renderVarianceBadge(endingCashVariance)}
                </div>
              </div>
              <div className="flex-shrink-0 self-end pb-1 pr-1" title="12-month Cumulative Cash trajectory">
                <Sparkline data={states.map((s) => s.cumulativeCash)} color={summary.endingCash < economics.startingCash ? "#f43f5e" : "#10b981"} width={75} height={28} />
              </div>
            </div>

            <div className={`p-3 rounded-xl border flex items-center justify-between gap-3 transition-colors duration-200 ${
              summary.totalStockoutUnits > 0 ? "bg-amber-50 border-amber-200 text-amber-900" : "bg-slate-50 border-slate-100 text-slate-900"
            }`}>
              <div className="flex flex-col justify-between h-full">
                <span className="text-[10px] font-bold uppercase tracking-wider opacity-60 flex items-center gap-1">
                  Stockout Loss
                  <Tooltip content="Unsatisfied customer demand due to stock depletion. Lost sales directly reduce cash and damage market leverage." />
                </span>
                <div className="flex items-baseline gap-1.5 mt-1.5 flex-wrap">
                  <span className="text-lg font-mono font-bold">{summary.totalStockoutUnits.toLocaleString()} units</span>
                  {summary.totalStockoutUnits > 0 && (
                    <span className="text-xs font-semibold text-rose-600 mr-1">(-{formatShortUSD(summary.totalLostRevenue)})</span>
                  )}
                  {stockoutChange !== 0 && (
                    <span className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded-md ${
                      stockoutChange > 0 
                        ? "text-rose-700 bg-rose-50 border border-rose-200/50" 
                        : "text-emerald-700 bg-emerald-50 border border-emerald-200/50"
                    }`}>
                      {stockoutChange > 0 ? `+${stockoutChange.toLocaleString()}` : stockoutChange.toLocaleString()} units vs PoR
                    </span>
                  )}
                </div>
              </div>
              <div className="flex-shrink-0 self-end pb-1 pr-1" title="12-month Stockout units trajectory">
                <Sparkline data={states.map((s) => s.stockoutUnits)} color={summary.totalStockoutUnits > 0 ? "#f59e0b" : "#64748b"} width={75} height={28} />
              </div>
            </div>
          </div>
        </section>
      )}

      {/* CORE WORKSPACE CONTENT */}
      <main className="flex-grow max-w-7xl w-full mx-auto p-6 flex flex-col lg:flex-row gap-6">
        
        {/* LEFT FIXED COLUMN: THE EDITABLE PO DRIVER */}
        {currentTab !== "home" && (
          <aside className="w-full lg:w-80 flex-shrink-0 flex flex-col gap-6" id="po-driver-sidebar">
          <div className="sticky top-[180px] z-20 flex flex-col gap-5 max-h-[calc(100vh-220px)] overflow-y-auto thin-scrollbar pr-2">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
              <span className="font-semibold text-slate-800 text-sm flex items-center gap-1.5">
                <Sliders className="w-4 h-4 text-blue-500" />
                Active PO Driver
              </span>
              <button
                onClick={() => handleModeChange(mode === "slim" ? "extensive" : "slim")}
                className="text-xs font-medium text-blue-600 bg-blue-50 hover:bg-blue-100 px-2.5 py-1 rounded-md transition-colors"
                title="Toggle between Slim (formula-driven) and Extensive (monthly manual grid) planners"
              >
                Mode: {mode === "slim" ? "⚡ Slim" : "📋 Grid"}
              </button>
            </div>

            {/* Slider control for PO Size */}
            <div className="mb-5">
              <div className="flex justify-between items-center mb-1.5">
                <label className="text-xs font-medium text-slate-500 flex items-center gap-1">
                  PO Order Size
                  <Tooltip content="July production batch. A larger PO supports holiday peak demand but consumes heavy working cash deposits in July/August." />
                </label>
                <span className="text-xs font-mono font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded border border-blue-100">
                  {poSize.toLocaleString()} units
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="30000"
                step="500"
                value={poSize}
                onChange={(e) => {
                  const size = parseInt(e.target.value);
                  setPoSize(size);
                  if (mode === "extensive") {
                    // Spread changes proportionally or update
                    const optimalReceipts = calculateReceipts(size, receiptSchedule);
                    setExtensiveReceipts(optimalReceipts);
                  }
                }}
                className="w-full h-1.5 bg-slate-100 rounded-lg appearance-none cursor-pointer accent-blue-600"
                style={{ background: `linear-gradient(to right, var(--color-blue-600, #2563eb) 0%, var(--color-blue-600, #2563eb) ${(poSize / 30000) * 100}%, var(--color-slate-100, #f1f5f9) ${(poSize / 30000) * 100}%, var(--color-slate-100, #f1f5f9) 100%)` }}
              />
              <div className="flex justify-between text-[10px] text-slate-400 font-mono mt-1">
                <span>0</span>
                <span>15,000</span>
                <span>30,000</span>
              </div>
            </div>

            {/* Automated Recalibration Trigger */}
            <button
              onClick={handleRecalibrate}
              className="w-full mb-5 py-2 px-3 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-700 rounded-xl transition-all shadow-sm active:scale-95 flex items-center justify-center gap-1.5"
              title="Automatically calculate the exact minimum order required to satisfy customer demand without stockouts."
            >
              <Cpu className="w-3.5 h-3.5 text-blue-400" />
              ⚡ One-Click Recalibrate
            </button>

            {/* Editable Factory Landed Cost */}
            <div className="mb-4">
              <div className="flex justify-between items-center mb-1">
                <span className="text-xs font-medium text-slate-500">Landed Cost / unit</span>
                <span className="text-xs font-mono font-medium text-slate-700">${economics.landedCost.toFixed(2)}</span>
              </div>
              <input
                type="number"
                step="0.01"
                min="10"
                max="150"
                value={economics.landedCost}
                onChange={(e) => setEconomics(prev => ({ ...prev, landedCost: Math.max(0, parseFloat(e.target.value) || 0) }))}
                className="w-full text-xs font-mono px-3 py-2 border border-blue-200 bg-blue-50/50 rounded-lg text-blue-700 font-semibold focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
            </div>

            {/* Factory Payment Split Breakdown */}
            <div className="border-t border-slate-100 pt-3 mt-3">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-2.5">
                Supplier Pay Terms (40/40/20 Contract)
              </span>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
                  <span className="text-[10px] text-slate-400 block">Deposit</span>
                  <span className="text-xs font-mono font-bold text-slate-700">40%</span>
                  <span className="text-[9px] text-slate-400 font-mono block">Month 0</span>
                </div>
                <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
                  <span className="text-[10px] text-slate-400 block">Shipment</span>
                  <span className="text-xs font-mono font-bold text-slate-700">40%</span>
                  <span className="text-[9px] text-slate-400 font-mono block">Month 2</span>
                </div>
                <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
                  <span className="text-[10px] text-slate-400 block">Delivery</span>
                  <span className="text-xs font-mono font-bold text-slate-700">20%</span>
                  <span className="text-[9px] text-slate-400 font-mono block">Month 5</span>
                </div>
              </div>
            </div>

            {/* Expand SKU Economics Button */}
            <button
              onClick={() => setShowEconomicsSettings(!showEconomicsSettings)}
              className="w-full mt-4 py-2 px-3 border border-slate-200 text-xs font-medium text-slate-600 rounded-lg hover:bg-slate-50 flex items-center justify-center gap-1.5 transition-colors"
            >
              <Sliders className="w-3.5 h-3.5" />
              {showEconomicsSettings ? "Hide SKU Assumptions" : "View SKU Assumptions"}
            </button>
          </div>

          {/* DYNAMIC ADVISORIES (Smart Alerts) */}
          <div className="flex flex-col gap-2.5 border border-slate-200 bg-slate-50 rounded-2xl p-3.5 max-h-[210px] overflow-y-auto thin-scrollbar flex-shrink-0" id="engine-alerts-section">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 px-1 flex items-center gap-1.5 sticky top-0 bg-slate-50 py-1 z-10 border-b border-slate-200/50">
              <span className="w-2 h-2 rounded-full bg-blue-500 animate-pulse"></span>
              Engine Alerts
            </span>
            <div className="flex flex-col gap-2 mt-1">
              {advisories.map((al) => (
                <div
                  key={al.id}
                  className={`p-3 rounded-xl border text-xs leading-normal relative transition-all duration-200 hover:shadow-sm ${
                    al.type === "risk"
                      ? "bg-rose-50 border-rose-100 text-rose-800"
                      : al.type === "warning"
                      ? "bg-amber-50 border-amber-100 text-amber-800"
                      : "bg-emerald-50 border-emerald-100 text-emerald-800"
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <div className="mt-0.5 flex-shrink-0">
                      {al.type === "risk" && <AlertTriangle className="w-3.5 h-3.5 text-rose-500" />}
                      {al.type === "warning" && <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />}
                      {al.type === "success" && <TrendingUp className="w-3.5 h-3.5 text-emerald-500" />}
                    </div>
                    <div>
                      <h4 className="font-bold text-[11px]">{al.title}</h4>
                      <p className="mt-0.5 opacity-90 leading-normal text-[11px]">{al.message}</p>
                      {al.metric && (
                        <span className="inline-block mt-1.5 font-mono font-bold text-[9px] px-1.5 py-0.5 rounded bg-white/75 border border-black/5">
                          {al.metric}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
              {advisories.length === 0 && (
                <div className="text-center py-4 text-slate-400 text-xs font-medium">
                  No active engine advisories.
                </div>
              )}
            </div>
          </div>
          </div>
        </aside>
      )}

        {/* RIGHT FLEXIBLE AREA: CENTRAL PLATFORM */}
        <div className="flex-grow flex flex-col gap-6 overflow-hidden">
          
          {/* TAB SELECTOR CHROME */}
          <nav className="flex flex-col md:flex-row md:items-center justify-between bg-slate-100/80 p-1.5 rounded-2xl border border-slate-200/80 shadow-sm gap-2" aria-label="Central Simulator Tabs">
            <div className="flex flex-1 items-center gap-1">
              <button
                onClick={() => setCurrentTab("home")}
                className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl font-semibold text-xs transition-all focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer ${
                  currentTab === "home"
                    ? "bg-white text-slate-900 shadow-sm border border-slate-200/50"
                    : "text-slate-600 hover:text-slate-900 hover:bg-white/40"
                }`}
              >
                <Home className="w-3.5 h-3.5" />
                Home
              </button>
              <button
                onClick={() => setCurrentTab("plan")}
                className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl font-semibold text-xs transition-all focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer ${
                  currentTab === "plan"
                    ? "bg-white text-slate-900 shadow-sm border border-slate-200/50"
                    : "text-slate-600 hover:text-slate-900 hover:bg-white/40"
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Plan
              </button>
              <button
                onClick={() => setCurrentTab("story")}
                className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl font-semibold text-xs transition-all focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer ${
                  currentTab === "story"
                    ? "bg-white text-slate-900 shadow-sm border border-slate-200/50"
                    : "text-slate-600 hover:text-slate-900 hover:bg-white/40"
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" />
                Story
              </button>
              <button
                onClick={() => setCurrentTab("studio")}
                className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl font-semibold text-xs transition-all focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer ${
                  currentTab === "studio"
                    ? "bg-white text-slate-900 shadow-sm border border-slate-200/50"
                    : "text-slate-600 hover:text-slate-900 hover:bg-white/40"
                }`}
              >
                <Cpu className="w-3.5 h-3.5" />
                Studio
              </button>
            </div>

            {/* PERSISTENT QUICK SYNC ACTION IN THE NAVIGATION BAR */}
            <div className="flex items-center gap-2 px-1">
              <button
                onClick={handleQuickSync}
                disabled={isExporting || isImporting}
                className={`flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl transition-all active:scale-95 border cursor-pointer shrink-0 ${
                  googleUser 
                    ? "bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-500 shadow-sm" 
                    : "bg-white hover:bg-slate-50 border-slate-200 text-slate-700 shadow-sm"
                }`}
                title={googleUser ? `Quick Sync: Push/Pull data to/from selected Google Sheet` : "Connect & Quick Sync with Google Sheets"}
              >
                <FileSpreadsheet className={`w-3.5 h-3.5 ${isExporting || isImporting ? "animate-spin" : googleUser ? "text-emerald-100" : "text-emerald-500"}`} />
                {isExporting || isImporting ? "Syncing..." : googleUser ? "Quick Sync" : "Sheets Sync"}
                {googleUser && (
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-300 inline-block animate-pulse"></span>
                )}
              </button>
            </div>
          </nav>

          {/* ACCORDION: SKU ECONOMICS ASSUMPTIONS (Pervasive panel) */}
          <AnimatePresence>
            {showEconomicsSettings && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="bg-white border border-slate-200 rounded-2xl p-5 shadow-inner overflow-hidden"
              >
                <div className="flex justify-between items-center border-b border-slate-100 pb-2 mb-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                    SKU Economics Assumptions (Single Source of Truth v1.0)
                  </h3>
                  <button onClick={() => setShowEconomicsSettings(false)} className="text-slate-400 hover:text-slate-600 text-xs">Close</button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 text-xs">
                  <div>
                    <label className="text-slate-400 flex items-center gap-1 mb-1">
                      List Price (MSRP)
                      <Tooltip content="Target retail shelf price before any platform discounts." />
                    </label>
                    <input
                      type="number"
                      value={economics.listPrice}
                      onChange={(e) => setEconomics(prev => ({ ...prev, listPrice: Math.max(0, parseFloat(e.target.value) || 0) }))}
                      className="w-full font-mono px-3 py-2 border border-blue-200 bg-blue-50/50 rounded-lg text-blue-700 font-semibold"
                    />
                  </div>
                  <div>
                    <label className="text-slate-400 flex items-center gap-1 mb-1">
                      Realization Rate
                      <Tooltip content="Average net price realized after sales, rebates, and commercial dealer discounts." />
                    </label>
                    <input
                      type="number"
                      step="0.001"
                      value={economics.realizationRate}
                      onChange={(e) => setEconomics(prev => ({ ...prev, realizationRate: Math.max(0, parseFloat(e.target.value) || 0) }))}
                      className="w-full font-mono px-3 py-2 border border-blue-200 bg-blue-50/50 rounded-lg text-blue-700 font-semibold"
                    />
                  </div>
                  <div>
                    <label className="text-slate-400 flex items-center gap-1 mb-1">
                      Platform Channel Fee %
                      <Tooltip content="Sales tax, processing commission, or platform slice (e.g. Amazon referral fee)." />
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={economics.platformFeeRate}
                      onChange={(e) => setEconomics(prev => ({ ...prev, platformFeeRate: Math.max(0, parseFloat(e.target.value) || 0) }))}
                      className="w-full font-mono px-3 py-2 border border-blue-200 bg-blue-50/50 rounded-lg text-blue-700 font-semibold"
                    />
                  </div>
                  <div>
                    <label className="text-slate-400 flex items-center gap-1 mb-1">
                      Fulfillment Cost / unit
                      <Tooltip content="Post-production handling, localized courier logistics, and direct warehouse fulfillment." />
                    </label>
                    <input
                      type="number"
                      value={economics.fulfillmentCost}
                      onChange={(e) => setEconomics(prev => ({ ...prev, fulfillmentCost: Math.max(0, parseFloat(e.target.value) || 0) }))}
                      className="w-full font-mono px-3 py-2 border border-blue-200 bg-blue-50/50 rounded-lg text-blue-700 font-semibold"
                    />
                  </div>
                  <div>
                    <label className="text-slate-400 flex items-center gap-1 mb-1">
                      Marketing CAC / unit
                      <Tooltip content="Blended digital advertisement acquisition cost allocated to secure each unit sold." />
                    </label>
                    <input
                      type="number"
                      value={economics.marketingCost}
                      onChange={(e) => setEconomics(prev => ({ ...prev, marketingCost: Math.max(0, parseFloat(e.target.value) || 0) }))}
                      className="w-full font-mono px-3 py-2 border border-blue-200 bg-blue-50/50 rounded-lg text-blue-700 font-semibold"
                    />
                  </div>
                  <div>
                    <label className="text-slate-400 flex items-center gap-1 mb-1">
                      Monthly Operating Burn
                      <Tooltip content="Fixed operational overhead (salaries, leases, admin) paid month-by-month." />
                    </label>
                    <input
                      type="number"
                      value={economics.fixedBurnMonthly}
                      onChange={(e) => setEconomics(prev => ({ ...prev, fixedBurnMonthly: Math.max(0, parseInt(e.target.value) || 0) }))}
                      className="w-full font-mono px-3 py-2 border border-blue-200 bg-blue-50/50 rounded-lg text-blue-700 font-semibold"
                    />
                  </div>
                  <div>
                    <label className="text-slate-400 flex items-center gap-1 mb-1">
                      Starting cash balance
                      <Tooltip content="Seed capital in the bank accounts on Day 1 (July 1, 2026)." />
                    </label>
                    <input
                      type="number"
                      value={economics.startingCash}
                      onChange={(e) => setEconomics(prev => ({ ...prev, startingCash: Math.max(0, parseInt(e.target.value) || 0) }))}
                      className="w-full font-mono px-3 py-2 border border-blue-200 bg-blue-50/50 rounded-lg text-blue-700 font-semibold"
                    />
                  </div>
                  <div>
                    <label className="text-slate-400 flex items-center gap-1 mb-1">
                      Starting stock (Units)
                      <Tooltip content="Beginning shelf inventory on Day 1 (July 1, 2026)." />
                    </label>
                    <input
                      type="number"
                      value={economics.startingInventory}
                      onChange={(e) => setEconomics(prev => ({ ...prev, startingInventory: Math.max(0, parseInt(e.target.value) || 0) }))}
                      className="w-full font-mono px-3 py-2 border border-blue-200 bg-blue-50/50 rounded-lg text-blue-700 font-semibold"
                    />
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* TAB: EXECUTIVE HOMEPAGE DASHBOARD */}
          {currentTab === "home" && (
            <div className="flex flex-col gap-6 animate-fade-in" id="tab-home-content">
              {/* Executive Welcome Hero */}
              <div className="bg-slate-900 text-white border border-slate-800 rounded-3xl p-6 shadow-xl relative overflow-hidden">
                <div className="absolute top-0 right-0 p-6 opacity-10">
                  <Sparkles className="w-48 h-48 text-blue-400 pointer-events-none" />
                </div>
                <div className="relative z-10">
                  <div className="flex items-center gap-2 text-blue-400 font-bold uppercase tracking-widest text-[10px] mb-2">
                    <Sparkles className="w-3.5 h-3.5" />
                    Executive Single Source of Truth
                  </div>
                  <h2 className="text-2xl font-bold tracking-tight text-white">Boardroom Executive Homepage</h2>
                  <p className="text-slate-300 text-sm mt-1 max-w-2xl leading-relaxed">
                    A streamlined, high-contrast operational overview answering the 10 most critical business questions about your current plan. Adjust key drivers to see immediate downstream capital impacts.
                  </p>
                </div>

                {/* Scorecard Quick Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-6 pt-6 border-t border-slate-800/60 text-xs">
                  <div className="bg-slate-950/40 border border-slate-800/40 rounded-xl p-4 flex flex-col justify-between">
                    <span className="text-slate-400 font-semibold uppercase tracking-wider text-[10px]">Net FY27 Profit</span>
                    <span className={`text-xl font-mono font-bold mt-1.5 ${summary.totalGrossProfit - (economics.fixedBurnMonthly * 12) >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                      {formatUSD(summary.totalGrossProfit - (economics.fixedBurnMonthly * 12))}
                    </span>
                  </div>
                  <div className="bg-slate-950/40 border border-slate-800/40 rounded-xl p-4 flex flex-col justify-between">
                    <span className="text-slate-400 font-semibold uppercase tracking-wider text-[10px]">Ending Cash Balance</span>
                    <span className="text-xl font-mono font-bold text-white mt-1.5">
                      {formatUSD(summary.endingCash)}
                    </span>
                  </div>
                  <div className="bg-slate-950/40 border border-slate-800/40 rounded-xl p-4 flex flex-col justify-between">
                    <span className="text-slate-400 font-semibold uppercase tracking-wider text-[10px]">Operational Safety (Cash Trough)</span>
                    <span className={`text-xl font-mono font-bold mt-1.5 ${summary.cashTrough >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                      {formatUSD(summary.cashTrough)}
                      <span className="text-[10px] uppercase ml-1 opacity-80 text-slate-400">({summary.cashTroughMonth})</span>
                    </span>
                  </div>
                </div>
              </div>

              {/* Bento Grid layout representing the 10 questions */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                
                {/* 1. HOW MANY ORDERS & 2. WHEN TO ORDER */}
                <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm flex flex-col justify-between hover:shadow-md transition-shadow">
                  <div>
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
                      <h3 className="font-bold text-sm text-slate-800 flex items-center gap-2">
                        <Package className="w-4 h-4 text-blue-500" />
                        PO & Timing
                      </h3>
                      <span className="px-2 py-0.5 font-mono text-[9px] font-bold uppercase rounded bg-blue-50 text-blue-700 border border-blue-100">
                        Q1 July Start
                      </span>
                    </div>

                    <div className="flex flex-col gap-3">
                      <div className="flex justify-between items-center text-xs">
                        <span className="text-slate-500">Planned Orders</span>
                        <span className="font-bold text-slate-800">1 Main Batch</span>
                      </div>

                      <div className="border-t border-slate-100 pt-3 flex justify-between items-center text-xs">
                        <span className="text-slate-500">Order Timing</span>
                        <span className="font-mono font-bold text-slate-800">July 2026 (M0)</span>
                      </div>

                      <div className="border-t border-slate-100 pt-3">
                        <div className="flex justify-between items-center mb-1.5">
                          <label className="text-xs font-semibold text-slate-600">
                            PO Size
                          </label>
                          <span className="font-mono font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded border border-blue-100 text-[11px]">
                            {poSize.toLocaleString()} units
                          </span>
                        </div>
                        <input
                          type="range"
                          min="5000"
                          max="30000"
                          step="500"
                          value={poSize}
                          onChange={(e) => {
                            const size = parseInt(e.target.value);
                            setPoSize(size);
                            if (mode === "slim") {
                              const receipts = calculateReceipts(size, receiptSchedule);
                              setExtensiveReceipts(receipts);
                            }
                          }}
                          className="w-full h-1.5 bg-slate-100 rounded-lg appearance-none cursor-pointer accent-blue-600"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* 3. HOW MUCH IT COSTS & 4. WHEN TO PAY */}
                <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm flex flex-col justify-between hover:shadow-md transition-shadow">
                  <div>
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
                      <h3 className="font-bold text-sm text-slate-800 flex items-center gap-2">
                        <CreditCard className="w-4 h-4 text-purple-500" />
                        PO Cost & Payments
                      </h3>
                      <span className="px-2 py-0.5 font-mono text-[9px] font-bold uppercase rounded bg-purple-50 text-purple-700 border border-purple-100">
                        Net 40/40/20
                      </span>
                    </div>

                    <div className="flex flex-col gap-3">
                      <div className="flex justify-between items-center text-xs">
                        <span className="text-slate-500">Landed Unit Cost</span>
                        <span className="font-mono font-bold text-slate-800">
                          {formatUSD(economics.landedCost + economics.freightBuffer)}
                        </span>
                      </div>

                      <div className="border-t border-slate-100 pt-3 flex justify-between items-center text-xs">
                        <span className="text-slate-500">Total Capital Cost</span>
                        <span className="font-mono font-bold text-purple-600">
                          {formatUSD(poSize * (economics.landedCost + economics.freightBuffer))}
                        </span>
                      </div>

                      <div className="border-t border-slate-100 pt-3 space-y-1.5">
                        <span className="text-[9px] font-bold uppercase text-slate-400 tracking-wider block">Milestones</span>
                        <div className="grid grid-cols-3 gap-1 font-mono text-[10px] text-center">
                          <div className="bg-slate-50 p-1 rounded border border-slate-100">
                            <div className="text-slate-400 font-semibold mb-0.5">July (40%)</div>
                            <div className="font-bold text-slate-800">
                              {formatUSD(poSize * economics.landedCost * poTerms.depositRate)}
                            </div>
                          </div>
                          <div className="bg-slate-50 p-1 rounded border border-slate-100">
                            <div className="text-slate-400 font-semibold mb-0.5">Sept (40%)</div>
                            <div className="font-bold text-slate-800">
                              {formatUSD(poSize * economics.landedCost * poTerms.shipmentRate)}
                            </div>
                          </div>
                          <div className="bg-slate-50 p-1 rounded border border-slate-100">
                            <div className="text-slate-400 font-semibold mb-0.5">Dec (20%)</div>
                            <div className="font-bold text-slate-800">
                              {formatUSD(poSize * economics.landedCost * poTerms.deliveryRate)}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 10. INVENTORY ORDER FORECAST (Receipt arrivals) */}
                <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm flex flex-col justify-between hover:shadow-md transition-shadow">
                  <div>
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
                      <h3 className="font-bold text-sm text-slate-800 flex items-center gap-2">
                        <Calendar className="w-4 h-4 text-emerald-500" />
                        Arrival Schedule
                      </h3>
                      <span className="px-2 py-0.5 font-mono text-[9px] font-bold uppercase rounded bg-emerald-50 text-emerald-700 border border-emerald-100">
                        3 Shipments
                      </span>
                    </div>

                    <div className="space-y-2 font-mono text-[11px]">
                      <div className="flex items-center justify-between p-2 rounded-xl border border-emerald-100 bg-emerald-50/20">
                        <span className="text-slate-600 font-semibold">Sept 2026</span>
                        <span className="font-bold text-emerald-700">
                          {Math.round(poSize * receiptSchedule.batch1Rate).toLocaleString()} u (40%)
                        </span>
                      </div>

                      <div className="flex items-center justify-between p-2 rounded-xl border border-emerald-100 bg-emerald-50/20">
                        <span className="text-slate-600 font-semibold">Nov 2026</span>
                        <span className="font-bold text-emerald-700">
                          {Math.round(poSize * receiptSchedule.batch2Rate).toLocaleString()} u (40%)
                        </span>
                      </div>

                      <div className="flex items-center justify-between p-2 rounded-xl border border-emerald-100 bg-emerald-50/20">
                        <span className="text-slate-600 font-semibold">Dec 2026</span>
                        <span className="font-bold text-emerald-700">
                          {Math.round(poSize * receiptSchedule.batch3Rate).toLocaleString()} u (20%)
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 5. INVENTORY LEVELS */}
                <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm flex flex-col justify-between hover:shadow-md transition-shadow">
                  <div>
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
                      <h3 className="font-bold text-sm text-slate-800 flex items-center gap-2">
                        <Layers className="w-4 h-4 text-indigo-500" />
                        Inventory Levels
                      </h3>
                      <span className={`px-2 py-0.5 font-mono text-[9px] font-bold uppercase rounded ${summary.totalStockoutUnits > 0 ? "bg-amber-50 text-amber-700 border border-amber-100" : "bg-emerald-50 text-emerald-700 border border-emerald-100"}`}>
                        {summary.totalStockoutUnits > 0 ? "Stockout Risk" : "Healthy"}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 font-mono text-xs mb-3">
                      <div className="bg-slate-50 p-2 rounded-xl border border-slate-100">
                        <span className="text-slate-400 text-[9px] block font-semibold uppercase">Starting</span>
                        <span className="font-bold text-slate-800 mt-0.5 block">{economics.startingInventory.toLocaleString()} u</span>
                      </div>
                      <div className="bg-slate-50 p-2 rounded-xl border border-slate-100">
                        <span className="text-slate-400 text-[9px] block font-semibold uppercase">Ending</span>
                        <span className="font-bold text-slate-800 mt-0.5 block">{states[11]?.endingInventory?.toLocaleString() || 0} u</span>
                      </div>
                    </div>

                    <div className="space-y-1.5 border-t border-slate-50 pt-2.5 text-xs">
                      <div className="flex justify-between items-baseline">
                        <span className="text-slate-500">Peak Warehouse</span>
                        <span className="font-mono font-bold text-slate-800">{Math.max(...states.map(s => s.endingInventory)).toLocaleString()} u</span>
                      </div>
                      <div className="flex justify-between items-baseline border-t border-slate-50 pt-1.5">
                        <span className="text-slate-500">Stockouts</span>
                        <span className={`font-mono font-bold ${summary.totalStockoutUnits > 0 ? "text-rose-600" : "text-emerald-600"}`}>
                          {summary.totalStockoutUnits > 0 ? `${summary.totalStockoutUnits.toLocaleString()} u` : "0 u"}
                        </span>
                      </div>
                      {summary.totalStockoutUnits > 0 && (
                        <div className="bg-rose-50 border border-rose-100 rounded-xl p-2 flex gap-1.5 items-start mt-2">
                          <ShieldAlert className="w-3.5 h-3.5 text-rose-500 shrink-0 mt-0.5" />
                          <p className="text-rose-700 text-[10px] leading-snug">
                            Lost Sales: <strong>{summary.totalStockoutUnits.toLocaleString()} u</strong> ({formatUSD(summary.totalLostRevenue)} lost revenue).
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* 6. SALES & 7. REVENUE FORECAST */}
                <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm flex flex-col justify-between hover:shadow-md transition-shadow">
                  <div>
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
                      <h3 className="font-bold text-sm text-slate-800 flex items-center gap-2">
                        <TrendingUp className="w-4 h-4 text-blue-500" />
                        Sales & Revenue
                      </h3>
                      <span className="px-2 py-0.5 font-mono text-[9px] font-bold uppercase rounded bg-blue-50 text-blue-700 border border-blue-100">
                        ASP {formatUSD(economics.listPrice * economics.realizationRate)}
                      </span>
                    </div>

                    <div className="flex flex-col gap-3">
                      <div className="flex justify-between items-baseline text-xs">
                        <span className="text-slate-500">Total Demand / Sold</span>
                        <span className="font-mono font-bold text-slate-800">
                          {summary.totalDemand.toLocaleString()} / {summary.totalSoldUnits.toLocaleString()} u
                        </span>
                      </div>

                      <div className="border-t border-slate-100 pt-3 flex justify-between items-baseline text-xs">
                        <span className="text-slate-500">Net Collections</span>
                        <span className="font-mono font-bold text-sm text-emerald-600">
                          {formatUSD(summary.totalRevenue)}
                        </span>
                      </div>

                      <div className="border-t border-slate-100 pt-3" title="12-Month Revenue trajectory">
                        <span className="text-[9px] uppercase font-bold text-slate-400 block mb-1">Monthly Revenue Trend</span>
                        <Sparkline data={states.map((s) => s.revenue)} color="#3b82f6" width={220} height={30} />
                      </div>
                    </div>
                  </div>
                </div>

                {/* 8. RETURNS FORECAST (Adjustable return rate) */}
                <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm flex flex-col justify-between hover:shadow-md transition-shadow">
                  <div>
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
                      <h3 className="font-bold text-sm text-slate-800 flex items-center gap-2">
                        <RefreshCw className="w-4 h-4 text-rose-500" />
                        Returns Prediction
                      </h3>
                      <span className="px-2 py-0.5 font-mono text-[9px] font-bold uppercase rounded bg-rose-50 text-rose-700 border border-rose-100">
                        Adjustable
                      </span>
                    </div>

                    <div className="flex flex-col gap-3">
                      <div>
                        <div className="flex justify-between items-center mb-1">
                          <label className="text-xs font-semibold text-slate-600">
                            Return Rate
                          </label>
                          <span className="font-mono font-bold text-rose-600 bg-rose-50 px-2 py-0.5 rounded border border-rose-100 text-[11px]">
                            {returnRate.toFixed(1)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min="0"
                          max="10"
                          step="0.5"
                          value={returnRate}
                          onChange={(e) => setReturnRate(parseFloat(e.target.value))}
                          className="w-full h-1.5 bg-slate-100 rounded-lg appearance-none cursor-pointer accent-rose-600"
                        />
                      </div>

                      <div className="border-t border-slate-100 pt-3 flex justify-between items-baseline text-xs">
                        <span className="text-slate-500">Returned Units</span>
                        <span className="font-mono font-bold text-slate-800">
                          {Math.round(summary.totalSoldUnits * (returnRate / 100)).toLocaleString()} u
                        </span>
                      </div>

                      <div className="border-t border-slate-100 pt-2 space-y-1 bg-slate-50 p-2 rounded-xl border text-[10px] font-mono">
                        <div className="flex justify-between">
                          <span className="text-slate-500">Refunds (at ASP)</span>
                          <span className="font-bold text-rose-600">
                            -{formatUSD(Math.round(summary.totalSoldUnits * (returnRate / 100) * states[0].asp))}
                          </span>
                        </div>
                        <div className="flex justify-between border-t border-slate-200/50 pt-1 mt-1">
                          <span className="text-slate-500">Fees ($15/u)</span>
                          <span className="font-bold text-rose-600">
                            -{formatUSD(Math.round(summary.totalSoldUnits * (returnRate / 100) * 15.00))}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 9. EXPENSE FORECAST */}
                <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm flex flex-col justify-between hover:shadow-md transition-shadow lg:col-span-3 md:col-span-2">
                  <div>
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
                      <h3 className="font-bold text-sm text-slate-800 flex items-center gap-2">
                        <DollarSign className="w-4 h-4 text-slate-700" />
                        Expense Breakdown & Forecast
                      </h3>
                      <span className="px-2 py-0.5 font-mono text-[9px] font-bold uppercase rounded bg-slate-100 text-slate-700 border border-slate-200">
                        Annual Summary
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                      <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100 font-mono text-xs">
                        <span className="text-slate-400 text-[9px] block font-semibold uppercase">Landed Cost</span>
                        <span className="font-bold text-slate-800 mt-0.5 block">
                          {formatUSD(states.reduce((sum, s) => sum + s.cogsLanded, 0))}
                        </span>
                      </div>

                      <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100 font-mono text-xs">
                        <span className="text-slate-400 text-[9px] block font-semibold uppercase">Platform Fees</span>
                        <span className="font-bold text-slate-800 mt-0.5 block">
                          {formatUSD(states.reduce((sum, s) => sum + s.cogsFees, 0))}
                        </span>
                      </div>

                      <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100 font-mono text-xs">
                        <span className="text-slate-400 text-[9px] block font-semibold uppercase">Freight</span>
                        <span className="font-bold text-slate-800 mt-0.5 block">
                          {formatUSD(states.reduce((sum, s) => sum + s.cogsShipping, 0))}
                        </span>
                      </div>

                      <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100 font-mono text-xs">
                        <span className="text-slate-400 text-[9px] block font-semibold uppercase">Marketing</span>
                        <span className="font-bold text-slate-800 mt-0.5 block">
                          {formatUSD(states.reduce((sum, s) => sum + s.cogsMarketing, 0))}
                        </span>
                      </div>

                      <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100 font-mono text-xs col-span-2 sm:col-span-1">
                        <span className="text-slate-400 text-[9px] block font-semibold uppercase">Opex Burn</span>
                        <span className="font-bold text-slate-800 mt-0.5 block">
                          {formatUSD(economics.fixedBurnMonthly * 12)}
                        </span>
                      </div>
                    </div>

                    <div className="border-t border-slate-100 mt-4 pt-3 flex flex-col sm:flex-row justify-between sm:items-center gap-2">
                      <div className="text-[10px] text-slate-400">
                        Combined COGS, marketing, logistics, and fixed operating burn.
                      </div>
                      <div className="text-right font-mono">
                        <span className="text-slate-400 mr-2 font-semibold text-xs">TOTAL:</span>
                        <strong className="text-slate-900 font-bold text-base">
                          {formatUSD(summary.totalCOGS + (economics.fixedBurnMonthly * 12))}
                        </strong>
                      </div>
                    </div>

                  </div>
                </div>

              </div>

              {/* Direct call to action linking to deeper plan */}
              <div className="bg-blue-50 border border-blue-100 rounded-3xl p-5 flex flex-col sm:flex-row justify-between items-center gap-4 shadow-inner">
                <div className="text-xs leading-relaxed text-blue-800 text-center sm:text-left">
                  <strong>Need deeper analysis?</strong> Jump to the <strong className="font-bold">Plan</strong> tab to edit individual monthly cells or run extensive scenario stress-tests, or use <strong className="font-bold">Studio</strong> to solve for cash trough goals.
                </div>
                <button
                  onClick={() => setCurrentTab("plan")}
                  className="bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs py-2 px-5 rounded-xl transition-all active:scale-95 shrink-0 flex items-center gap-1 shadow-sm"
                >
                  Go to Operating Plan
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* TAB 1: OPERATING PLAN DASHBOARD */}
          {currentTab === "plan" && (
            <div className="flex flex-col gap-6" id="tab-plan-content">
              
              {/* PRESET SCENARIO CHIPS */}
              <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
                <div className="flex items-center gap-2 mb-3">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Planning Presets</span>
                  <Tooltip content="Standard operational trajectories of the company. Clicking a preset instantly recalibrates the board." />
                </div>
                <div className="flex flex-wrap gap-2">
                  {SCENARIOS.map((sc) => (
                    <button
                      key={sc.id}
                      onClick={() => handleLoadScenario(sc)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all active:scale-95 ${
                        poSize === sc.poSize && mode === sc.mode
                          ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                          : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                      }`}
                    >
                      {sc.name}
                    </button>
                  ))}
                </div>
              </div>

              {/* SLIM MODE PLANNERS */}
              {mode === "slim" && (
                <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
                  <h3 className="text-sm font-semibold text-slate-800 border-b border-slate-100 pb-2.5 mb-4 flex items-center gap-1.5">
                    <Sliders className="w-4.5 h-4.5 text-blue-500" />
                    ⚡ Slim Demand Drivers
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 text-xs">
                    <div>
                      <div className="flex justify-between items-center mb-1">
                        <label className="text-slate-500 flex items-center gap-1">
                          Base Monthly Demand
                          <Tooltip content="The baseline customer units sold per month, before seasonal curves." />
                        </label>
                        <span className="font-mono font-bold text-blue-600">{slimParams.baseDemand.toLocaleString()}</span>
                      </div>
                      <input
                        type="range"
                        min="500"
                        max="2500"
                        step="50"
                        value={slimParams.baseDemand}
                        onChange={(e) => setSlimParams(p => ({ ...p, baseDemand: parseInt(e.target.value) }))}
                        className="w-full accent-blue-600 cursor-pointer"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between items-center mb-1">
                        <label className="text-slate-500 flex items-center gap-1">
                          Q4 Peak Multiplier
                          <Tooltip content="Holiday season scaling factor (Nov & Dec) applied to baseline demand." />
                        </label>
                        <span className="font-mono font-bold text-blue-600">{slimParams.q4PeakMultiplier.toFixed(1)}x</span>
                      </div>
                      <input
                        type="range"
                        min="1.0"
                        max="4.0"
                        step="0.1"
                        value={slimParams.q4PeakMultiplier}
                        onChange={(e) => setSlimParams(p => ({ ...p, q4PeakMultiplier: parseFloat(e.target.value) }))}
                        className="w-full accent-blue-600 cursor-pointer"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between items-center mb-1">
                        <label className="text-slate-500 flex items-center gap-1">
                          Q1 Dip Multiplier
                          <Tooltip content="Winter post-holiday demand contraction (Jan, Feb, Mar) baseline factor." />
                        </label>
                        <span className="font-mono font-bold text-blue-600">{slimParams.q1DipMultiplier.toFixed(1)}x</span>
                      </div>
                      <input
                        type="range"
                        min="0.1"
                        max="1.5"
                        step="0.1"
                        value={slimParams.q1DipMultiplier}
                        onChange={(e) => setSlimParams(p => ({ ...p, q1DipMultiplier: parseFloat(e.target.value) }))}
                        className="w-full accent-blue-600 cursor-pointer"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between items-center mb-1">
                        <label className="text-slate-500 flex items-center gap-1">
                          MoM Trend Growth
                          <Tooltip content="Compound month-over-month target growth across the 12-month series." />
                        </label>
                        <span className="font-mono font-bold text-blue-600">{(slimParams.momGrowthTrend * 100).toFixed(1)}%</span>
                      </div>
                      <input
                        type="range"
                        min="-0.05"
                        max="0.10"
                        step="0.01"
                        value={slimParams.momGrowthTrend}
                        onChange={(e) => setSlimParams(p => ({ ...p, momGrowthTrend: parseFloat(e.target.value) }))}
                        className="w-full accent-blue-600 cursor-pointer"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* DEMAND & RECEIPT GRID (Surgical edit grid) */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm overflow-hidden flex flex-col">
                <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3 border-b border-slate-100 pb-3 mb-4">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-800 flex items-center gap-1.5">
                      <Layers className="w-4.5 h-4.5 text-blue-500" />
                      Monthly Inventory Grid
                    </h3>
                    <p className="text-slate-400 text-[11px] mt-0.5">
                      {mode === "slim"
                        ? "Currently calculated by Slim demand drivers formulas. Switch to Grid mode to edit individual cells surgically."
                        : "Surgically edit any individual cell. Changes automatically feed down the working capital cascade."}
                    </p>
                  </div>
                </div>

                <div className="overflow-x-auto no-scrollbar -mx-5 px-5">
                  <table className="w-full text-xs font-mono border-collapse min-w-[900px]">
                    <thead>
                      <tr className="border-b border-slate-100 bg-slate-50/50">
                        <th className="sticky left-0 bg-white/95 text-left py-2.5 px-3 text-slate-400 font-bold uppercase tracking-wider text-[10px] w-32 border-r border-slate-100 z-10">Metric Line</th>
                        <th className="text-center py-2.5 px-2 text-slate-400 font-bold uppercase tracking-wider text-[10px] w-20 border-r border-slate-100">Trend (12M)</th>
                        {states.map((s) => (
                          <th key={s.monthIndex} className="text-center py-2.5 px-2 text-slate-700 font-bold uppercase tracking-wider text-[10px] min-w-[70px]">
                            {s.monthLabel}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {/* DEMAND ROW */}
                      <tr className="border-b border-slate-100/70 hover:bg-slate-50/30">
                        <td className="sticky left-0 bg-white/95 text-left py-3 px-3 font-semibold text-slate-600 border-r border-slate-100 z-10 flex items-center gap-1">
                          Demand
                          <Tooltip content="Total localized customer demand in units." />
                        </td>
                        <td className="text-center py-2 px-2 border-r border-slate-100 align-middle bg-white">
                          <Sparkline data={states.map((s) => s.demand)} color="#64748b" width={60} height={18} fill={false} />
                        </td>
                        {states.map((s) => (
                          <td key={s.monthIndex} className="text-center p-2">
                            {mode === "slim" ? (
                              <span className="text-slate-500 font-semibold">{s.demand.toLocaleString()}</span>
                            ) : (
                              <input
                                type="number"
                                value={extensiveDemand[s.monthIndex] || 0}
                                onChange={(e) => handleUpdateDemandCell(s.monthIndex, e.target.value)}
                                className="w-full text-center py-1 rounded border border-blue-200 bg-blue-50/30 text-blue-700 font-semibold focus:outline-none focus:ring-1 focus:ring-blue-500"
                              />
                            )}
                          </td>
                        ))}
                      </tr>

                      {/* RECEIPTS ROW */}
                      <tr className="border-b border-slate-100/70 hover:bg-slate-50/30">
                        <td className="sticky left-0 bg-white/95 text-left py-3 px-3 font-semibold text-slate-600 border-r border-slate-100 z-10 flex items-center gap-1">
                          Receipts
                          <Tooltip content="Physical unit batch arriving in warehouse, expanding total available stock." />
                        </td>
                        <td className="text-center py-2 px-2 border-r border-slate-100 align-middle bg-white">
                          <Sparkline data={states.map((s) => s.receipts)} color="#3b82f6" width={60} height={18} fill={false} />
                        </td>
                        {states.map((s) => (
                          <td key={s.monthIndex} className="text-center p-2">
                            {mode === "slim" ? (
                              <span className={`font-semibold ${s.receipts > 0 ? "text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded" : "text-slate-400"}`}>
                                {s.receipts.toLocaleString()}
                              </span>
                            ) : (
                              <input
                                type="number"
                                value={extensiveReceipts[s.monthIndex] || 0}
                                onChange={(e) => handleUpdateReceiptCell(s.monthIndex, e.target.value)}
                                className="w-full text-center py-1 rounded border border-blue-200 bg-blue-50/30 text-blue-700 font-semibold focus:outline-none focus:ring-1 focus:ring-blue-500"
                              />
                            )}
                          </td>
                        ))}
                      </tr>

                      {/* BEGINNING STOCK */}
                      <tr className="border-b border-slate-100/70 bg-slate-50/20 hover:bg-slate-50/30">
                        <td className="sticky left-0 bg-slate-50/95 text-left py-2.5 px-3 text-slate-500 border-r border-slate-100 z-10">Beginning Stock</td>
                        <td className="text-center py-2 px-2 border-r border-slate-100 align-middle bg-slate-50/5">
                          <Sparkline data={states.map((s) => s.beginningInventory)} color="#64748b" width={60} height={18} fill={false} />
                        </td>
                        {states.map((s) => (
                          <td key={s.monthIndex} className="text-center p-2.5 text-slate-500">
                            {s.beginningInventory.toLocaleString()}
                          </td>
                        ))}
                      </tr>

                      {/* ACTUAL SOLD ROW */}
                      <tr className="border-b border-slate-100/70 hover:bg-slate-50/30 bg-emerald-50/10">
                        <td className="sticky left-0 bg-emerald-50/95 text-left py-2.5 px-3 font-semibold text-emerald-700 border-r border-emerald-100 z-10">
                          Actual Sold
                        </td>
                        <td className="text-center py-2 px-2 border-r border-emerald-100 align-middle bg-emerald-50/5">
                          <Sparkline data={states.map((s) => s.soldUnits)} color="#10b981" width={60} height={18} fill={false} />
                        </td>
                        {states.map((s) => (
                          <td key={s.monthIndex} className="text-center p-2.5 text-emerald-600 font-bold">
                            {s.soldUnits.toLocaleString()}
                          </td>
                        ))}
                      </tr>

                      {/* STOCKOUT LOSS ROW */}
                      <tr className={`border-b border-slate-100 hover:bg-slate-50/30 ${summary.totalStockoutUnits > 0 ? "bg-rose-50/20" : ""}`}>
                        <td className="sticky left-0 bg-white/95 text-left py-2.5 px-3 font-semibold text-rose-600 border-r border-slate-100 z-10">
                          Stockouts
                        </td>
                        <td className="text-center py-2 px-2 border-r border-slate-100 align-middle bg-white">
                          <Sparkline data={states.map((s) => s.stockoutUnits)} color="#f43f5e" width={60} height={18} fill={false} />
                        </td>
                        {states.map((s) => (
                          <td key={s.monthIndex} className={`text-center p-2.5 font-bold ${s.stockoutUnits > 0 ? "text-rose-600 bg-rose-50 rounded" : "text-slate-300"}`}>
                            {s.stockoutUnits > 0 ? s.stockoutUnits.toLocaleString() : "—"}
                          </td>
                        ))}
                      </tr>

                      {/* ENDING INVENTORY */}
                      <tr className="bg-slate-50/20 hover:bg-slate-50/30">
                        <td className="sticky left-0 bg-slate-50/95 text-left py-2.5 px-3 text-slate-500 border-r border-slate-100 z-10">Ending Stock</td>
                        <td className="text-center py-2 px-2 border-r border-slate-100 align-middle bg-slate-50/5">
                          <Sparkline data={states.map((s) => s.endingInventory)} color="#6366f1" width={60} height={18} fill={false} />
                        </td>
                        {states.map((s) => (
                          <td key={s.monthIndex} className={`text-center p-2.5 font-semibold ${s.endingInventory < 500 ? "text-amber-600 font-bold" : "text-slate-600"}`}>
                            {s.endingInventory.toLocaleString()}
                          </td>
                        ))}
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* MONTHLY P&L AND CASH FLOWS */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm overflow-hidden flex flex-col">
                <div className="border-b border-slate-100 pb-3 mb-4 flex justify-between items-center">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-800">Monthly P&L & Working Cash flow</h3>
                    <p className="text-slate-400 text-[11px] mt-0.5">Annualized baseline comparison showcasing revenue lag and factory payment settlement.</p>
                  </div>
                </div>

                <div className="overflow-x-auto no-scrollbar -mx-5 px-5">
                  <table className="w-full text-xs font-mono border-collapse min-w-[900px]">
                    <thead>
                      <tr className="border-b border-slate-100 bg-slate-50/50">
                        <th className="sticky left-0 bg-white/95 text-left py-2.5 px-3 text-slate-400 font-bold uppercase tracking-wider text-[10px] w-32 border-r border-slate-100 z-10">Financial Line</th>
                        <th className="text-center py-2.5 px-2 text-slate-400 font-bold uppercase tracking-wider text-[10px] w-20 border-r border-slate-100">Trend (12M)</th>
                        {states.map((s) => (
                          <th key={s.monthIndex} className="text-center py-2.5 px-2 text-slate-700 font-bold uppercase tracking-wider text-[10px]">
                            {s.monthLabel}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {/* REVENUE */}
                      <tr className="border-b border-slate-100 hover:bg-slate-50/30">
                        <td className="sticky left-0 bg-white/95 text-left py-2.5 px-3 font-semibold text-slate-600 border-r border-slate-100 z-10">Revenue</td>
                        <td className="text-center py-2 px-2 border-r border-slate-100 align-middle bg-white">
                          <Sparkline data={states.map((s) => s.revenue)} color="#3b82f6" width={60} height={18} fill={false} />
                        </td>
                        {states.map((s) => (
                          <td key={s.monthIndex} className="text-center p-2.5 text-slate-800 font-medium">
                            {formatUSD(s.revenue)}
                          </td>
                        ))}
                      </tr>

                      {/* COGS */}
                      <tr className="border-b border-slate-100 hover:bg-slate-50/30 text-slate-400 bg-slate-50/10">
                        <td className="sticky left-0 bg-slate-50/95 text-left py-2 px-3 border-r border-slate-100 z-10">Total COGS</td>
                        <td className="text-center py-2 px-2 border-r border-slate-100 align-middle bg-slate-50/5">
                          <Sparkline data={states.map((s) => s.totalCOGS)} color="#64748b" width={60} height={18} fill={false} />
                        </td>
                        {states.map((s) => (
                          <td key={s.monthIndex} className="text-center p-2 font-mono">
                            {formatUSD(s.totalCOGS)}
                          </td>
                        ))}
                      </tr>

                      {/* GROSS PROFIT */}
                      <tr className="border-b border-slate-100 hover:bg-slate-50/30 bg-blue-50/10 font-bold">
                        <td className="sticky left-0 bg-blue-50/95 text-left py-2.5 px-3 text-slate-800 border-r border-slate-100 z-10">Gross Profit</td>
                        <td className="text-center py-2 px-2 border-r border-slate-100 align-middle bg-blue-50/5">
                          <Sparkline data={states.map((s) => s.grossProfit)} color="#8b5cf6" width={60} height={18} fill={false} />
                        </td>
                        {states.map((s) => (
                          <td key={s.monthIndex} className="text-center p-2.5 text-slate-900">
                            {formatUSD(s.grossProfit)}
                          </td>
                        ))}
                      </tr>

                      {/* FIXED OPERATING BURN */}
                      <tr className="border-b border-slate-100 hover:bg-slate-50/30 text-rose-500/80 bg-rose-50/5">
                        <td className="sticky left-0 bg-rose-50/95 text-left py-2 px-3 border-r border-slate-100 z-10">Fixed Burn</td>
                        <td className="text-center py-2 px-2 border-r border-slate-100 align-middle bg-rose-50/5">
                          <Sparkline data={states.map((s) => s.fixedBurn)} color="#f43f5e" width={60} height={18} fill={false} />
                        </td>
                        {states.map((s) => (
                          <td key={s.monthIndex} className="text-center p-2 font-mono">
                            {formatUSD(s.fixedBurn)}
                          </td>
                        ))}
                      </tr>

                      {/* CASH COLLECTIONS */}
                      <tr className="border-b border-slate-100 hover:bg-slate-50/30 bg-emerald-50/5">
                        <td className="sticky left-0 bg-emerald-50/95 text-left py-2.5 px-3 font-semibold text-emerald-700 border-r border-emerald-100 z-10">Collections</td>
                        <td className="text-center py-2 px-2 border-r border-emerald-100 align-middle bg-emerald-50/5">
                          <Sparkline data={states.map((s) => s.cashCollections)} color="#10b981" width={60} height={18} fill={false} />
                        </td>
                        {states.map((s) => (
                          <td key={s.monthIndex} className="text-center p-2.5 text-emerald-600 font-medium">
                            {formatUSD(s.cashCollections)}
                          </td>
                        ))}
                      </tr>

                      {/* SUPPLIER PAYMENT DEPOSIT/RECEIPT */}
                      <tr className="border-b border-slate-100 hover:bg-slate-50/30">
                        <td className="sticky left-0 bg-white/95 text-left py-2.5 px-3 text-slate-500 border-r border-slate-100 z-10">Supplier PO Pay</td>
                        <td className="text-center py-2 px-2 border-r border-slate-100 align-middle bg-white">
                          <Sparkline data={states.map((s) => s.supplierPayments)} color="#f59e0b" width={60} height={18} fill={false} />
                        </td>
                        {states.map((s) => (
                          <td key={s.monthIndex} className={`text-center p-2.5 ${s.supplierPayments > 0 ? "text-blue-600 font-bold bg-blue-50/30 rounded" : "text-slate-300"}`}>
                            {s.supplierPayments > 0 ? formatUSD(s.supplierPayments) : "—"}
                          </td>
                        ))}
                      </tr>

                      {/* MONTHLY NET CASH FLOW */}
                      <tr className="border-b border-slate-100 hover:bg-slate-50/30 bg-slate-50/10">
                        <td className="sticky left-0 bg-slate-50/95 text-left py-2.5 px-3 text-slate-600 border-r border-slate-100 z-10 font-medium">Net Cash Flow</td>
                        <td className="text-center py-2 px-2 border-r border-slate-100 align-middle bg-slate-50/5">
                          <Sparkline data={states.map((s) => s.netCashFlow)} color="#3b82f6" width={60} height={18} fill={false} />
                        </td>
                        {states.map((s) => (
                          <td key={s.monthIndex} className={`text-center p-2.5 font-bold ${s.netCashFlow >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
                            {s.netCashFlow >= 0 ? "+" : ""}{formatUSD(s.netCashFlow)}
                          </td>
                        ))}
                      </tr>

                      {/* CUMULATIVE CASH POSITION */}
                      <tr className="bg-slate-900 text-white font-semibold">
                        <td className="sticky left-0 bg-slate-950 text-left py-3 px-3 text-slate-300 border-r border-slate-800 z-10 flex items-center gap-1.5">
                          Cumulative Cash
                          <Tooltip content="Running total cash on hand. If this dips below zero, external financing size is required." />
                        </td>
                        <td className="text-center py-2 px-2 border-r border-slate-800 align-middle bg-slate-950 text-white">
                          <Sparkline data={states.map((s) => s.cumulativeCash)} color="#10b981" width={60} height={18} fill={false} />
                        </td>
                        {states.map((s) => (
                          <td key={s.monthIndex} className={`text-center p-3 font-mono font-bold ${s.cumulativeCash < 0 ? "text-rose-400 bg-rose-900/30" : "text-emerald-400 bg-emerald-950/20"}`}>
                            {formatUSD(s.cumulativeCash)}
                          </td>
                        ))}
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: STORY & SPOTLIGHT SANKEY FLOWS */}
          {currentTab === "story" && (
            <div className="flex flex-col gap-6" id="tab-story-content">
              
              {/* NARRATED HORSERACE BOARDWALK */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3 mb-5">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-800 flex items-center gap-1.5">
                      <BookOpen className="w-4.5 h-4.5 text-blue-500" />
                      Narrated Boardwalk walkthrough
                    </h3>
                    <p className="text-slate-400 text-xs mt-0.5">Explore critical operational moments and capital bottlenecks across the fiscal calendar.</p>
                  </div>
                  <button
                    onClick={() => setIsAutoPlay(!isAutoPlay)}
                    className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all active:scale-95 ${
                      isAutoPlay ? "bg-amber-600 text-white border-amber-600" : "bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200"
                    }`}
                  >
                    {isAutoPlay ? (
                      <>
                        <Pause className="w-3.5 h-3.5" />
                        Pause Autoplay
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" />
                        Auto Play
                      </>
                    )}
                  </button>
                </div>

                {/* Step cards */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
                  {STORY_STEPS.slice(activeStep - (activeStep % 3), activeStep - (activeStep % 3) + 3).map((st, idx) => {
                    const stepIdx = activeStep - (activeStep % 3) + idx;
                    if (stepIdx >= STORY_STEPS.length) return null;
                    return (
                      <div
                        key={stepIdx}
                        onClick={() => {
                          setActiveStep(stepIdx);
                          setIsAutoPlay(false);
                        }}
                        className={`p-4 rounded-xl border-2 cursor-pointer text-xs transition-all relative overflow-hidden flex flex-col justify-between ${
                          activeStep === stepIdx
                            ? "bg-slate-900 text-white border-slate-900 shadow-lg scale-[1.02]"
                            : "bg-slate-50 text-slate-700 border-slate-200/60 hover:bg-slate-100"
                        }`}
                      >
                        <div>
                          <div className="flex justify-between items-center mb-2">
                            <span className="font-mono text-[10px] font-bold text-blue-500">STEP {stepIdx + 1} OF 6</span>
                            <span className="px-1.5 py-0.5 font-semibold font-mono bg-slate-200 text-slate-700 rounded text-[9px]">
                              {st.month}
                            </span>
                          </div>
                          <h4 className="font-bold text-sm tracking-tight mb-1">{st.title}</h4>
                          <p className="opacity-80 leading-normal mt-2 line-clamp-3">{st.commentary}</p>
                        </div>

                        <div className="mt-4 pt-3 border-t border-slate-200/10 flex justify-between items-center">
                          <span className="font-mono font-bold text-blue-500 text-[10px]">{st.metric}</span>
                          <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Stepper Navigation bar */}
                <div className="flex justify-between items-center border-t border-slate-100 pt-4 text-xs font-semibold text-slate-600">
                  <button
                    disabled={activeStep === 0}
                    onClick={() => {
                      setActiveStep(prev => prev - 1);
                      setIsAutoPlay(false);
                    }}
                    className="flex items-center gap-1.5 py-2 px-3.5 rounded-lg bg-slate-50 border border-slate-200 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-100 transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    Previous Step
                  </button>

                  <div className="flex gap-1.5">
                    {STORY_STEPS.map((_, idx) => (
                      <button
                        key={idx}
                        onClick={() => {
                          setActiveStep(idx);
                          setIsAutoPlay(false);
                        }}
                        className={`w-2.5 h-2.5 rounded-full transition-all ${
                          activeStep === idx ? "bg-slate-900 w-6" : "bg-slate-300"
                        }`}
                        aria-label={`Go to step ${idx + 1}`}
                      />
                    ))}
                  </div>

                  <button
                    disabled={activeStep === STORY_STEPS.length - 1}
                    onClick={() => {
                      setActiveStep(prev => prev + 1);
                      setIsAutoPlay(false);
                    }}
                    className="flex items-center gap-1.5 py-2 px-3.5 rounded-lg bg-slate-50 border border-slate-200 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-100 transition-colors"
                  >
                    Next Step
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* SPOTLIGHT SANKEY FLOWS */}
              <SankeyDiagram
                totalRevenue={summary.totalRevenue}
                totalCOGS={summary.totalCOGS}
                grossProfit={summary.totalGrossProfit}
                landedCost={states.reduce((sum, s) => sum + s.cogsLanded, 0)}
                platformFees={states.reduce((sum, s) => sum + s.cogsFees, 0)}
                fulfillmentCost={states.reduce((sum, s) => sum + s.cogsShipping, 0)}
                marketingCost={states.reduce((sum, s) => sum + s.cogsMarketing, 0)}
                fixedBurn={economics.fixedBurnMonthly * 12}
                netProfit={summary.totalGrossProfit - economics.fixedBurnMonthly * 12}
              />
            </div>
          )}

          {/* TAB 3: DECISION STUDIO */}
          {currentTab === "studio" && (
            <div className="flex flex-col gap-6" id="tab-studio-content">
              
              {/* GOAL SEEK TOOL */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
                <h3 className="text-sm font-semibold text-slate-800 border-b border-slate-100 pb-2.5 mb-4 flex items-center gap-1.5">
                  <Cpu className="w-4.5 h-4.5 text-blue-500" />
                  Working Capital Goal Seek solver
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
                  {/* Solve 1: Keep cash trough above threshold */}
                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-150/60 flex flex-col justify-between">
                    <div>
                      <h4 className="font-bold text-slate-700 flex items-center gap-1">
                        Maximize PO Order Size
                        <Tooltip content="Finds the maximum July PO size that guarantees the cash trough never drops below your limit." />
                      </h4>
                      <div className="flex justify-between items-center mt-3 mb-1.5">
                        <span className="text-slate-400">Target Cash Trough Limit</span>
                        <span className="font-mono font-bold text-blue-600 bg-blue-50 border border-blue-100 px-1.5 rounded">
                          {formatUSD(targetTrough)}
                        </span>
                      </div>
                      <input
                        type="range"
                        min="-500000"
                        max="200000"
                        step="25000"
                        value={targetTrough}
                        onChange={(e) => setTargetTrough(parseInt(e.target.value))}
                        className="w-full accent-blue-600 cursor-pointer"
                      />
                    </div>
                    <button
                      onClick={handleSolveMaxPOForTrough}
                      className="w-full mt-4 py-2 px-3.5 bg-blue-600 text-white font-semibold rounded-lg hover:bg-blue-500 transition-colors active:scale-95 flex items-center justify-center gap-1.5 shadow-sm"
                    >
                      <Cpu className="w-3.5 h-3.5" />
                      Solve for Max July PO Size
                    </button>
                  </div>

                  {/* Solve 2: Minimize stockouts */}
                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-150/60 flex flex-col justify-between">
                    <div>
                      <h4 className="font-bold text-slate-700 flex items-center gap-1">
                        Minimize Stockouts / Stock Needs
                        <Tooltip content="Calculates the absolute minimum July PO size required to keep unfulfilled stockouts below your target." />
                      </h4>
                      <div className="flex justify-between items-center mt-3 mb-1.5">
                        <span className="text-slate-400">Max Allowed Stockouts</span>
                        <span className="font-mono font-bold text-blue-600 bg-blue-50 border border-blue-100 px-1.5 rounded">
                          {targetStockouts.toLocaleString()} units
                        </span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="5000"
                        step="250"
                        value={targetStockouts}
                        onChange={(e) => setTargetStockouts(parseInt(e.target.value))}
                        className="w-full accent-blue-600 cursor-pointer"
                      />
                    </div>
                    <button
                      onClick={handleSolveMinPOForStockouts}
                      className="w-full mt-4 py-2 px-3.5 bg-slate-800 text-white font-semibold rounded-lg hover:bg-slate-700 transition-colors active:scale-95 flex items-center justify-center gap-1.5 shadow-sm"
                    >
                      <Cpu className="w-3.5 h-3.5" />
                      Solve for Min July PO Size
                    </button>
                  </div>
                </div>
              </div>

              {/* LIVE PO SENSITIVITY SWEEP */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm overflow-hidden flex flex-col">
                <div className="border-b border-slate-100 pb-2.5 mb-4">
                  <h3 className="text-sm font-semibold text-slate-800 flex items-center gap-1.5">
                    <TrendingUp className="w-4.5 h-4.5 text-blue-500" />
                    Live PO Sensitivity Sweep analysis
                  </h3>
                  <p className="text-slate-400 text-xs mt-0.5">Trade-off mapping: Click any PO size to immediately load it into your central forecast plan.</p>
                </div>

                <div className="overflow-x-auto no-scrollbar">
                  <table className="w-full text-xs font-mono border-collapse min-w-[700px]">
                    <thead>
                      <tr className="border-b border-slate-100 bg-slate-50/50">
                        <th className="text-left py-2 px-3 text-slate-400 font-bold uppercase tracking-wider text-[10px]">PO size (Units)</th>
                        <th className="text-center py-2 px-2 text-slate-400 font-bold uppercase tracking-wider text-[10px]">Cash Trough</th>
                        <th className="text-center py-2 px-2 text-slate-400 font-bold uppercase tracking-wider text-[10px]">Trough Month</th>
                        <th className="text-center py-2 px-2 text-slate-400 font-bold uppercase tracking-wider text-[10px]">Ending Cash</th>
                        <th className="text-center py-2 px-2 text-slate-400 font-bold uppercase tracking-wider text-[10px]">Stockouts</th>
                        <th className="text-center py-2 px-2 text-slate-400 font-bold uppercase tracking-wider text-[10px]">Lost Revenue</th>
                        <th className="text-center py-2 px-2 text-slate-400 font-bold uppercase tracking-wider text-[10px]">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sweepData.map((pt) => {
                        const isCurrent = poSize === pt.poSize;
                        return (
                          <tr
                            key={pt.poSize}
                            onClick={() => {
                              setPoSize(pt.poSize);
                              if (mode === "extensive") {
                                const optimalReceipts = calculateReceipts(pt.poSize, receiptSchedule);
                                setExtensiveReceipts(optimalReceipts);
                              }
                              addToast("info", `PO size set to ${pt.poSize.toLocaleString()} units.`);
                            }}
                            className={`border-b border-slate-100 hover:bg-slate-100/60 cursor-pointer transition-colors ${
                              isCurrent ? "bg-blue-50/40 border-l-4 border-l-blue-600 font-bold" : ""
                            }`}
                          >
                            <td className="text-left py-3 px-3">
                              <span className={isCurrent ? "text-blue-600" : "text-slate-700"}>
                                {pt.poSize.toLocaleString()} {isCurrent ? "★" : ""}
                              </span>
                            </td>
                            <td className={`text-center p-2.5 font-bold ${pt.cashTrough < 0 ? "text-rose-600" : "text-emerald-600"}`}>
                              {formatUSD(pt.cashTrough)}
                            </td>
                            <td className="text-center p-2.5 text-slate-500 uppercase">{pt.cashTroughMonth}</td>
                            <td className={`text-center p-2.5 ${pt.endingCash >= economics.startingCash ? "text-emerald-600" : "text-slate-700"}`}>
                              {formatUSD(pt.endingCash)}
                            </td>
                            <td className={`text-center p-2.5 font-bold ${pt.stockoutUnits > 0 ? "text-amber-600" : "text-slate-300"}`}>
                              {pt.stockoutUnits > 0 ? pt.stockoutUnits.toLocaleString() : "—"}
                            </td>
                            <td className={`text-center p-2.5 font-bold ${pt.lostRevenue > 0 ? "text-rose-500" : "text-slate-300"}`}>
                              {pt.lostRevenue > 0 ? formatUSD(pt.lostRevenue) : "—"}
                            </td>
                            <td className="text-center p-2">
                              <button
                                className={`px-2 py-1 rounded text-[10px] font-bold ${
                                  isCurrent ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-600 hover:bg-blue-50 hover:text-blue-600"
                                }`}
                              >
                                {isCurrent ? "Active" : "Apply"}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* STRATEGIC CAPITAL & INVENTORY OPTIMIZER */}
              <InventoryOptimization
                states={states}
                economics={economics}
                poSize={poSize}
                summary={summary}
                onApplyJITPreset={handleApplyJITPreset}
              />

              {/* GOOGLE SHEETS & LOCAL PLAN SYNC HUB */}
              <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm">
                <div className="border-b border-slate-100 pb-4 mb-6">
                  <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                    <FileSpreadsheet className="w-5 h-5 text-emerald-600" />
                    Google Sheets & Local Scenario Sync Center
                  </h3>
                  <p className="text-slate-400 text-xs mt-0.5">
                    Bidirectional Google Sheets connection to export dynamic financial models or load plans from cloud spreadsheets.
                  </p>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                  {/* LEFT COLUMN: GOOGLE SHEETS CLOUD INTEGRATION */}
                  <div className="border-b lg:border-b-0 lg:border-r border-slate-100 pb-6 lg:pb-0 lg:pr-8 flex flex-col justify-between">
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3 flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full"></span>
                        Cloud Google Sheets Sync
                      </h4>

                      {!googleUser ? (
                        <div className="bg-slate-50 border border-slate-100 rounded-xl p-5 text-center flex flex-col items-center justify-center min-h-[220px]">
                          <FileSpreadsheet className="w-10 h-10 text-slate-300 mb-3" />
                          <h5 className="text-xs font-bold text-slate-700 mb-1">Connect Your Google Sheets</h5>
                          <p className="text-slate-400 text-[11px] leading-relaxed mb-4 max-w-sm">
                            Authorize secure read/write access to Google Sheets to export the entire 12-month model or edit planning demand figures directly in spreadsheets.
                          </p>
                          
                          <button
                            onClick={handleGoogleLogin}
                            disabled={isGoogleLoggingIn}
                            className="inline-flex items-center gap-2 px-4 py-2.5 border border-slate-200 rounded-lg hover:bg-slate-100 bg-white font-semibold text-slate-700 shadow-sm text-xs transition-all active:scale-95 cursor-pointer"
                          >
                            <svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" className="w-4 h-4">
                              <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"></path>
                              <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"></path>
                              <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"></path>
                              <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"></path>
                              <path fill="none" d="M0 0h48v48H0z"></path>
                            </svg>
                            {isGoogleLoggingIn ? "Connecting..." : "Sign in with Google"}
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-4">
                          {/* Connected account metadata */}
                          <div className="flex items-center justify-between p-3 bg-emerald-50/40 border border-emerald-100 rounded-xl">
                            <div className="flex items-center gap-2.5">
                              {googleUser.photoURL ? (
                                <img
                                  src={googleUser.photoURL}
                                  alt={googleUser.displayName || "Google User"}
                                  referrerPolicy="no-referrer"
                                  className="w-8 h-8 rounded-full border border-emerald-200"
                                />
                              ) : (
                                <div className="w-8 h-8 rounded-full bg-emerald-100 text-emerald-800 font-bold text-xs flex items-center justify-center">
                                  {googleUser.displayName?.[0] || googleUser.email?.[0] || "G"}
                                </div>
                              )}
                              <div>
                                <h5 className="text-xs font-bold text-slate-800 leading-none">
                                  {googleUser.displayName || "Google Account Connected"}
                                </h5>
                                <span className="text-[10px] text-slate-400 font-medium">
                                  {googleUser.email}
                                </span>
                              </div>
                            </div>
                            <button
                              onClick={handleGoogleLogout}
                              className="text-[10px] font-bold text-slate-500 hover:text-rose-600 border border-slate-200 hover:border-rose-100 px-2 py-1 rounded bg-white transition-all cursor-pointer"
                            >
                              Disconnect
                            </button>
                          </div>

                          {/* Action 1: Create & Export New */}
                          <div className="bg-slate-50/50 border border-slate-100 rounded-xl p-4 space-y-3">
                            <h5 className="text-[11px] font-bold text-slate-700 uppercase">Create New Spreadsheet</h5>
                            <div className="flex gap-2">
                              <input
                                type="text"
                                value={exportTitle}
                                onChange={(e) => setExportTitle(e.target.value)}
                                placeholder="Spreadsheet title..."
                                className="flex-grow text-xs px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-500 bg-white"
                              />
                              <button
                                onClick={() => handleExportNew(states, economics, poSize)}
                                disabled={isExporting}
                                className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold py-2 px-3.5 rounded-lg active:scale-95 transition-all flex items-center gap-1 cursor-pointer"
                              >
                                {isExporting ? (
                                  <>
                                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                    Creating...
                                  </>
                                ) : (
                                  <>
                                    <Plus className="w-3.5 h-3.5" />
                                    Create & Export
                                  </>
                                )}
                              </button>
                            </div>
                            <p className="text-[10px] text-slate-400">
                              Creates a clean, styled spreadsheet with <strong>"Master Forecast Model"</strong> and <strong>"SKU Assumptions"</strong> tabs.
                            </p>
                          </div>

                          {/* Action 2: Sync to / from selected */}
                          <div className="bg-slate-50/50 border border-slate-100 rounded-xl p-4 space-y-3">
                            <h5 className="text-[11px] font-bold text-slate-700 uppercase">Sync with Existing Spreadsheet</h5>
                            
                            <div className="space-y-2">
                              <div>
                                <label className="text-[10px] font-bold text-slate-400 block mb-1">Select from Recent Spreadsheets</label>
                                {isLoadingSpreadsheets ? (
                                  <div className="text-xs text-slate-400 py-2">Loading sheets from Drive...</div>
                                ) : spreadsheets.length > 0 ? (
                                  <select
                                    value={selectedSpreadsheetId}
                                    onChange={(e) => setSelectedSpreadsheetId(e.target.value)}
                                    className="w-full text-xs px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-500 bg-white"
                                  >
                                    {spreadsheets.map((file) => (
                                      <option key={file.id} value={file.id}>
                                        {file.name} (Modified {new Date(file.modifiedTime).toLocaleDateString()})
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <div className="text-xs text-slate-400 bg-slate-100/50 rounded-lg p-2 text-center border border-dashed border-slate-200">
                                    No spreadsheets found in Drive root
                                  </div>
                                )}
                              </div>

                              <div>
                                <label className="text-[10px] font-bold text-slate-400 block mb-1">Or paste custom Spreadsheet ID / URL</label>
                                <input
                                  type="text"
                                  value={manualSpreadsheetId}
                                  onChange={(e) => setManualSpreadsheetId(e.target.value)}
                                  placeholder="Spreadsheet ID or complete URL..."
                                  className="w-full text-xs px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-500 bg-white"
                                />
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2 pt-1">
                              <button
                                onClick={() => handleExportExisting(states, economics, poSize)}
                                disabled={isExporting || (!selectedSpreadsheetId && !manualSpreadsheetId)}
                                className="bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold py-2.5 px-3 rounded-lg active:scale-95 transition-all flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                              >
                                {isExporting ? "Overwriting..." : "Push to Sheet"}
                              </button>
                              <button
                                onClick={handleImport}
                                disabled={isImporting || (!selectedSpreadsheetId && !manualSpreadsheetId)}
                                className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold py-2.5 px-3 rounded-lg active:scale-95 transition-all flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                              >
                                {isImporting ? (
                                  <>
                                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                    Syncing...
                                  </>
                                ) : (
                                  <>
                                    <RefreshCw className="w-3.5 h-3.5" />
                                    Pull from Sheet
                                  </>
                                )}
                              </button>
                            </div>
                            <p className="text-[10px] text-slate-400 leading-normal">
                              <strong>Push to Sheet</strong> overwrites the document with active parameters. <strong>Pull from Sheet</strong> loads demand/receipts back here.
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* RIGHT COLUMN: LOCAL SCENARIOS & JSON FILES */}
                  <div className="space-y-6 flex flex-col justify-between">
                    <div>
                      <div className="flex justify-between items-center mb-3">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 bg-blue-500 rounded-full"></span>
                          Local Saved Scenarios
                        </h4>
                        <div className="flex gap-1.5 text-[10px]">
                          <button
                            onClick={() => fileInputRef.current?.click()}
                            className="px-2 py-1 border border-slate-200 rounded hover:bg-slate-50 text-slate-600 flex items-center gap-0.5 font-bold cursor-pointer"
                          >
                            <Plus className="w-2.5 h-2.5" />
                            Import JSON
                          </button>
                          <input
                            type="file"
                            ref={fileInputRef}
                            onChange={handleImportScenariosJSON}
                            accept=".json"
                            className="hidden"
                          />
                          <button
                            onClick={handleExportScenariosJSON}
                            className="px-2 py-1 border border-slate-200 rounded hover:bg-slate-50 text-slate-600 flex items-center gap-0.5 font-bold cursor-pointer"
                          >
                            <Download className="w-2.5 h-2.5" />
                            Export JSON
                          </button>
                        </div>
                      </div>

                      {/* Save Current scenario box */}
                      <div className="flex gap-2 mb-4 items-center">
                        <input
                          type="text"
                          value={newScenarioName}
                          onChange={(e) => setNewScenarioName(e.target.value)}
                          placeholder="Save current branch (e.g. Q4 Peak Delayed)..."
                          className="flex-grow text-xs px-3 py-2 border border-blue-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500"
                        />
                        <button
                          onClick={handleSaveCustomScenario}
                          className="bg-slate-900 text-white font-semibold text-xs py-2 px-3 rounded-lg hover:bg-slate-800 active:scale-95 transition-all flex items-center gap-1 shrink-0 cursor-pointer"
                        >
                          <Save className="w-3.5 h-3.5" />
                          Save Active
                        </button>
                      </div>

                      {/* Scenario listing */}
                      {customScenarios.length > 0 ? (
                        <div className="max-h-[220px] overflow-y-auto pr-1 space-y-2 no-scrollbar border border-slate-100 rounded-xl p-2 bg-slate-50/50">
                          {customScenarios.map((sc) => (
                            <div
                              key={sc.id}
                              onClick={() => handleLoadScenario(sc)}
                              className={`p-3 rounded-lg border cursor-pointer hover:bg-white flex flex-col justify-between transition-all bg-white ${
                                poSize === sc.poSize && mode === sc.mode ? "border-blue-500 shadow-sm" : "border-slate-200/80"
                              }`}
                            >
                              <div className="flex justify-between items-start gap-2">
                                <div className="min-w-0">
                                  <h5 className="font-bold text-xs text-slate-800 truncate">{sc.name}</h5>
                                  <p className="text-slate-400 text-[10px] leading-tight truncate mt-0.5">{sc.description}</p>
                                </div>
                                <button
                                  onClick={(e) => handleDeleteScenario(sc.id, e)}
                                  className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                              <div className="mt-2.5 pt-2 border-t border-slate-50 flex justify-between text-[9px] font-mono font-semibold">
                                <span className="text-slate-500">PO: {sc.poSize.toLocaleString()} units</span>
                                <span className="text-blue-600">Mode: {sc.mode.toUpperCase()}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="bg-slate-50 border border-slate-100 border-dashed rounded-xl p-6 text-center text-slate-400 text-xs">
                          No custom saved branches in active browser session. Enter a name above to save the current timeline.
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>


              {/* PRIVATE AI BRIEFING */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl text-white">
                <div className="flex justify-between items-start mb-4 border-b border-slate-800 pb-3">
                  <div>
                    <h3 className="font-bold text-base tracking-tight text-white flex items-center gap-1.5">
                      <Clipboard className="w-5 h-5 text-blue-400" />
                      Privacy-Safe AI Decision Brief Creator
                    </h3>
                    <p className="text-slate-400 text-xs mt-0.5">
                      Compiles the complete dynamic spreadsheet state into a highly structured markdown prompt.
                    </p>
                  </div>
                  <span className="px-2 py-0.5 text-[10px] uppercase tracking-wider font-mono bg-emerald-950 text-emerald-400 border border-emerald-900 rounded">
                    100% Client-side
                  </span>
                </div>

                <p className="text-slate-300 text-xs leading-relaxed mb-4">
                  Copy this comprehensive data package to feed directly into Gemini or ChatGPT to generate executive slide layouts, lender briefs, or sensitivity assessments. **Zero data is ever transmitted out of your browser.**
                </p>

                <div className="bg-slate-950 rounded-xl p-4 max-h-48 overflow-y-auto no-scrollbar border border-slate-800 text-[11px] font-mono text-slate-400 whitespace-pre-wrap select-all">
                  {generateAIBriefingMarkdown(states, economics, poSize)}
                </div>

                <div className="mt-4 flex flex-col sm:flex-row justify-between items-center gap-3">
                  <span className="text-xs text-slate-400">
                    🔒 Protected under client-only execution contract. No cloud server leaks.
                  </span>
                  <button
                    onClick={handleAIBriefingCopy}
                    className="w-full sm:w-auto bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold py-2.5 px-5 rounded-lg active:scale-95 transition-all flex items-center justify-center gap-1.5"
                  >
                    <Clipboard className="w-4 h-4" />
                    Copy Briefing to Clipboard
                  </button>
                </div>
              </div>
            </div>
          )}

        </div>
      </main>

      {/* FOOTER */}
      <footer className="bg-white border-t border-slate-200 px-6 py-6 mt-12 text-center text-xs text-slate-400">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:justify-between items-center gap-4">
          <span className="font-mono">
            © 2026 Scanmarker Inc. · Digital Twin Planning Terminal v1.0 SSOT
          </span>
          <div className="flex gap-4">
            <span className="text-[10px] uppercase font-bold text-slate-400">Security: Locked</span>
            <span className="text-[10px] uppercase font-bold text-slate-400">Offline Enabled</span>
            <span className="text-[10px] uppercase font-bold text-slate-400">Platform: AI Studio</span>
          </div>
        </div>
      </footer>

      {/* TOAST NOTIFICATION STACK */}
      <Toast toasts={toasts} onClose={removeToast} />
    </div>
  );
}
