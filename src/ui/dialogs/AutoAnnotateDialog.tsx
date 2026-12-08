/**
 * 自动注释确认弹层。
 *
 * 列出扫描到的候选元件（按类别分组），用户勾选后一次性写入标注；
 * 默认全不选，提供全选 / 全不选 / 反选。
 */
import CloseIcon from '@mui/icons-material/Close';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Checkbox from '@mui/material/Checkbox';
import Dialog from '@mui/material/Dialog';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useState } from 'react';

import type { AnnotationCandidate } from '../../core/autoAnnotate';
import { formatRange } from '../../core/format';
import { FEATURE_LIB_CATEGORIES, featureLibCategoryMeta } from '../../data/featureLibrary';
import { gpT } from '../../i18n/gp';
import { featureColorFor } from '../../io/colorMap';
import { useAutoAnnotatePreviewStore } from '../../store/autoAnnotatePreviewStore';
import { useDocStore } from '../../store/docStore';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import type { Topology } from '../../types';

export interface AutoAnnotateDialogProps {
  open: boolean;
  candidates: readonly AnnotationCandidate[];
  seqLength: number;
  topology: Topology;
  onClose: () => void;
  onConfirm: (selected: AnnotationCandidate[]) => void;
}

function candidateKey(candidate: AnnotationCandidate): string {
  return `${candidate.entryId}|${candidate.strand}|${candidate.start}|${candidate.end}`;
}

export function AutoAnnotateDialog(props: AutoAnnotateDialogProps): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const language = useUiStore((state) => state.language);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  // 每次打开或候选变化时默认全不选
  useEffect(() => {
    setSelected(new Set());
  }, [props.open, props.candidates]);

  const grouped = useMemo(
    () =>
      FEATURE_LIB_CATEGORIES.map((category) => ({
        category,
        items: props.candidates.filter((candidate) => candidate.category === category.id),
      })).filter((group) => group.items.length > 0),
    [props.candidates],
  );

  const toggle = (candidate: AnnotationCandidate): void => {
    const key = candidateKey(candidate);
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  return (
    <Dialog open={props.open} onClose={props.onClose} fullWidth maxWidth="sm">
      <Box sx={{ display: 'flex', alignItems: 'flex-start', px: 2, pt: 1.5, pb: 1 }}>
        <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
          <Typography sx={{ fontSize: 17, fontWeight: 800 }}>
            {gpT('gp.auto.title', '自动注释', 'Auto-annotate')}
          </Typography>
          <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary, mt: 0.25 }}>
            {gpT(
              'gp.auto.subtitle',
              `找到 ${props.candidates.length} 个常见元件，勾选后写入标注`,
              `${props.candidates.length} common element(s) found. Select the ones to add.`,
            )}
          </Typography>
        </Box>
        <IconButton aria-label="close" size="small" onClick={props.onClose}>
          <CloseIcon fontSize="small" />
        </IconButton>
      </Box>

      {props.candidates.length > 0 && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 2, pb: 1 }}>
          {[
            {
              label: gpT('gp.auto.selectAll', '全选', 'Select all'),
              onClick: () => setSelected(new Set(props.candidates.map(candidateKey))),
            },
            {
              label: gpT('gp.auto.unselectAll', '全不选', 'Clear'),
              onClick: () => setSelected(new Set()),
            },
            {
              label: gpT('gp.auto.invert', '反选', 'Invert'),
              onClick: () =>
                setSelected(
                  new Set(
                    props.candidates
                      .filter((candidate) => !selected.has(candidateKey(candidate)))
                      .map(candidateKey),
                  ),
                ),
            },
          ].map((action) => (
            <ButtonBase
              key={action.label}
              onClick={action.onClick}
              sx={{
                minHeight: 32,
                px: 1,
                borderRadius: '8px',
                border: `1px solid ${tokens.border}`,
                color: tokens.primary,
                fontSize: 12,
                fontWeight: 700,
              }}
            >
              {action.label}
            </ButtonBase>
          ))}
          <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary }}>
            {gpT('gp.auto.selected', `已选 ${selected.size} 项`, `${selected.size} selected`)}
          </Typography>
        </Box>
      )}

      <Box sx={{ px: 2, pb: 1, overflowY: 'auto', maxHeight: '56vh' }}>
        {props.candidates.length === 0 ? (
          <Typography sx={{ py: 4, textAlign: 'center', fontSize: 13, color: tokens.text.secondary }}>
            {gpT(
              'gp.auto.empty',
              '未找到可注释的常见元件；可在设置 → 分子生物学中添加自定义标签。',
              'No common elements found. Add custom tags in Settings → Molecular biology.',
            )}
          </Typography>
        ) : (
          grouped.map(({ category, items }) => {
            const meta = featureLibCategoryMeta(category.id);
            const label = language === 'zh' ? meta.zh : meta.en;
            return (
              <Box key={category.id} sx={{ mb: 1.25 }}>
                <Typography sx={{ fontSize: 11.5, fontWeight: 700, color: tokens.text.secondary, mb: 0.5 }}>
                  {`${label} · ${items.length}`}
                </Typography>
                <Box sx={{ border: `1px solid ${tokens.border}`, borderRadius: '10px', overflow: 'hidden' }}>
                  {items.map((candidate, index) => {
                    const key = candidateKey(candidate);
                    return (
                      <Box
                        key={key}
                        role="button"
                        tabIndex={0}
                        onClick={() => toggle(candidate)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            toggle(candidate);
                          }
                        }}
                        sx={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 0.5,
                          px: 0.75,
                          py: 0.5,
                          cursor: 'pointer',
                          borderBottom:
                            index === items.length - 1 ? 'none' : `1px solid ${tokens.border}`,
                          bgcolor: selected.has(key) ? tokens.bg.surfaceAlt : 'transparent',
                        }}
                      >
                        <Checkbox
                          size="small"
                          checked={selected.has(key)}
                          onClick={(event) => event.stopPropagation()}
                          onChange={() => toggle(candidate)}
                          sx={{ p: 0.25 }}
                        />
                        <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
                          <Typography noWrap sx={{ fontSize: 12.5, fontWeight: 600 }}>
                            {`${candidate.strand === -1 ? '←' : '→'} ${candidate.name}`}
                          </Typography>
                          <Typography noWrap sx={{ fontSize: 10.5, color: tokens.text.secondary }}>
                            {`${formatRange(
                              { start: candidate.start, end: candidate.end },
                              props.seqLength,
                              props.topology,
                            )} · ${candidate.end - candidate.start} bp${
                              candidate.note === undefined ? '' : ` · ${candidate.note}`
                            }`}
                          </Typography>
                        </Box>
                      </Box>
                    );
                  })}
                </Box>
              </Box>
            );
          })
        )}
      </Box>

      <Box sx={{ display: 'flex', gap: 1, px: 2, pb: 2, pt: 0.5 }}>
        <Button variant="outlined" fullWidth onClick={props.onClose}>
          {gpT('gp.common.cancel', '取消', 'Cancel')}
        </Button>
        <Button
          variant="contained"
          fullWidth
          disabled={selected.size === 0}
          onClick={() => {
            const picked = props.candidates.filter((candidate) => selected.has(candidateKey(candidate)));
            props.onConfirm(picked);
          }}
        >
          {gpT('gp.auto.confirm', `注释所选（${selected.size}）`, `Annotate selected (${selected.size})`)}
        </Button>
      </Box>
    </Dialog>
  );
}

/** 全局自动注释预览：序列页与图谱区共用 */
export function AutoAnnotatePreviewHost(): JSX.Element | null {
  const { resolvedMode } = useThemeMode();
  const doc = useDocStore((state) => state.current);
  const open = useAutoAnnotatePreviewStore((state) => state.open);
  const candidates = useAutoAnnotatePreviewStore((state) => state.candidates);
  const close = useAutoAnnotatePreviewStore((state) => state.close);

  if (!open || doc === null) {
    return null;
  }

  const confirm = (picked: AnnotationCandidate[]): void => {
    if (picked.length > 0) {
      useDocStore.getState().addFeatures(
        picked.map((candidate) => ({
          name: candidate.name,
          type: candidate.type,
          start: candidate.start,
          end: candidate.end,
          strand: candidate.strand,
          color: featureColorFor(candidate.type, resolvedMode),
          colorSource: 'default' as const,
          note: candidate.note,
          qualifiers: {},
          fromFile: false,
        })),
      );
    }
    close();
    useUiStore.getState().showToast({
      message: gpT(
        'gp.auto.added',
        `已添加 ${picked.length} 个标注`,
        `${picked.length} feature(s) added`,
      ),
    });
  };

  return (
    <AutoAnnotateDialog
      open
      candidates={candidates}
      seqLength={doc.seqLength}
      topology={doc.topology}
      onClose={close}
      onConfirm={confirm}
    />
  );
}

export default AutoAnnotateDialog;
