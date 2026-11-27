/** 从 GenePad 提取全部内切酶供应商产品数据（每酶一个 {neb,takara,thermo} 对象） */
const fs = require('fs');

const SRC = 'D:/Documents/Trae-CN/temp_20261115_01/genepad_assets/EnzymeLibraryWindow-CTBfTplu.js';
const s = fs.readFileSync(SRC, 'utf8');

/** 从对象起始 { 开始做括号匹配，跳过字符串 */
function matchObject(text, objStart) {
  let depth = 0;
  let inStr = null;
  let esc = false;
  for (let i = objStart; i < text.length; i += 1) {
    const ch = text[i];
    if (inStr !== null) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      inStr = ch;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

const starts = [];
const re = /=\s*\{\s*(neb|thermo|takara)\s*:\s*\[/g;
let m;
while ((m = re.exec(s)) !== null) {
  const brace = s.indexOf('{', m.index);
  if (!starts.includes(brace)) starts.push(brace);
}

const merged = { neb: [], takara: [], thermo: [] };
let parsedObjects = 0;
for (const objStart of starts) {
  const end = matchObject(s, objStart);
  if (end < 0) continue;
  const text = s.slice(objStart, end + 1);
  try {
    const obj = new Function(`return (${text});`)();
    parsedObjects += 1;
    for (const key of ['neb', 'takara', 'thermo']) {
      if (Array.isArray(obj[key])) merged[key].push(...obj[key]);
    }
  } catch (err) {
    console.log('parse failed at', objStart, String(err).slice(0, 80));
  }
}

const seen = new Set();
for (const key of Object.keys(merged)) {
  merged[key] = merged[key].filter((item) => {
    if (!item || typeof item.formName !== 'string') return false;
    const id = `${key}|${item.formName}|${item.catalogNumber}|${item.productType}`;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  merged[key].sort((a, b) => a.formName.localeCompare(b.formName) || a.catalogNumber.localeCompare(b.catalogNumber));
}

console.log('objects:', parsedObjects, 'starts:', starts.length);
console.log('counts:', Object.fromEntries(Object.keys(merged).map((k) => [k, merged[k].length])));
const names = new Set([...merged.neb, ...merged.takara, ...merged.thermo].map((x) => x.formName));
console.log('unique enzymes:', names.size);
for (const name of ['AatII', 'EcoRI', 'Bsp120I', 'AbaSI', 'BsaI', 'Esp3I']) {
  const hit = Object.fromEntries(Object.keys(merged).map((k) => [k, merged[k].filter((x) => x.formName === name).length]));
  console.log(name, hit);
}
fs.writeFileSync('D:/Documents/Trae-CN/temp_20261115_01/genepad_vendors_merged.json', JSON.stringify(merged));
console.log('bytes:', fs.statSync('D:/Documents/Trae-CN/temp_20261115_01/genepad_vendors_merged.json').size);
