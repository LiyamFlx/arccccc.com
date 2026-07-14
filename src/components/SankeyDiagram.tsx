/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from "react";

import { formatUSD, formatPct } from "../utils/formatters";

interface SankeyProps {
  totalRevenue: number;
  totalCOGS: number;
  grossProfit: number;
  landedCost: number;
  platformFees: number;
  fulfillmentCost: number;
  marketingCost: number;
  fixedBurn: number;
  netProfit: number;
}

export const SankeyDiagram: React.FC<SankeyProps> = ({
  totalRevenue,
  totalCOGS,
  grossProfit,
  landedCost,
  platformFees,
  fulfillmentCost,
  marketingCost,
  fixedBurn,
  netProfit
}) => {
  const [hoveredFlow, setHoveredFlow] = useState<string | null>(null);
  const [hoveredNode, setHoveredNode] = useState<string | null>(null);

  // Dimensions of SVG
  const width = 800;
  const height = 420;

  // X Coordinates of Column blocks
  const x0 = 40;   // Left column (Total Collections)
  const x1 = 340;  // Middle column (COGS, GP)
  const x2 = 640;  // Right column (COGS items, Burn, Net)
  const nodeWidth = 24;

  // Available height for flows
  const flowHeight = 320;
  const yStart = 40;

  // Scale factor: pixels per dollar based on totalRevenue or the max flow size
  const maxVolume = Math.max(totalRevenue, totalCOGS + grossProfit, landedCost + platformFees + fulfillmentCost + marketingCost + fixedBurn);
  const scale = flowHeight / (maxVolume || 1);

  // Compute Left Column Node
  const h_rev = totalRevenue * scale;
  const y_rev_top = yStart;
  const y_rev_bot = y_rev_top + h_rev;

  // Compute Middle Column Nodes (COGS and GP)
  const h_cogs = totalCOGS * scale;
  const h_gp = Math.max(10, grossProfit * scale); // min height 10px

  const y_cogs_top = yStart;
  const y_cogs_bot = y_cogs_top + h_cogs;
  
  const gap_middle = 30; // Gap between COGS and GP
  const y_gp_top = y_cogs_bot + gap_middle;
  const y_gp_bot = y_gp_top + h_gp;

  // Compute Right Column Nodes (COGS Breakdowns)
  const h_landed = landedCost * scale;
  const h_fees = platformFees * scale;
  const h_ship = fulfillmentCost * scale;
  const h_mkt = marketingCost * scale;

  const y_landed_top = yStart;
  const y_landed_bot = y_landed_top + h_landed;

  const gap_right = 14;
  const y_fees_top = y_landed_bot + gap_right;
  const y_fees_bot = y_fees_top + h_fees;

  const y_ship_top = y_fees_bot + gap_right;
  const y_ship_bot = y_ship_top + h_ship;

  const y_mkt_top = y_ship_bot + gap_right;
  const y_mkt_bot = y_mkt_top + h_mkt;

  // Compute Right Column GP Breakdowns (Fixed Burn and Net Income)
  const h_burn = fixedBurn * scale;
  const h_net = Math.max(5, Math.abs(netProfit) * scale);

  const y_burn_top = y_mkt_bot + 24;
  const y_burn_bot = y_burn_top + h_burn;

  const y_net_top = y_burn_bot + gap_right;
  const y_net_bot = y_net_top + h_net;

  // Bezier curve helper for flows
  const getBezierPath = (ax: number, ay: number, ah: number, bx: number, by: number, bh: number) => {
    const cx1 = ax + (bx - ax) / 2;
    const cy1 = ay;
    const cx2 = ax + (bx - ax) / 2;
    const cy2 = by;
    
    // Smooth ribbon shape
    return `
      M ${ax} ${ay}
      C ${cx1} ${cy1}, ${cx2} ${cy2}, ${bx} ${by}
      v ${bh}
      C ${cx2} ${by + bh}, ${cx1} ${ay + ah}, ${ax} ${ay + ah}
      Z
    `;
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl relative overflow-hidden" id="sankey-wrapper">
      <div className="flex justify-between items-start mb-6">
        <div>
          <h3 className="text-white font-semibold text-lg tracking-tight">Financial Spotlight Flow</h3>
          <p className="text-slate-400 text-xs mt-1">
            Proportional visualization tracing cash inflows through channels to landed costs, overheads, and reserves.
          </p>
        </div>
        <div className="flex gap-4 text-xs font-mono">
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 bg-emerald-500 rounded-full"></span>
            <span className="text-slate-300">Inflows</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 bg-sky-500 rounded-full"></span>
            <span className="text-slate-300">COGS Channels</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 bg-rose-500 rounded-full"></span>
            <span className="text-slate-300">Overhead/Loss</span>
          </div>
        </div>
      </div>

      <div className="relative overflow-x-auto">
        <svg
          width="100%"
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          className="min-w-[700px] select-none transition-all"
        >
          {/* FLOWS (Ribbons) */}
          <g>
            {/* Flow 1: Total Revenue -> COGS */}
            <path
              d={getBezierPath(x0 + nodeWidth, y_rev_top, h_cogs, x1, y_cogs_top, h_cogs)}
              fill="url(#flow-rev-cogs)"
              opacity={hoveredFlow === null ? 0.35 : hoveredFlow === "rev-cogs" ? 0.75 : 0.1}
              className="cursor-pointer transition-all duration-200"
              onMouseEnter={() => setHoveredFlow("rev-cogs")}
              onMouseLeave={() => setHoveredFlow(null)}
            />

            {/* Flow 2: Total Revenue -> Gross Profit */}
            <path
              d={getBezierPath(x0 + nodeWidth, y_rev_top + h_cogs, h_gp, x1, y_gp_top, h_gp)}
              fill="url(#flow-rev-gp)"
              opacity={hoveredFlow === null ? 0.35 : hoveredFlow === "rev-gp" ? 0.75 : 0.1}
              className="cursor-pointer transition-all duration-200"
              onMouseEnter={() => setHoveredFlow("rev-gp")}
              onMouseLeave={() => setHoveredFlow(null)}
            />

            {/* Flow 3: COGS -> Landed Costs */}
            <path
              d={getBezierPath(x1 + nodeWidth, y_cogs_top, h_landed, x2, y_landed_top, h_landed)}
              fill="url(#flow-cogs-landed)"
              opacity={hoveredFlow === null ? 0.35 : hoveredFlow === "cogs-landed" ? 0.75 : 0.1}
              className="cursor-pointer transition-all duration-200"
              onMouseEnter={() => setHoveredFlow("cogs-landed")}
              onMouseLeave={() => setHoveredFlow(null)}
            />

            {/* Flow 4: COGS -> Platform Fees */}
            <path
              d={getBezierPath(x1 + nodeWidth, y_cogs_top + h_landed, h_fees, x2, y_fees_top, h_fees)}
              fill="url(#flow-cogs-fees)"
              opacity={hoveredFlow === null ? 0.35 : hoveredFlow === "cogs-fees" ? 0.75 : 0.1}
              className="cursor-pointer transition-all duration-200"
              onMouseEnter={() => setHoveredFlow("cogs-fees")}
              onMouseLeave={() => setHoveredFlow(null)}
            />

            {/* Flow 5: COGS -> Fulfillment & Shipping */}
            <path
              d={getBezierPath(x1 + nodeWidth, y_cogs_top + h_landed + h_fees, h_ship, x2, y_ship_top, h_ship)}
              fill="url(#flow-cogs-ship)"
              opacity={hoveredFlow === null ? 0.35 : hoveredFlow === "cogs-ship" ? 0.75 : 0.1}
              className="cursor-pointer transition-all duration-200"
              onMouseEnter={() => setHoveredFlow("cogs-ship")}
              onMouseLeave={() => setHoveredFlow(null)}
            />

            {/* Flow 6: COGS -> Marketing */}
            <path
              d={getBezierPath(x1 + nodeWidth, y_cogs_top + h_landed + h_fees + h_ship, h_mkt, x2, y_mkt_top, h_mkt)}
              fill="url(#flow-cogs-mkt)"
              opacity={hoveredFlow === null ? 0.35 : hoveredFlow === "cogs-mkt" ? 0.75 : 0.1}
              className="cursor-pointer transition-all duration-200"
              onMouseEnter={() => setHoveredFlow("cogs-mkt")}
              onMouseLeave={() => setHoveredFlow(null)}
            />

            {/* Flow 7: Gross Profit -> Fixed Burn */}
            <path
              d={getBezierPath(x1 + nodeWidth, y_gp_top, Math.min(h_gp, h_burn), x2, y_burn_top, Math.min(h_gp, h_burn))}
              fill="url(#flow-gp-burn)"
              opacity={hoveredFlow === null ? 0.35 : hoveredFlow === "gp-burn" ? 0.75 : 0.1}
              className="cursor-pointer transition-all duration-200"
              onMouseEnter={() => setHoveredFlow("gp-burn")}
              onMouseLeave={() => setHoveredFlow(null)}
            />

            {/* Flow 8: Net Income flow (Surplus or Deficit representation) */}
            {netProfit >= 0 ? (
              // Surplus flow from Gross Profit to Net Reserves
              <path
                d={getBezierPath(x1 + nodeWidth, y_gp_top + h_burn, h_net, x2, y_net_top, h_net)}
                fill="url(#flow-gp-net)"
                opacity={hoveredFlow === null ? 0.35 : hoveredFlow === "gp-net" ? 0.75 : 0.1}
                className="cursor-pointer transition-all duration-200"
                onMouseEnter={() => setHoveredFlow("gp-net")}
                onMouseLeave={() => setHoveredFlow(null)}
              />
            ) : (
              // Deficit flow representation: Red block spilling out of Fixed Burn
              <path
                d={getBezierPath(x2, y_burn_top + h_gp, h_net, x2 + 80, y_net_top, h_net)}
                fill="url(#flow-deficit)"
                opacity={hoveredFlow === null ? 0.4 : hoveredFlow === "deficit" ? 0.8 : 0.1}
                className="cursor-pointer transition-all duration-200"
                onMouseEnter={() => setHoveredFlow("deficit")}
                onMouseLeave={() => setHoveredFlow(null)}
              />
            )}
          </g>

          {/* NODES (Bars) */}
          <g>
            {/* Left Column: Total Collections */}
            <g
              className="cursor-pointer"
              onMouseEnter={() => setHoveredNode("rev")}
              onMouseLeave={() => setHoveredNode(null)}
            >
              <rect
                x={x0}
                y={y_rev_top}
                width={nodeWidth}
                height={h_rev}
                rx={4}
                fill="#10b981" // emerald
                className="transition-all"
              />
              <text
                x={x0 - 8}
                y={y_rev_top + h_rev / 2}
                fill="#ffffff"
                fontSize={11}
                fontWeight="600"
                textAnchor="end"
                alignmentBaseline="middle"
              >
                Inflows
              </text>
              <text
                x={x0 - 8}
                y={y_rev_top + h_rev / 2 + 14}
                fill="#94a3b8"
                fontSize={10}
                fontFamily="monospace"
                textAnchor="end"
                alignmentBaseline="middle"
              >
                {formatUSD(totalRevenue)}
              </text>
            </g>

            {/* Middle Column: COGS Node */}
            <g
              className="cursor-pointer"
              onMouseEnter={() => setHoveredNode("cogs")}
              onMouseLeave={() => setHoveredNode(null)}
            >
              <rect
                x={x1}
                y={y_cogs_top}
                width={nodeWidth}
                height={h_cogs}
                rx={4}
                fill="#38bdf8" // sky-400
                className="transition-all"
              />
              <text
                x={x1 + nodeWidth + 8}
                y={y_cogs_top + h_cogs / 2 - 7}
                fill="#ffffff"
                fontSize={11}
                fontWeight="600"
                alignmentBaseline="middle"
              >
                COGS
              </text>
              <text
                x={x1 + nodeWidth + 8}
                y={y_cogs_top + h_cogs / 2 + 7}
                fill="#94a3b8"
                fontSize={10}
                fontFamily="monospace"
                alignmentBaseline="middle"
              >
                {formatUSD(totalCOGS)} ({formatPct(totalCOGS, totalRevenue)})
              </text>
            </g>

            {/* Middle Column: Gross Profit Node */}
            <g
              className="cursor-pointer"
              onMouseEnter={() => setHoveredNode("gp")}
              onMouseLeave={() => setHoveredNode(null)}
            >
              <rect
                x={x1}
                y={y_gp_top}
                width={nodeWidth}
                height={h_gp}
                rx={4}
                fill="#6366f1" // indigo-500
                className="transition-all"
              />
              <text
                x={x1 + nodeWidth + 8}
                y={y_gp_top + h_gp / 2 - 7}
                fill="#ffffff"
                fontSize={11}
                fontWeight="600"
                alignmentBaseline="middle"
              >
                Gross Profit
              </text>
              <text
                x={x1 + nodeWidth + 8}
                y={y_gp_top + h_gp / 2 + 7}
                fill="#a5b4fc"
                fontSize={10}
                fontFamily="monospace"
                alignmentBaseline="middle"
              >
                {formatUSD(grossProfit)} ({formatPct(grossProfit, totalRevenue)})
              </text>
            </g>

            {/* Right Column: Landed Costs */}
            <g
              className="cursor-pointer"
              onMouseEnter={() => setHoveredNode("landed")}
              onMouseLeave={() => setHoveredNode(null)}
            >
              <rect
                x={x2}
                y={y_landed_top}
                width={nodeWidth}
                height={h_landed}
                rx={4}
                fill="#60a5fa" // blue-400
              />
              <text
                x={x2 + nodeWidth + 8}
                y={y_landed_top + h_landed / 2}
                fill="#e2e8f0"
                fontSize={11}
                alignmentBaseline="middle"
              >
                Factory Landed ({formatUSD(landedCost)})
              </text>
            </g>

            {/* Right Column: Platform Fees */}
            <g
              className="cursor-pointer"
              onMouseEnter={() => setHoveredNode("fees")}
              onMouseLeave={() => setHoveredNode(null)}
            >
              <rect
                x={x2}
                y={y_fees_top}
                width={nodeWidth}
                height={h_fees}
                rx={4}
                fill="#fb923c" // orange-400
              />
              <text
                x={x2 + nodeWidth + 8}
                y={y_fees_top + h_fees / 2}
                fill="#e2e8f0"
                fontSize={11}
                alignmentBaseline="middle"
              >
                Platform Fees ({formatUSD(platformFees)})
              </text>
            </g>

            {/* Right Column: Fulfillment */}
            <g
              className="cursor-pointer"
              onMouseEnter={() => setHoveredNode("ship")}
              onMouseLeave={() => setHoveredNode(null)}
            >
              <rect
                x={x2}
                y={y_ship_top}
                width={nodeWidth}
                height={h_ship}
                rx={4}
                fill="#a78bfa" // violet-400
              />
              <text
                x={x2 + nodeWidth + 8}
                y={y_ship_top + h_ship / 2}
                fill="#e2e8f0"
                fontSize={11}
                alignmentBaseline="middle"
              >
                Fulfillment ({formatUSD(fulfillmentCost)})
              </text>
            </g>

            {/* Right Column: Marketing */}
            <g
              className="cursor-pointer"
              onMouseEnter={() => setHoveredNode("mkt")}
              onMouseLeave={() => setHoveredNode(null)}
            >
              <rect
                x={x2}
                y={y_mkt_top}
                width={nodeWidth}
                height={h_mkt}
                rx={4}
                fill="#2dd4bf" // teal-400
              />
              <text
                x={x2 + nodeWidth + 8}
                y={y_mkt_top + h_mkt / 2}
                fill="#e2e8f0"
                fontSize={11}
                alignmentBaseline="middle"
              >
                Ad Spend/CAC ({formatUSD(marketingCost)})
              </text>
            </g>

            {/* Right Column: Fixed Burn */}
            <g
              className="cursor-pointer"
              onMouseEnter={() => setHoveredNode("burn")}
              onMouseLeave={() => setHoveredNode(null)}
            >
              <rect
                x={x2}
                y={y_burn_top}
                width={nodeWidth}
                height={h_burn}
                rx={4}
                fill="#f87171" // red-400
              />
              <text
                x={x2 + nodeWidth + 8}
                y={y_burn_top + h_burn / 2}
                fill="#e2e8f0"
                fontSize={11}
                alignmentBaseline="middle"
              >
                Fixed Burn ({formatUSD(fixedBurn)})
              </text>
            </g>

            {/* Right Column: Net Reserves (Surplus/Deficit) */}
            <g
              className="cursor-pointer"
              onMouseEnter={() => setHoveredNode("net")}
              onMouseLeave={() => setHoveredNode(null)}
            >
              <rect
                x={netProfit >= 0 ? x2 : x2}
                y={y_net_top}
                width={nodeWidth}
                height={h_net}
                rx={4}
                fill={netProfit >= 0 ? "#34d399" : "#ef4444"}
              />
              <text
                x={x2 + nodeWidth + 8}
                y={y_net_top + h_net / 2}
                fill={netProfit >= 0 ? "#34d399" : "#fca5a5"}
                fontSize={11}
                fontWeight="500"
                alignmentBaseline="middle"
              >
                {netProfit >= 0 ? `Net Cash Reserve (+${formatUSD(netProfit)})` : `Deficit Gap (-${formatUSD(Math.abs(netProfit))})`}
              </text>
            </g>
          </g>

          {/* COLOR GRADIENTS FOR FLOWS */}
          <defs>
            <linearGradient id="flow-rev-cogs" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#10b981" />
              <stop offset="100%" stopColor="#38bdf8" />
            </linearGradient>
            <linearGradient id="flow-rev-gp" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#10b981" />
              <stop offset="100%" stopColor="#6366f1" />
            </linearGradient>
            <linearGradient id="flow-cogs-landed" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#38bdf8" />
              <stop offset="100%" stopColor="#60a5fa" />
            </linearGradient>
            <linearGradient id="flow-cogs-fees" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#38bdf8" />
              <stop offset="100%" stopColor="#fb923c" />
            </linearGradient>
            <linearGradient id="flow-cogs-ship" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#38bdf8" />
              <stop offset="100%" stopColor="#a78bfa" />
            </linearGradient>
            <linearGradient id="flow-cogs-mkt" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#38bdf8" />
              <stop offset="100%" stopColor="#2dd4bf" />
            </linearGradient>
            <linearGradient id="flow-gp-burn" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#6366f1" />
              <stop offset="100%" stopColor="#f87171" />
            </linearGradient>
            <linearGradient id="flow-gp-net" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#6366f1" />
              <stop offset="100%" stopColor="#34d399" />
            </linearGradient>
            <linearGradient id="flow-deficit" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#f87171" />
              <stop offset="100%" stopColor="#ef4444" />
            </linearGradient>
          </defs>
        </svg>
      </div>

      {/* FLOAT DETAILS POPUP (Interactive Tooltip overlay) */}
      <div className="mt-4 p-4 rounded-xl bg-slate-800/80 border border-slate-700/50 flex flex-col sm:flex-row justify-between items-center text-sm gap-3">
        <span className="text-slate-300 font-medium">
          {hoveredFlow === "rev-cogs" && `Ribbon: Revenue allocated to Cost of Goods Sold: ${formatUSD(totalCOGS)} (${formatPct(totalCOGS, totalRevenue)})`}
          {hoveredFlow === "rev-gp" && `Ribbon: Revenue converted to Gross Profit: ${formatUSD(grossProfit)} (${formatPct(grossProfit, totalRevenue)})`}
          {hoveredFlow === "cogs-landed" && `Ribbon: Factory payment for inventory production: ${formatUSD(landedCost)} (${formatPct(landedCost, totalCOGS)} of COGS)`}
          {hoveredFlow === "cogs-fees" && `Ribbon: Channel fees & transaction commission (15%): ${formatUSD(platformFees)} (${formatPct(platformFees, totalCOGS)} of COGS)`}
          {hoveredFlow === "cogs-ship" && `Ribbon: Ground shipping, fulfillment & warehousing: ${formatUSD(fulfillmentCost)} (${formatPct(fulfillmentCost, totalCOGS)} of COGS)`}
          {hoveredFlow === "cogs-mkt" && `Ribbon: Marketing ad spend and customer acquisition (CAC): ${formatUSD(marketingCost)} (${formatPct(marketingCost, totalCOGS)} of COGS)`}
          {hoveredFlow === "gp-burn" && `Ribbon: Gross Profit consumed by operating burn: ${formatUSD(Math.min(grossProfit, fixedBurn))}`}
          {hoveredFlow === "gp-net" && `Ribbon: Remaining surplus added to company reserves: ${formatUSD(netProfit)}`}
          {hoveredFlow === "deficit" && `Critical Ribbon: Operational deficit requiring funding: ${formatUSD(Math.abs(netProfit))}`}
          {hoveredFlow === null && "💡 Hover over any ribbon flow or node bar to see exact breakdown values."}
        </span>
        <span className="text-slate-400 text-xs font-mono">
          Model: SSOT Digital Twin v1.0
        </span>
      </div>
    </div>
  );
};
