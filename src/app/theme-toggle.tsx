"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";

type ThemePreference = "system" | "light" | "dark";

const themeOrder: ThemePreference[] = ["system", "dark", "light"];

export function ThemeToggle() {
  const [preference, setPreference] = useState<ThemePreference>("system");

  useEffect(() => {
    const stored = localStorage.getItem("screenmind-theme");
    if (stored === "light" || stored === "dark") {
      setPreference(stored);
    }
  }, []);

  function cycleTheme() {
    const next =
      themeOrder[(themeOrder.indexOf(preference) + 1) % themeOrder.length];
    setPreference(next);

    if (next === "system") {
      localStorage.removeItem("screenmind-theme");
      document.documentElement.removeAttribute("data-theme");
      return;
    }

    localStorage.setItem("screenmind-theme", next);
    document.documentElement.dataset.theme = next;
  }

  const Icon =
    preference === "system" ? Monitor : preference === "dark" ? Moon : Sun;
  const nextTheme =
    themeOrder[(themeOrder.indexOf(preference) + 1) % themeOrder.length];

  return (
    <button
      type="button"
      className="theme-toggle"
      onClick={cycleTheme}
      aria-label={`Theme is ${preference}. Switch to ${nextTheme} theme`}
      title={`Theme: ${preference}`}
    >
      <Icon size={18} />
    </button>
  );
}
