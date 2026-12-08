/**
 * 氨基酸编码表页（用户第 3 条补充需求）。
 *
 * 纯参考表，不依赖文档：20 种天然氨基酸的单字母 / 三字母 / 中英文名 /
 * DNA 密码子 / 分子量 / 残基分子量 / 等电点，底部附终止密码子说明。
 * 数据在 data/aminoAcids.ts，本页只负责展示。
 */
import Box from '@mui/material/Box';
import Dialog from '@mui/material/Dialog';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import CloseIcon from '@mui/icons-material/Close';
import SearchIcon from '@mui/icons-material/Search';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import { type CSSProperties, useMemo, useState } from 'react';

import {
  AMINO_ACIDS,
  AA_CAS,
  AA_CATEGORY_BG,
  AA_CATEGORY_CN,
  AA_CATEGORY_EN,
} from '../../data/aminoAcids';
import { gpT } from '../../i18n/gp';
import { useDocStore } from '../../store/docStore';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { AminoAcidStructure } from '../aminoAcid/AminoAcidStructure';
import { gpPalette } from '../gp/gp';
import TopBar from '../components/TopBar';

/** chip / 标签上的深色文字（所有浅色底通用） */
const CHIP_TEXT = '#1F2937';

/** 分子式下标：C3H7NO2 → C₃H₇NO₂（元素符号原样，数字转下标） */
function FormulaText({ formula }: { formula: string }): JSX.Element {
  const tokens = formula.match(/[A-Z][a-z]?|\d+/g) ?? [];
  return (
    <>
      {tokens.map((token, index) =>
        /^\d+$/.test(token) ? (
          <Box key={index} component="sub" sx={{ fontSize: '0.72em', lineHeight: 0 }}>
            {token}
          </Box>
        ) : (
          <Box key={index} component="span">
            {token}
          </Box>
        ),
      )}
    </>
  );
}

/** 氨基酸编码表 */
export function AminoAcidTablePage(): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const p = gpPalette(resolvedMode);
  // 订阅语言，切换语言时重渲染（gpT 不新增字典 key）
  const language = useUiStore((s) => s.language);
  const T = (key: string, zh: string, en: string): string => gpT(key, zh, en);

  const doc = useDocStore((s) => s.current);
  const back = useUiStore((s) => s.back);
  /** 当前打开的氨基酸化学结构（null = 关闭） */
  const [structureAa, setStructureAa] = useState<string | null>(null);
  const structureInfo = AMINO_ACIDS.find((item) => item.aa === structureAa) ?? null;
  /** 搜索词：可匹配单字母 / 三字母 / 中英文名 / 密码子 / 类别 / 分子式 / CAS / 数值 */
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (keyword === '') {
      return AMINO_ACIDS;
    }
    return AMINO_ACIDS.filter((info) => {
      const cas = AA_CAS[info.aa] ?? '';
      const codons = info.codons.join(' ');
      const haystack = [
        info.aa,
        info.aa3,
        info.cn,
        info.en,
        codons,
        codons.replace(/T/g, 'U'),
        AA_CATEGORY_CN[info.category],
        info.category,
        info.formula,
        cas,
        info.mw.toFixed(2),
        info.residueMw.toFixed(2),
        info.pi.toFixed(2),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(keyword);
    });
  }, [query]);

  const numStyle: CSSProperties = {
    fontFamily: 'var(--gp-font-mono)',
    fontVariantNumeric: 'tabular-nums',
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', bgcolor: p.canvas, color: p.text }}>
      <TopBar
        title={T('gp.aacode.title', '氨基酸编码表', 'Amino Acid Code Table')}
        subtitle={doc?.name ?? T('gp.aacode.subtitle.default', '20 种天然氨基酸', '20 standard amino acids')}
        onBack={() => void back()}
      />

      {/* 搜索：名称、缩写、密码子、类别、CAS、分子式、分子量、pI 均可匹配 */}
      <Box sx={{ px: 2, pt: 1.2 }}>
        <TextField
          size="small"
          fullWidth
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={T(
            'gp.aacode.search',
            '搜索名称、缩写、密码子、CAS…',
            'Search name, code, codon, CAS…',
          )}
          inputProps={{ 'aria-label': T('gp.aacode.search', '搜索氨基酸', 'Search amino acids') }}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon sx={{ fontSize: 18, color: p.sub }} />
              </InputAdornment>
            ),
            endAdornment:
              query === '' ? null : (
                <InputAdornment position="end">
                  <IconButton
                    size="small"
                    aria-label={T('gp.aacode.searchClear', '清空搜索', 'Clear search')}
                    onClick={() => setQuery('')}
                    edge="end"
                  >
                    <CloseIcon sx={{ fontSize: 16 }} />
                  </IconButton>
                </InputAdornment>
              ),
          }}
          sx={{
            bgcolor: p.surface,
            borderRadius: '12px',
            '& .MuiOutlinedInput-root': { borderRadius: '12px', fontSize: 13 },
            '& .MuiOutlinedInput-notchedOutline': { borderColor: p.border },
          }}
        />
        <Box sx={{ display: 'flex', justifyContent: 'flex-end', mt: 0.5 }}>
          <Typography sx={{ fontSize: 10.5, color: p.sub }}>
            {query.trim() === ''
              ? T('gp.aacode.searchAll', '20 种天然氨基酸', '20 standard amino acids')
              : `${filtered.length} / ${AMINO_ACIDS.length}`}
          </Typography>
        </Box>
      </Box>

      <Box sx={{ flex: 1, overflowY: 'auto', p: 2, pt: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
        {filtered.map((info) => {
          const bg = AA_CATEGORY_BG[info.category];
          return (
            <Box
              key={info.aa}
              role="button"
              tabIndex={0}
              aria-label={language === 'zh' ? `${info.cn} ${info.en} ${info.aa3}` : `${info.en} ${info.aa3}`}
              onClick={() => setStructureAa(info.aa)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  setStructureAa(info.aa);
                }
              }}
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1.5,
                p: 1.4,
                bgcolor: p.surface,
                border: `1px solid ${p.border}`,
                borderRadius: '12px',
                cursor: 'pointer',
                '&:active': { bgcolor: p.blueSoft },
              }}
            >
              {/* 单字母 chip：类别浅色底 + 深色粗体字 */}
              <Box
                sx={{
                  flex: '0 0 auto',
                  width: 38,
                  height: 38,
                  borderRadius: '10px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  bgcolor: bg,
                  color: CHIP_TEXT,
                  fontWeight: 700,
                  fontSize: 18,
                  fontFamily: 'var(--gp-font-mono)',
                }}
              >
                {info.aa}
              </Box>

              {/* 名称 + 密码子 */}
              <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.8, flexWrap: 'wrap' }}>
                  <Typography component="span" sx={{ fontSize: 13.5, fontWeight: 700, color: p.text }}>
                    {language === 'zh' ? info.cn : info.en}
                  </Typography>
                  <Typography component="span" sx={{ fontSize: 12, color: p.sub }}>
                    {language === 'zh' ? `${info.en} · ${info.aa3}` : info.aa3}
                  </Typography>
                  <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.8 }}>
                    {/* 类别中文小标签（浅色底） */}
                    <Box
                      component="span"
                      sx={{
                        px: 0.8,
                        py: 0.15,
                        borderRadius: '6px',
                        bgcolor: bg,
                        color: CHIP_TEXT,
                        fontSize: 10.5,
                        fontWeight: 700,
                        lineHeight: 1.6,
                      }}
                    >
                      {language === 'zh' ? AA_CATEGORY_CN[info.category] : AA_CATEGORY_EN[info.category]}
                    </Box>
                    {/* 眼睛按钮：查看该氨基酸的化学结构 */}
                    <Box
                      component="button"
                      type="button"
                      aria-label={T('gp.aacode.structure', '查看化学结构', 'View chemical structure')}
                      title={T('gp.aacode.structure', '查看化学结构', 'View chemical structure')}
                      onClick={() => setStructureAa(info.aa)}
                      sx={{
                        width: 22,
                        height: 22,
                        p: 0,
                        borderRadius: '6px',
                        border: `1px solid ${p.border}`,
                        bgcolor: p.canvas,
                        color: p.sub,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                        flex: '0 0 auto',
                        '&:active': { bgcolor: p.blueSoft, color: p.blue },
                      }}
                    >
                      <VisibilityOutlinedIcon sx={{ fontSize: 14 }} />
                    </Box>
                  </Box>
                </Box>
                <Typography
                  sx={{
                    mt: 0.4,
                    fontSize: 11.5,
                    color: p.blue,
                    fontFamily: 'var(--gp-font-mono)',
                    wordBreak: 'break-all',
                    lineHeight: 1.6,
                  }}
                >
                  {info.codons.join(', ')}
                </Typography>
              </Box>

              {/* 数值列：右对齐 tabular-nums */}
              <Box sx={{ flex: '0 0 auto', display: 'flex', gap: 1.5, textAlign: 'right' }}>
                <Box>
                  <Typography sx={{ fontSize: 10, color: p.sub, whiteSpace: 'nowrap' }}>
                    {T('gp.aacode.mw', '分子量', 'MW')}
                  </Typography>
                  <Typography sx={{ ...numStyle, fontSize: 12.5, color: p.text }}>
                    {info.mw.toFixed(2)}
                  </Typography>
                </Box>
                <Box>
                  <Typography sx={{ fontSize: 10, color: p.sub, whiteSpace: 'nowrap' }}>
                    {T('gp.aacode.residue', '残基', 'Residue')}
                  </Typography>
                  <Typography sx={{ ...numStyle, fontSize: 12.5, color: p.text }}>
                    {info.residueMw.toFixed(2)}
                  </Typography>
                </Box>
                <Box>
                  <Typography sx={{ fontSize: 10, color: p.sub, whiteSpace: 'nowrap' }}>
                    {T('gp.aacode.pi', '等电点', 'pI')}
                  </Typography>
                  <Typography sx={{ ...numStyle, fontSize: 12.5, color: p.text }}>
                    {info.pi.toFixed(2)}
                  </Typography>
                </Box>
              </Box>
            </Box>
          );
        })}

        {filtered.length === 0 && (
          <Box
            sx={{
              p: 3,
              textAlign: 'center',
              color: p.sub,
              fontSize: 13,
              bgcolor: p.surface,
              border: `1px solid ${p.border}`,
              borderRadius: '12px',
            }}
          >
            {T(
              'gp.aacode.searchEmpty',
              '未找到匹配的氨基酸，试试名称、三字母缩写、密码子或 CAS 号。',
              'No amino acid matched. Try a name, three-letter code, codon or CAS number.',
            )}
          </Box>
        )}

        {/* 终止密码子说明卡 */}
        <Box
          sx={{
            p: 1.4,
            bgcolor: p.surface,
            border: `1px solid ${p.border}`,
            borderRadius: '12px',
            display: 'flex',
            alignItems: 'center',
            gap: 1,
          }}
        >
          <Typography sx={{ fontSize: 12.5, color: p.sub }}>
            {T('gp.aacode.stop', '终止密码子 Stop：', 'Stop codons: ')}
            <Box component="span" sx={{ fontFamily: 'var(--gp-font-mono)', color: p.text, fontWeight: 700 }}>
              TAA / TAG / TGA
            </Box>
            {T('gp.aacode.stopNote', '（不编码氨基酸）', ' (do not encode amino acids)')}
          </Typography>
        </Box>
      </Box>

      {/* 化学结构弹窗（ChemDraw ACS 1996 骨架式） */}
      <Dialog
        open={structureInfo !== null}
        onClose={() => setStructureAa(null)}
        maxWidth="xs"
        fullWidth
        PaperProps={{
          sx: {
            bgcolor: p.surface,
            color: p.text,
            borderRadius: '18px',
            backgroundImage: 'none',
            m: 2,
          },
        }}
      >
        {structureInfo !== null && (
          <>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.2, px: 2, pt: 1.6 }}>
              <Box
                sx={{
                  width: 30,
                  height: 30,
                  borderRadius: '9px',
                  flex: '0 0 auto',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  bgcolor: AA_CATEGORY_BG[structureInfo.category],
                  color: CHIP_TEXT,
                  fontWeight: 700,
                  fontSize: 15,
                  fontFamily: 'var(--gp-font-mono)',
                }}
              >
                {structureInfo.aa}
              </Box>
              <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
                <Typography sx={{ fontSize: 15, fontWeight: 700, color: p.text, lineHeight: 1.3 }}>
                  {language === 'zh' ? structureInfo.cn : structureInfo.en}
                </Typography>
                <Typography sx={{ fontSize: 11.5, color: p.sub }}>
                  {language === 'zh' ? `${structureInfo.en} · ${structureInfo.aa3}` : structureInfo.aa3}
                </Typography>
              </Box>
              <Box
                component="button"
                type="button"
                aria-label={T('gp.common.close', '关闭', 'Close')}
                onClick={() => setStructureAa(null)}
                sx={{
                  width: 28,
                  height: 28,
                  p: 0,
                  borderRadius: '8px',
                  border: 'none',
                  bgcolor: p.canvas,
                  color: p.sub,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <CloseIcon sx={{ fontSize: 17 }} />
              </Box>
            </Box>

            <Box
              sx={{
                mx: 2,
                mt: 1.4,
                px: 0.5,
                py: 0.5,
                borderRadius: '14px',
                border: `1px solid ${p.border}`,
                bgcolor: p.canvas,
              }}
            >
              <AminoAcidStructure
                aa={structureInfo.aa}
                color={p.text}
                halo={p.canvas}
                height={210}
                label={language === 'zh'
                  ? `${structureInfo.cn} ${structureInfo.en} 化学结构`
                  : `${structureInfo.en} chemical structure`}
              />
            </Box>

            <Box sx={{ px: 2, pt: 1.2, pb: 1.8 }}>
              {/* 密码子：标签 + 逐项 chip，避免与下方数值挤在一起 */}
              <Typography sx={{ fontSize: 10, color: p.sub }}>
                {T('gp.aacode.codons', '密码子 Codons', 'Codons')}
              </Typography>
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.6, mt: 0.5 }}>
                {structureInfo.codons.map((codon) => (
                  <Box
                    key={codon}
                    sx={{
                      px: 0.9,
                      py: 0.2,
                      borderRadius: '7px',
                      border: `1px solid ${p.border}`,
                      bgcolor: p.canvas,
                      color: p.blue,
                      fontFamily: 'var(--gp-font-mono)',
                      fontSize: 12.5,
                      fontWeight: 700,
                      letterSpacing: 0.6,
                    }}
                  >
                    {codon}
                  </Box>
                ))}
              </Box>
              <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, mt: 1 }}>
                <Typography sx={{ fontSize: 10, color: p.sub }}>
                  {T('gp.aacode.formula', '分子式', 'Formula')}
                </Typography>
                <Typography
                  component="span"
                  sx={{ ...numStyle, fontSize: 14.5, fontWeight: 700, color: p.text, letterSpacing: 0.3 }}
                >
                  <FormulaText formula={structureInfo.formula} />
                </Typography>
              </Box>
              <Box sx={{ display: 'flex', gap: 2.4, mt: 1, flexWrap: 'wrap' }}>
                <Box>
                  <Typography sx={{ fontSize: 10, color: p.sub }}>
                    {T('gp.aacode.cas', 'CAS 号', 'CAS')}
                  </Typography>
                  <Typography sx={{ ...numStyle, fontSize: 12.5, color: p.text }}>
                    {AA_CAS[structureInfo.aa] ?? '—'}
                  </Typography>
                </Box>
                {[
                  [T('gp.aacode.mw', '分子量', 'MW'), structureInfo.mw.toFixed(2)],
                  [T('gp.aacode.residue', '残基', 'Residue'), structureInfo.residueMw.toFixed(2)],
                  [T('gp.aacode.pi', '等电点', 'pI'), structureInfo.pi.toFixed(2)],
                ].map(([label, value]) => (
                  <Box key={label}>
                    <Typography sx={{ fontSize: 10, color: p.sub }}>{label}</Typography>
                    <Typography sx={{ ...numStyle, fontSize: 12.5, color: p.text }}>{value}</Typography>
                  </Box>
                ))}
              </Box>
            </Box>
          </>
        )}
      </Dialog>
    </Box>
  );
}

export default AminoAcidTablePage;
