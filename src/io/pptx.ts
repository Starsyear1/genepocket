/**
 * 生成 16:9 宽屏 .pptx：与 PDF 共用 sequencePlan 的布局计划，
 * 所有元素（碱基、刻度、注释条、酶切位点、甲基化、氨基酸）都是可编辑的形状与文本。
 * 不依赖第三方库：手写 OOXML 各部件 + 最小 ZIP 打包。
 */
import { zipStore, type ZipEntry } from '../core/zip';
import type { SeqPlan, SeqPlanItem } from './sequencePlan';

/** 16:9 幻灯片（13.333×7.5 in） */
const SLIDE_W = 12192000;
const SLIDE_H = 6858000;
const EMU = 12700;

const NS =
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
  'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';

const REL_NS = 'xmlns="http://schemas.openxmlformats.org/package/2006/relationships"';
const REL_OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

const encoder = new TextEncoder();

function xml(text: string): Uint8Array {
  return encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${text}`);
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function emu(value: number): number {
  return Math.round(value * EMU);
}

function emptyTree(): string {
  return (
    '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
    '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/>' +
    '<a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree>'
  );
}

function colorXml(color: string, opacity?: number): string {
  const value = color.replace('#', '').toUpperCase();
  const alpha =
    opacity !== undefined && opacity < 0.999
      ? `<a:alpha val="${Math.round(Math.max(0, Math.min(1, opacity)) * 100000)}"/>`
      : '';
  return `<a:srgbClr val="${value}">${alpha}</a:srgbClr>`;
}

interface ShapeIds {
  next: number;
}

/** 估算文本宽度（pt）：等宽按 0.6em，非等宽 ASCII 0.56em、CJK 1em */
function estimateTextWidth(text: string, size: number, mono: boolean): number {
  if (mono) {
    return text.length * size * 0.6;
  }
  let width = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    width += code > 0x2e80 ? size : size * 0.56;
  }
  return width;
}

function textShape(
  ids: ShapeIds,
  item: Extract<SeqPlanItem, { kind: 'text' }>,
): string {
  const id = ids.next;
  ids.next += 1;
  const size = Math.max(1, item.size);
  const width = Math.max(size * 1.2, estimateTextWidth(item.text, size, item.font === 'mono') + 2);
  const height = size * 1.4;
  const align = item.anchor === 'middle' ? 'ctr' : item.anchor === 'end' ? 'r' : 'l';
  const middle = item.middle === true;
  let left = item.x - (item.anchor === 'middle' ? width / 2 : item.anchor === 'end' ? width : 0);
  // middle：y 是文本垂直中心（bodyPr anchor=ctr）；
  // 否则 y 是基线，按底部对齐并留出下行高度逼近基线。
  let top = middle ? item.y - height / 2 : item.y + size * 0.21 - height;
  const rotate = item.rotate ?? 0;
  if (Math.abs(rotate) > 0.01) {
    // PowerPoint 绕形状中心顺时针旋转：反推中心，使锚点旋转后仍落在 (x, y)
    const rad = (rotate * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const dx = left + width / 2 - item.x;
    const dy = top + height / 2 - item.y;
    const centerX = item.x - (dx * cos - dy * sin);
    const centerY = item.y - (dx * sin + dy * cos);
    left = centerX - width / 2;
    top = centerY - height / 2;
  }
  const font = item.font === 'mono' ? 'Courier New' : 'Arial';
  const eaFont = item.font === 'mono' ? 'Courier New' : 'Microsoft YaHei';
  const rotAttr = Math.abs(rotate) > 0.01 ? ` rot="${Math.round(rotate * 60000)}"` : '';
  const boldAttr = item.bold === true ? ' b="1"' : '';
  const outline =
    item.textStroke !== undefined && (item.textStrokeWidth ?? 0) > 0.01
      ? `<a:ln w="${emu(item.textStrokeWidth ?? 0)}" cap="rnd"><a:solidFill>${colorXml(
          item.textStroke,
        )}</a:solidFill></a:ln>`
      : '';
  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Text ${id}"/>` +
    '<p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>' +
    `<p:spPr><a:xfrm${rotAttr}><a:off x="${emu(left)}" y="${emu(top)}"/><a:ext cx="${emu(
      width,
    )}" cy="${emu(height)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>` +
    '<a:noFill/><a:ln><a:noFill/></a:ln></p:spPr>' +
    `<p:txBody><a:bodyPr vertOverflow="overflow" horzOverflow="overflow" wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="${
      middle ? 'ctr' : 'b'
    }"><a:noAutofit/></a:bodyPr><a:lstStyle/>` +
    `<a:p><a:pPr algn="${align}"><a:lnSpc><a:spcPct val="100000"/></a:lnSpc>` +
    '<a:spcBef><a:spcPts val="0"/></a:spcBef><a:spcAft><a:spcPts val="0"/></a:spcAft></a:pPr>' +
    `<a:r><a:rPr lang="en-US" altLang="zh-CN" sz="${Math.round(size * 100)}"${boldAttr} dirty="0">` +
    outline +
    `<a:solidFill>${colorXml(item.color, item.opacity)}</a:solidFill>` +
    `<a:latin typeface="${escapeXml(font)}"/><a:ea typeface="${escapeXml(eaFont)}"/></a:rPr>` +
    `<a:t xml:space="preserve">${escapeXml(item.text)}</a:t></a:r></a:p></p:txBody></p:sp>`
  );
}

function rectShape(
  ids: ShapeIds,
  item: Extract<SeqPlanItem, { kind: 'rect' }>,
): string {
  const id = ids.next;
  ids.next += 1;
  const fill =
    item.fill === undefined
      ? '<a:noFill/>'
      : `<a:solidFill>${colorXml(item.fill, item.fillOpacity)}</a:solidFill>`;
  const line =
    item.stroke === undefined || item.strokeWidth === undefined
      ? '<a:ln><a:noFill/></a:ln>'
      : `<a:ln w="${emu(item.strokeWidth)}"><a:solidFill>${colorXml(
          item.stroke,
          item.strokeOpacity,
        )}</a:solidFill></a:ln>`;
  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Rect ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr><a:xfrm><a:off x="${emu(item.x)}" y="${emu(item.y)}"/><a:ext cx="${Math.max(
      1,
      emu(item.w),
    )}" cy="${Math.max(1, emu(item.h))}"/></a:xfrm>` +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>' +
    `${fill}${line}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody></p:sp>`
  );
}

function lineShape(ids: ShapeIds, item: Extract<SeqPlanItem, { kind: 'line' }>): string {
  const id = ids.next;
  ids.next += 1;
  const horizontal = Math.abs(item.y2 - item.y1) < 0.01;
  const x = horizontal ? Math.min(item.x1, item.x2) : item.x1 - item.width / 2;
  const y = horizontal ? item.y1 - item.width / 2 : Math.min(item.y1, item.y2);
  const w = horizontal ? Math.abs(item.x2 - item.x1) : item.width;
  const h = horizontal ? item.width : Math.abs(item.y2 - item.y1);
  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Line ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr><a:xfrm><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${Math.max(
      1,
      emu(w),
    )}" cy="${Math.max(1, emu(h))}"/></a:xfrm>` +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>' +
    `<a:solidFill>${colorXml(item.color, item.opacity)}</a:solidFill>` +
    '<a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody></p:sp>'
  );
}

function pathShape(ids: ShapeIds, item: Extract<SeqPlanItem, { kind: 'path' }>): string {
  if (item.points.length < 2) {
    return '';
  }
  const id = ids.next;
  ids.next += 1;
  const xs = item.points.map((point) => point[0]);
  const ys = item.points.map((point) => point[1]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const maxX = Math.max(...xs);
  const maxY = Math.max(...ys);
  const width = Math.max(0.01, maxX - minX);
  const height = Math.max(0.01, maxY - minY);
  const wEmu = Math.max(1, emu(width));
  const hEmu = Math.max(1, emu(height));
  const segments = item.points
    .map(([x, y], index) => {
      const px = Math.round(((x - minX) / width) * wEmu);
      const py = Math.round(((y - minY) / height) * hEmu);
      return `<${index === 0 ? 'a:moveTo' : 'a:lnTo'}><a:pt x="${px}" y="${py}"/></${
        index === 0 ? 'a:moveTo' : 'a:lnTo'
      }>`;
    })
    .join('');
  const close = item.closed ? '<a:close/>' : '';
  const fill =
    item.fill === undefined
      ? '<a:noFill/>'
      : `<a:solidFill>${colorXml(item.fill, item.fillOpacity)}</a:solidFill>`;
  const line =
    item.stroke === undefined || item.strokeWidth === undefined
      ? '<a:ln><a:noFill/></a:ln>'
      : `<a:ln w="${emu(item.strokeWidth)}" cap="${
          item.cap === 'round' ? 'rnd' : 'flat'
        }"><a:solidFill>${colorXml(item.stroke, item.strokeOpacity)}</a:solidFill><a:prstDash val="${
          item.dash === 'dash' ? 'dash' : 'solid'
        }"/></a:ln>`;
  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Path ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr><a:xfrm><a:off x="${emu(minX)}" y="${emu(minY)}"/><a:ext cx="${wEmu}" cy="${hEmu}"/></a:xfrm>` +
    `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="l" t="t" r="r" b="b"/>` +
    `<a:pathLst><a:path w="${wEmu}" h="${hEmu}">${segments}${close}</a:path></a:pathLst></a:custGeom>` +
    `${fill}${line}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody></p:sp>`
  );
}

/** 把一组形状 XML 包成单页 slide */
function wrapSlide(shapes: string): string {
  return (
    `<p:sld ${NS}><p:cSld><p:spTree>` +
    '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
    '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/>' +
    '<a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' +
    shapes +
    '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>'
  );
}

function slideXml(plan: SeqPlan, pageIndex: number): string {
  const page = plan.pages[pageIndex];
  const ids: ShapeIds = { next: 2 };
  const shapes = page.items
    .map((item) => {
      if (item.kind === 'text') {
        return textShape(ids, item);
      }
      if (item.kind === 'rect') {
        return rectShape(ids, item);
      }
      if (item.kind === 'line') {
        return lineShape(ids, item);
      }
      return pathShape(ids, item);
    })
    .join('');

  return wrapSlide(shapes);
}

function themeXml(): string {
  return (
    '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Office">' +
    '<a:themeElements><a:clrScheme name="Office">' +
    '<a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1>' +
    '<a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>' +
    '<a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2>' +
    '<a:accent1><a:srgbClr val="4472C4"/></a:accent1><a:accent2><a:srgbClr val="ED7D31"/></a:accent2>' +
    '<a:accent3><a:srgbClr val="A5A5A5"/></a:accent3><a:accent4><a:srgbClr val="FFC000"/></a:accent4>' +
    '<a:accent5><a:srgbClr val="5B9BD5"/></a:accent5><a:accent6><a:srgbClr val="70AD47"/></a:accent6>' +
    '<a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink>' +
    '</a:clrScheme><a:fontScheme name="Office">' +
    '<a:majorFont><a:latin typeface="Calibri Light"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>' +
    '<a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont>' +
    '</a:fontScheme><a:fmtScheme name="Office">' +
    '<a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill>' +
    '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>' +
    '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>' +
    '<a:lnStyleLst><a:ln w="6350" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/><a:miter lim="800000"/></a:ln>' +
    '<a:ln w="12700" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/><a:miter lim="800000"/></a:ln>' +
    '<a:ln w="19050" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/><a:miter lim="800000"/></a:ln></a:lnStyleLst>' +
    '<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle>' +
    '<a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>' +
    '<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill>' +
    '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>' +
    '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>' +
    '</a:fmtScheme></a:themeElements></a:theme>'
  );
}

export function buildSequencePptx(plan: SeqPlan): Uint8Array {
  return buildDeck(plan.pages.map((_, index) => slideXml(plan, index)));
}

/**
 * 单页 PPTX：形状 XML 已由调用方生成（图谱导出用，全部是原生矢量形状）。
 * 画布固定 16:9，不引入任何图片。
 */
export function buildSingleSlidePptx(shapes: string): Uint8Array {
  return buildDeck([wrapSlide(shapes)]);
}

function buildDeck(slides: string[]): Uint8Array {
  const entries: ZipEntry[] = [];
  const slideCount = slides.length;

  const contentTypes =
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>' +
    '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>' +
    '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>' +
    '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>' +
    Array.from(
      { length: slideCount },
      (_, index) =>
        `<Override PartName="/ppt/slides/slide${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`,
    ).join('') +
    '</Types>';

  const rootRels =
    `<Relationships ${REL_NS}><Relationship Id="rId1" Type="${REL_OFFICE}/officeDocument" Target="ppt/presentation.xml"/></Relationships>`;

  const master =
    `<p:sldMaster ${NS}><p:cSld>${emptyTree()}</p:cSld>` +
    '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>' +
    '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>';

  const masterRels =
    `<Relationships ${REL_NS}>` +
    `<Relationship Id="rId1" Type="${REL_OFFICE}/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>` +
    `<Relationship Id="rId2" Type="${REL_OFFICE}/theme" Target="../theme/theme1.xml"/>` +
    '</Relationships>';

  const layoutXml =
    `<p:sldLayout ${NS} type="blank" preserve="1"><p:cSld name="Blank">${emptyTree()}</p:cSld>` +
    '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>';

  const layoutRels =
    `<Relationships ${REL_NS}><Relationship Id="rId1" Type="${REL_OFFICE}/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>`;

  const presRels =
    `<Relationships ${REL_NS}>` +
    `<Relationship Id="rId1" Type="${REL_OFFICE}/slideMaster" Target="slideMasters/slideMaster1.xml"/>` +
    Array.from(
      { length: slideCount },
      (_, index) =>
        `<Relationship Id="rId${index + 2}" Type="${REL_OFFICE}/slide" Target="slides/slide${index + 1}.xml"/>`,
    ).join('') +
    `<Relationship Id="rId${slideCount + 2}" Type="${REL_OFFICE}/theme" Target="theme/theme1.xml"/>` +
    '</Relationships>';

  const presentation =
    `<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>` +
    '<p:sldIdLst>' +
    Array.from(
      { length: slideCount },
      (_, index) => `<p:sldId id="${256 + index}" r:id="rId${index + 2}"/>`,
    ).join('') +
    '</p:sldIdLst>' +
    `<p:sldSz cx="${SLIDE_W}" cy="${SLIDE_H}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`;

  entries.push({ name: '[Content_Types].xml', data: xml(contentTypes) });
  entries.push({ name: '_rels/.rels', data: xml(rootRels) });
  entries.push({ name: 'ppt/presentation.xml', data: xml(presentation) });
  entries.push({ name: 'ppt/_rels/presentation.xml.rels', data: xml(presRels) });
  entries.push({ name: 'ppt/slideMasters/slideMaster1.xml', data: xml(master) });
  entries.push({
    name: 'ppt/slideMasters/_rels/slideMaster1.xml.rels',
    data: xml(masterRels),
  });
  entries.push({ name: 'ppt/slideLayouts/slideLayout1.xml', data: xml(layoutXml) });
  entries.push({
    name: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
    data: xml(layoutRels),
  });
  entries.push({ name: 'ppt/theme/theme1.xml', data: xml(themeXml()) });

  slides.forEach((slide, index) => {
    entries.push({
      name: `ppt/slides/slide${index + 1}.xml`,
      data: xml(slide),
    });
    entries.push({
      name: `ppt/slides/_rels/slide${index + 1}.xml.rels`,
      data: xml(
        `<Relationships ${REL_NS}><Relationship Id="rId1" Type="${REL_OFFICE}/slideLayout" Target="../slideLayouts/slideLayout1.xml"/></Relationships>`,
      ),
    });
  });

  return zipStore(entries);
}
