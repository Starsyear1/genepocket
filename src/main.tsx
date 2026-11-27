import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import App from './App';
import './styles/index.css';
import { useUiStore } from './store/uiStore';
import { ThemeProvider } from './theme/ThemeProvider';

const container = document.getElementById('root');

if (container === null) {
  // 宁可显式报错也不静默白屏：说明 index.html 的根节点被改坏了
  throw new Error('[gp:main] #root not found');
}

/**
 * 主题受控：`uiStore.themeMode`（settings 里持久化）→ ThemeProvider。
 * 三态（light / dark / system）在这里统一解析，组件内不再各自判断系统偏好。
 */
function Root(): JSX.Element {
  const themeMode = useUiStore((state) => state.themeMode);
  const setThemeMode = useUiStore((state) => state.setThemeMode);
  return (
    <ThemeProvider mode={themeMode} onModeChange={setThemeMode}>
      <App />
    </ThemeProvider>
  );
}

createRoot(container).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
