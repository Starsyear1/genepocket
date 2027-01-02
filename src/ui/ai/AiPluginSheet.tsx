/**
 * AI 插件管理（本地导入 .gpz）。
 *
 * 只做三件事：导入 / 启停 / 删除；安装前把 manifest 声明的权限摊开给用户确认，
 * 不做"AI 静默安装"，也不联网拉取插件。
 */
import { useEffect, useRef, useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Switch from '@mui/material/Switch';
import Typography from '@mui/material/Typography';

import { gpT } from '../../i18n/gp';
import {
  PLUGIN_DIR,
  installPluginPackage,
  listPlugins,
  parsePluginPackage,
  removePlugin,
  samplePluginPackage,
  setPluginEnabled,
  syncPluginsFromDisk,
  type InstalledPlugin,
  type PluginManifest,
} from '../../core/ai/plugins';
import { tokensFor } from '../../theme/tokens';
import { useThemeMode } from '../../theme/ThemeProvider';
import { isOcrInstalled, openOcrDownload } from '../../native/ocr';

interface Props {
  open: boolean;
  onClose: () => void;
}

const T = (key: string, zh: string, en: string): string => gpT(key, zh, en);

function permissionText(permission: string): string {
  if (permission === 'read') {
    return T('ai.plugin.permRead', '读取文件与资料库（只读）', 'Read files and libraries (read-only)');
  }
  if (permission === 'compute') {
    return T('ai.plugin.permCompute', '调用本地算法（酶切、Tm、ORF 等）', 'Run local algorithms (digest, Tm, ORF…)');
  }
  return permission;
}

export function AiPluginSheet(props: Props): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const [plugins, setPlugins] = useState<InstalledPlugin[]>([]);
  const [pending, setPending] = useState<{ manifest: PluginManifest; code: string; assets: Array<{ name: string; text: string }> } | null>(null);
  const [error, setError] = useState('');
  const [scanning, setScanning] = useState(false);
  const [ocrInstalled, setOcrInstalled] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const refresh = (): void => setPlugins(listPlugins());

  const rescan = async (): Promise<void> => {
    setScanning(true);
    setError('');
    try {
      const result = await syncPluginsFromDisk();
      refresh();
      if (result.errors.length > 0) {
        setError(result.errors.join('；'));
      }
    } finally {
      setScanning(false);
    }
  };

  useEffect(() => {
    if (props.open) {
      void rescan();
      void isOcrInstalled().then(setOcrInstalled);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.open]);

  const pickFile = async (file: File | undefined): Promise<void> => {
    if (file === undefined) {
      return;
    }
    setError('');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const parsed = parsePluginPackage(bytes);
    if ('error' in parsed) {
      setError(parsed.error);
      return;
    }
    setPending(parsed);
  };

  const confirmInstall = async (): Promise<void> => {
    if (pending === null) {
      return;
    }
    const result = await installPluginPackage(pending);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setPending(null);
    refresh();
  };

  /** 内置示例：一键把「引物批量评估」写到插件目录，用来验证整条链路 */
  const installSample = async (): Promise<void> => {
    setError('');
    const parsed = parsePluginPackage(samplePluginPackage());
    if ('error' in parsed) {
      setError(parsed.error);
      return;
    }
    const result = await installPluginPackage(parsed);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    refresh();
  };

  return (
    <Dialog open={props.open} onClose={props.onClose} fullWidth maxWidth="sm">
      <DialogTitle sx={{ fontSize: 16, fontWeight: 700 }}>
        {T('ai.plugin.title', 'AI 插件', 'AI plugins')}
      </DialogTitle>
      <DialogContent>
        <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary, lineHeight: 1.6, mb: 1 }}>
          {T(
            'ai.plugin.hint',
            `插件放在 Download/GenePocket/${PLUGIN_DIR}/<插件id>/ 里（一个插件一个文件夹，含 manifest.json 与 index.js），或在下面直接导入 .gpz 压缩包自动解压到该目录。装好后会写进 AI 的工具清单与记忆大纲，可自然语言调用，也可用 / 命令直接执行。插件跑在隔离 Worker 中，不能联网、不能写文件。`,
            `Plugins live in Download/GenePocket/${PLUGIN_DIR}/<plugin-id>/ (one folder per plugin with manifest.json + index.js), or import a .gpz package here and it is unpacked there. Installed plugins join the AI tool list and memory outline, callable by prompt or by /command. They run in an isolated worker with no network or file writes.`,
          )}
        </Typography>

        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          <Button variant="outlined" size="small" onClick={() => inputRef.current?.click()}>
            {T('ai.plugin.import', '导入插件包（.gpz）', 'Import .gpz package')}
          </Button>
          <Button variant="text" size="small" disabled={scanning} onClick={() => void rescan()}>
            {scanning
              ? T('ai.plugin.scanning', '扫描中…', 'Scanning…')
              : T('ai.plugin.rescan', '重新扫描目录', 'Rescan folder')}
          </Button>
          <Button variant="text" size="small" onClick={() => void installSample()}>
            {T('ai.plugin.sample', '安装示例插件', 'Install sample')}
          </Button>
        </Box>
        <input
          ref={inputRef}
          type="file"
          accept=".gpz,.zip,application/zip"
          hidden
          onChange={(event) => {
            void pickFile(event.target.files?.[0]);
            event.target.value = '';
          }}
        />

        {error !== '' && (
          <Typography sx={{ fontSize: 12, color: 'error.main', mt: 1 }}>{error}</Typography>
        )}

        {/* OCR 扩展：主包不带 ML Kit，按需安装这个独立 APK */}
        <Box sx={{ mt: 1.5, p: 1.25, border: `1px solid ${tokens.border}`, borderRadius: '10px' }}>
          <Typography sx={{ fontSize: 12.5, fontWeight: 700 }}>
            {T('ai.ocr.title', 'OCR 扩展（可选）', 'OCR extension (optional)')}
            <Box
              component="span"
              sx={{ ml: 0.75, fontSize: 10.5, color: ocrInstalled ? 'success.main' : tokens.text.secondary }}
            >
              {ocrInstalled
                ? T('ai.ocr.installed', '已安装', 'Installed')
                : T('ai.ocr.missing', '未安装', 'Not installed')}
            </Box>
          </Typography>
          <Typography sx={{ fontSize: 10.5, color: tokens.text.secondary, lineHeight: 1.5, mt: 0.25 }}>
            {T(
              'ai.ocr.hint',
              '主包不内置 OCR 引擎（省约 19 MB）。装上扩展后，纯文本模型收到图片会先在本机识别成文字再回答；扩展来自 GitHub Release，约 20 MB，离线可用、图片不出设备。',
              'The app ships without an OCR engine (saves ~19 MB). With the extension installed, images are OCR’d on-device and sent as text. The extension comes from GitHub Releases (~20 MB), works offline and never uploads images.',
            )}
          </Typography>
          <Box sx={{ display: 'flex', gap: 1, mt: 0.75, flexWrap: 'wrap' }}>
            {!ocrInstalled && (
              <Button variant="outlined" size="small" onClick={openOcrDownload}>
                {T('ai.ocr.download', '下载 OCR 扩展', 'Download OCR extension')}
              </Button>
            )}
            <Button
              variant="text"
              size="small"
              onClick={() => {
                void isOcrInstalled().then((value) => {
                  setOcrInstalled(value);
                  if (!value) {
                    setError(
                      T(
                        'ai.ocr.notDetected',
                        '还没有检测到 OCR 扩展：下载 APK 后点一下安装，回来再点「检测」。',
                        'OCR extension not detected yet: install the downloaded APK, then check again.',
                      ),
                    );
                  }
                });
              }}
            >
              {T('ai.ocr.check', '检测安装状态', 'Check status')}
            </Button>
          </Box>
        </Box>

        <Box sx={{ mt: 1.5 }}>
          {plugins.length === 0 ? (
            <Typography sx={{ fontSize: 12, color: tokens.text.secondary, py: 2, textAlign: 'center' }}>
              {T('ai.plugin.empty', '还没有安装插件', 'No plugins installed yet')}
            </Typography>
          ) : (
            plugins.map((plugin) => (
              <Box
                key={plugin.manifest.id}
                sx={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 1,
                  py: 1,
                  borderTop: `1px solid ${tokens.border}`,
                }}
              >
                <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
                  <Typography sx={{ fontSize: 13, fontWeight: 700 }}>
                    {plugin.manifest.name}
                    <Box component="span" sx={{ ml: 0.75, fontSize: 10.5, color: tokens.text.secondary }}>
                      v{plugin.manifest.version} · {plugin.manifest.tools.length} 个工具
                    </Box>
                  </Typography>
                  {plugin.manifest.description !== undefined && (
                    <Typography sx={{ fontSize: 11, color: tokens.text.secondary, mt: 0.25 }}>
                      {plugin.manifest.description}
                    </Typography>
                  )}
                  <Typography sx={{ fontSize: 10.5, color: tokens.text.secondary, mt: 0.25 }}>
                    {plugin.manifest.permissions.length === 0
                      ? T('ai.plugin.noPerm', '无额外权限', 'No extra permissions')
                      : plugin.manifest.permissions.map(permissionText).join(' · ')}
                  </Typography>
                </Box>
                <Switch
                  size="small"
                  checked={plugin.enabled}
                  onChange={(event) => {
                    setPluginEnabled(plugin.manifest.id, event.target.checked);
                    refresh();
                  }}
                />
                <Button
                  size="small"
                  color="error"
                  onClick={() => {
                    void removePlugin(plugin.manifest.id).then(refresh);
                  }}
                  sx={{ minWidth: 0, fontSize: 11 }}
                >
                  {T('ai.plugin.remove', '删除', 'Remove')}
                </Button>
              </Box>
            ))
          )}
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={props.onClose}>{T('ai.plugin.close', '关闭', 'Close')}</Button>
      </DialogActions>

      <Dialog open={pending !== null} onClose={() => setPending(null)} fullWidth maxWidth="xs">
        <DialogTitle sx={{ fontSize: 15, fontWeight: 700 }}>
          {T('ai.plugin.confirmTitle', '确认安装插件？', 'Install this plugin?')}
        </DialogTitle>
        <DialogContent>
          {pending !== null && (
            <Box>
              <Typography sx={{ fontSize: 13, fontWeight: 700 }}>
                {pending.manifest.name} · v{pending.manifest.version}
              </Typography>
              {pending.manifest.description !== undefined && (
                <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary, mt: 0.5 }}>
                  {pending.manifest.description}
                </Typography>
              )}
              <Typography sx={{ fontSize: 11.5, mt: 1 }}>
                {T('ai.plugin.permTitle', '它会获得这些权限：', 'It will get these permissions:')}
              </Typography>
              <Box component="ul" sx={{ pl: 2.5, my: 0.5 }}>
                {(pending.manifest.permissions.length === 0
                  ? [T('ai.plugin.none', '仅计算，不读取任何数据', 'Compute only, no data access')]
                  : pending.manifest.permissions.map(permissionText)
                ).map((line) => (
                  <li key={line}>
                    <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary }}>{line}</Typography>
                  </li>
                ))}
              </Box>
              <Typography sx={{ fontSize: 10.5, color: tokens.text.secondary, mt: 1 }}>
                {T(
                  'ai.plugin.trust',
                  '只安装你信任来源的插件；插件代码在隔离 Worker 中运行，禁止联网与写文件。',
                  'Only install plugins from sources you trust. Code runs in an isolated worker with no network or file writes.',
                )}
              </Typography>
            </Box>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPending(null)}>{T('ai.plugin.cancel', '取消', 'Cancel')}</Button>
          <Button variant="contained" onClick={confirmInstall}>
            {T('ai.plugin.install', '安装', 'Install')}
          </Button>
        </DialogActions>
      </Dialog>
    </Dialog>
  );
}
