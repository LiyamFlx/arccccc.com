import { useState, useEffect, useRef } from "react";

export function useStorywalk(stepsLength: number) {
  const [activeStep, setActiveStep] = useState<number>(0);
  const [isAutoPlay, setIsAutoPlay] = useState<boolean>(false);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (isAutoPlay) {
      timerRef.current = setInterval(() => {
        setActiveStep((prev) => (prev === stepsLength - 1 ? 0 : prev + 1));
      }, 4000);
    } else if (timerRef.current) {
      clearInterval(timerRef.current);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isAutoPlay, stepsLength]);

  return { activeStep, setActiveStep, isAutoPlay, setIsAutoPlay };
}
