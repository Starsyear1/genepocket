/**
 * 启动时的 Download 授权检查。
 *
 * 覆盖安装 / 初次安装都不会丢失 SAF 持久授权，但用户可能在系统设置里撤销、
 * 或从未授予过 → 此时文件页的「自动识别 GenePocket 序列」会静默跳过。
 * 这里在进入应用时检查一次，未授权就弹窗询问；用户选「稍后」本次启动不再打扰。
 */
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import { useEffect, useRef, useState } from 'react';

import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

import { gpT } from '../../i18n/gp';
import { getStorageRoot, isNativeFileTools, selectStorageRoot } from '../../native/fileTools';
import { useUiStore } from '../../store/uiStore';

export default function StoragePermissionPrompt(): JSX.Element | null {
  const [open, setOpen] = useState(false);
  const askedRef = useRef(false);
  const requestRef = useRef(false);

  useEffect(() => {
    if (!isNativeFileTools()) {
      return undefined;
    }
    let alive = true;
    const check = async (): Promise<void> => {
      if (askedRef.current) {
        return;
      }
      const root = await getStorageRoot();
      if (!alive || askedRef.current) {
        return;
      }
      if (root === null) {
        askedRef.current = true;
        setOpen(true);
      }
    };
    void check();
    if (!Capacitor.isNativePlatform()) {
      return () => {
        alive = false;
      };
    }
    // 从后台回到前台再确认一次（授权可能已被系统回收）；本次启动问过就不再弹
    const listener = CapacitorApp.addListener('appStateChange', (state) => {
      if (state.isActive) {
        void check();
      }
    });
    return () => {
      alive = false;
      void listener.then((handle) => handle.remove());
    };
  }, []);

  const grant = async (): Promise<void> => {
    if (requestRef.current) {
      return;
    }
    requestRef.current = true;
    const result = await selectStorageRoot();
    requestRef.current = false;
    setOpen(false);
    useUiStore.getState().showToast({
      message: result.ok
        ? gpT(
            'gp.storage.granted',
            '已授权 Download，文件页会自动识别 GenePocket 中的序列',
            'Download access granted',
          )
        : gpT('gp.storage.denied', '未授权，可稍后在文件页再授权', 'Not granted'),
    });
  };

  return (
    <Dialog open={open} onClose={() => setOpen(false)} maxWidth="xs" fullWidth>
      <DialogTitle>
        {gpT('gp.storage.title', '允许访问 Download 文件夹？', 'Allow access to Download?')}
      </DialogTitle>
      <DialogContent>
        <DialogContentText>
          {gpT(
            'gp.storage.body',
            '需要读取 Download/GenePocket 里的序列文件，用来自动识别已导入的文件、避免重复导入。只在本机读取，不会上传。',
            'GenePocket reads sequence files in Download/GenePocket to detect already-imported files. Nothing leaves your device.',
          )}
        </DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button onClick={() => setOpen(false)}>{gpT('gp.storage.later', '稍后', 'Later')}</Button>
        <Button variant="contained" onClick={() => void grant()}>
          {gpT('gp.storage.grant', '去授权', 'Authorize')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
