import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const CHROME = 'C:/Users/yys/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
await page.goto('http://127.0.0.1:5199/', { waitUntil: 'networkidle' });
const gb = readFileSync('sample/pGP-EGFP.gb', 'utf8');
await page.evaluate(async (text) => {
  const bytes = new TextEncoder().encode(text);
  const { useDocStore } = await import('/src/store/docStore.ts');
  await useDocStore.getState().importBytes(bytes, 'pGP-EGFP.gb');
  const { useUiStore } = await import('/src/store/uiStore.ts');
  useUiStore.getState().setTab('map');
}, gb);
await page.waitForTimeout(1200);
const out1 = await page.evaluate(async () => {
  const { useEnzymeDisplayStore } = await import('/src/store/enzymeDisplayStore.ts');
  const before = { libs: useEnzymeDisplayStore.getState().libs, filters: useEnzymeDisplayStore.getState().filters, manualMode: useEnzymeDisplayStore.getState().manualMode, manualSelected: useEnzymeDisplayStore.getState().manualSelected, custom: useEnzymeDisplayStore.getState().custom };
  useEnzymeDisplayStore.setState({ manualMode: true, manualSelected: [] });
  const after = { libs: useEnzymeDisplayStore.getState().libs, filters: useEnzymeDisplayStore.getState().filters, manualMode: useEnzymeDisplayStore.getState().manualMode, manualSelected: useEnzymeDisplayStore.getState().manualSelected };
  return { before, after };
});
console.log(JSON.stringify(out1, null, 2));
await page.waitForTimeout(600);
const out2 = await page.evaluate(() => {
  const btn = [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === '切换内切酶位点');
  const svg = document.querySelector('svg[role="img"]');
  return {
    btnText: btn?.textContent,
    lines: svg?.querySelectorAll('line').length,
    enzymeLabels: [...(svg?.querySelectorAll('text') ?? [])].filter((t) => /Eco|Bam|Hind|Bsp|Pst|Apa|Nde|Nco|Sac|Sal|Xba|Kpn/.test(t.textContent ?? '')).map((t) => t.textContent),
  };
});
console.log(JSON.stringify(out2, null, 2));
await browser.close();
