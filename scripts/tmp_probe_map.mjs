import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const CHROME = 'C:/Users/yys/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
await page.goto('http://127.0.0.1:5199/', { waitUntil: 'networkidle' });
const gb = readFileSync('sample/pGP-EGFP.gb', 'utf8');
const info = await page.evaluate(async (text) => {
  const bytes = new TextEncoder().encode(text);
  const { useDocStore } = await import('/src/store/docStore.ts');
  await useDocStore.getState().importBytes(bytes, 'pGP-EGFP.gb');
  const { useUiStore } = await import('/src/store/uiStore.ts');
  useUiStore.getState().setTab('map');
  useUiStore.getState().setMapTopology('circular');
  const doc = useDocStore.getState().current;
  return {
    len: doc.seqLength,
    features: doc.features.slice(0, 5).map((f) => ({ name: f.name, start: f.start, end: f.end, strand: f.strand, type: f.type })),
  };
}, gb);
console.log('doc', JSON.stringify(info, null, 2));
await page.waitForTimeout(1200);
const svgInfo = await page.evaluate(() => {
  const svg = document.querySelector('svg[role="img"]');
  const paths = [...svg.querySelectorAll('path')].slice(0, 12).map((p) => ({ d: p.getAttribute('d')?.slice(0, 180), fill: p.getAttribute('fill'), bbox: p.getBBox() }));
  const texts = [...svg.querySelectorAll('text')].slice(0, 20).map((t) => ({ text: t.textContent, x: t.getAttribute('x'), y: t.getAttribute('y'), transform: t.getAttribute('transform') }));
  return { size: [svg.getAttribute('width'), svg.getAttribute('height')], paths, texts, circleCount: svg.querySelectorAll('circle').length, pathCount: svg.querySelectorAll('path').length };
});
console.log(JSON.stringify(svgInfo, null, 2));
await browser.close();
