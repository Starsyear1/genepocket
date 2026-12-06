package cn.genepocket.app;

import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayList;

/**
 * 系统「用其他应用打开 / 分享到」→ Web 层的唯一桥。
 *
 * 为什么必须有它：ACTION_VIEW / ACTION_SEND 传进来的是 content:// URI，
 * WebView 的 fetch / XHR / Filesystem 都读不了；而且这类 URI 的授权会过期。
 * 因此这里一次性把字节读成 base64 交给 JS，JS 立刻写入 IndexedDB，
 * content:// 的生命周期被压到毫秒级（ARCHITECTURE §9.3 / R6）。
 *
 * 只需 android.content + android.util.Base64 + Capacitor 核心类，不依赖任何第三方库，
 * 把「原生编译失败」的面积降到最小。
 */
@CapacitorPlugin(name = "IntentFile")
public class IntentFilePlugin extends Plugin {

    /** 上限 50 MB，与 Web 层 detect.MAX_FILE_BYTES 保持一致，防 OOM */
    private static final int MAX_BYTES = 50 * 1024 * 1024;

    /** 由 MainActivity 在 onCreate / onNewIntent 里写入 */
    private static Intent pendingIntent;

    static void setPendingIntent(Intent intent) {
        pendingIntent = intent;
    }

    @PluginMethod
    public void getPendingFile(PluginCall call) {
        Intent intent = pendingIntent;
        if (intent == null) {
            call.resolve(absent());
            return;
        }

        Uri uri = extractUri(intent);
        if (uri == null) {
            call.resolve(absent());
            return;
        }

        ContentResolver resolver = getContext().getContentResolver();
        String name = queryDisplayName(resolver, uri);
        long size = querySize(resolver, uri, -1L);

        try {
            byte[] bytes = readAll(resolver, uri);
            if (bytes.length == 0) {
                call.resolve(absent());
                return;
            }
            if (bytes.length > MAX_BYTES) {
                call.reject("too-large");
                return;
            }
            JSObject result = new JSObject();
            result.put("present", true);
            result.put("name", name);
            result.put("mimeType", intent.getType() == null ? "application/octet-stream" : intent.getType());
            result.put("size", size > 0 ? size : bytes.length);
            result.put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP));
            result.put("uri", uri.toString());
            result.put("displayPath", resolveDisplayPath(uri));
            call.resolve(result);
            // 读后立刻清空，避免同一文件被重复导入
            pendingIntent = null;
        } catch (Exception e) {
            call.reject("read-failed: " + e.getClass().getSimpleName(), e);
        }
    }

    @PluginMethod
    public void clearPending(PluginCall call) {
        pendingIntent = null;
        if (getActivity() != null) {
            getActivity().runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    getActivity().setIntent(null);
                }
            });
        }
        call.resolve();
    }

    private JSObject absent() {
        JSObject result = new JSObject();
        result.put("present", false);
        return result;
    }

    /** ACTION_SEND / SEND_MULTIPLE / VIEW 都能取出第一个 Uri */
    private Uri extractUri(Intent intent) {
        String action = intent.getAction();
        if (Intent.ACTION_SEND.equals(action)) {
            Object extra = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (extra instanceof Uri) {
                return (Uri) extra;
            }
            return intent.getData();
        }
        if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            ArrayList<Uri> list = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (list != null && !list.isEmpty()) {
                return list.get(0);
            }
            return intent.getData();
        }
        return intent.getData();
    }

    private String queryDisplayName(ContentResolver resolver, Uri uri) {
        String name = null;
        if ("content".equals(uri.getScheme())) {
            Cursor cursor = null;
            try {
                cursor = resolver.query(uri, new String[] {OpenableColumns.DISPLAY_NAME}, null, null, null);
                if (cursor != null && cursor.moveToFirst()) {
                    int index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                    if (index >= 0) {
                        name = cursor.getString(index);
                    }
                }
            } catch (Exception ignored) {
                // 取不到名字不是致命错误：回落到路径末段
            } finally {
                if (cursor != null) {
                    cursor.close();
                }
            }
        }
        if (name == null || name.length() == 0) {
            String path = uri.getLastPathSegment();
            name = path == null || path.length() == 0 ? "imported" : path;
        }
        return name;
    }

    /** content:// → 人类可读路径（externalstorage 可精确解析） */
    private String resolveDisplayPath(Uri uri) {
        if (uri == null) {
            return "";
        }
        String scheme = uri.getScheme();
        if ("file".equals(scheme)) {
            return uri.getPath();
        }
        if (!"content".equals(scheme)) {
            return "";
        }
        try {
            if ("com.android.externalstorage.documents".equals(uri.getAuthority())) {
                String docId = android.provider.DocumentsContract.getDocumentId(uri);
                int colon = docId.indexOf(':');
                if (colon > 0) {
                    String volume = docId.substring(0, colon);
                    String rel = docId.substring(colon + 1);
                    String root = "primary".equals(volume)
                        ? android.os.Environment.getExternalStorageDirectory().getAbsolutePath()
                        : "/storage/" + volume;
                    return root + "/" + rel;
                }
            }
        } catch (Exception ignored) {
        }
        return "";
    }

    private long querySize(ContentResolver resolver, Uri uri, long fallback) {
        if (!"content".equals(uri.getScheme())) {
            return fallback;
        }
        Cursor cursor = null;
        try {
            cursor = resolver.query(uri, new String[] {OpenableColumns.SIZE}, null, null, null);
            if (cursor != null && cursor.moveToFirst()) {
                int index = cursor.getColumnIndex(OpenableColumns.SIZE);
                if (index >= 0 && !cursor.isNull(index)) {
                    return cursor.getLong(index);
                }
            }
        } catch (Exception ignored) {
            // 同上：拿不到体积就交给 Web 层按字节数处理
        } finally {
            if (cursor != null) {
                cursor.close();
            }
        }
        return fallback;
    }

    private byte[] readAll(ContentResolver resolver, Uri uri) throws Exception {
        InputStream input = resolver.openInputStream(uri);
        if (input == null) {
            throw new IllegalStateException("openInputStream returned null");
        }
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[16 * 1024];
            int read;
            int total = 0;
            while ((read = input.read(buffer)) != -1) {
                total += read;
                if (total > MAX_BYTES) {
                    throw new IllegalStateException("file exceeds limit");
                }
                out.write(buffer, 0, read);
            }
            return out.toByteArray();
        } finally {
            input.close();
        }
    }
}
