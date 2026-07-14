/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect } from "react";
import { CheckCircle, AlertCircle, Info, X } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

import { ToastMessage } from "../types";

interface ToastProps {
  toasts: ToastMessage[];
  onClose: (id: string) => void;
}

export const Toast: React.FC<ToastProps> = ({ toasts, onClose }) => {
  return (
    <div className="fixed bottom-6 right-6 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none" id="toast-container">
      <AnimatePresence>
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: 20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, scale: 0.9, y: -10 }}
            className="pointer-events-auto flex items-start gap-3 p-4 rounded-xl border shadow-lg bg-white/95 backdrop-blur-sm"
            style={{
              borderColor:
                toast.type === "success"
                  ? "var(--color-emerald-200, #a7f3d0)"
                  : toast.type === "error"
                  ? "var(--color-rose-200, #fecdd3)"
                  : "var(--color-blue-200, #bfdbfe)"
            }}
          >
            <div className="flex-shrink-0 mt-0.5">
              {toast.type === "success" && (
                <CheckCircle className="w-5 h-5 text-emerald-600" />
              )}
              {toast.type === "error" && (
                <AlertCircle className="w-5 h-5 text-rose-600" />
              )}
              {toast.type === "info" && (
                <Info className="w-5 h-5 text-blue-600" />
              )}
            </div>
            
            <div className="flex-grow">
              <p className="text-sm font-medium text-slate-800">{toast.message}</p>
            </div>

            <button
              onClick={() => onClose(toast.id)}
              className="flex-shrink-0 p-0.5 rounded-md text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
              aria-label="Close notification"
            >
              <X className="w-4 h-4" />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
};
