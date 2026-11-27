/**
 * 常用酶列表 CSV 的导入 / 导出（酶切显示设置、酶库数据管理共用）。
 *
 * 导入：系统文件选择器（Android SAF / 浏览器 input）→ 解析 → 确认替换当前名单。
 * 导出：当前名单按一行一个酶名写出，Android 走系统分享，浏览器直接下载。
 * 文件名用 ASCII（与密码子频率表一致），分享面板才能正确识别为 text/csv。
 */
import { buildCommonEnzymeCsv, parseCommonEnzymeCsv } from '../data/enzymeCsv';
import { ENZYMES } from '../data/enzymes';
import { gpT } from '../i18n/gp';
import { pickedFileBytes, pickNativeFiles } from '../native/fileTools';
import { shareBinaryFile } from '../native/share';
import { commonEnzymeNames, useEnzymeCommonStore } from '../store/enzymeCommonStore';
import { useUiStore } from '../store/uiStore';

export const COMMON_ENZYME_CSV_FILE = 'common_enzymes.csv';

/** UTF-8 优先，失败时按 GBK（Excel 中文 CSV）再解一次 */
function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    try {
      return new TextDecoder('gbk').decode(bytes);
    } catch {
      return new TextDecoder('utf-8').decode(bytes);
    }
  }
}

function pickWebCsv(): Promise<{ fileName: string; text: string } | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.csv,text/csv,text/plain';
    let settled = false;
    const finish = (value: { fileName: string; text: string } | null): void => {
      if (!settled) {
        settled = true;
        resolve(value);
      }
    };
    input.addEventListener('cancel', () => finish(null));
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (file === undefined) {
        finish(null);
        return;
      }
      void file
        .arrayBuffer()
        .then((buffer) => {
          finish({ fileName: file.name, text: decodeText(new Uint8Array(buffer)) });
        })
        .catch(() => finish(null));
    });
    input.click();
  });
}

async function pickCsvText(): Promise<{ fileName: string; text: string } | null> {
  const nativeFiles = await pickNativeFiles();
  if (nativeFiles !== null) {
    if (nativeFiles.length === 0) {
      return null;
    }
    const file = nativeFiles[0];
    return { fileName: file.name, text: decodeText(pickedFileBytes(file)) };
  }
  return pickWebCsv();
}

/** 导出当前常用酶名单（一行一个，可直接用 Excel 编辑） */
export async function exportCommonEnzymeCsv(): Promise<void> {
  const ui = useUiStore.getState();
  const names = commonEnzymeNames(useEnzymeCommonStore.getState().custom);
  if (names.length === 0) {
    ui.showToast({
      message: gpT(
        'gp.enzcsv.emptyExport',
        '当前常用酶为空，请先勾选或用「恢复默认」回到内置 74 个',
        'No common enzymes selected. Star some enzymes or use Reset.',
      ),
    });
    return;
  }
  const text = buildCommonEnzymeCsv(names);
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const successMsg = gpT(
    'gp.enzcsv.exported',
    `已导出 ${names.length} 个常用酶`,
    `Exported ${names.length} common enzymes`,
  );

  try {
    const result = await shareBinaryFile(blob, COMMON_ENZYME_CSV_FILE);
    if (!result.canceled) {
      ui.showToast({ message: successMsg });
    }
  } catch {
    // 浏览器不支持分享文件时退化为下载
    try {
      downloadBlob(blob, COMMON_ENZYME_CSV_FILE);
      ui.showToast({ message: successMsg });
    } catch {
      ui.showToast({
        message: gpT('gp.enzcsv.exportFail', '导出失败，请重试', 'Export failed. Try again.'),
      });
    }
  }
}

function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** 选择 CSV 并整体替换常用酶名单；文件里的名称按酶库规范化 */
export async function importCommonEnzymeCsv(): Promise<void> {
  const ui = useUiStore.getState();
  let picked: { fileName: string; text: string } | null;
  try {
    picked = await pickCsvText();
  } catch {
    ui.showToast({
      message: gpT('gp.enzcsv.readFail', '读取文件失败，请重试', 'Could not read the file. Try again.'),
    });
    return;
  }
  if (picked === null) {
    return;
  }
  const result = parseCommonEnzymeCsv(picked.text, ENZYMES);
  if (result.total === 0) {
    ui.showToast({
      message: gpT('gp.enzcsv.empty', '文件里没有酶名', 'No enzyme names found in the file'),
    });
    return;
  }
  if (result.names.length === 0) {
    ui.showToast({
      message: gpT(
        'gp.enzcsv.noneKnown',
        `没有可识别的酶（${result.unknown.length} 个名称不在酶库中）`,
        `No recognized enzymes (${result.unknown.length} names not in the library)`,
      ),
    });
    return;
  }

  const ignored =
    result.unknown.length > 0
      ? gpT(
          'gp.enzcsv.unknownSuffix',
          `；另有 ${result.unknown.length} 个名称不在酶库中，将忽略`,
          `; ${result.unknown.length} unknown names will be ignored`,
        )
      : '';
  const body = gpT(
    'gp.enzcsv.confirmBody',
    `将用文件中的 ${result.names.length} 个酶替换当前常用酶列表${ignored}。`,
    `Replace the current common enzyme list with ${result.names.length} enzymes from the file${ignored}.`,
  );

  ui.openConfirm({
    title: gpT('gp.enzcsv.importTitle', '导入常用酶列表', 'Import common enzyme list'),
    body,
    confirmLabel: gpT('gp.enzcsv.importAction', '导入', 'Import'),
    destructive: true,
    onConfirm: () => {
      useEnzymeCommonStore.getState().setNames(result.names);
      useUiStore.getState().showToast({
        message: gpT(
          'gp.enzcsv.imported',
          `已导入 ${result.names.length} 个常用酶`,
          `Imported ${result.names.length} common enzymes`,
        ),
      });
    },
  });
}
