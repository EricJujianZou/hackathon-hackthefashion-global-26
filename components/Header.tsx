"use client";

import Link from "next/link";
import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";

const STORAGE_KEY = "pf-theme";

function ThemeToggle() {
  const [dark, setDark] = useState(false);

  useEffect(() => {
    setDark(document.documentElement.dataset.theme === "dark");
  }, []);

  const toggle = () => {
    const next = !dark;
    const root = document.documentElement;
    if (next) root.dataset.theme = "dark";
    else delete root.dataset.theme;
    try {
      localStorage.setItem(STORAGE_KEY, next ? "dark" : "light");
    } catch {
      // Private mode can block storage; the theme still switches for this page.
    }
    setDark(next);
  };

  return (
    <button
      type="button"
      className="icon-btn theme-toggle"
      aria-label="Dark theme"
      aria-pressed={dark}
      onClick={toggle}
    >
      <Moon className="icon-moon" size={20} strokeWidth={1.75} aria-hidden="true" />
      <Sun className="icon-sun" size={20} strokeWidth={1.75} aria-hidden="true" />
    </button>
  );
}

export function Header() {
  return (
    <header className="site-header">
      <Link className="wordmark" href="/">
        Try-On Preflight
      </Link>
      <ThemeToggle />
    </header>
  );
}
