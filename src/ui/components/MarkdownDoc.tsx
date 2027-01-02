/**
 * 轻量 Markdown 渲染（帮助 / 更新日志用，零依赖）。
 *
 * 只支持文档里实际出现的语法：标题、段落、无序/有序列表、表格、代码块、
 * 引用、分隔线，以及行内 **粗体**、`代码`、[文字](#锚点)。
 * 锚点链接在文档内部滚动（用于「目录」）。
 */
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import SearchIcon from '@mui/icons-material/Search';
import Box from '@mui/material/Box';
import Dialog from '@mui/material/Dialog';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { memo, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';

import { gpT } from '../../i18n/gp';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';

type Block =
  | { kind: 'heading'; level: 1 | 2 | 3 | 4; text: string; id: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; ordered: boolean; items: Array<{ text: string; depth: number }> }
  | { kind: 'table'; header: string[]; rows: string[][] }
  | { kind: 'code'; code: string }
  | { kind: 'quote'; text: string }
  | { kind: 'hr' };

/** GitHub 风格锚点：去掉标点、空格转 -（中文保留） */
function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[`*_~]/g, '')
    .replace(/[.。：:，,、/\\()（）[\]【】「」“”"'’‘!?！？…·]/g, '')
    .replace(/\s+/g, '-');
}

/** 解析成块（贪婪、够用即可；不做完整 CommonMark） */
function parseMarkdown(markdown: string): Block[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];
  let i = 0;

  const isTableRow = (line: string): boolean => /^\s*\|.*\|\s*$/.test(line);
  const isTableSep = (line: string): boolean =>
    /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(line) && line.includes('-');
  const splitRow = (line: string): string[] =>
    line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());

  while (i < lines.length) {
    const raw = lines[i];
    const line = raw.trim();

    if (line.length === 0) {
      i += 1;
      continue;
    }

    // 代码块
    if (line.startsWith('```')) {
      const code: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        code.push(lines[i]);
        i += 1;
      }
      i += 1;
      blocks.push({ kind: 'code', code: code.join('\n') });
      continue;
    }

    // 分隔线
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
      blocks.push({ kind: 'hr' });
      i += 1;
      continue;
    }

    // 标题
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading !== null) {
      const level = Math.min(4, heading[1].length) as 1 | 2 | 3 | 4;
      const text = heading[2].trim();
      blocks.push({ kind: 'heading', level, text, id: slugify(text) });
      i += 1;
      continue;
    }

    // 表格
    if (isTableRow(raw) && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const header = splitRow(raw);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && isTableRow(lines[i])) {
        rows.push(splitRow(lines[i]));
        i += 1;
      }
      blocks.push({ kind: 'table', header, rows });
      continue;
    }

    // 引用
    if (/^>\s?/.test(line)) {
      const quoted: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        quoted.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push({ kind: 'quote', text: quoted.join(' ') });
      continue;
    }

    // 列表
    const listMatch = (value: string): { ordered: boolean; text: string } | null => {
      const ul = /^([-*+])\s+(.*)$/.exec(value);
      if (ul !== null) {
        return { ordered: false, text: ul[2] };
      }
      const ol = /^(\d+)[.)]\s+(.*)$/.exec(value);
      if (ol !== null) {
        return { ordered: true, text: ol[2] };
      }
      return null;
    };
    const first = listMatch(line);
    if (first !== null) {
      const items: Array<{ text: string; depth: number }> = [];
      while (i < lines.length) {
        const currentRaw = lines[i];
        const current = listMatch(currentRaw.trim());
        if (current === null) {
          break;
        }
        const indent = currentRaw.length - currentRaw.trimStart().length;
        items.push({ text: current.text, depth: Math.min(2, Math.floor(indent / 2)) });
        i += 1;
      }
      blocks.push({ kind: 'list', ordered: first.ordered, items });
      continue;
    }

    // 段落（连续非空行）
    const paragraph: string[] = [line];
    i += 1;
    while (i < lines.length) {
      const next = lines[i].trim();
      if (
        next.length === 0 ||
        next.startsWith('#') ||
        next.startsWith('```') ||
        next.startsWith('|') ||
        next.startsWith('>') ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(next) ||
        listMatch(next) !== null
      ) {
        break;
      }
      paragraph.push(next);
      i += 1;
    }
    blocks.push({ kind: 'paragraph', text: paragraph.join(' ') });
  }
  return blocks;
}

/** 行内语法：**粗体** / `代码` / [文字](#锚点) */
function renderInline(text: string, linkColor: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  let match: RegExpExecArray | null = pattern.exec(text);
  let key = 0;
  while (match !== null) {
    if (match.index > last) {
      parts.push(text.slice(last, match.index));
    }
    const token = match[0];
    if (token.startsWith('**')) {
      parts.push(
        <Box key={key} component="strong" sx={{ fontWeight: 700 }}>
          {token.slice(2, -2)}
        </Box>,
      );
    } else if (token.startsWith('`')) {
      parts.push(
        <Box
          key={key}
          component="code"
          sx={{
            fontFamily: 'var(--gp-font-mono)',
            fontSize: '0.92em',
            px: 0.4,
            borderRadius: '4px',
            bgcolor: 'action.hover',
          }}
        >
          {token.slice(1, -1)}
        </Box>,
      );
    } else {
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (link !== null) {
        const label = link[1];
        const href = link[2];
        if (href.startsWith('#')) {
          const target = slugify(decodeURIComponent(href.slice(1)));
          parts.push(
            <Box
              key={key}
              component="span"
              role="link"
              tabIndex={0}
              data-anchor={target}
              sx={{ color: linkColor, cursor: 'pointer', textDecoration: 'underline' }}
            >
              {label}
            </Box>,
          );
        } else {
          parts.push(
            <Box key={key} component="span" sx={{ color: linkColor }}>
              {label}
            </Box>,
          );
        }
      } else {
        parts.push(token);
      }
    }
    last = match.index + token.length;
    key += 1;
    match = pattern.exec(text);
  }
  if (last < text.length) {
    parts.push(text.slice(last));
  }
  return parts;
}

export interface MarkdownDocProps {
  markdown: string;
}

/** Markdown 正文（自带浅色/深色适配） */
export function MarkdownDoc(props: MarkdownDocProps): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const blocks = useMemo(() => parseMarkdown(props.markdown), [props.markdown]);

  const handleClick = (event: MouseEvent<HTMLDivElement>): void => {
    const target = (event.target as HTMLElement).closest('[data-anchor]');
    if (target === null) {
      return;
    }
    const id = target.getAttribute('data-anchor');
    if (id === null) {
      return;
    }
    const node = rootRef.current?.querySelector(`[data-md-id="${id}"]`);
    node?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <Box
      ref={rootRef}
      onClick={handleClick}
      sx={{ fontSize: 13, lineHeight: 1.75, color: tokens.text.primary, maxWidth: 720, mx: 'auto' }}
    >
      {blocks.map((block, index) => {
        const key = `md-${index}`;
        switch (block.kind) {
          case 'heading': {
            if (block.level === 1) {
              return (
                <Typography
                  key={key}
                  data-md-id={block.id}
                  component="h1"
                  sx={{ fontSize: 21, fontWeight: 800, mt: 0.5, mb: 1.5, lineHeight: 1.35 }}
                >
                  {renderInline(block.text, tokens.primary)}
                </Typography>
              );
            }
            if (block.level === 2) {
              return (
                <Typography
                  key={key}
                  data-md-id={block.id}
                  component="h2"
                  sx={{
                    fontSize: 17,
                    fontWeight: 800,
                    mt: 2.5,
                    mb: 1,
                    pt: 1.25,
                    borderTop: `1px solid ${tokens.border}`,
                    lineHeight: 1.4,
                  }}
                >
                  {renderInline(block.text, tokens.primary)}
                </Typography>
              );
            }
            return (
              <Typography
                key={key}
                data-md-id={block.id}
                component="h3"
                sx={{ fontSize: block.level === 3 ? 14.5 : 13.5, fontWeight: 700, mt: 1.75, mb: 0.5 }}
              >
                {renderInline(block.text, tokens.primary)}
              </Typography>
            );
          }
          case 'paragraph':
            return (
              <Typography key={key} component="p" sx={{ fontSize: 13, lineHeight: 1.8, my: 0.75 }}>
                {renderInline(block.text, tokens.primary)}
              </Typography>
            );
          case 'list': {
            const Tag = block.ordered ? 'ol' : 'ul';
            return (
              <Box
                key={key}
                component={Tag}
                sx={{
                  pl: 2.5,
                  my: 0.75,
                  '& li': { fontSize: 13, lineHeight: 1.75, my: 0.3 },
                }}
              >
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex} style={{ marginLeft: item.depth * 14 }}>
                    {renderInline(item.text, tokens.primary)}
                  </li>
                ))}
              </Box>
            );
          }
          case 'quote':
            return (
              <Box
                key={key}
                sx={{
                  borderLeft: `3px solid ${tokens.primary}`,
                  pl: 1.5,
                  my: 1,
                  color: tokens.text.secondary,
                  fontSize: 12.5,
                  lineHeight: 1.75,
                }}
              >
                {renderInline(block.text, tokens.primary)}
              </Box>
            );
          case 'code':
            return (
              <Box
                key={key}
                component="pre"
                sx={{
                  fontFamily: 'var(--gp-font-mono)',
                  fontSize: 11.5,
                  lineHeight: 1.6,
                  bgcolor: tokens.bg.surfaceAlt,
                  border: `1px solid ${tokens.border}`,
                  borderRadius: '8px',
                  p: 1.25,
                  my: 1,
                  overflowX: 'auto',
                  whiteSpace: 'pre',
                }}
              >
                {block.code}
              </Box>
            );
          case 'table':
            return (
              <Box key={key} sx={{ overflowX: 'auto', my: 1 }}>
                <Box
                  component="table"
                  sx={{
                    borderCollapse: 'collapse',
                    width: '100%',
                    fontSize: 12,
                    '& th, & td': {
                      border: `1px solid ${tokens.border}`,
                      px: 1,
                      py: 0.6,
                      textAlign: 'left',
                      verticalAlign: 'top',
                      lineHeight: 1.6,
                      // 中文按词换行：短列（如「系统」）不会被拆成一字一行
                      wordBreak: 'keep-all',
                    },
                    '& th': { bgcolor: tokens.bg.surfaceAlt, fontWeight: 700, whiteSpace: 'nowrap' },
                  }}
                >
                  <thead>
                    <tr>
                      {block.header.map((cell, cellIndex) => (
                        <th key={cellIndex}>{renderInline(cell, tokens.primary)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, rowIndex) => (
                      <tr key={rowIndex}>
                        {row.map((cell, cellIndex) => (
                          <td key={cellIndex}>{renderInline(cell, tokens.primary)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </Box>
              </Box>
            );
          case 'hr':
          default:
            return <Box key={key} component="hr" sx={{ border: 0, borderTop: `1px solid ${tokens.border}`, my: 2 }} />;
        }
      })}
    </Box>
  );
}

export interface MarkdownPageProps {
  open: boolean;
  title: string;
  subtitle?: string;
  markdown: string;
  onClose: () => void;
  /** 显示搜索框（更新日志 / 使用说明条目较多时使用） */
  searchable?: boolean;
  /** 搜索框占位文字；不传时用通用「搜索文档」 */
  searchPlaceholder?: string;
}

/** 高亮匹配用的是原生 <mark>，MarkdownDoc 本身不重渲染（memo）才能保住标记 */
const StaticDoc = memo(MarkdownDoc);

/** 全屏 Markdown 阅读页（设置 → 使用说明 / 更新日志） */
export function MarkdownPage(props: MarkdownPageProps): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState(0);
  const [current, setCurrent] = useState(-1);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const searching = props.searchable === true && query.trim().length > 0;

  // 搜索只做标记，不过滤内容：在渲染后的 DOM 上把命中词包成 <mark>
  useEffect(() => {
    const root = scrollRef.current;
    if (root === null) {
      return;
    }
    root.querySelectorAll('mark[data-gp-hit]').forEach((mark) => {
      const parent = mark.parentNode;
      if (parent === null) {
        return;
      }
      parent.replaceChild(document.createTextNode(mark.textContent ?? ''), mark);
      parent.normalize();
    });
    setHits(0);
    setCurrent(-1);
    const needle = query.trim().toLowerCase();
    if (needle === '') {
      return;
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const targets: Text[] = [];
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const value = node.nodeValue ?? '';
      if (value.toLowerCase().includes(needle)) {
        targets.push(node as Text);
      }
    }
    let index = 0;
    for (const node of targets) {
      const value = node.nodeValue ?? '';
      const lower = value.toLowerCase();
      const frag = document.createDocumentFragment();
      let cursor = 0;
      let at = lower.indexOf(needle);
      while (at !== -1) {
        if (at > cursor) {
          frag.appendChild(document.createTextNode(value.slice(cursor, at)));
        }
        const mark = document.createElement('mark');
        mark.setAttribute('data-gp-hit', String(index));
        mark.textContent = value.slice(at, at + needle.length);
        mark.style.cssText = 'background:#ffe58a;color:inherit;border-radius:2px;padding:0 1px;';
        frag.appendChild(mark);
        index += 1;
        cursor = at + needle.length;
        at = lower.indexOf(needle, cursor);
      }
      if (cursor < value.length) {
        frag.appendChild(document.createTextNode(value.slice(cursor)));
      }
      node.parentNode?.replaceChild(frag, node);
    }
    setHits(index);
    if (index > 0) {
      setCurrent(0);
    }
  }, [query, props.markdown, props.open]);

  // 跳到第 target 个命中（循环），并给它加个框
  const jump = (target: number): void => {
    const root = scrollRef.current;
    if (root === null || hits === 0) {
      return;
    }
    const next = ((target % hits) + hits) % hits;
    const marks = root.querySelectorAll('mark[data-gp-hit]');
    marks.forEach((mark, i) => {
      const el = mark as HTMLElement;
      el.style.outline = i === next ? '2px solid #ff8f00' : 'none';
      if (i === next) {
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    });
    setCurrent(next);
  };

  return (
    <Dialog
      fullScreen
      open={props.open}
      onClose={props.onClose}
      PaperProps={{ sx: { bgcolor: tokens.bg.canvas, backgroundImage: 'none' } }}
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        <Box
          sx={{
            flex: '0 0 auto',
            display: 'flex',
            alignItems: 'center',
            gap: 0.5,
            minHeight: 56,
            px: 0.5,
            bgcolor: tokens.bg.surface,
            borderBottom: `1px solid ${tokens.border}`,
            paddingTop: 'var(--gp-safe-top)',
          }}
        >
          <IconButton aria-label="back" onClick={props.onClose} sx={{ flex: '0 0 auto' }}>
            <ArrowBackIcon />
          </IconButton>
          <Box sx={{ flex: '1 1 auto', minWidth: 0, display: 'flex', flexDirection: 'column' }}>
            <Typography sx={{ fontSize: 16, fontWeight: 700 }} noWrap>
              {props.title}
            </Typography>
            {props.subtitle !== undefined && (
              <Typography sx={{ fontSize: 11, color: tokens.text.secondary }} noWrap>
                {props.subtitle}
              </Typography>
            )}
          </Box>
        </Box>
        {props.searchable === true && (
          <Box
            sx={{
              flex: '0 0 auto',
              px: 1.5,
              py: 0.75,
              bgcolor: tokens.bg.surface,
              borderBottom: `1px solid ${tokens.border}`,
            }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
              <TextField
                fullWidth
                size="small"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={
                  props.searchPlaceholder ?? gpT('gp.doc.search', '搜索文档', 'Search document')
                }
                inputProps={{
                  'aria-label':
                    props.searchPlaceholder ?? gpT('gp.doc.search', '搜索文档', 'Search document'),
                }}
                InputProps={{
                  startAdornment: (
                    <InputAdornment position="start">
                      <SearchIcon fontSize="small" />
                    </InputAdornment>
                  ),
                }}
              />
              <IconButton
                size="small"
                aria-label={gpT('gp.doc.prev', '上一个', 'Previous')}
                disabled={hits === 0}
                onClick={() => jump(current - 1)}
              >
                <ArrowBackIcon fontSize="small" sx={{ transform: 'rotate(90deg)' }} />
              </IconButton>
              <IconButton
                size="small"
                aria-label={gpT('gp.doc.next', '下一个', 'Next')}
                disabled={hits === 0}
                onClick={() => jump(current + 1)}
              >
                <ArrowBackIcon fontSize="small" sx={{ transform: 'rotate(-90deg)' }} />
              </IconButton>
            </Box>
            {searching && (
              <Typography sx={{ mt: 0.5, fontSize: 11, color: tokens.text.secondary }}>
                {hits === 0
                  ? gpT('gp.changelog.noMatch', '未找到匹配内容', 'No match')
                  : gpT(
                      'gp.doc.hitCount',
                      `第 ${current + 1} / ${hits} 处匹配`,
                      `${current + 1} / ${hits} match`,
                    )}
              </Typography>
            )}
          </Box>
        )}
        <Box ref={scrollRef} sx={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', px: 2, py: 1.5, pb: 4 }}>
          <StaticDoc markdown={props.markdown} />
        </Box>
      </Box>
    </Dialog>
  );
}

export default MarkdownDoc;
