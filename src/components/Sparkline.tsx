import React from "react";

interface SparklineProps {
  data: number[];
  color?: string;
  strokeWidth?: number;
  height?: number;
  width?: number;
  fill?: boolean;
}

export function Sparkline({
  data,
  color = "#2563eb",
  strokeWidth = 1.5,
  height = 30,
  width = 80,
  fill = true,
}: SparklineProps) {
  if (!data || data.length === 0) {
    return <div style={{ width, height }} className="bg-slate-100 rounded animate-pulse" />;
  }

  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min === 0 ? 1 : max - min;

  // Map each data point to x, y coordinates
  const points = data.map((val, index) => {
    const x = (index / (data.length - 1)) * width;
    const y = height - ((val - min) / range) * (height - 6) - 3; // Pad top and bottom slightly
    return { x, y };
  });

  const pathD = points
    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");

  const fillD = fill
    ? `${pathD} L ${width} ${height} L 0 ${height} Z`
    : "";

  const uniqueId = React.useId().replace(/:/g, "");

  return (
    <svg 
      width={width} 
      height={height} 
      viewBox={`0 0 ${width} ${height}`} 
      className="overflow-visible"
    >
      <defs>
        <linearGradient id={`sparkline-grad-${uniqueId}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.25" />
          <stop offset="100%" stopColor={color} stopOpacity="0.0" />
        </linearGradient>
      </defs>
      {fill && fillD && (
        <path
          d={fillD}
          fill={`url(#sparkline-grad-${uniqueId})`}
          stroke="none"
        />
      )}
      <path
        d={pathD}
        fill="none"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Terminal data point dot */}
      {points.length > 0 && (
        <circle
          cx={points[points.length - 1].x}
          cy={points[points.length - 1].y}
          r={2.5}
          fill={color}
          className="animate-pulse"
        />
      )}
    </svg>
  );
}
