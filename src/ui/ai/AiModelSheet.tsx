/**
 * 对话内的「模型与参数」面板。
 *
 * 三步选择：先选服务商（不同公司），再选该服务商下的模型版本，
 * 最后设置思考强度与上下文大小；所有选择立刻写回 aiStore。
 */
import { useMemo, useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import RefreshIcon from '@mui/icons-material/Refresh';

import { useAiStore, type ContextSize } from '../../store/aiStore';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import { forcesThinking, type ThinkingEffort } from '../../core/ai/client';

export interface AiModelSheetProps {
  open: boolean;
  onClose: () => void;
}

/** 模型家族：取开头的字母段（glm-5.3-flash → glm，deepseek-chat → deepseek） */
function familyOf(model: string): string {
  const match = /^[a-zA-Z]+/.exec(model);
  return match === null ? model : match[0].toLowerCase();
}

export function AiModelSheet(props: AiModelSheetProps): JSX.Element | null {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const language = useUiStore((state) => state.settings.language);
  const showToast = useUiStore((state) => state.showToast);
  const providers = useAiStore((state) => state.providers);
  const activeProviderId = useAiStore((state) => state.activeProviderId);
  const thinking = useAiStore((state) => state.thinking);
  const contextSize = useAiStore((state) => state.contextSize);
  const setModel = useAiStore((state) => state.setModel);
  const setThinking = useAiStore((state) => state.setThinking);
  const setContextSize = useAiStore((state) => state.setContextSize);
  const selectProvider = useAiStore((state) => state.selectProvider);
  const refreshModels = useAiStore((state) => state.refreshModels);

  const [family, setFamily] = useState<string | null>(null);
  const [manual, setManual] = useState('');

  const provider = providers.find((item) => item.id === activeProviderId) ?? null;
  const models = provider?.models ?? [];

  const families = useMemo(() => {
    const unique = new Set(models.map(familyOf));
    return [...unique];
  }, [models]);

  const visibleModels = useMemo(() => {
    if (family === null) {
      return models;
    }
    return models.filter((model) => familyOf(model) === family);
  }, [models, family]);

  const T = (key: string, zh: string, en: string): string => (language === 'en' ? en : zh);

  const effortOptions: Array<{ value: ThinkingEffort; label: string }> = [
    { value: 'off', label: T('ai.effort.off', '关闭', 'Off') },
    { value: 'low', label: T('ai.effort.low', '轻', 'Low') },
    { value: 'high', label: T('ai.effort.high', '高', 'High') },
    { value: 'max', label: T('ai.effort.max', '极高', 'Max') },
  ];

  if (!props.open) {
    return null;
  }

  return (
    <Box
      sx={{
        position: 'absolute',
        inset: 0,
        zIndex: 20,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'flex-end',
        pt: 'var(--gp-safe-top)',
      }}
    >
      {/* 遮罩：点一下关闭 */}
      <Box
        onClick={props.onClose}
        sx={{ position: 'absolute', inset: 0, bgcolor: 'rgba(16, 24, 40, 0.32)' }}
      />
      <Box
        sx={{
          position: 'relative',
          bgcolor: tokens.bg.surface,
          borderTopLeftRadius: 16,
          borderTopRightRadius: 16,
          maxHeight: '86%',
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 -4px 24px rgba(16, 24, 40, 0.18)',
        }}
      >
      <Box
        sx={{
          px: 2,
          pt: 1.5,
          pb: 'calc(var(--gp-safe-bottom) + 12px)',
          display: 'flex',
          flexDirection: 'column',
          minHeight: 0,
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', mb: 1 }}>
          <Typography sx={{ flex: '1 1 auto', fontSize: 16, fontWeight: 700 }}>
            {T('ai.modelSheet.title', '模型与参数', 'Model & settings')}
          </Typography>
          <IconButton size="small" onClick={props.onClose} aria-label="close">
            <CloseIcon fontSize="small" />
          </IconButton>
        </Box>

        {providers.length === 0 ? (
          <Typography sx={{ fontSize: 12, color: tokens.text.secondary, py: 3 }}>
            {T(
              'ai.modelSheet.noProvider',
              '还没有配置服务商，请先到「设置 → AI 助手设置」添加。',
              'No provider yet. Add one in Settings → AI assistant settings.',
            )}
          </Typography>
        ) : (
          <Box sx={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto' }}>
            {/* 1. 服务商（公司） */}
            <Typography sx={{ fontSize: 11, fontWeight: 700, color: tokens.text.secondary, mb: 0.5 }}>
              {T('ai.modelSheet.step1', '1 · 服务商', '1 · Provider')}
            </Typography>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mb: 1.5 }}>
              {providers.map((item) => (
                <Chip
                  key={item.id}
                  size="small"
                  label={item.name}
                  color={item.id === activeProviderId ? 'primary' : 'default'}
                  variant={item.id === activeProviderId ? 'filled' : 'outlined'}
                  onClick={() => {
                    setFamily(null);
                    selectProvider(item.id);
                  }}
                  sx={{ fontSize: 11.5 }}
                />
              ))}
            </Box>

            {/* 2. 模型版本 */}
            <Box sx={{ display: 'flex', alignItems: 'center', mb: 0.5 }}>
              <Typography sx={{ flex: '1 1 auto', fontSize: 11, fontWeight: 700, color: tokens.text.secondary }}>
                {T('ai.modelSheet.step2', '2 · 模型版本', '2 · Model version')}
              </Typography>
              <Button
                size="small"
                startIcon={<RefreshIcon sx={{ fontSize: 15 }} />}
                onClick={() => void refreshModels()}
                sx={{ fontSize: 11, minWidth: 0 }}
              >
                {T('ai.refreshModels', '刷新', 'Refresh')}
              </Button>
            </Box>

            {models.length === 0 ? (
              <Typography sx={{ fontSize: 11, color: tokens.text.secondary, mb: 1, lineHeight: 1.6 }}>
                {T(
                  'ai.modelSheet.noModels',
                  '该服务商没有返回模型列表，可直接手动填写模型 ID。',
                  'This provider returned no model list; enter a model ID manually.',
                )}
              </Typography>
            ) : (
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mb: 0.75 }}>
                <Chip
                  size="small"
                  label={T('ai.modelSheet.all', '全部', 'All')}
                  variant={family === null ? 'filled' : 'outlined'}
                  color={family === null ? 'primary' : 'default'}
                  onClick={() => setFamily(null)}
                  sx={{ fontSize: 11, height: 22 }}
                />
                {families.map((item) => (
                  <Chip
                    key={item}
                    size="small"
                    label={item}
                    variant={family === item ? 'filled' : 'outlined'}
                    color={family === item ? 'primary' : 'default'}
                    onClick={() => setFamily(item)}
                    sx={{ fontSize: 11, height: 22 }}
                  />
                ))}
              </Box>
            )}

            {visibleModels.length > 0 && (
              <Box
                sx={{
                  border: `1px solid ${tokens.border}`,
                  borderRadius: '10px',
                  mb: 1.5,
                  maxHeight: 220,
                  overflowY: 'auto',
                }}
              >
                <List dense disablePadding>
                  {visibleModels.map((model) => {
                    const selected = model === provider?.model;
                    return (
                      <ListItemButton
                        key={model}
                        selected={selected}
                        onClick={() => setModel(model)}
                        sx={{ py: 0.5 }}
                      >
                        <ListItemText
                          primary={model}
                          slotProps={{
                            primary: { fontSize: 12.5, fontWeight: selected ? 700 : 500, noWrap: true },
                          }}
                        />
                        {selected && <CheckIcon sx={{ fontSize: 16, color: tokens.primary }} />}
                      </ListItemButton>
                    );
                  })}
                </List>
              </Box>
            )}

            <Box sx={{ display: 'flex', gap: 0.75, mb: 1.5 }}>
              <TextField
                size="small"
                fullWidth
                label={T('ai.modelSheet.manual', '手动填写模型 ID', 'Model ID')}
                value={manual}
                onChange={(event) => setManual(event.target.value)}
                placeholder={provider?.model ?? ''}
                slotProps={{ input: { sx: { fontSize: 12.5, fontFamily: 'var(--gp-font-mono)' } } }}
              />
              <Button
                variant="outlined"
                disabled={manual.trim() === ''}
                onClick={() => {
                  setModel(manual.trim());
                  setManual('');
                }}
                sx={{ minWidth: 64, borderRadius: '8px', fontSize: 12 }}
              >
                {T('ai.modelSheet.use', '使用', 'Use')}
              </Button>
            </Box>

            <Divider sx={{ my: 1 }} />

            {/* 3. 思考强度 + 上下文 */}
            <Typography sx={{ fontSize: 11, fontWeight: 700, color: tokens.text.secondary, mb: 0.5 }}>
              {T('ai.modelSheet.step3', '3 · 思考强度', '3 · Thinking effort')}
            </Typography>
            <ToggleButtonGroup
              exclusive
              fullWidth
              size="small"
              value={thinking}
              onChange={(_, value: ThinkingEffort | null) => {
                if (value === null) {
                  return;
                }
                if (
                  value === 'off' &&
                  provider !== null &&
                  provider.model !== '' &&
                  forcesThinking(provider.baseUrl, provider.model)
                ) {
                  showToast({
                    message: T(
                      'ai.effort.forced',
                      `「${provider.model}」是推理型模型，服务端始终思考，关闭不会生效`,
                      `"${provider.model}" is a reasoning model: the server always thinks, so "off" has no effect`,
                    ),
                  });
                }
                setThinking(value);
              }}
              sx={{ mb: 0.5 }}
            >
              {effortOptions.map((option) => (
                <ToggleButton key={option.value} value={option.value} sx={{ fontSize: 12, py: 0.6 }}>
                  {option.label}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
            <Typography sx={{ fontSize: 10.5, color: tokens.text.secondary, mb: 1.5, lineHeight: 1.55 }}>
              {T(
                'ai.effort.hint',
                '关闭最省时间。智谱 / DeepSeek / 月之暗面只有「思考开关」，轻、高、极高效果相同（智谱带强度参数会不返回思考内容）；OpenAI 用 reasoning_effort，关闭下发 none、轻 low、高 high、极高 xhigh；通义 / 硅基流动用开关；其他服务商不下发参数。注意：推理型模型（GLM-5 系列、o 系列）由服务端强制思考，选「关闭」不会生效，此时也不会再下发关闭参数。',
                'Off is fastest. Zhipu / DeepSeek / Moonshot only support an on/off switch (low/high/max behave the same); OpenAI uses reasoning_effort — none / low / high / xhigh; DashScope/SiliconFlow use a switch; unknown providers get no parameter. Reasoning models (GLM-5, o-series) always think on the server: "off" is ignored and no switch is sent.',
              )}
            </Typography>

            <Typography sx={{ fontSize: 11, fontWeight: 700, color: tokens.text.secondary, mb: 0.5 }}>
              {T('ai.context.title', '上下文', 'Context')}
            </Typography>
            <ToggleButtonGroup
              exclusive
              fullWidth
              size="small"
              value={contextSize}
              onChange={(_, value: ContextSize | null) => {
                if (value !== null) {
                  setContextSize(value);
                }
              }}
              sx={{ mb: 0.5 }}
            >
              <ToggleButton value="standard" sx={{ fontSize: 12, py: 0.6 }}>
                {T('ai.context.standard', '标准', 'Standard')}
              </ToggleButton>
              <ToggleButton value="large" sx={{ fontSize: 12, py: 0.6 }}>
                {T('ai.context.large', '更大上下文', 'Larger')}
              </ToggleButton>
            </ToggleButtonGroup>
            <Typography sx={{ fontSize: 10.5, color: tokens.text.secondary, lineHeight: 1.55 }}>
              {T(
                'ai.context.hint',
                '标准：最近 10 条消息、最多附 12,000 字符序列；更大上下文：最近 24 条消息、最多附 40,000 字符，耗时和费用更高。',
                'Standard: last 10 messages and up to 12,000 characters of sequence; Larger: last 24 messages and up to 40,000 characters, slower and costlier.',
              )}
            </Typography>
          </Box>
        )}
      </Box>
      </Box>
    </Box>
  );
}
