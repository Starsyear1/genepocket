/**
 * 已下载的说明书汇总（设置 → 酶库 → 已下载的说明书）。
 *
 * 支持搜索、单选/批量选择、查看（系统 PDF 阅读器）与批量删除；
 * 删除时同时清理 Android/data/<包名>/files/manuals 里的文件。
 */
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Checkbox from '@mui/material/Checkbox';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useMemo, useState } from 'react';

import { gpT } from '../../i18n/gp';
import { deleteAppFile, viewLocalFile } from '../../native/fileTools';
import { useEnzymeManualStore, type EnzymeManual } from '../../store/enzymeManualStore';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import BottomSheet from '../components/BottomSheet';

export interface ManualManagerSheetProps {
  open: boolean;
  onClose: () => void;
}

interface ManualRow extends EnzymeManual {
  key: string;
}

const SUPPLIER_LABEL: Readonly<Record<string, string>> = {
  NEB: 'NEB',
  Thermo: 'Thermo',
  Takara: 'Takara',
};

/** 供应商显示名（愚公在英文界面显示 Yugong） */
function supplierLabel(supplier: string): string {
  if (supplier === 'Yugong') {
    return gpT('gp.enzymes.yugong', '愚公生物', 'Yugong');
  }
  return SUPPLIER_LABEL[supplier] ?? supplier;
}

/** 已下载的说明书汇总 */
export function ManualManagerSheet(props: ManualManagerSheetProps): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const T = (key: string, zh: string, en: string): string => gpT(key, zh, en);
  const showToast = useUiStore((state) => state.showToast);
  const openConfirm = useUiStore((state) => state.openConfirm);
  const manuals = useEnzymeManualStore((state) => state.manuals);
  const removeByPath = useEnzymeManualStore((state) => state.removeByPath);

  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const rows = useMemo<ManualRow[]>(() => {
    const out: ManualRow[] = [];
    for (const [enzyme, list] of Object.entries(manuals)) {
      for (const item of list) {
        out.push({ ...item, enzyme, key: item.path });
      }
    }
    return out.sort((left, right) => right.addedAt - left.addedAt);
  }, [manuals]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length === 0) {
      return rows;
    }
    return rows.filter((row) => {
      const supplier = row.supplier === undefined ? '' : supplierLabel(row.supplier);
      return `${row.enzyme} ${row.fileName} ${supplier} ${row.variant ?? ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [rows, query]);

  const selectedRows = filtered.filter((row) => selected.has(row.key));
  const allSelected = filtered.length > 0 && selectedRows.length === filtered.length;

  const toggleOne = (key: string): void => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const toggleAll = (): void => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        for (const row of filtered) {
          next.delete(row.key);
        }
      } else {
        for (const row of filtered) {
          next.add(row.key);
        }
      }
      return next;
    });
  };

  const invertSelection = (): void => {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const row of filtered) {
        if (next.has(row.key)) {
          next.delete(row.key);
        } else {
          next.add(row.key);
        }
      }
      return next;
    });
  };

  const viewManual = async (entry: EnzymeManual): Promise<void> => {
    const ok = await viewLocalFile(entry.path, 'application/pdf');
    if (!ok) {
      showToast({
        message: T(
          'gp.manuals.viewFailed',
          '文件已丢失或没有可打开 PDF 的应用',
          'File missing or no PDF viewer installed',
        ),
      });
    }
  };

  const deleteEntries = (entries: ManualRow[]): void => {
    if (entries.length === 0) {
      return;
    }
    openConfirm({
      title: T('gp.manuals.deleteTitle', '删除说明书？', 'Delete manuals?'),
      body: T(
        'gp.manuals.deleteBody',
        `将删除 ${entries.length} 份说明书文件，删除后需重新下载或导入。`,
        `${entries.length} manual file(s) will be deleted; download or import them again later.`,
      ),
      confirmLabel: T('gp.manuals.delete', '删除', 'Delete'),
      destructive: true,
      onConfirm: () => {
        void (async () => {
          let deleted = 0;
          for (const entry of entries) {
            const ok = await deleteAppFile(entry.path);
            removeByPath(entry.enzyme, entry.path);
            if (ok) {
              deleted += 1;
            }
          }
          setSelected((prev) => {
            const next = new Set(prev);
            for (const entry of entries) {
              next.delete(entry.key);
            }
            return next;
          });
          showToast({
            message:
              deleted === entries.length
                ? T(
                    'gp.manuals.deleted',
                    `已删除 ${deleted} 份说明书`,
                    `Deleted ${deleted} manual(s)`,
                  )
                : T(
                    'gp.manuals.deletedPartial',
                    `已移除 ${entries.length} 条记录（${deleted} 个文件删除成功）`,
                    `Removed ${entries.length} record(s); ${deleted} file(s) deleted`,
                  ),
          });
        })();
      },
    });
  };

  return (
    <BottomSheet
      open={props.open}
      onClose={() => {
        setSelected(new Set());
        props.onClose();
      }}
      title={T('gp.manuals.title', '已下载的说明书', 'Downloaded manuals')}
    >
      <Box sx={{ px: 0.25, pb: 2 }}>
        <TextField
          fullWidth
          size="small"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={T(
            'gp.manuals.search',
            '搜索酶名 / 文件名 / 供应商 / 规格',
            'Search enzyme, file, supplier or variant',
          )}
          sx={{ mb: 1 }}
        />

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 1, flexWrap: 'wrap' }}>
          <ButtonBase
            onClick={toggleAll}
            disabled={filtered.length === 0}
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 0.25,
              px: 0.5,
              minHeight: 34,
              borderRadius: '8px',
            }}
          >
            <Checkbox
              size="small"
              checked={allSelected}
              indeterminate={selectedRows.length > 0 && !allSelected}
              tabIndex={-1}
              disableRipple
              sx={{ p: 0.5 }}
            />
            <Typography sx={{ fontSize: 12, fontWeight: 700 }}>
              {T('gp.manuals.selectAll', '全选', 'Select all')}
            </Typography>
          </ButtonBase>
          <Button size="small" onClick={invertSelection}>
            {T('gp.common.invert', '反选', 'Invert')}
          </Button>
          <Typography sx={{ fontSize: 11, color: tokens.text.secondary }}>
            {`${selectedRows.length} / ${filtered.length}`}
          </Typography>
          <Box sx={{ flex: 1 }} />
          <Button
            size="small"
            color="error"
            variant="outlined"
            disabled={selectedRows.length === 0}
            onClick={() => deleteEntries(selectedRows)}
            sx={{ minHeight: 36 }}
          >
            {T('gp.manuals.deleteSelected', '删除选中', 'Delete selected')}
          </Button>
        </Box>

        {filtered.length === 0 ? (
          <Box sx={{ py: 5, textAlign: 'center' }}>
            <Typography sx={{ fontSize: 13, color: tokens.text.secondary }}>
              {rows.length === 0
                ? T(
                    'gp.manuals.empty',
                    '还没有下载或导入说明书。可在「酶库数据管理」中下载。',
                    'No manuals yet. Download them in Enzyme data manager.',
                  )
                : T('gp.manuals.noMatch', '没有匹配的说明书', 'No matching manuals')}
            </Typography>
          </Box>
        ) : (
          filtered.map((row) => {
            const supplier =
              row.supplier === undefined ? '' : supplierLabel(row.supplier);
            const meta = [supplier, row.variant, row.spec]
              .filter((item): item is string => item !== undefined && item.length > 0)
              .join(' · ');
            return (
              <Box
                key={row.key}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 0.5,
                  px: 0.5,
                  py: 0.5,
                  borderBottom: `1px solid ${tokens.border}`,
                }}
              >
                <Checkbox
                  size="small"
                  checked={selected.has(row.key)}
                  onChange={() => toggleOne(row.key)}
                  inputProps={{ 'aria-label': row.fileName }}
                  sx={{ p: 0.5 }}
                />
                <ButtonBase
                  onClick={() => void viewManual(row)}
                  sx={{
                    flex: 1,
                    minWidth: 0,
                    display: 'block',
                    textAlign: 'left',
                    py: 0.5,
                    borderRadius: '8px',
                    '&:hover': { bgcolor: tokens.bg.surface },
                  }}
                >
                  <Typography sx={{ fontSize: 12.5, fontWeight: 700 }} noWrap>
                    {row.enzyme}
                  </Typography>
                  <Typography
                    sx={{ fontSize: 10.5, color: tokens.text.secondary, wordBreak: 'break-all' }}
                  >
                    {row.fileName}
                  </Typography>
                  <Typography sx={{ fontSize: 10, color: tokens.text.secondary }}>
                    {`${meta.length > 0 ? `${meta} · ` : ''}${new Date(row.addedAt).toLocaleDateString()}`}
                  </Typography>
                </ButtonBase>
                <Button
                  size="small"
                  color="error"
                  onClick={() => deleteEntries([row])}
                  sx={{ minHeight: 32, flex: '0 0 auto', px: 0.75, fontSize: 11 }}
                >
                  {T('gp.manuals.deleteOne', '删除', 'Delete')}
                </Button>
              </Box>
            );
          })
        )}
      </Box>
    </BottomSheet>
  );
}

export default ManualManagerSheet;
