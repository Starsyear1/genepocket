/**
 * 抓取愚公生物（best-enzymes.com）限制性内切酶产品页：
 * 名称 / 类别 / 货号 / 规格 / 价格 / 异裂酶 / 识别位点 /
 * 说明书 PDF / SDS PDF / 反应条件 / 失活 / 甲基化 / 储存。
 *
 * 结果写入 src/data/yugongEnzymes.json（构建期内置）。
 * 页面缓存到 D:/Documents/Trae-CN/temp_20261115_01/_tools/yugong_cache。
 */
const fs = require('fs');
const path = require('path');

const BASE = 'https://best-enzymes.com';
const LIST_URL = `${BASE}/cms/LightNingxianzhixingneiqiemei.html`;
const CACHE = 'D:/Documents/Trae-CN/temp_20261115_01/_tools/yugong_cache';
const OUT = 'src/data/yugongEnzymes.json';

fs.mkdirSync(CACHE, { recursive: true });

const stripTags = (html) =>
  html
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&reg;/g, '®')
    .replace(/&trade;/g, '™')
    .replace(/&times;/g, '×')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

async function fetchText(url) {
  const key = url.replace(/[^\w.-]+/g, '_');
  const file = path.join(CACHE, key);
  if (fs.existsSync(file)) {
    return fs.readFileSync(file, 'utf8');
  }
  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml',
    },
  });
  if (!res.ok) {
    throw new Error(`${res.status} ${url}`);
  }
  const text = await res.text();
  fs.writeFileSync(file, text);
  return text;
}

function parseList(html) {
  const out = [];
  const parts = html.split('<div class="g-t2"').slice(1);
  for (const part of parts) {
    const categoryMatch = /<h3>([\s\S]*?)<\/h3>/.exec(part);
    const category = categoryMatch ? stripTags(categoryMatch[1]) : '';
    const linkRe = /<a href="(\/cms\/[^"/]+\/(\d+)\.html)"[^>]*>([\s\S]*?)<\/a>/g;
    let m;
    while ((m = linkRe.exec(part)) !== null) {
      const nameMatch = /<h4>([\s\S]*?)<\/h4>/.exec(m[3]);
      if (nameMatch === null) continue;
      out.push({
        id: m[2],
        category,
        name: stripTags(nameMatch[1]),
        url: `${BASE}${m[1]}`,
      });
    }
  }
  return out;
}

function parseProduct(html, meta) {
  const nameMatch = /<h3 class="tit">([\s\S]*?)<\/h3>/.exec(html);
  const name = nameMatch ? stripTags(nameMatch[1]) : meta.name;

  const infoBlockMatch = /<div class="info">([\s\S]*?)<\/div>\s*<div class="bot">/.exec(html);
  const infoBlock = infoBlockMatch ? infoBlockMatch[1] : html;

  const fields = {};
  const fieldRe = /<div class="t1">([^<]+)：<\/div>\s*<div class="c-r[^"]*">([\s\S]*?)<\/div>/g;
  let m;
  while ((m = fieldRe.exec(infoBlock)) !== null) {
    const key = stripTags(m[1]);
    const value = stripTags(m[2]);
    if (key.length === 0) continue;
    if (fields[key] === undefined) fields[key] = [];
    fields[key].push(value);
  }

  const catalogs = [...infoBlock.matchAll(/<ul class="lab TAB_CLICK"[^>]*>([\s\S]*?)<\/ul>/g)]
    .flatMap((mm) => [...mm[1].matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map((x) => stripTags(x[1])))
    .filter(Boolean);

  const manualMatch = /<a href="([^"]*\/directions\/[^"]+\.pdf)"/i.exec(html);
  const sdsMatch = /<a href="([^"]*\/MSDS\/[^"]+\.pdf)"/i.exec(html);
  const toAbs = (url) => (url === undefined ? '' : url.startsWith('http') ? url : `${BASE}${url}`);

  const text = stripTags(html);
  const conditionMatch = /建议反应条件([\s\S]{0,160}?)(?:失活条件|甲基化敏感性)/.exec(text);
  const condition = conditionMatch ? conditionMatch[1] : '';
  const tempMatch = /(\d+)\s*℃\s*温育/.exec(condition);
  const bufferMatch = /(1\s*[×xX]\s*[A-Za-z0-9®™\s]+?(?:缓冲液|Buffer))/i.exec(condition);
  const inactivationMatch = /失活条件([\s\S]{0,80}?)(?:甲基化敏感性|储存条件)/.exec(text);
  const methylationMatch = /甲基化敏感性([\s\S]{0,160}?)(?:储存条件|文件下载)/.exec(text);
  const storageMatch = /储存条件([\s\S]{0,80}?)(?:文件下载|相关问答)/.exec(text);
  const timeMatch = /可在\s*([0-9~～\-]+\s*min)\s*内/.exec(text);
  const recogRaw = (fields['识别位点'] ?? []).join(' ');

  return {
    id: meta.id,
    name,
    category: meta.category,
    url: meta.url,
    catalogs: catalogs.length > 0 ? catalogs : (fields['产品货号'] ?? []),
    specs: fields['产品规格'] ?? [],
    prices: fields['产品价格'] ?? [],
    isoschizomer: stripTags(fields['异裂酶']?.[0] ?? ''),
    recognition: recogRaw,
    manualPdf: toAbs(manualMatch?.[1]),
    sdsPdf: toAbs(sdsMatch?.[1]),
    reactionTemp: tempMatch ? `${tempMatch[1]}°C` : '',
    reactionTime: timeMatch ? timeMatch[1].replace('～', '~') : '',
    buffer: bufferMatch ? bufferMatch[1].trim() : '',
    inactivation: inactivationMatch ? inactivationMatch[1].trim() : '',
    methylation: methylationMatch ? methylationMatch[1].trim() : '',
    storage: storageMatch ? storageMatch[1].trim() : '',
  };
}

async function main() {
  const listHtml = await fetchText(LIST_URL);
  const items = parseList(listHtml);
  console.log('products:', items.length);
  console.log('categories:', [...new Set(items.map((x) => x.category))]);

  const records = [];
  let cursor = 0;
  const concurrency = 5;
  async function worker() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      const item = items[index];
      try {
        const html = await fetchText(item.url);
        records[index] = parseProduct(html, item);
      } catch (err) {
        console.log('FAIL', item.url, String(err).slice(0, 80));
        records[index] = { ...item, error: String(err) };
      }
      if (index % 10 === 0) console.log('progress', index, '/', items.length);
    }
  }
  await Promise.all(new Array(concurrency).fill(0).map(() => worker()));

  const good = records.filter((r) => r && r.error === undefined);
  console.log('parsed:', good.length);
  const withPdf = good.filter((r) => r.manualPdf.length > 0);
  console.log('with manual pdf:', withPdf.length);
  console.log('sample:', JSON.stringify(good[0], null, 1).slice(0, 1200));
  const noCatalog = good.filter((r) => r.catalogs.length === 0);
  console.log('no catalog:', noCatalog.length, noCatalog.slice(0, 5).map((r) => r.name));
  fs.writeFileSync(OUT, JSON.stringify(good, null, 0));
  console.log('wrote', OUT, fs.statSync(OUT).size);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
