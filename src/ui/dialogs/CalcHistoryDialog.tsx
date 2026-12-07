/**
 * 通用计算器历史记录弹层（DpnI 酶量 / 酶切反应体系共用）。
 *
 * 交互与连接反应计算器一致：点击载入并修改，长按进入多选，可批量删除、
 * 单条重命名。记录本身由 calcLibraryStore 持久化。
 */
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EditIcon from '@mui/icons-material/Edit';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useRef, useState } from 'react';

import { gpT } from '../../i18n/gp';
import { useCalcLibraryStore, type SavedCalculation } from '../../store/calcLibraryStore';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { gpPalette } from '../gp/gp';

export interface CalcHistoryDialogProps {
  open: boolean;
  title: string;
  records: readonly SavedCalculation[];
  /** 当前表单对应的记录 id（用于标「编辑中」） */
  editingId: string | null;
  /** 每条记录的摘要行 */
  summary: (record: SavedCalculation) => string;
  onClose: () => void;
  onLoad: (record: SavedCalculation) => void;
  /** 删除后通知页面清理 editingId */
  onDeleted?: (ids: readonly string[]) => void;
}

/** 时间戳 → 紧凑的本地时间文本 */
function formatTime(ts: number): string {
  const date = new Date(ts);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function CalcHistoryDialog(props: CalcHistoryDialogProps): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const p = gpPalette(resolvedMode);
  // 订阅语言
  useUiStore((s) => s.language);
  const showToast = useUiStore((s) => s.showToast);
  const openConfirm = useUiStore((s) => s.openConfirm);
  const T = (key: string, zh: string, en: string): string => gpT(key, zh, en);

  const [selectMode, setSelectMode] = useState(false);
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [renameTargetId, setRenameTargetId] = useState<string | null>(null);
  const [renameInput, setRenameInput] = useState('');
  const pressTimerRef = useRef(0);
  const pressLongFiredRef = useRef(false);
  const pressStartRef = useRef<{ x: number; y: number } | null>(null);

  const reset = (): void => {
    setSelectMode(false);
    setCheckedIds([]);
    setRenameTargetId(null);
  };

  const clearPressTimer = (): void => {
    if (pressTimerRef.current !== 0) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = 0;
    }
    pressStartRef.current = null;
  };

  const beginSelect = (id: string): void => {
    setSelectMode(true);
    setCheckedIds((prev) => (prev.includes(id) ? prev : [id]));
  };

  const toggleChecked = (id: string): void => {
    setCheckedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const deleteChecked = (): void => {
    if (checkedIds.length === 0) {
      return;
    }
    openConfirm({
      title: T('gp.calc.deleteTitle', '删除历史记录', 'Delete saved records'),
      body: T(
        'gp.calc.deleteBody',
        `删除选中的 ${checkedIds.length} 条记录？此操作不可撤销。`,
        `Delete ${checkedIds.length} selected record(s)? This cannot be undone.`,
      ),
      confirmLabel: T('gp.common.delete', '删除', 'Delete'),
      destructive: true,
      onConfirm: () => {
        useCalcLibraryStore.getState().removeCalculations(checkedIds);
        props.onDeleted?.(checkedIds);
        reset();
        showToast({ message: T('gp.calc.deleted', '已删除', 'Deleted') });
      },
    });
  };

  const confirmRename = (): void => {
    if (renameTargetId === null) {
      return;
    }
    const name = renameInput.trim();
    if (name === '') {
      return;
    }
    useCalcLibraryStore.getState().renameCalculation(renameTargetId, name);
    setRenameTargetId(null);
  };

  return (
    <>
      <Dialog
        open={props.open}
        onClose={() => {
          reset();
          props.onClose();
        }}
        fullWidth
        maxWidth="sm"
      >
        <DialogTitle sx={{ pb: 0.5 }}>
          {props.title}
          <Typography
            component="span"
            sx={{ display: 'block', fontSize: 10.5, color: p.sub, fontWeight: 400, mt: 0.25 }}
          >
            {T('gp.calc.selectHint', '长按记录可勾选批量处理', 'Long-press a record to select')}
          </Typography>
        </DialogTitle>
        <DialogContent dividers sx={{ p: 0 }}>
          {props.records.length === 0 ? (
            <Typography sx={{ p: 2, fontSize: 12, color: p.sub }}>
              {T('gp.calc.historyEmpty', '还没有保存过记录', 'No saved records yet')}
            </Typography>
          ) : (
            props.records.map((record) => {
              const checked = checkedIds.includes(record.id);
              return (
                <Box
                  key={record.id}
                  onPointerDown={(event) => {
                    if (event.pointerType === 'mouse' && event.button !== 0) {
                      return;
                    }
                    pressLongFiredRef.current = false;
                    clearPressTimer();
                    pressStartRef.current = { x: event.clientX, y: event.clientY };
                    pressTimerRef.current = window.setTimeout(() => {
                      pressTimerRef.current = 0;
                      pressLongFiredRef.current = true;
                      beginSelect(record.id);
                    }, 500);
                  }}
                  onPointerMove={(event) => {
                    const start = pressStartRef.current;
                    if (start === null) {
                      return;
                    }
                    if (Math.abs(event.clientX - start.x) > 10 || Math.abs(event.clientY - start.y) > 10) {
                      clearPressTimer();
                    }
                  }}
                  onPointerUp={clearPressTimer}
                  onPointerLeave={clearPressTimer}
                  onPointerCancel={clearPressTimer}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    beginSelect(record.id);
                  }}
                  onClick={() => {
                    if (pressLongFiredRef.current) {
                      pressLongFiredRef.current = false;
                      return;
                    }
                    if (selectMode) {
                      toggleChecked(record.id);
                    } else {
                      props.onLoad(record);
                    }
                  }}
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 0.5,
                    px: 1,
                    py: 0.75,
                    borderBottom: `1px solid ${p.border}`,
                    bgcolor: checked ? p.blueSoft : 'transparent',
                    cursor: 'pointer',
                  }}
                >
                  {selectMode && (
                    <Checkbox
                      size="small"
                      checked={checked}
                      onClick={(event) => event.stopPropagation()}
                      onPointerDown={(event) => event.stopPropagation()}
                      onChange={() => toggleChecked(record.id)}
                      inputProps={{ 'aria-label': record.name }}
                    />
                  )}
                  <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
                    <Typography sx={{ fontSize: 13.5, fontWeight: 700, color: p.text }} noWrap>
                      {record.name}
                      {record.id === props.editingId && (
                        <Box component="span" sx={{ ml: 0.75, fontSize: 10.5, color: p.blue, fontWeight: 700 }}>
                          {T('gp.calc.current', '编辑中', 'Editing')}
                        </Box>
                      )}
                    </Typography>
                    <Typography sx={{ fontSize: 10.5, color: p.sub }} noWrap>
                      {props.summary(record)}
                    </Typography>
                    <Typography sx={{ fontSize: 10, color: p.faint }} noWrap>
                      {formatTime(record.updatedAt)}
                    </Typography>
                  </Box>
                  {!selectMode && (
                    <>
                      <IconButton
                        size="small"
                        aria-label={T('gp.calc.rename', '重命名', 'Rename')}
                        onClick={(event) => {
                          event.stopPropagation();
                          setRenameTargetId(record.id);
                          setRenameInput(record.name);
                        }}
                        onPointerDown={(event) => event.stopPropagation()}
                      >
                        <EditIcon sx={{ fontSize: 17, color: p.sub }} />
                      </IconButton>
                      <IconButton
                        size="small"
                        aria-label={T('gp.calc.load', '载入', 'Load')}
                        onClick={(event) => {
                          event.stopPropagation();
                          props.onLoad(record);
                        }}
                        onPointerDown={(event) => event.stopPropagation()}
                      >
                        <Typography sx={{ fontSize: 11, fontWeight: 700, color: p.blue }}>
                          {T('gp.calc.loadShort', '载入', 'Load')}
                        </Typography>
                      </IconButton>
                    </>
                  )}
                </Box>
              );
            })
          )}
        </DialogContent>
        <DialogActions sx={{ px: 2, pb: 2, gap: 1 }}>
          {selectMode ? (
            <>
              <Button
                onClick={() =>
                  setCheckedIds(
                    checkedIds.length === props.records.length ? [] : props.records.map((record) => record.id),
                  )
                }
              >
                {checkedIds.length === props.records.length
                  ? T('gp.calc.unselectAll', '取消全选', 'Clear')
                  : T('gp.calc.selectAll', '全选', 'Select all')}
              </Button>
              <Button
                onClick={() =>
                  setCheckedIds(
                    props.records
                      .filter((record) => !checkedIds.includes(record.id))
                      .map((record) => record.id),
                  )
                }
              >
                {T('gp.calc.invert', '反选', 'Invert')}
              </Button>
              <Typography sx={{ fontSize: 11.5, color: p.sub }}>
                {T('gp.calc.selectedCount', `已选 ${checkedIds.length} 项`, `${checkedIds.length} selected`)}
              </Typography>
              <Box sx={{ flex: '1 1 auto' }} />
              <Button
                color="error"
                startIcon={<DeleteOutlineIcon />}
                disabled={checkedIds.length === 0}
                onClick={deleteChecked}
              >
                {T('gp.common.delete', '删除', 'Delete')}
              </Button>
              <Button
                startIcon={<EditIcon />}
                disabled={checkedIds.length !== 1}
                onClick={() => {
                  if (checkedIds.length === 1) {
                    const target = props.records.find((record) => record.id === checkedIds[0]);
                    if (target !== undefined) {
                      setRenameTargetId(target.id);
                      setRenameInput(target.name);
                    }
                  }
                }}
              >
                {T('gp.calc.rename', '重命名', 'Rename')}
              </Button>
              <Button color="inherit" onClick={reset}>
                {T('gp.common.done', '完成', 'Done')}
              </Button>
            </>
          ) : (
            <>
              <Box sx={{ flex: '1 1 auto' }} />
              <Button color="inherit" onClick={props.onClose}>
                {T('gp.common.cancel', '关闭', 'Close')}
              </Button>
            </>
          )}
        </DialogActions>
      </Dialog>

      <Dialog open={renameTargetId !== null} onClose={() => setRenameTargetId(null)} fullWidth maxWidth="xs">
        <DialogTitle>{T('gp.calc.renameTitle', '重命名记录', 'Rename record')}</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            fullWidth
            size="small"
            margin="dense"
            label={T('gp.calc.name', '名称', 'Name')}
            value={renameInput}
            onChange={(event) => setRenameInput(event.target.value)}
            sx={{ '& .MuiOutlinedInput-root': { fontSize: 14 } }}
          />
        </DialogContent>
        <DialogActions sx={{ px: 2, pb: 2 }}>
          <Button color="inherit" onClick={() => setRenameTargetId(null)}>
            {T('gp.common.cancel', '取消', 'Cancel')}
          </Button>
          <Button variant="contained" onClick={confirmRename} disabled={renameInput.trim() === ''}>
            {T('gp.common.save', '保存', 'Save')}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

export default CalcHistoryDialog;
