/**
 * 顶层组件：AppShell 已包含 Tab 容器、二级页栈与全局弹层挂载。
 * 主题由 main.tsx 的 Root 通过 uiStore 受控注入。
 */
import AppShell from './ui/AppShell';

export default function App(): JSX.Element {
  return <AppShell />;
}
