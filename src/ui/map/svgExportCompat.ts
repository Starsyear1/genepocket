/**
 * SVG 导出兼容处理。
 *
 * 图谱里的特征 / 引物名字用 `<textPath>` 沿弧线排布，浏览器显示正常，
 * 但 Office / WPS / 部分系统看图工具不识别 textPath，打开导出文件时
 * 弧线上的文字会整段消失。
 *
 * 这里在导出前把每个 textPath 拆成逐字 `<text>`：按原路径等距取点、
 * 沿切线旋转，视觉与原弧线文字一致；拆出来的都是普通文本节点，
 * 任何 SVG 查看器都能显示，插入 Office 后也能逐字选中编辑。
 */
const SVG_NS = 'http://www.w3.org/2000/svg';

function textPathHref(textPath: Element): string | null {
  const value = textPath.getAttribute('href') ?? textPath.getAttribute('xlink:href');
  if (value === null || !value.startsWith('#')) {
    return null;
  }
  return value.slice(1);
}

/**
 * 把 source 中的弧线文字在 clone 里展开成普通文本（source 用于量路径与字体）。
 * fontFamily 传入时按该字体量宽（导出统一为 Arial，避免系统字体差异导致字距不一致）。
 */
export function flattenTextPaths(
  source: SVGSVGElement,
  clone: SVGSVGElement,
  fontFamily?: string,
  keepTextPaint = false,
): void {
  const sourceTexts = Array.from(source.querySelectorAll('text')).filter(
    (node) => node.querySelector('textPath') !== null,
  );
  const cloneTexts = Array.from(clone.querySelectorAll('text')).filter(
    (node) => node.querySelector('textPath') !== null,
  );
  if (sourceTexts.length === 0 || sourceTexts.length !== cloneTexts.length) {
    return;
  }

  const view = source.ownerDocument.defaultView;
  if (view === null) {
    return;
  }
  const context = view.document.createElement('canvas').getContext('2d');
  if (context === null) {
    return;
  }

  for (let index = 0; index < sourceTexts.length; index += 1) {
    const sourceText = sourceTexts[index];
    const cloneText = cloneTexts[index];
    const sourcePath = sourceText.querySelector('textPath');
    const clonePath = cloneText.querySelector('textPath');
    if (sourcePath === null || clonePath === null) {
      continue;
    }
    const id = textPathHref(sourcePath);
    if (id === null) {
      continue;
    }
    const geometry = source.ownerDocument.getElementById(id);
    if (!(geometry instanceof SVGPathElement)) {
      continue;
    }
    const content = sourcePath.textContent ?? '';
    if (content === '') {
      continue;
    }

    const length = geometry.getTotalLength();
    const style = view.getComputedStyle(sourceText);
    const fontSize = Number.parseFloat(style.fontSize) || 9;
    const fontWeight = style.fontWeight || '400';
    const measureFamily = fontFamily ?? style.fontFamily ?? 'sans-serif';
    context.font = `${fontWeight} ${fontSize}px ${measureFamily}`;
    const widths = Array.from(content, (char) => context.measureText(char).width);
    const total = widths.reduce((sum, width) => sum + width, 0);

    const anchor = sourcePath.getAttribute('text-anchor') ?? sourceText.getAttribute('text-anchor') ?? 'start';
    const offsetRaw = sourcePath.getAttribute('startOffset') ?? '0';
    let start = offsetRaw.endsWith('%')
      ? (Number.parseFloat(offsetRaw) / 100) * length
      : Number.parseFloat(offsetRaw) || 0;
    if (anchor === 'middle') {
      start -= total / 2;
    } else if (anchor === 'end') {
      start -= total;
    }

    const parent = cloneText.parentNode;
    if (parent === null) {
      continue;
    }

    let walked = 0;
    for (let charIndex = 0; charIndex < content.length; charIndex += 1) {
      const char = content[charIndex];
      const distance = Math.min(length, Math.max(0, start + walked + widths[charIndex] / 2));
      walked += widths[charIndex];
      const point = geometry.getPointAtLength(distance);
      const ahead = geometry.getPointAtLength(Math.min(length, distance + 0.6));
      const angle = (Math.atan2(ahead.y - point.y, ahead.x - point.x) * 180) / Math.PI;

      const text = clone.ownerDocument.createElementNS(SVG_NS, 'text');
      // 继承原 text 的字体 / 配色 / 透明度。
      // keepTextPaint=true（PDF 打印）保留白描边光晕：Chromium 支持 paint-order，
      // 打印出来与屏幕一致；SVG / Office 不支持 paint-order，必须去掉光晕。
      for (const attribute of Array.from(cloneText.attributes)) {
        if (
          !keepTextPaint &&
          (attribute.name === 'stroke' ||
            attribute.name === 'stroke-width' ||
            attribute.name === 'stroke-linejoin' ||
            attribute.name === 'style')
        ) {
          continue;
        }
        text.setAttribute(attribute.name, attribute.value);
      }
      text.removeAttribute('transform');
      text.setAttribute('x', point.x.toFixed(2));
      text.setAttribute('y', point.y.toFixed(2));
      text.setAttribute('text-anchor', 'middle');
      text.setAttribute('transform', `rotate(${angle.toFixed(2)} ${point.x.toFixed(2)} ${point.y.toFixed(2)})`);
      text.textContent = char;
      parent.insertBefore(text, cloneText);
    }
    parent.removeChild(cloneText);
  }
}

/** 给仍保留的 textPath 补 SVG 1.1 的 xlink:href（部分查看器只认这一种） */
export function addXlinkFallback(clone: SVGSVGElement): void {
  const xlink = 'http://www.w3.org/1999/xlink';
  clone.setAttributeNS('http://www.w3.org/2000/xmlns/', 'xmlns:xlink', xlink);
  clone.querySelectorAll('textPath[href]').forEach((node) => {
    const value = node.getAttribute('href');
    if (value !== null) {
      node.setAttributeNS(xlink, 'xlink:href', value);
    }
  });
}

/**
 * 去掉导出文本的描边光晕。
 *
 * 屏幕上的引物 / 酶名用「底色描边 + paint-order: stroke」做光晕，
 * Office 等查看器不支持 paint-order，会先填色再描边，
 * 2px 的白色描边直接把小字号字形盖掉，看起来就是文字消失。
 * 导出时只保留字色即可。
 */
export function stripTextHalo(clone: SVGSVGElement): void {
  clone.querySelectorAll('text').forEach((node) => {
    node.removeAttribute('stroke');
    node.removeAttribute('stroke-width');
    node.removeAttribute('stroke-linejoin');
    const style = node.getAttribute('style');
    if (style === null) {
      return;
    }
    const kept = style
      .split(';')
      .map((item) => item.trim())
      .filter(
        (item) =>
          item !== '' && !item.startsWith('paint-order') && !item.startsWith('cursor'),
      );
    if (kept.length === 0) {
      node.removeAttribute('style');
    } else {
      node.setAttribute('style', kept.join('; '));
    }
  });
}
