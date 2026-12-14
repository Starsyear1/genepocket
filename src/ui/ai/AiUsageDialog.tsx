/**
 * 用量统计：按「服务商 + 模型」汇总 token 消耗，并列出每次请求的时间与参数。
 *
 * 数据来自 usageLog（localStorage，最多 500 条）；只记数字与模型参数，
 * 不含提问内容与图片。入口在「设置 → AI 助手 → 用量统计」。
 */
import { useEffect, useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import CloseIcon from '@mui/icons-material/Close';

import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import {
  clearUsageLog,
  groupUsage,
  readUsageLog,
  sumUsage,
  todayUsage,
  type UsageRecord,
} from '../../core/ai/usageLog';
import { costOfRecord, costOfTotal, formatCost, sumCost } from '../../core/ai/pricing';

export interface AiUsageDialogProps {
  open: boolean;
  onClose: () => void;
}

const THINKING_LABEL: Record<string, { zh: string; en: string }> = {
  off: { zh: '思考关闭', en: 'thinking off' },
  low: { zh: '轻思考', en: 'light' },
  high: { zh: '高思考', en: 'high' },
  max: { zh: '极高思考', en: 'extra high' },
};

function fmt(value: number): string {
  return value.toLocaleString('en-US');
}

function stamp(at: number): string {
  const date = new Date(at);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function AiUsageDialog(props: AiUsageDialogProps): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const language = useUiStore((state) => state.settings.language);
  const openConfirm = useUiStore((state) => state.openConfirm);
  const [records, setRecords] = useState<UsageRecord[]>([]);

  const T = (zh: string, en: string): string => (language === 'en' ? en : zh);

  useEffect(() => {
    if (props.open) {
      setRecords(readUsageLog());
    }
  }, [props.open]);

  const totals = sumUsage(records);
  const today = todayUsage(records);
  const groups = groupUsage(records);
  const recent = [...records].reverse().slice(0, 30);
  const cost = sumCost(records);
  const costText = [
    cost.CNY > 0 ? formatCost({ amount: cost.CNY, currency: 'CNY' }) : '',
    cost.USD > 0 ? formatCost({ amount: cost.USD, currency: 'USD' }) : '',
  ]
    .filter((item) => item !== '')
    .join(' / ');

  const handleClear = (): void => {
    openConfirm({
      title: T('清空用量记录？', 'Clear usage history?'),
      body: T(
        '只删除本机的统计记录，不影响对话内容，也无法恢复。',
        'Only the on-device statistics are removed; conversations are untouched and this cannot be undone.',
      ),
      confirmLabel: T('清空', 'Clear'),
      destructive: true,
      onConfirm: () => {
        clearUsageLog();
        setRecords([]);
      },
    });
  };

  return (
    <Dialog open={props.open} onClose={props.onClose} fullWidth maxWidth="sm">
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1, pr: 1 }}>
        <Box sx={{ flex: '1 1 auto', fontSize: 17, fontWeight: 700 }}>
          {T('用量统计', 'Token usage')}
        </Box>
        {records.length > 0 && (
          <Button size="small" color="error" onClick={handleClear} sx={{ fontSize: 12 }}>
            {T('清空', 'Clear')}
          </Button>
        )}
        <IconButton onClick={props.onClose} size="small">
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>

      <Box
        sx={{
          px: 2.5,
          pb: 2.5,
          display: 'flex',
          flexDirection: 'column',
          gap: 1.5,
          maxHeight: '68vh',
          overflowY: 'auto',
        }}
      >
        <Box
          sx={{
            borderRadius: '12px',
            bgcolor: tokens.bg.surfaceAlt,
            px: 1.75,
            py: 1.5,
          }}
        >
          <Typography sx={{ fontSize: 12, color: tokens.text.secondary }}>
            {T('累计消耗', 'Total tokens')}
          </Typography>
          <Typography sx={{ fontSize: 24, fontWeight: 700, lineHeight: 1.2 }}>
            {`${fmt(totals.total)} tokens`}
          </Typography>
          <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary, mt: 0.5 }}>
            {T(
              `共 ${fmt(totals.calls)} 次请求 · 输入 ${fmt(totals.prompt)} / 输出 ${fmt(totals.completion)} / 思考 ${fmt(totals.reasoning)}`,
              `${fmt(totals.calls)} requests · in ${fmt(totals.prompt)} / out ${fmt(totals.completion)} / reasoning ${fmt(totals.reasoning)}`,
            )}
          </Typography>
          <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary, mt: 0.25 }}>
            {T(`今日 ${fmt(today.total)} tokens`, `Today ${fmt(today.total)} tokens`)}
            {costText === '' ? ` · ${T('未收录单价', 'no prices on file')}` : ` · ${T('累计', 'total')} ${costText}`}
          </Typography>
        </Box>

        {records.length === 0 ? (
          <Typography
            sx={{ fontSize: 12.5, color: tokens.text.secondary, textAlign: 'center', py: 3 }}
          >
            {T(
              '还没有记录。服务商返回 usage 后，每次发送都会在这里累计。',
              'No records yet. Once the provider returns usage, every send is counted here.',
            )}
          </Typography>
        ) : (
          <>
            <Typography sx={{ fontSize: 13, fontWeight: 700 }}>
              {T('按服务商 / 模型', 'By provider / model')}
            </Typography>
            {groups.map((group) => (
              <Box key={group.key}>
                <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1 }}>
                  <Typography sx={{ fontSize: 12.5, fontWeight: 600, flex: '1 1 auto', minWidth: 0 }} noWrap>
                    {`${group.provider} · ${group.model}`}
                  </Typography>
                  <Typography sx={{ fontSize: 12.5, fontWeight: 700, color: tokens.primary }}>
                    {fmt(group.total)}
                  </Typography>
                </Box>
                  <Typography sx={{ fontSize: 10.5, color: tokens.text.secondary }}>
                  {T(
                    `${group.calls} 次 · 输入 ${fmt(group.prompt)} / 输出 ${fmt(group.completion)} / 思考 ${fmt(group.reasoning)} · 最近 ${stamp(group.lastAt)}`,
                    `${group.calls} calls · in ${fmt(group.prompt)} / out ${fmt(group.completion)} / reasoning ${fmt(group.reasoning)} · last ${stamp(group.lastAt)}`,
                  )}
                  {(() => {
                    const unit = costOfTotal(group.model, group.prompt, group.completion);
                    return unit === null ? '' : ` · ${T('约', '≈')} ${formatCost(unit)}`;
                  })()}
                </Typography>
                <Divider sx={{ mt: 0.75 }} />
              </Box>
            ))}

            <Typography sx={{ fontSize: 13, fontWeight: 700, mt: 0.5 }}>
              {T(`最近请求（${recent.length}）`, `Recent requests (${recent.length})`)}
            </Typography>
            {recent.map((record, index) => (
              <Box key={`${record.at}-${index}`}>
                <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1 }}>
                  <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary, flex: '0 0 auto' }}>
                    {stamp(record.at)}
                  </Typography>
                  <Typography sx={{ fontSize: 12, flex: '1 1 auto', minWidth: 0 }} noWrap>
                    {record.model}
                  </Typography>
                  <Typography sx={{ fontSize: 12, fontWeight: 600 }}>
                    {fmt(record.total)}
                    {(() => {
                      const unit = costOfRecord(record);
                      return unit === null ? '' : ` · ${formatCost(unit)}`;
                    })()}
                  </Typography>
                </Box>
                <Typography sx={{ fontSize: 10, color: tokens.text.secondary }}>
                  {[
                    `${record.provider} · ${record.host}`,
                    T(
                      THINKING_LABEL[record.thinking]?.zh ?? record.thinking,
                      THINKING_LABEL[record.thinking]?.en ?? record.thinking,
                    ),
                    record.contextSize === 'large'
                      ? T('大上下文', 'large ctx')
                      : T('标准上下文', 'std ctx'),
                    record.mode === 'pull' ? T('B 授权读取', 'B read') : T('A 附带数据', 'A attach'),
                    record.steps > 1 ? T(`${record.steps} 步`, `${record.steps} steps`) : '',
                    `${(record.ms / 1000).toFixed(1)}s`,
                  ]
                    .filter((part) => part !== '')
                    .join(' · ')}
                </Typography>
              </Box>
            ))}
          </>
        )}
      </Box>
    </Dialog>
  );
}
