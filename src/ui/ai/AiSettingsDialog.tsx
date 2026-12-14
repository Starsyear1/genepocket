/**
 * AI 助手设置：管理多个服务商（公司），每个服务商可切换模型版本。
 * 不预设具体服务商或模型；Key 仅保存在本机。
 */
import { useEffect, useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import CloseIcon from '@mui/icons-material/Close';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EditIcon from '@mui/icons-material/Edit';
import VisibilityIcon from '@mui/icons-material/Visibility';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';

import { useAiStore, type AiProvider, type AiProviderInput } from '../../store/aiStore';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import { listModels, testConnection } from '../../core/ai/client';

export interface AiSettingsDialogProps {
  open: boolean;
  onClose: () => void;
}

const EMPTY_FORM: AiProviderInput = { name: '', baseUrl: '', apiKey: '', model: '' };

/** 常用服务商：点一下自动填名称与 Base URL，Key 仍需自己粘贴 */
const PRESETS: Array<{ name: string; baseUrl: string }> = [
  { name: '智谱 GLM', baseUrl: 'https://open.bigmodel.cn/api/paas/v4' },
  { name: 'DeepSeek', baseUrl: 'https://api.deepseek.com' },
  { name: '月之暗面 Kimi', baseUrl: 'https://api.moonshot.cn/v1' },
  { name: '通义千问', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1' },
  { name: '硅基流动', baseUrl: 'https://api.siliconflow.cn/v1' },
  { name: 'OpenAI', baseUrl: 'https://api.openai.com/v1' },
  { name: 'Google Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai' },
  { name: 'xAI Grok', baseUrl: 'https://api.x.ai/v1' },
  { name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1' },
];

export function AiSettingsDialog(props: AiSettingsDialogProps): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const language = useUiStore((state) => state.settings.language);
  const showToast = useUiStore((state) => state.showToast);
  const openConfirm = useUiStore((state) => state.openConfirm);
  const providers = useAiStore((state) => state.providers);
  const activeProviderId = useAiStore((state) => state.activeProviderId);
  const active = useAiStore((state) => state.active);
  const addProvider = useAiStore((state) => state.addProvider);
  const updateProvider = useAiStore((state) => state.updateProvider);
  const removeProvider = useAiStore((state) => state.removeProvider);
  const activateProvider = useAiStore((state) => state.activateProvider);
  const deactivate = useAiStore((state) => state.deactivate);

  const [form, setForm] = useState<AiProviderInput>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [fetching, setFetching] = useState(false);
  const [fetched, setFetched] = useState<string[]>([]);
  const [error, setError] = useState('');

  const T = (key: string, zh: string, en: string): string =>
    language === 'en' ? en : zh;

  useEffect(() => {
    if (!props.open) {
      return;
    }
    setForm(EMPTY_FORM);
    setEditingId(null);
    setFetched([]);
    setError('');
  }, [props.open]);

  const canSubmit = form.apiKey.trim() !== '' && form.model.trim() !== '' && form.baseUrl.trim() !== '';

  const pickPreset = (preset: { name: string; baseUrl: string }): void => {
    setForm((prev) => ({
      ...prev,
      name: preset.name,
      baseUrl: preset.baseUrl,
    }));
    setError('');
  };

  const startEdit = (provider: AiProvider): void => {
    setEditingId(provider.id);
    setForm({
      name: provider.name,
      baseUrl: provider.baseUrl,
      apiKey: provider.apiKey,
      model: provider.model,
    });
    setFetched(provider.models);
    setError('');
  };

  const cancelEdit = (): void => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setFetched([]);
    setError('');
  };

  const handleFetchModels = async (): Promise<void> => {
    if (form.baseUrl.trim() === '' || form.apiKey.trim() === '') {
      setError(T('ai.fillBaseKey', '先填服务地址和 API Key', 'Fill in base URL and API key first'));
      return;
    }
    setFetching(true);
    setError('');
    const models = await listModels({
      baseUrl: form.baseUrl.trim(),
      apiKey: form.apiKey.trim(),
      model: form.model.trim() === '' ? 'placeholder' : form.model.trim(),
    });
    setFetched(models);
    setFetching(false);
    if (models.length === 0) {
      setError(
        T(
          'ai.fetchEmpty',
          '该服务没有返回模型列表，可以直接手动填写模型 ID。',
          'No model list returned; enter a model ID manually.',
        ),
      );
    }
  };

  const handleSave = async (): Promise<void> => {
    if (!canSubmit) {
      setError(T('ai.fillAll', '请填写服务地址、模型名称和 API Key', 'Fill in base URL, model and API key'));
      return;
    }
    const input: AiProviderInput = {
      name: form.name.trim(),
      baseUrl: form.baseUrl.trim(),
      apiKey: form.apiKey.trim(),
      model: form.model.trim(),
    };
    setBusyId(editingId ?? 'new');
    setError('');
    try {
      if (editingId === null) {
        await addProvider(input);
        showToast({
          message: T('ai.activated', '已添加并激活，可从右下角打开', 'Added and activated; open it from the bottom-right'),
        });
      } else {
        // 先用新参数验证，通过后再写入，避免把错误配置保存下来
        await testConnection({
          baseUrl: input.baseUrl,
          apiKey: input.apiKey,
          model: input.model,
        });
        updateProvider(editingId, input);
        showToast({ message: T('ai.saved', '已保存', 'Saved') });
      }
      cancelEdit();
    } catch (err) {
      setError(
        T('ai.testFailed', '激活失败：', 'Activation failed: ') +
          (err instanceof Error ? err.message : 'unknown'),
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleActivate = async (provider: AiProvider): Promise<void> => {
    setBusyId(provider.id);
    setError('');
    try {
      await activateProvider(provider.id);
      showToast({
        message: T('ai.activated', 'AI 助手已激活，可从右下角打开', 'AI assistant activated; open it from the bottom-right'),
      });
    } catch (err) {
      setError(
        T('ai.testFailed', '激活失败：', 'Activation failed: ') +
          (err instanceof Error ? err.message : 'unknown'),
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = (provider: AiProvider): void => {
    openConfirm({
      title: T('ai.removeProviderTitle', '删除这个服务商？', 'Remove this provider?'),
      body: T(
        'ai.removeProviderBody',
        `「${provider.name}」的地址和 API Key 会从本机删除。`,
        `The base URL and API key of "${provider.name}" will be removed from this device.`,
      ),
      confirmLabel: T('ai.delete', '删除', 'Delete'),
      destructive: true,
      onConfirm: () => {
        removeProvider(provider.id);
        if (editingId === provider.id) {
          cancelEdit();
        }
      },
    });
  };

  return (
    <Dialog open={props.open} onClose={props.onClose} fullWidth maxWidth="sm">
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1, pr: 1 }}>
        <Box sx={{ flex: '1 1 auto', fontSize: 17, fontWeight: 700 }}>
          {T('ai.settingsTitle', 'AI 助手设置', 'AI assistant settings')}
        </Box>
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
          maxHeight: '72vh',
          overflowY: 'auto',
        }}
      >
        <Typography sx={{ fontSize: 12, color: tokens.text.secondary, lineHeight: 1.6 }}>
          {T(
            'ai.settingsIntro',
            '可添加多家公司的大语言模型（同一个 Key 下也能切换模型版本）。请求从手机直接发往服务商，不经过中转服务器；Key 只保存在本机。',
            'Add models from multiple providers (and switch model versions within one key). Requests go directly from your phone to the provider; keys stay on this device.',
          )}
        </Typography>

        {/* 已添加的服务商 */}
        {providers.length > 0 && (
          <Box>
            <Typography sx={{ fontSize: 12, fontWeight: 700, mb: 0.75 }}>
              {T('ai.providers', '已添加的服务商', 'Providers')}
            </Typography>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
              {providers.map((provider) => {
                const isActive = provider.id === activeProviderId && active;
                return (
                  <Box
                    key={provider.id}
                    sx={{
                      p: 1.25,
                      borderRadius: '10px',
                      border: `1px solid ${isActive ? tokens.primary : tokens.border}`,
                      bgcolor: tokens.bg.surface,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 1,
                    }}
                  >
                    <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                        <Typography sx={{ fontSize: 13, fontWeight: 700 }} noWrap>
                          {provider.name}
                        </Typography>
                        {isActive && (
                          <Chip
                            size="small"
                            label={T('ai.inUse', '使用中', 'In use')}
                            color="primary"
                            sx={{ height: 18, fontSize: 9.5 }}
                          />
                        )}
                      </Box>
                      <Typography
                        sx={{ fontSize: 11, color: tokens.text.secondary, mt: 0.25 }}
                        noWrap
                      >
                        {provider.model === '' ? '—' : provider.model}
                        {' · '}
                        {provider.baseUrl}
                      </Typography>
                    </Box>
                    {!isActive && (
                      <Button
                        size="small"
                        variant="outlined"
                        disabled={busyId !== null}
                        onClick={() => void handleActivate(provider)}
                        startIcon={
                          busyId === provider.id ? <CircularProgress size={12} /> : undefined
                        }
                        sx={{ fontSize: 11, borderRadius: '8px', minWidth: 56 }}
                      >
                        {T('ai.activate', '激活', 'Use')}
                      </Button>
                    )}
                    <IconButton size="small" onClick={() => startEdit(provider)} aria-label="edit provider">
                      <EditIcon sx={{ fontSize: 16 }} />
                    </IconButton>
                    <IconButton
                      size="small"
                      onClick={() => handleDelete(provider)}
                      aria-label="delete provider"
                    >
                      <DeleteOutlineIcon sx={{ fontSize: 16 }} />
                    </IconButton>
                  </Box>
                );
              })}
            </Box>
          </Box>
        )}

        <Divider />

        {/* 新增 / 编辑表单 */}
        <Typography sx={{ fontSize: 12, fontWeight: 700 }}>
          {editingId === null
            ? T('ai.addProvider', '添加服务商', 'Add provider')
            : T('ai.editProvider', '编辑服务商', 'Edit provider')}
        </Typography>

        {editingId === null && (
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
            {PRESETS.map((preset) => (
              <Chip
                key={preset.name}
                size="small"
                label={preset.name}
                variant={form.baseUrl === preset.baseUrl ? 'filled' : 'outlined'}
                color={form.baseUrl === preset.baseUrl ? 'primary' : 'default'}
                onClick={() => pickPreset(preset)}
                sx={{ fontSize: 11, height: 24 }}
              />
            ))}
          </Box>
        )}

        <TextField
          size="small"
          label={T('ai.providerName', '名称（公司 / 服务商）', 'Name (provider)')}
          value={form.name}
          onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))}
          placeholder={T('ai.providerNameHint', '留空则按服务地址自动命名', 'Auto-filled from the base URL if empty')}
          fullWidth
          slotProps={{ input: { sx: { fontSize: 13 } } }}
        />
        <TextField
          size="small"
          label={T('ai.baseUrl', '服务地址（Base URL）', 'Base URL')}
          value={form.baseUrl}
          onChange={(event) => setForm((prev) => ({ ...prev, baseUrl: event.target.value }))}
          placeholder={T('ai.baseUrlHint', '以 /v1 或服务商要求的版本路径结尾', 'Ends with /v1 or the version path required by the provider')}
          fullWidth
          slotProps={{ input: { sx: { fontSize: 13 } } }}
        />
        <TextField
          size="small"
          label="API Key"
          value={form.apiKey}
          onChange={(event) => setForm((prev) => ({ ...prev, apiKey: event.target.value }))}
          type={showKey ? 'text' : 'password'}
          fullWidth
          slotProps={{
            input: {
              sx: { fontSize: 13, fontFamily: 'var(--gp-font-mono)' },
              endAdornment: (
                <IconButton size="small" onClick={() => setShowKey((value) => !value)} edge="end">
                  {showKey ? <VisibilityOffIcon fontSize="small" /> : <VisibilityIcon fontSize="small" />}
                </IconButton>
              ),
            },
          }}
        />
        <Box sx={{ display: 'flex', gap: 0.75, alignItems: 'center' }}>
          <TextField
            size="small"
            label={T('ai.model', '模型名称', 'Model')}
            value={form.model}
            onChange={(event) => setForm((prev) => ({ ...prev, model: event.target.value }))}
            placeholder={T('ai.modelHint', '填写服务商提供的模型 ID', 'Use the model ID shown by your provider')}
            fullWidth
            slotProps={{ input: { sx: { fontSize: 13, fontFamily: 'var(--gp-font-mono)' } } }}
          />
          <Button
            size="small"
            onClick={() => void handleFetchModels()}
            disabled={fetching}
            startIcon={fetching ? <CircularProgress size={12} /> : undefined}
            sx={{ minWidth: 88, fontSize: 11, borderRadius: '8px' }}
          >
            {T('ai.fetchModels', '获取模型', 'Fetch')}
          </Button>
        </Box>

        {fetched.length > 0 && (
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, maxHeight: 110, overflowY: 'auto' }}>
            {fetched.map((item) => (
              <Chip
                key={item}
                size="small"
                label={item}
                color={item === form.model ? 'primary' : 'default'}
                variant={item === form.model ? 'filled' : 'outlined'}
                onClick={() => setForm((prev) => ({ ...prev, model: item }))}
                sx={{ fontSize: 10.5 }}
              />
            ))}
          </Box>
        )}

        {error !== '' && (
          <Typography sx={{ fontSize: 12, color: '#c62828', lineHeight: 1.5 }}>
            {error}
          </Typography>
        )}

        <Box sx={{ display: 'flex', gap: 1 }}>
          <Button
            variant="contained"
            disableElevation
            disabled={!canSubmit || busyId !== null}
            onClick={() => void handleSave()}
            sx={{ flex: '1 1 auto', height: 40, borderRadius: '10px', fontWeight: 700 }}
            startIcon={busyId !== null ? <CircularProgress size={14} color="inherit" /> : undefined}
          >
            {busyId !== null
              ? T('ai.activating', '正在验证…', 'Checking…')
              : editingId === null
                ? T('ai.addAndActivate', '添加并激活', 'Add & activate')
                : T('ai.saveEdit', '保存修改', 'Save')}
          </Button>
          {editingId !== null ? (
            <Button
              color="inherit"
              onClick={cancelEdit}
              sx={{ height: 40, borderRadius: '10px' }}
            >
              {T('ai.cancel', '取消', 'Cancel')}
            </Button>
          ) : (
            active && (
              <Button
                color="inherit"
                onClick={() => {
                  deactivate();
                  showToast({ message: T('ai.deactivated', 'AI 助手已停用', 'AI assistant disabled') });
                }}
                sx={{ height: 40, borderRadius: '10px' }}
              >
                {T('ai.deactivate', '停用', 'Disable')}
              </Button>
            )
          )}
        </Box>

        <Typography sx={{ fontSize: 11, color: tokens.text.secondary, lineHeight: 1.6 }}>
          {T(
            'ai.help',
            '大致流程：注册模型服务商 → 完成实名认证（如需要）→ 在控制台创建 API Key → 把服务地址、模型 ID 和 Key 填入这里。具体地址与模型名以服务商文档为准。',
            'General flow: sign up with a model provider → complete verification if required → create an API key in its console → fill in the base URL, model ID and key here. Use the exact values from the provider docs.',
          )}
        </Typography>
        <Typography sx={{ fontSize: 11, color: tokens.text.secondary, lineHeight: 1.6 }}>
          {T(
            'ai.privacyNote',
            '提示：免费模型的条款可能允许服务商使用请求内容改进服务；未发表序列请谨慎发送，或改用付费模型。',
            'Note: free tiers may allow the provider to use request content to improve its services. Be careful with unpublished sequences, or use a paid model.',
          )}
        </Typography>
      </Box>
    </Dialog>
  );
}
