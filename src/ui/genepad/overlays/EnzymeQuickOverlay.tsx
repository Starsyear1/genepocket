/**
 * 单击酶名的就近信息卡（GenePad 式，用户第 5 条）。
 *
 * 内容：
 *   - 红色粗体酶名（16px）+ 右侧灰字「N 个位点」（N = 当前文档该酶精确位点数）
 *   - 「识别序列」字段卡：识别序列按 f5 偏移插入切点符号 ˆ；平末端 /
 *     5'/3' 突出端 N bp 文案复用 enzymeMeta.overhangLabel
 *   - 按钮行：「详情」→ 酶详情全屏浮层；「定位」→ focusBase 位点中心并切回序列页
 */
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Typography from '@mui/material/Typography';
import { useMemo } from 'react';

import { getEnzyme } from '../../../data/enzymes';
import { overhangLabel } from '../../../data/enzymeMeta';
import { gpT } from '../../../i18n/gp';
import { useAnalysisStore } from '../../../store/analysisStore';
import type { GpEnzymeSiteRef } from '../../../store/gpOverlayStore';
import { closeOverlay, jumpToBase, openOverlay } from './actions';
import { OverlayFrame, softSx, useGpPalette } from './ui';

export interface EnzymeQuickOverlayProps {
  /** 触发点 viewport 坐标 */
  anchor: { x: number; y: number } | null;
  enzymeName: string;
  /** 具体位点（「定位」优先用；缺省回退到该酶第一个位点） */
  enzymeSite: GpEnzymeSiteRef | null;
}

/**
 * 按正链切口偏移（f5，相对识别序列起点）在识别序列里插入切点符号 ˆ。
 * 负偏移先补等长占位再插入；偏移超出识别序列长度（IIS）时在末尾补占位。
 * 如 NcoI（CCATGG，f5 = 1）→ `CˆCATGG`。
 */
function siteWithCutMark(site: string, cutTop: number): string {
  if (cutTop >= 0 && cutTop <= site.length) {
    return `${site.slice(0, cutTop)}ˆ${site.slice(cutTop)}`;
  }
  if (cutTop < 0) {
    return `${'-'.repeat(-cutTop)}ˆ${site}`;
  }
  return `${site}ˆ${'-'.repeat(cutTop - site.length)}`;
}

/** 单击酶信息卡 */
export function EnzymeQuickOverlay(props: EnzymeQuickOverlayProps): JSX.Element {
  const p = useGpPalette();
  const enzyme = getEnzyme(props.enzymeName);

  /** N = 当前文档该酶的精确位点数（siteTotals 与 findEnzymeSitesDetailed 同源） */
  const siteTotal = useAnalysisStore((s) =>
    props.enzymeName === ''
      ? 0
      : (s.siteTotals[props.enzymeName] ?? s.sitesByEnzyme[props.enzymeName]?.length ?? 0),
  );

  /** 「定位」兜底：该酶在当前文档的第一个位点 */
  const fallbackSite = useAnalysisStore((s) => s.sitesByEnzyme[props.enzymeName]?.[0] ?? null);

  /** 识别序列 + 切点符号 */
  const displaySite = useMemo(
    () => (enzyme === undefined ? '' : siteWithCutMark(enzyme.site, enzyme.cutTop)),
    [enzyme],
  );

  /** 末端类型：平末端 / 5' 突出端 N bp / 3' 突出端 N bp */
  const endLabel = useMemo(() => {
    if (enzyme === undefined) {
      return '';
    }
    return enzyme.overhang === 0
      ? overhangLabel(0)
      : `${overhangLabel(enzyme.overhang)} ${Math.abs(enzyme.overhang)} bp`;
  }, [enzyme]);

  /** 「定位」：focusBase 站位点中心 + 切回序列页 */
  const handleLocate = (): void => {
    const site = props.enzymeSite;
    if (site !== null) {
      jumpToBase(Math.floor((site.start + site.end) / 2));
      return;
    }
    if (fallbackSite !== null) {
      jumpToBase(Math.floor((fallbackSite.siteStart + fallbackSite.siteEnd) / 2));
      return;
    }
    closeOverlay();
  };

  const ghostButtonSx = {
    flex: 1,
    minHeight: 38,
    borderRadius: '10px',
    border: `1px solid ${p.border}`,
    bgcolor: p.surface,
    color: p.text,
    fontSize: 13,
    fontWeight: 600,
  } as const;

  return (
    <OverlayFrame
      kind="anchor"
      anchor={props.anchor}
      width={248}
      blocking={false}
      onClose={closeOverlay}
    >
      <Box>
        {/* 酶名 + 位点数 */}
        <Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 1 }}>
          <Typography sx={{ fontSize: 16, fontWeight: 700, color: p.red }}>
            {props.enzymeName}
          </Typography>
          <Typography sx={{ fontSize: 12, color: p.sub, whiteSpace: 'nowrap' }}>
            {`${siteTotal} ${gpT('gp.enzdisp.sitesUnit', '个位点', 'sites')}`}
          </Typography>
        </Box>

        {/* 识别序列字段卡 */}
        {enzyme !== undefined && (
          <Box sx={{ ...softSx(p), px: 1.25, py: 1, mt: 1.25 }}>
            <Typography sx={{ fontSize: 11, color: p.sub, mb: 0.5 }}>
              {gpT('gp.enzdisp.recognition', '识别序列', 'Recognition site')}
            </Typography>
            <Typography
              sx={{
                fontSize: 14,
                fontWeight: 600,
                color: p.text,
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                letterSpacing: 1,
                wordBreak: 'break-all',
              }}
            >
              {displaySite}
            </Typography>
            <Typography sx={{ fontSize: 11, color: p.sub, mt: 0.5 }}>{endLabel}</Typography>
          </Box>
        )}

        {/* 按钮行 */}
        <Box sx={{ display: 'flex', gap: 1, mt: 1.5 }}>
          <ButtonBase
            onClick={() =>
              openOverlay('enzyme', {
                enzymeName: props.enzymeName,
                enzymeSite: props.enzymeSite,
              })
            }
            sx={ghostButtonSx}
          >
            {gpT('gp.enzdisp.detail', '详情', 'Details')}
          </ButtonBase>
          <ButtonBase onClick={handleLocate} sx={ghostButtonSx}>
            {gpT('gp.enzdisp.locate', '定位', 'Locate')}
          </ButtonBase>
        </Box>
      </Box>
    </OverlayFrame>
  );
}

export default EnzymeQuickOverlay;
