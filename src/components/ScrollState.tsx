"use client";
import { useEffect } from "react";

/** Sets data-scrolled on <html> once the page scrolls, so sticky headers can strengthen their glass. */
export function ScrollState() {
  useEffect(() => {
    const root = document.documentElement;
    const on = () => root.toggleAttribute("data-scrolled", window.scrollY > 4);
    on(); window.addEventListener("scroll", on, { passive: true });
    return () => { window.removeEventListener("scroll", on); root.removeAttribute("data-scrolled"); };
  }, []);
  return null;
}
