// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
// Runs in <head>, before first paint: stored choice, else dark (like the console). Also marks scripting as on, for the reveal animation.
(function () {
  var KEY = "shukra-site-theme", root = document.documentElement, stored = null;
  try { stored = localStorage.getItem(KEY); } catch (e) { /* private mode */ }
  var theme = stored === "light" || stored === "dark" ? stored : "dark";
  root.className += " js";
  root.setAttribute("data-theme", theme);
  var m = document.querySelector('meta[name="theme-color"]');
  if (m) m.setAttribute("content", theme === "dark" ? "#0b0c10" : "#ffffff");
  window.__siteTheme = { key: KEY };
})();
