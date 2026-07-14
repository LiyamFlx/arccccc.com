# Scanmarker Master Engine - Instructions & Architecture Guidelines

Welcome to the **Scanmarker Master Engine** codebase. This document serves as a comprehensive reference guide, mapping out the architecture, technical stack, core operational mathematics, integration workflows, and development conventions to assist future development and agent interactions.

---

## 1. Project Overview & Architecture

**Scanmarker Master Engine** is a premium boardroom simulator and operations planner designed for forecasting working capital, inventory, and cash flow. It operates as a digital twin simulation client, allowing e-commerce and retail brands to model multi-million dollar procurement decisions, safety stocks, and cash troughs under various seasonal demand curves.

### Technical Stack
* **Framework**: React 19 (Client-side single-page app)
* **Build System**: Vite 6 (bundled with `@tailwindcss/vite` plugin)
* **Language**: TypeScript (ES2022, target-resolution configured in `tsconfig.json`)
* **Styling**: Tailwind CSS v4 (configured via direct CSS imports in `src/index.css` using `@import "tailwindcss";`)
* **Animations**: Motion (formerly Framer Motion, imported from the unified package `motion/react`)
* **Data Visualization**: Recharts (for primary charts and interactive line/area charts) & Lucide React (icons)
* **State Management**: React state hooks coupled with highly responsive client-side calculations

---

## 2. Directory & Module Reference

```
/
├── index.html                   # HTML entrypoint
├── package.json                 # Dependency definitions & scripts
├── tsconfig.json                # TypeScript compiler config
├── vite.config.ts               # Vite configuration (custom HMR / watch constraints)
├── firebase-applet-config.json  # Client-side configuration keys for Firebase Auth
├── AGENTS.md                    # Core UX guidelines & design system instructions
├── src/
│   ├── main.tsx                 # React DOM mount point
│   ├── App.tsx                  # Dashboard container, tabs navigation, state orchestration
│   ├── index.css                # Global styles (Tailwind v4 imports)
│   ├── types.ts                 # Type definitions & data interfaces
│   ├── components/              # Reusable UI dashboard elements
│   │   ├── InventoryOptimization.tsx  # Detailed KPI analysis (DSI, turnover) and JIT comparison
│   │   ├── SankeyDiagram.tsx          # SVG/Canvas financial flow representation
│   │   ├── Sparkline.tsx              # Quick trend visualization
│   │   ├── Toast.tsx                  # Flash messaging notifier
│   │   └── Tooltip.tsx                # Contextual info triggers
│   └── utils/                   # Business and communication logic
│       ├── engine.ts            # Mathematical modeling, simulations, goal seek solvers
│       └── googleSheets.ts      # OAuth2-based Google Drive/Sheets REST API integrations
```

---

## 3. Core Simulation & Mathematical Engine (`engine.ts`)

The simulation engine tracks 12 fiscal months starting in **July '26** through **June '27**. 

### Seasonality & Demand Projections (Slim Mode)
In **Slim Mode**, monthly demand is projected using seasonal factors scaled by growth multipliers:
$$\text{Demand}(t) = \text{BaseDemand} \times \text{SeasonalFactor}(t) \times (1 + \text{MoM\_Trend})^t$$

* **Seasonal Factors**: Pre-defined baseline values in `BASE_SEASONAL_FACTORS`.
* **Q4 Holiday Peak**: November and December factor values are multiplied by `q4PeakMultiplier` (default 2.2x).
* **Q1 Winter Dip**: January, February, and March factor values are multiplied by `q1DipMultiplier` (default 0.6x).

### Inventory & Stockout Flow
For each month $t$:
* **Available Stock**: $\text{AvailableStock} = \text{BeginningInventory} + \text{Receipts}$
* **Sold Units**: $\text{SoldUnits} = \min(\text{Demand}, \text{AvailableStock})$
* **Stockouts**: $\text{StockoutUnits} = \max(0, \text{Demand} - \text{AvailableStock})$
* **Ending Inventory**: $\text{EndingInventory} = \text{AvailableStock} - \text{SoldUnits}$

### Cash Flow Modeling
* **Average Selling Price (ASP)**: $\text{ASP} = \text{ListPrice} \times \text{RealizationRate}$
* **Lagged Revenue Collections**: Collections are lagged to reflect actual payment gateway cycles. 
  $$\text{CashCollections} = (\text{Revenue}_t \times 0.40) + (\text{Revenue}_{t-1} \times 0.60)$$
  *(Month 0 Collections use a pre-seeded historical June Sales volume of 1,000 units)*
* **Supplier Payments (Purchase Order Terms)**: Paid across milestones instead of upon physical delivery:
  * **Deposit**: Paid on order placement (July/Month 0) at `depositRate` (default 40%).
  * **Shipment**: Paid on supplier shipping (September/Month 2) at `shipmentRate` (default 40%).
  * **Delivery**: Paid on final receipt arrival (December/Month 5) at `deliveryRate` (default 20%).
* **Other Operational Costs**: Fees, fulfillment/shipping costs, dynamic marketing spend (Customer Acquisition Cost), and monthly fixed burn are paid current-month.

### Advanced Analytical Solvers
* **Sensitivity Sweeping**: Simulates 10 steps of PO sizes (5,000 to 25,000 units) to generate a comparison of cash troughs, lost revenue, and overall profitability.
* **Goal Seek (Max PO size within Cash Bounds)**: Binary search solver to find the largest PO size that preserves a minimum user-defined cash buffer.
* **Goal Seek (Min PO size to prevent Stockouts)**: Binary search solver seeking the smallest PO size that satisfies peak demands within user-defined maximum allowed stockout units.

---

## 4. Key Integrations

### Firebase Authentication & Google Sign-In
* Configured using keys in `firebase-applet-config.json`.
* Implements pop-up authentication using a Google Auth provider.
* Scopes requested:
  * `https://www.googleapis.com/auth/spreadsheets` (Read/Write Google Sheets)
  * `https://www.googleapis.com/auth/drive.file` (Create new Google Sheet files)
  * `https://www.googleapis.com/auth/drive.readonly` (Query Google Drive list)

### Google Sheets REST API
Allows the dashboard user to seamlessly transfer calculations to Google Sheets for downstream planning.
* **Exporting**: Creates a multi-tab sheet (Tab 1: *Master Forecast Model*, Tab 2: *SKU Assumptions*) containing fully calculated monthly state lines and cell parameters.
* **Importing**: Parsed directly from Google Sheets cells back into the client state, allowing spreadsheet-driven simulation runs.

### Privacy-Safe AI Briefing (`generateAIBriefingMarkdown`)
* A built-in clipboard utility designed to format all current metrics, parameters, and active risk alerts into high-quality Markdown.
* Designed for instant copying and pasting directly into external LLMs (e.g., Gemini or ChatGPT) for secure, privacy-safe decision analysis.

---

## 5. Development Conventions & Commands

### Running & Building
Manage the environment using standard npm scripts:

* **Install Dependencies**:
  ```bash
  npm install
  ```
* **Local Development Server**:
  ```bash
  npm run dev
  ```
  Runs at `http://localhost:3000` with host bound to `0.0.0.0` (accessible from host systems).
* **Production Build**:
  ```bash
  npm run build
  ```
  Generates optimized production assets in the `dist/` directory.
* **Local Build Preview**:
  ```bash
  npm run preview
  ```
* **Type-Checking & Linting**:
  ```bash
  npm run lint
  ```
  Runs TypeScript compilation without code emit (`tsc --noEmit`) to verify strict type validity.

### HMR Constraints in AI Studio
In the `vite.config.ts` configuration:
* File watching and Hot Module Replacement (HMR) can be toggled using the environment variable `DISABLE_HMR`.
* When `DISABLE_HMR` is `'true'`, Vite's watch mode is fully disabled to prevent CPU spikes and component flickering during external agent modifications. Adhere to this setting when running remote or automated environments.

---

## 6. UX & Design Principles (From `AGENTS.md`)

When adding new components, tabs, or modifications, adhere strictly to the following user experience guidelines:

1. **Simplicity & Monospace Accents**: Focus on essentials. Utilize a clean slate color palette with JetBrains Mono font faces for numbers, financial values, and data matrices to emphasize high precision.
2. **Information Hierarchy**: interactive control fields (sliders, toggles) should be clearly separated from output metrics (Recharts plots, Sankey lines). Maintain a structured flow.
3. **Personalization & Custom Controls**: Enable extensive personalization. Users are provided full, unconstrained sliders over multi-variable scenarios, adjustable PO milestone months, and custom extensive input arrays.
4. **Keyboard Workflow Support**: Support navigation shortcuts and quick-copy prompts wherever possible. Include clear visual feedback (Toast messages) on all operations.
