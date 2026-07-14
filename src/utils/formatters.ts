/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export const formatUSD = (val: number): string => {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0
  }).format(val);
};

export const formatPct = (part: number, total: number): string => {
  if (total === 0) return "0.0%";
  return `${((part / total) * 100).toFixed(1)}%`;
};
