package cn.genepocket.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import org.junit.Test;

/**
 * 源文件删除的路径 → SAF documentId 映射（v1.6.1）。
 * 对应 deleteUri 的第 3 步：不依赖文件名/大小，直接在 Download 授权树内精确定位文件。
 */
public class FileToolsPluginTest {

    @Test
    public void primaryStorageToPrimaryDocId() {
        assertEquals(
            "primary:Download/Weixin/pUC19.dna",
            FileToolsPlugin.docIdFromPath("/storage/emulated/0/Download/Weixin/pUC19.dna")
        );
        assertEquals(
            "primary:Download/GenePocket/123/a.gb",
            FileToolsPlugin.docIdFromPath("/storage/emulated/0/Download/GenePocket/123/a.gb")
        );
    }

    @Test
    public void sdcardAliasUsesPrimaryVolume() {
        assertEquals(
            "primary:Download/Weixin/x.gb",
            FileToolsPlugin.docIdFromPath("/sdcard/Download/Weixin/x.gb")
        );
        assertEquals(
            "primary:Download/a.gb",
            FileToolsPlugin.docIdFromPath("/storage/self/primary/Download/a.gb")
        );
    }

    @Test
    public void removableVolumeKeepsVolumeId() {
        assertEquals(
            "1234-ABCD:Download/x.gb",
            FileToolsPlugin.docIdFromPath("/storage/1234-ABCD/Download/x.gb")
        );
    }

    @Test
    public void invalidPathsReturnNull() {
        assertNull(FileToolsPlugin.docIdFromPath(null));
        assertNull(FileToolsPlugin.docIdFromPath(""));
        assertNull(FileToolsPlugin.docIdFromPath("content://com.tencent.mm/123"));
        assertNull(FileToolsPlugin.docIdFromPath("/data/user/0/cn.genepocket.app/cache/x.gb"));
        assertNull(FileToolsPlugin.docIdFromPath("/storage/"));
    }
}
