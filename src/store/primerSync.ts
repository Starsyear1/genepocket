/**
 * 通用引物库变更 → 所有已保存文件中的通用引物注释同步。
 *
 * 通用引物注释本身不写入 GenBank，也不进入自定义引物库；
 * 但改名 / 删除时必须让所有文件里的注释跟着变化。
 */
import { loadDocument, writeDocument } from './persist';
import { useDocStore } from './docStore';
import { usePrimerLibraryStore } from './primerLibraryStore';

async function otherDocs(): Promise<Array<{ id: string; doc: import('../types').SequenceDoc }>> {
  const currentId = useDocStore.getState().current?.id ?? null;
  const recent = useDocStore.getState().recent.filter((item) => item.docId !== currentId);
  const out: Array<{ id: string; doc: import('../types').SequenceDoc }> = [];
  for (const item of recent) {
    const doc = await loadDocument(item.docId);
    if (doc !== null) {
      out.push({ id: item.docId, doc });
    }
  }
  return out;
}

/** 通用引物改名：更新当前文件 + 其他文件的注释名称 */
export async function renameUniversalPrimerEverywhere(
  libraryId: string,
  entryId: string,
  name: string,
): Promise<number> {
  let changed = 0;
  const current = useDocStore.getState().current;
  if (current !== null) {
    const targets = current.primers.filter(
      (primer) =>
        primer.universal?.libraryId === libraryId && primer.universal?.entryId === entryId,
    );
    for (const primer of targets) {
      useDocStore.getState().updatePrimer(primer.id, { name });
      changed += 1;
    }
  }
  for (const { id, doc } of await otherDocs()) {
    let touched = false;
    const primers = doc.primers.map((primer) => {
      if (
        primer.universal?.libraryId === libraryId &&
        primer.universal?.entryId === entryId
      ) {
        touched = true;
        changed += 1;
        return { ...primer, name };
      }
      return primer;
    });
    if (touched) {
      await writeDocument({ ...doc, primers, updatedAt: Date.now() });
      void id;
    }
  }
  return changed;
}

/** 通用引物库改名：更新所有文件中该引物注释显示的来源库名称 */
export async function renameUniversalLibraryEverywhere(
  libraryId: string,
  name: string,
): Promise<number> {
  let changed = 0;
  const current = useDocStore.getState().current;
  if (current !== null) {
    const targets = current.primers.filter(
      (primer) => primer.universal?.libraryId === libraryId,
    );
    for (const primer of targets) {
      useDocStore.getState().updatePrimer(primer.id, {
        universal: { ...primer.universal!, libraryName: name },
      });
      changed += 1;
    }
  }
  for (const { doc } of await otherDocs()) {
    let touched = false;
    const primers = doc.primers.map((primer) => {
      if (primer.universal?.libraryId !== libraryId) {
        return primer;
      }
      touched = true;
      changed += 1;
      return {
        ...primer,
        universal: { ...primer.universal, libraryName: name },
      };
    });
    if (touched) {
      await writeDocument({ ...doc, primers, updatedAt: Date.now() });
    }
  }
  return changed;
}

/** 删除通用引物（或整个通用库）：从所有文件里移除对应注释 */
export async function removeUniversalPrimersEverywhere(filter: {
  libraryId: string;
  entryId?: string;
}): Promise<number> {
  let removed = 0;
  const matches = (primer: import('../types').Primer): boolean =>
    primer.universal?.libraryId === filter.libraryId &&
    (filter.entryId === undefined || primer.universal?.entryId === filter.entryId);
  const current = useDocStore.getState().current;
  if (current !== null) {
    const ids = current.primers.filter(matches).map((primer) => primer.id);
    if (ids.length > 0) {
      useDocStore.getState().deletePrimers(ids);
      removed += ids.length;
    }
  }
  for (const { doc } of await otherDocs()) {
    const remaining = doc.primers.filter((primer) => !matches(primer));
    const count = doc.primers.length - remaining.length;
    if (count > 0) {
      removed += count;
      await writeDocument({ ...doc, primers: remaining, updatedAt: Date.now() });
    }
  }
  return removed;
}

/** 把通用引物保存为自定义引物库条目，并给当前注释打上 libraryId */
export function saveUniversalPrimerToLibrary(primerId: string): string | null {
  const current = useDocStore.getState().current;
  if (current === null) {
    return null;
  }
  const primer = current.primers.find((item) => item.id === primerId);
  if (primer === undefined || primer.universal === undefined) {
    return null;
  }
  const id = usePrimerLibraryStore.getState().addEntry(primer.name, primer.sequence);
  if (id !== null) {
    usePrimerLibraryStore.getState().ingestPrimer({
      name: primer.name,
      sequence: primer.sequence,
      docId: current.id,
      docName: current.name,
      createdAt: primer.createdAt || Date.now(),
    });
    useDocStore.getState().updatePrimer(primerId, { libraryId: id });
  }
  return id;
}
