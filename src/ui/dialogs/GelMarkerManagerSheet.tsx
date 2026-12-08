/**
 * 电泳 Marker 管理弹层（设置 → 酶库 → 电泳 Marker）。
 *
 * 支持新建 / 编辑名称与条带 / 删除自定义 Marker / 设为当前。
 * 条带输入用空格、逗号或换行分隔，保存时自动去重并按降序排列。
 */
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import AddIcon from '@mui/icons-material/Add';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Divider from '@mui/material/Divider';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';

import { formatGelSize } from '../../core/gel';
import { gpT } from '../../i18n/gp';
import { normalizeBands, useGelMarkerStore } from '../../store/gelMarkerStore';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import BottomSheet from '../components/BottomSheet';

export interface GelMarkerManagerSheetProps {
  open: boolean;
  onClose: () => void;
}

/** "500, 1000 2000\n3000" → [3000, 2000, 1000, 500] */
function parseBands(text: string): number[] {
  return normalizeBands(
    text
      .split(/[^0-9.]+/)
      .map((piece) => Number(piece))
      .filter((value) => Number.isFinite(value)),
  );
}

export function GelMarkerManagerSheet(props: GelMarkerManagerSheetProps): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const T = (key: string, zh: string, en: string): string => gpT(key, zh, en);

  const markers = useGelMarkerStore((state) => state.markers);
  const selectedId = useGelMarkerStore((state) => state.selectedId);
  const addMarker = useGelMarkerStore((state) => state.addMarker);
  const updateMarker = useGelMarkerStore((state) => state.updateMarker);
  const removeMarker = useGelMarkerStore((state) => state.removeMarker);
  const selectMarker = useGelMarkerStore((state) => state.selectMarker);
  const showToast = useUiStore((state) => state.showToast);

  /** null = 正在新建 */
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [bandsText, setBandsText] = useState('');

  const loadIntoForm = (id: string): void => {
    const marker = markers.find((item) => item.id === id);
    if (marker === undefined) {
      return;
    }
    setEditingId(id);
    setName(marker.name);
    setBandsText(marker.bands.join(', '));
  };

  // 打开弹层时默认带出当前 Marker
  useEffect(() => {
    if (props.open) {
      loadIntoForm(selectedId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.open, selectedId]);

  const startNew = (): void => {
    setEditingId(null);
    // 新建 Marker 统一以内置 Marker 为模板，保留条带后再改名称/大小
    const template = markers.find((marker) => marker.builtin === true) ?? markers[0];
    if (template === undefined) {
      setName('');
      setBandsText('');
      return;
    }
    const base = T('gp.gelMarker.copyName', `${template.name} 副本`, `${template.name} copy`);
    let candidate = base;
    let index = 2;
    while (markers.some((marker) => marker.name === candidate)) {
      candidate = `${base} ${index}`;
      index += 1;
    }
    setName(candidate);
    setBandsText(template.bands.join(', '));
  };

  const save = (): void => {
    if (editingMarker?.builtin === true) {
      return;
    }
    const bands = parseBands(bandsText);
    if (name.trim() === '') {
      showToast({ message: T('gp.marker.needName', '请填写 Marker 名称', 'Enter a marker name') });
      return;
    }
    if (bands.length === 0) {
      showToast({ message: T('gp.marker.needBands', '请至少填写一条条带大小', 'Add at least one band') });
      return;
    }
    if (editingId === null) {
      const id = addMarker(name, bands);
      if (id !== null) {
        setEditingId(id);
        showToast({ message: T('gp.marker.added', 'Marker 已保存', 'Marker saved') });
      }
      return;
    }
    updateMarker(editingId, { name, bands });
    showToast({ message: T('gp.marker.updated', 'Marker 已更新', 'Marker updated') });
  };

  const remove = (): void => {
    if (editingId === null) {
      return;
    }
    const marker = markers.find((item) => item.id === editingId);
    if (marker === undefined || marker.builtin === true) {
      return;
    }
    removeMarker(editingId);
    showToast({
      message: T('gp.marker.removed', `已删除「${marker.name}」`, `Deleted “${marker.name}”`),
    });
    const remaining = markers.filter((item) => item.id !== editingId);
    if (remaining.length > 0) {
      loadIntoForm(remaining[0].id);
    } else {
      startNew();
    }
  };

  const editingMarker = editingId === null ? undefined : markers.find((item) => item.id === editingId);
  /** 内置 Marker 只读：名称 / 条带 / 保存 / 删除全部禁用 */
  const builtinEditing = editingMarker?.builtin === true;

  return (
    <BottomSheet
      open={props.open}
      onClose={props.onClose}
      title={T('gp.marker.title', '电泳 Marker', 'Gel markers')}
      actions={
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Button variant="outlined" onClick={startNew} sx={{ flex: '1 1 0', minHeight: 44 }}>
            {T('gp.marker.new', '新建', 'New')}
          </Button>
          <Button
            variant="contained"
            onClick={save}
            disabled={builtinEditing}
            sx={{ flex: '1 1 0', minHeight: 44 }}
          >
            {T('gp.marker.save', '保存', 'Save')}
          </Button>
        </Box>
      }
    >
      <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary, mb: 1, lineHeight: 1.55 }}>
        {T(
          'gp.marker.hint',
          '内置 Marker 不可编辑或删除；新建 Marker 会以内置 Marker 的条带为模板，可继续修改名称与条带大小。',
          'Built-in markers are read-only. New markers start from the built-in template and can be renamed or edited.',
        )}
      </Typography>

      {builtinEditing && (
        <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary, mb: 1 }}>
          {T(
            'gp.marker.builtinReadonly',
            '当前为内置 Marker（只读）。点「新建」以内置条带为模板创建一个可编辑的 Marker。',
            'This is a built-in marker (read-only). Tap “New” to create an editable copy from it.',
          )}
        </Typography>
      )}

      <Box sx={{ border: `1px solid ${tokens.border}`, borderRadius: 2, overflow: 'hidden' }}>
        {/* 新建入口常驻列表顶部：保存后仍可直接新建第二个 Marker */}
        <Box
          role="button"
          tabIndex={0}
          onClick={startNew}
          sx={{
            px: 1.25,
            py: 1,
            display: 'flex',
            alignItems: 'center',
            gap: 0.75,
            cursor: 'pointer',
            color: 'primary.main',
            borderBottom: `1px solid ${tokens.border}`,
            bgcolor: editingId === null ? tokens.bg.surfaceAlt : 'transparent',
          }}
        >
          <AddIcon fontSize="small" />
          <Typography sx={{ fontSize: 13, fontWeight: 600 }}>
            {T('gp.marker.new', '新建 Marker', 'New marker')}
          </Typography>
        </Box>
        {markers.map((marker, index) => {
          const isCurrent = marker.id === selectedId;
          const isEditing = marker.id === editingId;
          return (
            <Box
              key={marker.id}
              role="button"
              tabIndex={0}
              onClick={() => {
                loadIntoForm(marker.id);
                selectMarker(marker.id);
              }}
              sx={{
                px: 1.25,
                py: 1,
                display: 'flex',
                alignItems: 'center',
                gap: 1,
                cursor: 'pointer',
                bgcolor: isEditing ? tokens.bg.surfaceAlt : 'transparent',
                borderBottom: index === markers.length - 1 ? 'none' : `1px solid ${tokens.border}`,
              }}
            >
              <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
                <Typography sx={{ fontSize: 13, fontWeight: 600 }} noWrap>
                  {marker.name}
                </Typography>
                <Typography sx={{ fontSize: 10.5, color: tokens.text.secondary }} noWrap>
                  {marker.bands.length} {T('gp.marker.bandCount', '条', 'band(s)')} ·{' '}
                  {marker.bands
                    .slice(0, 4)
                    .map((size) => formatGelSize(size))
                    .join(', ')}
                  {marker.bands.length > 4 ? ' …' : ''}
                </Typography>
              </Box>
              {marker.builtin === true && (
                <Chip
                  size="small"
                  variant="outlined"
                  label={T('gp.marker.builtin', '内置', 'Built-in')}
                  sx={{ height: 20, fontSize: 10 }}
                />
              )}
              {isCurrent && (
                <Chip
                  size="small"
                  label={T('gp.marker.current', '当前', 'Current')}
                  sx={{ height: 20, fontSize: 10 }}
                />
              )}
            </Box>
          );
        })}
      </Box>

      <Divider sx={{ my: 1.5 }} />

      <Typography sx={{ fontSize: 12, fontWeight: 700, mb: 0.75 }}>
        {editingId === null
          ? T('gp.marker.newTitle', '新建 Marker', 'New marker')
          : T('gp.marker.editTitle', '编辑 Marker', 'Edit marker')}
      </Typography>
      <TextField
        fullWidth
        size="small"
        label={T('gp.marker.name', '名称', 'Name')}
        value={name}
        onChange={(event) => setName(event.target.value)}
        disabled={builtinEditing}
        sx={{ mb: 1 }}
      />
      <TextField
        fullWidth
        multiline
        minRows={3}
        label={T('gp.marker.bands', '条带大小（bp）', 'Band sizes (bp)')}
        value={bandsText}
        onChange={(event) => setBandsText(event.target.value)}
        disabled={builtinEditing}
        placeholder="10000, 8000, 6000, 5000, 4000, 3000, 2000, 1500, 1000, 500"
        inputProps={{ style: { fontFamily: 'var(--gp-font-mono)', fontSize: 12 } }}
      />
      <Box sx={{ display: 'flex', gap: 1, mt: 1 }}>
        <Button
          variant="outlined"
          color="error"
          startIcon={<DeleteOutlineIcon />}
          disabled={editingMarker === undefined || builtinEditing}
          onClick={remove}
          sx={{ minHeight: 42 }}
        >
          {T('gp.marker.delete', '删除', 'Delete')}
        </Button>
        <Button
          variant="text"
          disabled={editingId === null || editingId === selectedId}
          onClick={() => {
            if (editingId !== null) {
              selectMarker(editingId);
              showToast({ message: T('gp.marker.selected', '已设为当前 Marker', 'Set as current marker') });
            }
          }}
          sx={{ minHeight: 42 }}
        >
          {T('gp.marker.setCurrent', '设为当前', 'Set current')}
        </Button>
      </Box>
    </BottomSheet>
  );
}

export default GelMarkerManagerSheet;
