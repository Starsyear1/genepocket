package cn.genepocket.app;

import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.util.Base64;
import android.webkit.MimeTypeMap;

import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;

import org.json.JSONObject;

/**
 * 文件工具（SAF / 零权限版）：
 *
 * - 用户在 Download 目录上一次性选中（或由本插件自动创建）GenePocket 子目录，
 *   之后所有序列/文件夹/说明书都写入这个真实目录：/storage/emulated/0/Download/GenePocket
 * - 写入/改名/移动/复制/删除全部走 SAF DocumentsContract，不需要 MANAGE_EXTERNAL_STORAGE
 * - Web 层看到的路径是真实绝对路径；内容操作使用持久化的 tree/document URI
 * - 说明书写入 App 专属外部目录（Android/data/cn.genepocket.app/files），无需权限
 * - 支持用系统应用「查看」PDF（FileProvider / SAF URI）
 */
@CapacitorPlugin(name = "FileTools")
public class FileToolsPlugin extends Plugin {

    private static final int MAX_BYTES = 50 * 1024 * 1024;
    private static final String PREFS = "genepocket_files";
    private static final String KEY_TREE_URI = "root_tree_uri";
    private static final String KEY_ROOT_URI = "root_doc_uri";
    private static final String KEY_ROOT_PATH = "root_path";
    private static final String FOLDER_NAME = "GenePocket";
    private static final String DOWNLOAD_TREE_URI =
        "content://com.android.externalstorage.documents/document/primary%3ADownload";

    // ---------------------------------------------------------------------
    // 选择文件
    // ---------------------------------------------------------------------

    @PluginMethod
    public void pickFiles(PluginCall call) {
        openPicker(call, "*/*");
    }

    @PluginMethod
    public void pickPdf(PluginCall call) {
        openPicker(call, "application/pdf");
    }

    private void openPicker(PluginCall call, String mime) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(mime);
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        startActivityForResult(call, intent, "pickFilesResult");
    }

    @ActivityCallback
    private void pickFilesResult(PluginCall call, ActivityResult result) {
        if (call == null) {
            return;
        }
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            JSObject ret = new JSObject();
            ret.put("cancelled", true);
            ret.put("files", new JSArray());
            call.resolve(ret);
            return;
        }
        Intent data = result.getData();
        ArrayList<Uri> uris = new ArrayList<>();
        ClipData clip = data.getClipData();
        if (clip != null && clip.getItemCount() > 0) {
            for (int i = 0; i < clip.getItemCount(); i++) {
                Uri uri = clip.getItemAt(i).getUri();
                if (uri != null) {
                    uris.add(uri);
                }
            }
        } else if (data.getData() != null) {
            uris.add(data.getData());
        }

        ContentResolver resolver = getContext().getContentResolver();
        JSArray files = new JSArray();
        for (Uri uri : uris) {
            try {
                try {
                    resolver.takePersistableUriPermission(
                        uri,
                        Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                    );
                } catch (Exception ignored) {
                    try {
                        resolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    } catch (Exception ignored2) {
                    }
                }
                byte[] bytes = readAll(resolver, uri);
                if (bytes.length == 0) {
                    continue;
                }
                String name = queryDisplayName(resolver, uri);
                String mime = resolver.getType(uri);
                if (mime == null || mime.length() == 0) {
                    String ext = MimeTypeMap.getFileExtensionFromUrl(name);
                    mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
                }
                if (mime == null || mime.length() == 0) {
                    mime = "application/octet-stream";
                }
                JSObject file = new JSObject();
                file.put("name", name);
                file.put("mime", mime);
                file.put("size", bytes.length);
                file.put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP));
                file.put("uri", uri.toString());
                file.put("displayPath", resolveDisplayPath(getContext(), resolver, uri));
                files.put(file);
            } catch (Exception e) {
                // 单个文件失败不影响其他文件
            }
        }
        JSObject ret = new JSObject();
        ret.put("cancelled", false);
        ret.put("files", files);
        call.resolve(ret);
    }

    // ---------------------------------------------------------------------
    // 存储根：Download/GenePocket
    // ---------------------------------------------------------------------

    /** 让用户选择 Download（本插件会自动在其中创建/复用 GenePocket） */
    @PluginMethod
    public void selectStorageRoot(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        intent.addFlags(Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        intent.addFlags(Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
        try {
            intent.putExtra("android.provider.extra.INITIAL_URI", Uri.parse(DOWNLOAD_TREE_URI));
        } catch (Exception ignored) {
        }
        startActivityForResult(call, intent, "selectRootResult");
    }

    @ActivityCallback
    private void selectRootResult(PluginCall call, ActivityResult result) {
        if (call == null) {
            return;
        }
        JSObject ret = new JSObject();
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            ret.put("ok", false);
            ret.put("reason", "cancelled");
            call.resolve(ret);
            return;
        }
        Uri treeUri = result.getData().getData();
        if (treeUri == null) {
            ret.put("ok", false);
            ret.put("reason", "cancelled");
            call.resolve(ret);
            return;
        }
        try {
            getContext().getContentResolver().takePersistableUriPermission(
                treeUri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            );
        } catch (Exception e) {
            ret.put("ok", false);
            ret.put("reason", "permission");
            call.resolve(ret);
            return;
        }
        ContentResolver resolver = getContext().getContentResolver();
        try {
            String treeDocId = DocumentsContract.getTreeDocumentId(treeUri);
            Uri treeDoc = DocumentsContract.buildDocumentUriUsingTree(treeUri, treeDocId);
            String treeName = queryDisplayName(resolver, treeDoc);
            Uri rootDoc;
            if (FOLDER_NAME.equals(treeName)) {
                rootDoc = treeDoc;
            } else {
                rootDoc = findChild(resolver, treeUri, treeDoc, FOLDER_NAME, true);
                if (rootDoc == null) {
                    rootDoc = DocumentsContract.createDocument(
                        resolver, treeDoc, DocumentsContract.Document.MIME_TYPE_DIR, FOLDER_NAME
                    );
                }
            }
            if (rootDoc == null) {
                ret.put("ok", false);
                ret.put("reason", "mkdirFailed");
                call.resolve(ret);
                return;
            }
            String path = docDisplayPath(rootDoc);
            if (path.length() == 0) {
                String treePath = treeDisplayPath(treeUri);
                path = treePath == null ? FOLDER_NAME : treePath + "/" + FOLDER_NAME;
            }
            prefs().edit()
                .putString(KEY_TREE_URI, treeUri.toString())
                .putString(KEY_ROOT_URI, rootDoc.toString())
                .putString(KEY_ROOT_PATH, path)
                .apply();
            ret.put("ok", true);
            ret.put("path", path);
            ret.put("uri", rootDoc.toString());
            call.resolve(ret);
        } catch (Exception e) {
            ret.put("ok", false);
            ret.put("reason", "permission");
            call.resolve(ret);
        }
    }

    /** 当前根目录（未选择时 ok=false） */
    @PluginMethod
    public void getStorageRoot(PluginCall call) {
        JSObject ret = new JSObject();
        Uri root = rootUri();
        if (root == null) {
            ret.put("ok", false);
            ret.put("path", "");
            ret.put("uri", "");
            call.resolve(ret);
            return;
        }
        try {
            ContentResolver resolver = getContext().getContentResolver();
            Uri children = childrenUri(root);
            Cursor cursor = resolver.query(children, new String[] {
                DocumentsContract.Document.COLUMN_DOCUMENT_ID
            }, null, null, null);
            boolean accessible = cursor != null && cursor.moveToFirst();
            if (cursor != null) {
                cursor.close();
            }
            ret.put("ok", accessible);
            ret.put("path", prefs().getString(KEY_ROOT_PATH, ""));
            ret.put("uri", root.toString());
        } catch (Exception e) {
            ret.put("ok", false);
            ret.put("path", "");
            ret.put("uri", "");
        }
        call.resolve(ret);
    }

    // ---------------------------------------------------------------------
    // 目录 / 文件操作（relative 路径以 GenePocket 为根）
    // ---------------------------------------------------------------------

    /** 递归列出 GenePocket 下的所有文件（relative / name / size / modified） */
    @PluginMethod
    public void listFiles(PluginCall call) {
        JSObject ret = new JSObject();
        JSArray files = new JSArray();
        if (!hasRoot()) {
            ret.put("ok", false);
            ret.put("files", files);
            call.resolve(ret);
            return;
        }
        try {
            collectFiles(rootUri(), "", files, 0);
            ret.put("ok", true);
        } catch (Exception e) {
            ret.put("ok", false);
        }
        ret.put("files", files);
        call.resolve(ret);
    }

    /** 读取 GenePocket 内的一个文件（relative 以 GenePocket 为根） */
    @PluginMethod
    public void readFile(PluginCall call) {
        String relative = call.getString("relative", "");
        JSObject ret = new JSObject();
        Uri doc = resolveExisting(relative);
        if (doc == null) {
            ret.put("ok", false);
            ret.put("reason", "missing");
            call.resolve(ret);
            return;
        }
        try {
            byte[] bytes = readAll(getContext().getContentResolver(), doc);
            ret.put("ok", true);
            ret.put("size", bytes.length);
            ret.put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP));
        } catch (Exception e) {
            ret.put("ok", false);
            ret.put("reason", "read");
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void ensureDir(PluginCall call) {
        String relative = call.getString("relative", "");
        JSObject ret = new JSObject();
        Uri dir = ensureDirPath(relative);
        ret.put("ok", dir != null);
        ret.put("path", dir == null ? "" : absolutePath(relative));
        if (dir == null) {
            ret.put("reason", hasRoot() ? "create" : "permission");
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void pathExists(PluginCall call) {
        String relative = call.getString("relative", "");
        String absolute = call.getString("absolute", "");
        if (relative == null || relative.length() == 0) {
            relative = toRelative(absolute);
        }
        JSObject ret = new JSObject();
        ret.put("exists", resolveExisting(relative) != null);
        call.resolve(ret);
    }

    @PluginMethod
    public void writeFile(PluginCall call) {
        String relative = call.getString("relative", "");
        String base64 = call.getString("base64", "");
        String mime = call.getString("mime", "application/octet-stream");
        JSObject ret = new JSObject();
        if (!hasRoot()) {
            ret.put("ok", false);
            ret.put("reason", "permission");
            call.resolve(ret);
            return;
        }
        try {
            int slash = relative.lastIndexOf('/');
            String dirPart = slash >= 0 ? relative.substring(0, slash) : "";
            String name = slash >= 0 ? relative.substring(slash + 1) : relative;
            Uri dir = ensureDirPath(dirPart);
            if (dir == null) {
                ret.put("ok", false);
                ret.put("reason", "mkdirFailed");
                call.resolve(ret);
                return;
            }
            Uri doc = createUniqueFile(dir, name, mime);
            if (doc == null) {
                ret.put("ok", false);
                ret.put("reason", "create");
                call.resolve(ret);
                return;
            }
            OutputStream out = getContext().getContentResolver().openOutputStream(doc);
            if (out == null) {
                ret.put("ok", false);
                ret.put("reason", "write");
                call.resolve(ret);
                return;
            }
            out.write(Base64.decode(base64, Base64.DEFAULT));
            out.close();
            String finalName = queryDisplayName(getContext().getContentResolver(), doc);
            String rel = dirPart.length() == 0 ? finalName : dirPart + "/" + finalName;
            ret.put("ok", true);
            ret.put("path", absolutePath(rel));
            ret.put("relative", rel);
            ret.put("uri", doc.toString());
            call.resolve(ret);
        } catch (Exception e) {
            ret.put("ok", false);
            ret.put("reason", "write");
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void writeText(PluginCall call) {
        String relative = call.getString("relative", "");
        String text = call.getString("text", "");
        JSObject ret = new JSObject();
        if (!hasRoot()) {
            ret.put("ok", false);
            ret.put("reason", "permission");
            call.resolve(ret);
            return;
        }
        try {
            int slash = relative.lastIndexOf('/');
            String dirPart = slash >= 0 ? relative.substring(0, slash) : "";
            String name = slash >= 0 ? relative.substring(slash + 1) : relative;
            Uri dir = ensureDirPath(dirPart);
            Uri existing = dir == null ? null : findChild(getContext().getContentResolver(), treeUri(), dir, name, false);
            Uri doc = existing;
            if (doc == null) {
                doc = dir == null ? null : createUniqueFile(dir, name, mimeFromName(name));
            }
            if (doc == null) {
                ret.put("ok", false);
                ret.put("reason", "create");
                call.resolve(ret);
                return;
            }
            // 覆盖已有内容：先打开 "wt" 截断
            OutputStream out = getContext().getContentResolver().openOutputStream(doc, "wt");
            if (out == null) {
                ret.put("ok", false);
                ret.put("reason", "write");
                call.resolve(ret);
                return;
            }
            out.write(text.getBytes("UTF-8"));
            out.close();
            String finalName = queryDisplayName(getContext().getContentResolver(), doc);
            String rel = dirPart.length() == 0 ? finalName : dirPart + "/" + finalName;
            ret.put("ok", true);
            ret.put("path", absolutePath(rel));
            ret.put("relative", rel);
            call.resolve(ret);
        } catch (Exception e) {
            ret.put("ok", false);
            ret.put("reason", "write");
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void renamePath(PluginCall call) {
        String relative = call.getString("relative", "");
        String newName = call.getString("name", "");
        JSObject ret = new JSObject();
        Uri doc = resolveExisting(relative);
        if (doc == null || newName == null || newName.length() == 0) {
            ret.put("ok", false);
            ret.put("reason", "missing");
            call.resolve(ret);
            return;
        }
        try {
            Uri renamed = DocumentsContract.renameDocument(
                getContext().getContentResolver(), doc, sanitizeName(newName)
            );
            if (renamed == null) {
                ret.put("ok", false);
                ret.put("reason", "rename");
                call.resolve(ret);
                return;
            }
            int slash = relative.lastIndexOf('/');
            String dirPart = slash >= 0 ? relative.substring(0, slash) : "";
            String finalName = queryDisplayName(getContext().getContentResolver(), renamed);
            String rel = dirPart.length() == 0 ? finalName : dirPart + "/" + finalName;
            ret.put("ok", true);
            ret.put("path", absolutePath(rel));
            ret.put("relative", rel);
            call.resolve(ret);
        } catch (Exception e) {
            ret.put("ok", false);
            ret.put("reason", "rename");
            call.resolve(ret);
        }
    }

    /** 移动（同时支持改名）：relative → targetRelative（都相对 GenePocket） */
    @PluginMethod
    public void movePath(PluginCall call) {
        String relative = call.getString("relative", "");
        String targetRelative = call.getString("targetRelative", "");
        JSObject ret = new JSObject();
        Uri src = resolveExisting(relative);
        if (src == null || targetRelative == null || targetRelative.length() == 0) {
            ret.put("ok", false);
            ret.put("reason", "missing");
            call.resolve(ret);
            return;
        }
        try {
            int srcSlash = relative.lastIndexOf('/');
            String srcDir = srcSlash >= 0 ? relative.substring(0, srcSlash) : "";
            int dstSlash = targetRelative.lastIndexOf('/');
            String dstDir = dstSlash >= 0 ? targetRelative.substring(0, dstSlash) : "";
            String dstName = dstSlash >= 0 ? targetRelative.substring(dstSlash + 1) : targetRelative;
            Uri srcParent = resolveExisting(srcDir);
            Uri dstParent = ensureDirPath(dstDir);
            Uri tree = treeUri();
            if (srcParent == null || dstParent == null || tree == null) {
                ret.put("ok", false);
                ret.put("reason", "missing");
                call.resolve(ret);
                return;
            }
            ContentResolver resolver = getContext().getContentResolver();
            String safeName = sanitizeName(dstName);
            // 新名字与原名一致（直接点确定）：视为成功，避免 rename 抛异常
            if (srcDir.equals(dstDir) && safeName.equals(queryDisplayName(resolver, src))) {
                ret.put("ok", true);
                ret.put("path", absolutePath(relative));
                ret.put("relative", relative);
                ret.put("uri", src.toString());
                call.resolve(ret);
                return;
            }
            // 目标已存在同名项：不覆盖、不自动加后缀，直接报错，避免界面路径与真实文件不一致
            if (findChild(resolver, tree, dstParent, safeName) != null) {
                ret.put("ok", false);
                ret.put("reason", "exists");
                call.resolve(ret);
                return;
            }
            Uri moved = null;
            if (srcDir.equals(dstDir)) {
                // 纯改名优先走 renameDocument：系统 Download 存储（ExternalStorageProvider）
                // 没有实现 moveDocument，直接调用会抛 UnsupportedOperationException
                try {
                    moved = DocumentsContract.renameDocument(resolver, src, safeName);
                } catch (Exception ignored) {
                    moved = null;
                }
            }
            if (moved == null) {
                try {
                    moved = DocumentsContract.moveDocument(resolver, src, srcParent, dstParent);
                } catch (Exception ignored) {
                    moved = null;
                }
            }
            if (moved == null) {
                // 提供方不支持 moveDocument：回退为「复制 + 删除」
                moved = createUniqueCopy(resolver, src, dstParent, safeName);
                if (moved == null) {
                    ret.put("ok", false);
                    ret.put("reason", "move");
                    call.resolve(ret);
                    return;
                }
                deleteRecursive(src);
            }
            String movedName = queryDisplayName(resolver, moved);
            if (!safeName.equals(movedName)) {
                try {
                    Uri renamed = DocumentsContract.renameDocument(resolver, moved, safeName);
                    if (renamed != null) {
                        moved = renamed;
                    }
                } catch (Exception ignored) {
                }
            }
            String finalName = queryDisplayName(resolver, moved);
            String rel = dstDir.length() == 0 ? finalName : dstDir + "/" + finalName;
            ret.put("ok", true);
            ret.put("path", absolutePath(rel));
            ret.put("relative", rel);
            ret.put("uri", moved.toString());
            call.resolve(ret);
        } catch (Exception e) {
            ret.put("ok", false);
            ret.put("reason", "move");
            call.resolve(ret);
        }
    }

    /** 复制（文件 / 文件夹递归）：relative → targetRelative */
    @PluginMethod
    public void copyPath(PluginCall call) {
        String relative = call.getString("relative", "");
        String targetRelative = call.getString("targetRelative", "");
        JSObject ret = new JSObject();
        Uri src = resolveExisting(relative);
        if (src == null || targetRelative == null || targetRelative.length() == 0) {
            ret.put("ok", false);
            ret.put("reason", "missing");
            call.resolve(ret);
            return;
        }
        try {
            int dstSlash = targetRelative.lastIndexOf('/');
            String dstDir = dstSlash >= 0 ? targetRelative.substring(0, dstSlash) : "";
            String dstName = dstSlash >= 0 ? targetRelative.substring(dstSlash + 1) : targetRelative;
            Uri dstParent = ensureDirPath(dstDir);
            if (dstParent == null) {
                ret.put("ok", false);
                ret.put("reason", "mkdirFailed");
                call.resolve(ret);
                return;
            }
            ContentResolver resolver = getContext().getContentResolver();
            Uri copied = createUniqueCopy(resolver, src, dstParent, sanitizeName(dstName));
            if (copied == null) {
                ret.put("ok", false);
                ret.put("reason", "copy");
                call.resolve(ret);
                return;
            }
            String finalName = queryDisplayName(resolver, copied);
            String rel = dstDir.length() == 0 ? finalName : dstDir + "/" + finalName;
            ret.put("ok", true);
            ret.put("path", absolutePath(rel));
            ret.put("relative", rel);
            ret.put("uri", copied.toString());
            call.resolve(ret);
        } catch (Exception e) {
            ret.put("ok", false);
            ret.put("reason", "copy");
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void deletePath(PluginCall call) {
        String relative = call.getString("relative", "");
        JSObject ret = new JSObject();
        Uri doc = resolveExisting(relative);
        if (doc == null) {
            ret.put("ok", true);
            call.resolve(ret);
            return;
        }
        try {
            ret.put("ok", deleteRecursive(doc));
        } catch (Exception e) {
            ret.put("ok", false);
        }
        call.resolve(ret);
    }

    /** 用系统应用打开 GenePocket 内的文件（PDF / 序列文本） */
    @PluginMethod
    public void openPath(PluginCall call) {
        String relative = call.getString("relative", "");
        String mime = call.getString("mime", "");
        JSObject ret = new JSObject();
        Uri doc = resolveExisting(relative);
        if (doc == null) {
            ret.put("ok", false);
            ret.put("reason", "missing");
            call.resolve(ret);
            return;
        }
        try {
            if (mime == null || mime.length() == 0) {
                mime = mimeFromName(relative);
            }
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(doc, mime);
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(intent, "打开文件");
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(chooser);
            ret.put("ok", true);
        } catch (Exception e) {
            ret.put("ok", false);
            ret.put("reason", "noViewer");
        }
        call.resolve(ret);
    }

    /** 用系统应用打开 App 专属目录里的文件（说明书 PDF） */
    @PluginMethod
    public void openAppFile(PluginCall call) {
        String path = call.getString("path", "");
        String mime = call.getString("mime", "");
        JSObject ret = new JSObject();
        try {
            File file = new File(path);
            if (!file.exists()) {
                ret.put("ok", false);
                ret.put("reason", "missing");
                call.resolve(ret);
                return;
            }
            if (mime == null || mime.length() == 0) {
                mime = mimeFromName(file.getName());
            }
            Uri uri = FileProvider.getUriForFile(
                getContext(),
                getContext().getPackageName() + ".fileprovider",
                file
            );
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, mime);
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(intent, "打开文件");
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(chooser);
            ret.put("ok", true);
        } catch (Exception e) {
            ret.put("ok", false);
            ret.put("reason", "noViewer");
        }
        call.resolve(ret);
    }

    /** 直接把 content:// 文件另存到 GenePocket（用于「用其他应用打开」） */
    @PluginMethod
    public void saveUriToRoot(PluginCall call) {
        String raw = call.getString("uri", "");
        String name = call.getString("name", "imported.gb");
        String mime = call.getString("mime", "application/octet-stream");
        String relativeDir = call.getString("relativeDir", "");
        JSObject ret = new JSObject();
        if (!hasRoot() || raw == null || raw.length() == 0) {
            ret.put("ok", false);
            ret.put("reason", "permission");
            call.resolve(ret);
            return;
        }
        try {
            Uri uri = Uri.parse(raw);
            byte[] bytes = readAll(getContext().getContentResolver(), uri);
            String relative = relativeDir == null || relativeDir.length() == 0
                ? sanitizeName(name)
                : relativeDir + "/" + sanitizeName(name);
            Uri dir = ensureDirPath(relativeDir == null ? "" : relativeDir);
            Uri doc = dir == null ? null : createUniqueFile(dir, sanitizeName(name), mime);
            if (doc == null) {
                ret.put("ok", false);
                ret.put("reason", "create");
                call.resolve(ret);
                return;
            }
            OutputStream out = getContext().getContentResolver().openOutputStream(doc);
            if (out == null) {
                ret.put("ok", false);
                ret.put("reason", "write");
                call.resolve(ret);
                return;
            }
            out.write(bytes);
            out.close();
            String finalName = queryDisplayName(getContext().getContentResolver(), doc);
            String rel = (relativeDir == null || relativeDir.length() == 0)
                ? finalName : relativeDir + "/" + finalName;
            ret.put("ok", true);
            ret.put("path", absolutePath(rel));
            ret.put("relative", rel);
            ret.put("uri", doc.toString());
            call.resolve(ret);
        } catch (Exception e) {
            ret.put("ok", false);
            ret.put("reason", "write");
            call.resolve(ret);
        }
    }

    // ---------------------------------------------------------------------
    // 说明书 PDF：下载到 App 专属外部目录（无需权限）
    // ---------------------------------------------------------------------

    @PluginMethod
    public void downloadToPublic(PluginCall call) {
        String rawUrl = call.getString("url", "");
        String rawName = call.getString("fileName", "manual.pdf");
        if (rawUrl == null || rawUrl.length() == 0) {
            call.reject("url required");
            return;
        }
        final String url = rawUrl;
        final String fileName = sanitizeFileName(leafName(rawName));
        final boolean overwrite = Boolean.TRUE.equals(call.getBoolean("overwrite", false));
        new Thread(new Runnable() {
            @Override
            public void run() {
                JSObject ret = new JSObject();
                File out = null;
                try {
                    File base = getContext().getExternalFilesDir(null);
                    File dir = manualDir(base, rawName);
                    if (!dir.exists() && !dir.mkdirs()) {
                        ret.put("ok", false);
                        ret.put("reason", "mkdirFailed");
                        call.resolve(ret);
                        return;
                    }
                    out = new File(dir, fileName);
                    if (overwrite) {
                        if (out.exists() && !out.delete()) {
                            ret.put("ok", false);
                            ret.put("reason", "overwriteFailed");
                            call.resolve(ret);
                            return;
                        }
                    } else {
                        out = uniqueFile(dir, fileName);
                    }
                    HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(60000);
                    conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android) GenePocket");
                    conn.setInstanceFollowRedirects(true);
                    try {
                        int code = conn.getResponseCode();
                        if (code >= 400) {
                            ret.put("ok", false);
                            ret.put("reason", "http" + code);
                            call.resolve(ret);
                            return;
                        }
                        try (InputStream input = conn.getInputStream();
                             FileOutputStream fos = new FileOutputStream(out)) {
                            byte[] buffer = new byte[16 * 1024];
                            int read;
                            while ((read = input.read(buffer)) != -1) {
                                fos.write(buffer, 0, read);
                            }
                        }
                        if (out.length() == 0) {
                            //noinspection ResultOfMethodCallIgnored
                            out.delete();
                            ret.put("ok", false);
                            ret.put("reason", "empty");
                            call.resolve(ret);
                            return;
                        }
                    } finally {
                        conn.disconnect();
                    }
                    ret.put("ok", true);
                    ret.put("path", out.getAbsolutePath());
                    ret.put("shared", false);
                    call.resolve(ret);
                } catch (Exception e) {
                    if (out != null && out.exists()) {
                        // 失败时不留下半截文件
                        //noinspection ResultOfMethodCallIgnored
                        out.delete();
                    }
                    ret.put("ok", false);
                    ret.put("reason", "downloadFailed");
                    ret.put("detail", String.valueOf(e));
                    call.resolve(ret);
                }
            }
        }).start();
    }

    /** 用户从 PDF 导入说明书：写一份到 App 专属目录（免权限） */
    @PluginMethod
    public void saveAppFile(PluginCall call) {
        String rawName = call.getString("name", "manual.pdf");
        String base64 = call.getString("base64", "");
        boolean overwrite = Boolean.TRUE.equals(call.getBoolean("overwrite", false));
        JSObject ret = new JSObject();
        try {
            File base = getContext().getExternalFilesDir(null);
            File dir = manualDir(base, rawName);
            if (!dir.exists() && !dir.mkdirs()) {
                ret.put("ok", false);
                ret.put("reason", "mkdirFailed");
                call.resolve(ret);
                return;
            }
            String fileName = sanitizeFileName(leafName(rawName));
            File out = new File(dir, fileName);
            if (overwrite) {
                if (out.exists() && !out.delete()) {
                    ret.put("ok", false);
                    ret.put("reason", "overwriteFailed");
                    call.resolve(ret);
                    return;
                }
            } else {
                out = uniqueFile(dir, fileName);
            }
            try (FileOutputStream fos = new FileOutputStream(out)) {
                fos.write(Base64.decode(base64, Base64.DEFAULT));
            }
            ret.put("ok", true);
            ret.put("path", out.getAbsolutePath());
            call.resolve(ret);
        } catch (Exception e) {
            ret.put("ok", false);
            ret.put("reason", "write");
            call.resolve(ret);
        }
    }

    /**
     * 把任意字节写到 App 专属目录（files/<相对路径>），保留目录层级与原始扩展名。
     * 与 saveAppFile（说明书专用，固定 manuals/ 且强制 .pdf）区分；回收站使用本方法。
     */
    @PluginMethod
    public void saveAppFileRaw(PluginCall call) {
        String rawName = call.getString("name", "file.bin");
        String base64 = call.getString("base64", "");
        boolean overwrite = Boolean.TRUE.equals(call.getBoolean("overwrite", false));
        JSObject ret = new JSObject();
        try {
            File base = getContext().getExternalFilesDir(null);
            if (base == null) {
                ret.put("ok", false);
                ret.put("reason", "noBase");
                call.resolve(ret);
                return;
            }
            String relative = rawName == null ? "" : rawName.replace('\\', '/');
            String[] parts = relative.split("/");
            File dir = base;
            for (int i = 0; i < parts.length - 1; i++) {
                String part = parts[i].trim();
                if (part.length() == 0 || ".".equals(part) || "..".equals(part)) {
                    ret.put("ok", false);
                    ret.put("reason", "invalidPath");
                    call.resolve(ret);
                    return;
                }
                dir = new File(dir, sanitizeName(part));
            }
            String leaf = parts.length == 0 ? "" : sanitizeName(parts[parts.length - 1].trim());
            if (leaf.length() == 0 || ".".equals(leaf) || "..".equals(leaf)) {
                ret.put("ok", false);
                ret.put("reason", "invalidPath");
                call.resolve(ret);
                return;
            }
            if (!dir.exists() && !dir.mkdirs()) {
                ret.put("ok", false);
                ret.put("reason", "mkdirFailed");
                call.resolve(ret);
                return;
            }
            File out = new File(dir, leaf);
            String basePath = base.getCanonicalPath();
            if (!out.getCanonicalPath().startsWith(basePath + File.separator)) {
                ret.put("ok", false);
                ret.put("reason", "invalidPath");
                call.resolve(ret);
                return;
            }
            if (overwrite) {
                if (out.exists() && !out.delete()) {
                    ret.put("ok", false);
                    ret.put("reason", "overwriteFailed");
                    call.resolve(ret);
                    return;
                }
            } else {
                out = uniqueFile(dir, leaf);
            }
            try (FileOutputStream fos = new FileOutputStream(out)) {
                fos.write(Base64.decode(base64, Base64.DEFAULT));
            }
            ret.put("ok", true);
            ret.put("path", out.getAbsolutePath());
            call.resolve(ret);
        } catch (Exception e) {
            ret.put("ok", false);
            ret.put("reason", "write");
            call.resolve(ret);
        }
    }

    /** 删除 App 专属目录（Android/data/<包名>/files）内的文件 */
    @PluginMethod
    public void deleteAppFile(PluginCall call) {
        JSObject ret = new JSObject();
        String path = call.getString("path", "");
        try {
            File base = getContext().getExternalFilesDir(null);
            if (base == null || path == null || path.length() == 0) {
                ret.put("ok", false);
                call.resolve(ret);
                return;
            }
            String basePath = base.getCanonicalPath();
            File target = new File(path).getCanonicalFile();
            if (!target.getPath().startsWith(basePath + File.separator)) {
                ret.put("ok", false);
                call.resolve(ret);
                return;
            }
            boolean ok = target.isFile() && target.delete();
            if (ok) {
                pruneEmptyTrashDirs(base, target.getParentFile());
            }
            ret.put("ok", ok);
        } catch (Exception e) {
            ret.put("ok", false);
        }
        call.resolve(ret);
    }

    /**
     * 回收站删除文件后，把随之变空的 trash/<日期>/<时间-id>/ 子目录一并清掉，
     * 避免 Android/data 里越积越多的空目录（只作用于 files/trash 之下）。
     */
    private void pruneEmptyTrashDirs(File base, File start) {
        try {
            String trashPath = new File(base, "trash").getCanonicalPath();
            File dir = start == null ? null : start.getCanonicalFile();
            while (dir != null && dir.getPath().startsWith(trashPath + File.separator)) {
                String[] children = dir.list();
                if (children == null || children.length != 0 || !dir.delete()) {
                    break;
                }
                dir = dir.getParentFile();
            }
        } catch (Exception ignored) {
        }
    }

    /** 扫描 App 专属目录（Android/data/<包名>/files）里的 PDF：系统选择器进不去该目录 */
    @PluginMethod
    public void listAppPdfs(PluginCall call) {
        JSObject ret = new JSObject();
        JSArray files = new JSArray();
        try {
            File base = getContext().getExternalFilesDir(null);
            if (base != null) {
                collectPdfFiles(base, files, 0);
            }
            ret.put("ok", true);
        } catch (Exception e) {
            ret.put("ok", false);
        }
        ret.put("files", files);
        call.resolve(ret);
    }

    private void collectPdfFiles(File dir, JSArray out, int depth) {
        if (dir == null || depth > 4) {
            return;
        }
        File[] list = dir.listFiles();
        if (list == null) {
            return;
        }
        for (File file : list) {
            if (file.isDirectory()) {
                collectPdfFiles(file, out, depth + 1);
            } else if (file.getName().toLowerCase().endsWith(".pdf")) {
                JSObject item = new JSObject();
                item.put("name", file.getName());
                item.put("path", file.getAbsolutePath());
                item.put("size", file.length());
                item.put("modified", file.lastModified());
                out.put(item);
            }
        }
    }

    /** 读取 App 专属目录内的文件（限定在 Android/data/<包名>/files 下，防止越权） */
    @PluginMethod
    public void readAppFile(PluginCall call) {
        String path = call.getString("path", "");
        JSObject ret = new JSObject();
        try {
            File base = getContext().getExternalFilesDir(null);
            if (base == null || path == null || path.length() == 0) {
                ret.put("ok", false);
                ret.put("reason", "outside");
                call.resolve(ret);
                return;
            }
            File file = new File(path);
            String basePath = base.getCanonicalPath() + File.separator;
            String filePath = file.getCanonicalPath();
            if (!filePath.startsWith(basePath) || !file.exists() || file.isDirectory()) {
                ret.put("ok", false);
                ret.put("reason", "outside");
                call.resolve(ret);
                return;
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            try (InputStream input = new java.io.FileInputStream(file)) {
                byte[] buffer = new byte[16 * 1024];
                int read;
                while ((read = input.read(buffer)) != -1) {
                    out.write(buffer, 0, read);
                }
            }
            ret.put("ok", true);
            ret.put("base64", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
        } catch (Exception e) {
            ret.put("ok", false);
            ret.put("reason", "read");
        }
        call.resolve(ret);
    }

    /** 打开本应用的系统详情页（用户可在其中设置「默认打开方式」） */
    @PluginMethod
    public void openAppSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.parse("package:" + getContext().getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            try {
                Intent fallback = new Intent(Settings.ACTION_APPLICATION_SETTINGS);
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(fallback);
                call.resolve();
            } catch (Exception ignored) {
                call.reject("cannot open settings");
            }
        }
    }

    /**
     * 删除导入前的源文件（用户确认后调用）；失败返回 ok=false，不抛异常。
     *
     * 微信等应用的 content:// URI 通常只授予读权限，直接删会失败；
     * 因此再按「文件名 + 大小」在已授权的 Download 树内递归查找（跳过 GenePocket 自身），
     * 唯一匹配才删除，多个同名文件返回 ambiguous 交给用户手动处理。
     */
    @PluginMethod
    public void deleteUri(PluginCall call) {
        String raw = call.getString("uri", "");
        String name = call.getString("name", "");
        String path = call.getString("path", "");
        Double sizeValue = call.getDouble("size", 0d);
        long size = sizeValue == null ? 0L : sizeValue.longValue();
        JSObject ret = new JSObject();

        // 1) 直接删 URI：系统选择器给了写权限时（模块自己复制的文件等）可成功
        if (raw != null && raw.length() > 0 && deleteByUri(Uri.parse(raw))) {
            ret.put("ok", true);
            ret.put("via", "uri");
            call.resolve(ret);
            return;
        }

        // 2) 直接删文件路径：App 自己的文件 / 已开「所有文件访问」/ Android 10 legacy
        if (path != null && path.length() > 0 && path.startsWith("/")) {
            try {
                File direct = new File(path);
                if (direct.exists() && direct.delete()) {
                    ret.put("ok", true);
                    ret.put("via", "file");
                    call.resolve(ret);
                    return;
                }
            } catch (Exception ignored) {
            }
        }

        Uri tree = treeUri();
        if (tree == null) {
            // 没有 Download 授权树：让 JS 重新拉起授权（旧的 GenePocket 授权不覆盖 Weixin 等目录）
            ret.put("ok", false);
            ret.put("reason", "noaccess");
            call.resolve(ret);
            return;
        }

        // 3) 按真实路径在授权树内精确定位（核心修复：不依赖文件名/大小）
        String docId = docIdFromPath(path);
        if (docId != null) {
            Boolean exact = deleteUnderTree(tree, docId);
            if (exact != null) {
                if (exact) {
                    ret.put("ok", true);
                    ret.put("via", "tree-path");
                    call.resolve(ret);
                    return;
                }
                if (documentExists(tree, docId)) {
                    // 文件存在但系统拒绝删除（授权树缺写权限）
                    ret.put("ok", false);
                    ret.put("reason", "permission");
                    ret.put("via", "tree-path");
                    call.resolve(ret);
                    return;
                }
                // 路径已不存在（可能被移动/已删除）→ 继续按名称兜底搜索
            }
        }

        // 4) 名称兜底：在授权树内递归查找
        if (name == null || name.length() == 0) {
            ret.put("ok", false);
            ret.put("reason", "failed");
            call.resolve(ret);
            return;
        }
        try {
            ContentResolver resolver = getContext().getContentResolver();
            Uri treeDoc = DocumentsContract.buildDocumentUriUsingTree(
                tree, DocumentsContract.getTreeDocumentId(tree)
            );
            // 授权根如果就是 GenePocket 本身，无法定位外部源文件（也不能删自己的副本）
            if (FOLDER_NAME.equals(queryDisplayName(resolver, treeDoc))) {
                ret.put("ok", false);
                ret.put("reason", "noaccess");
                call.resolve(ret);
                return;
            }
            ArrayList<Uri> matches = new ArrayList<>();
            findFilesByName(resolver, tree, treeDoc, name, size, matches, 0);
            if (matches.isEmpty()) {
                ret.put("ok", false);
                ret.put("reason", "notfound");
            } else if (matches.size() > 1) {
                ret.put("ok", false);
                ret.put("reason", "ambiguous");
            } else {
                boolean deleted = DocumentsContract.deleteDocument(resolver, matches.get(0));
                ret.put("ok", deleted);
                ret.put("via", "tree");
                if (!deleted) {
                    ret.put("reason", "permission");
                }
            }
        } catch (Exception e) {
            ret.put("ok", false);
            ret.put("reason", "failed");
        }
        call.resolve(ret);
    }

    /** 一次分享多个文件：ACTION_SEND_MULTIPLE + FileProvider，只弹一个系统面板 */
    @PluginMethod
    public void shareFiles(PluginCall call) {
        JSArray files = call.getArray("files");
        String title = call.getString("title", "");
        JSObject ret = new JSObject();
        if (files == null || files.length() == 0) {
            ret.put("ok", false);
            ret.put("reason", "missing");
            call.resolve(ret);
            return;
        }
        try {
            ArrayList<Uri> uris = new ArrayList<>();
            ClipData clip = null;
            for (int i = 0; i < files.length(); i += 1) {
                JSONObject item = files.getJSONObject(i);
                if (item == null) {
                    continue;
                }
                String path = item.optString("path", "");
                String fileName = item.optString("name", "file");
                if (path == null || path.length() == 0) {
                    continue;
                }
                File file = new File(path);
                if (!file.exists()) {
                    continue;
                }
                Uri uri = FileProvider.getUriForFile(
                    getContext(), getContext().getPackageName() + ".fileprovider", file
                );
                uris.add(uri);
                ClipData.Item clipItem = new ClipData.Item(fileName, null, uri);
                if (clip == null) {
                    clip = new ClipData(fileName, new String[] { "*/*" }, clipItem);
                } else {
                    clip.addItem(clipItem);
                }
            }
            if (uris.isEmpty()) {
                ret.put("ok", false);
                ret.put("reason", "missing");
                call.resolve(ret);
                return;
            }
            Intent intent = new Intent(Intent.ACTION_SEND_MULTIPLE);
            intent.setType("*/*");
            intent.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
            if (clip != null) {
                intent.setClipData(clip);
            }
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(
                intent, title == null || title.length() == 0 ? null : title
            );
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getContext().startActivity(chooser);
            ret.put("ok", true);
            ret.put("count", uris.size());
        } catch (Exception e) {
            ret.put("ok", false);
            ret.put("reason", e.getMessage() == null ? "failed" : e.getMessage());
        }
        call.resolve(ret);
    }

    /**
     * 绝对路径 → SAF documentId（Linux 路径与 DocumentsUI 的 docId 对应关系）：
     * /storage/emulated/0/Download/a.gb → primary:Download/a.gb
     * /sdcard/Download/a.gb            → primary:Download/a.gb
     * /storage/1234-ABCD/Download/a.gb → 1234-ABCD:Download/a.gb
     */
    static String docIdFromPath(String path) {
        if (path == null || path.length() == 0) {
            return null;
        }
        String volume;
        String rest;
        if (path.startsWith("/storage/emulated/0/")) {
            volume = "primary";
            rest = path.substring("/storage/emulated/0/".length());
        } else if (path.startsWith("/storage/self/primary/")) {
            volume = "primary";
            rest = path.substring("/storage/self/primary/".length());
        } else if (path.startsWith("/sdcard/")) {
            volume = "primary";
            rest = path.substring("/sdcard/".length());
        } else if (path.startsWith("/storage/")) {
            String tail = path.substring("/storage/".length());
            int slash = tail.indexOf('/');
            if (slash <= 0) {
                return null;
            }
            volume = tail.substring(0, slash);
            rest = tail.substring(slash + 1);
        } else {
            return null;
        }
        if (rest.length() == 0 || volume.length() == 0) {
            return null;
        }
        return volume + ":" + rest;
    }

    /** 授权树覆盖该 docId 时才删除；返回 null 表示「不适用」（不在授权范围内） */
    private Boolean deleteUnderTree(Uri tree, String docId) {
        try {
            String treeDocId = DocumentsContract.getTreeDocumentId(tree);
            if (!(docId.equals(treeDocId) || docId.startsWith(treeDocId + "/"))) {
                return null;
            }
            Uri target = DocumentsContract.buildDocumentUriUsingTree(tree, docId);
            return DocumentsContract.deleteDocument(getContext().getContentResolver(), target);
        } catch (Exception e) {
            return null;
        }
    }

    /** 授权树内的文档是否仍存在（用于区分 permission / notfound） */
    private boolean documentExists(Uri tree, String docId) {
        Cursor cursor = null;
        try {
            Uri target = DocumentsContract.buildDocumentUriUsingTree(tree, docId);
            cursor = getContext().getContentResolver().query(
                target, new String[] { DocumentsContract.Document.COLUMN_DOCUMENT_ID },
                null, null, null
            );
            return cursor != null && cursor.moveToFirst();
        } catch (Exception e) {
            return false;
        } finally {
            if (cursor != null) {
                cursor.close();
            }
        }
    }

    /** 直接删除一个 document / content URI（先试 DocumentsContract，再试 ContentResolver） */
    private boolean deleteByUri(Uri uri) {
        ContentResolver resolver = getContext().getContentResolver();
        try {
            if (DocumentsContract.deleteDocument(resolver, uri)) {
                return true;
            }
        } catch (Exception ignored) {
        }
        try {
            return resolver.delete(uri, null, null) > 0;
        } catch (Exception ignored) {
            return false;
        }
    }

    /**
     * 在授权树内按「文件名 + 大小」递归查找；跳过名为 GenePocket 的目录，
     * 避免把刚复制进来的副本当成源文件删掉。
     */
    private void findFilesByName(
        ContentResolver resolver,
        Uri tree,
        Uri dir,
        String name,
        long size,
        ArrayList<Uri> matches,
        int depth
    ) {
        if (depth > 8 || matches.size() > 1) {
            return;
        }
        Cursor cursor = null;
        try {
            Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(
                tree, DocumentsContract.getDocumentId(dir)
            );
            cursor = resolver.query(children, new String[] {
                DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                DocumentsContract.Document.COLUMN_MIME_TYPE,
                DocumentsContract.Document.COLUMN_SIZE
            }, null, null, null);
            if (cursor == null) {
                return;
            }
            while (cursor.moveToNext()) {
                if (matches.size() > 1) {
                    return;
                }
                String id = cursor.getString(0);
                String childName = cursor.getString(1);
                String mime = cursor.getString(2);
                long childSize = cursor.isNull(3) ? -1L : cursor.getLong(3);
                Uri child = DocumentsContract.buildDocumentUriUsingTree(tree, id);
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) {
                    if (!FOLDER_NAME.equals(childName)) {
                        findFilesByName(resolver, tree, child, name, size, matches, depth + 1);
                    }
                    continue;
                }
                if (name.equals(childName) && (size <= 0 || childSize < 0 || childSize == size)) {
                    matches.add(child);
                }
            }
        } catch (Exception ignored) {
        } finally {
            if (cursor != null) {
                cursor.close();
            }
        }
    }

    // ---------------------------------------------------------------------
    // SAF 辅助
    // ---------------------------------------------------------------------

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private Uri treeUri() {
        String stored = prefs().getString(KEY_TREE_URI, null);
        return stored == null ? null : Uri.parse(stored);
    }

    private Uri rootUri() {
        String stored = prefs().getString(KEY_ROOT_URI, null);
        return stored == null ? null : Uri.parse(stored);
    }

    private boolean hasRoot() {
        return treeUri() != null && rootUri() != null;
    }

    private String rootPath() {
        return prefs().getString(KEY_ROOT_PATH, "/storage/emulated/0/Download/" + FOLDER_NAME);
    }

    /** 相对路径 → 绝对展示路径 */
    private String absolutePath(String relative) {
        if (relative == null || relative.length() == 0) {
            return rootPath();
        }
        return rootPath() + "/" + relative;
    }

    /** 绝对路径 → 相对路径（不在根目录下返回 null） */
    private String toRelative(String absolute) {
        if (absolute == null) {
            return null;
        }
        String root = rootPath();
        if (absolute.equals(root)) {
            return "";
        }
        if (absolute.startsWith(root + "/")) {
            return absolute.substring(root.length() + 1);
        }
        return null;
    }

    private Uri childrenUri(Uri parentDoc) {
        Uri tree = treeUri();
        if (tree == null) {
            return null;
        }
        String docId = DocumentsContract.getDocumentId(parentDoc);
        return DocumentsContract.buildChildDocumentsUriUsingTree(tree, docId);
    }

    private Uri findChild(ContentResolver resolver, Uri tree, Uri parent, String name, boolean createIfMissing) {
        try {
            Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(
                tree, DocumentsContract.getDocumentId(parent)
            );
            Cursor cursor = resolver.query(children, new String[] {
                DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                DocumentsContract.Document.COLUMN_DISPLAY_NAME
            }, null, null, null);
            if (cursor != null) {
                try {
                    while (cursor.moveToNext()) {
                        String childName = cursor.getString(1);
                        if (name.equals(childName)) {
                            return DocumentsContract.buildDocumentUriUsingTree(tree, cursor.getString(0));
                        }
                    }
                } finally {
                    cursor.close();
                }
            }
        } catch (Exception ignored) {
        }
        if (createIfMissing) {
            try {
                return DocumentsContract.createDocument(
                    resolver, parent, DocumentsContract.Document.MIME_TYPE_DIR, name
                );
            } catch (Exception ignored) {
            }
        }
        return null;
    }

    private Uri findChild(ContentResolver resolver, Uri tree, Uri parent, String name) {
        return findChild(resolver, tree, parent, name, false);
    }

    /** 逐段创建 / 定位目录（relative 可为空 = 根） */
    private Uri ensureDirPath(String relative) {
        Uri tree = treeUri();
        Uri current = rootUri();
        if (tree == null || current == null) {
            return null;
        }
        if (relative == null || relative.length() == 0) {
            return current;
        }
        ContentResolver resolver = getContext().getContentResolver();
        String[] parts = relative.split("/");
        for (String part : parts) {
            if (part.length() == 0 || ".".equals(part) || "..".equals(part)) {
                continue;
            }
            Uri next = findChild(resolver, tree, current, part, true);
            if (next == null) {
                return null;
            }
            current = next;
        }
        return current;
    }

    /** 定位已存在的文件/文件夹 */
    private Uri resolveExisting(String relative) {
        Uri tree = treeUri();
        Uri current = rootUri();
        if (tree == null || current == null) {
            return null;
        }
        if (relative == null || relative.length() == 0) {
            return current;
        }
        ContentResolver resolver = getContext().getContentResolver();
        String[] parts = relative.split("/");
        for (String part : parts) {
            if (part.length() == 0) {
                continue;
            }
            current = findChild(resolver, tree, current, part);
            if (current == null) {
                return null;
            }
        }
        return current;
    }

    /** 递归收集文件（最多 8 层 / 800 个，避免异常目录结构拖死 UI） */
    private void collectFiles(Uri parent, String prefix, JSArray out, int depth) {
        if (depth > 8 || out.length() >= 800) {
            return;
        }
        ContentResolver resolver = getContext().getContentResolver();
        Uri children = childrenUri(parent);
        if (children == null) {
            return;
        }
        try {
            Cursor cursor = resolver.query(children, new String[] {
                DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                DocumentsContract.Document.COLUMN_MIME_TYPE,
                DocumentsContract.Document.COLUMN_SIZE,
                DocumentsContract.Document.COLUMN_LAST_MODIFIED
            }, null, null, null);
            if (cursor == null) {
                return;
            }
            try {
                while (cursor.moveToNext() && out.length() < 800) {
                    String id = cursor.getString(0);
                    String name = cursor.getString(1);
                    String mime = cursor.getString(2);
                    long size = cursor.isNull(3) ? 0L : cursor.getLong(3);
                    long modified = cursor.isNull(4) ? 0L : cursor.getLong(4);
                    String rel = prefix.length() == 0 ? name : prefix + "/" + name;
                    Uri child = DocumentsContract.buildDocumentUriUsingTree(treeUri(), id);
                    if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) {
                        collectFiles(child, rel, out, depth + 1);
                    } else {
                        JSObject file = new JSObject();
                        file.put("relative", rel);
                        file.put("name", name);
                        file.put("size", size);
                        file.put("modified", modified);
                        out.put(file);
                    }
                }
            } finally {
                cursor.close();
            }
        } catch (Exception ignored) {
        }
    }

    private Uri createUniqueFile(Uri parent, String name, String mime) {
        ContentResolver resolver = getContext().getContentResolver();
        String entity = sanitizeName(name);
        for (int i = 0; i < 30; i++) {
            try {
                Uri doc = DocumentsContract.createDocument(resolver, parent, mime, entity);
                if (doc != null) {
                    return doc;
                }
            } catch (Exception ignored) {
            }
            int dot = name.lastIndexOf('.');
            String base = dot > 0 ? name.substring(0, dot) : name;
            String ext = dot > 0 ? name.substring(dot) : "";
            entity = sanitizeName(base + " (" + (i + 2) + ")" + ext);
        }
        return null;
    }

    /** 递归复制（文件或文件夹），名字重复时自动加 (2) */
    private Uri createUniqueCopy(ContentResolver resolver, Uri src, Uri dstParent, String name) {
        try {
            String mime = resolver.getType(src);
            boolean isDir = DocumentsContract.Document.MIME_TYPE_DIR.equals(mime);
            Uri created = null;
            String candidate = name;
            for (int i = 0; i < 30 && created == null; i++) {
                String tryName = i == 0 ? candidate : withSuffix(candidate, i + 1);
                created = DocumentsContract.createDocument(
                    resolver,
                    dstParent,
                    isDir ? DocumentsContract.Document.MIME_TYPE_DIR : mime,
                    tryName
                );
            }
            if (created == null) {
                return null;
            }
            if (isDir) {
                Uri children = childrenUri(src);
                if (children != null) {
                    Cursor cursor = resolver.query(children, new String[] {
                        DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                        DocumentsContract.Document.COLUMN_DISPLAY_NAME
                    }, null, null, null);
                    if (cursor != null) {
                        try {
                            while (cursor.moveToNext()) {
                                Uri child = DocumentsContract.buildDocumentUriUsingTree(
                                    treeUri(), cursor.getString(0)
                                );
                                createUniqueCopy(
                                    resolver, child, created, cursor.getString(1)
                                );
                            }
                        } finally {
                            cursor.close();
                        }
                    }
                }
            } else {
                InputStream in = resolver.openInputStream(src);
                OutputStream out = resolver.openOutputStream(created);
                if (in == null || out == null) {
                    return created;
                }
                try {
                    byte[] buffer = new byte[16 * 1024];
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        out.write(buffer, 0, read);
                    }
                } finally {
                    in.close();
                    out.close();
                }
            }
            return created;
        } catch (Exception e) {
            return null;
        }
    }

    private String withSuffix(String name, int index) {
        int dot = name.lastIndexOf('.');
        String base = dot > 0 ? name.substring(0, dot) : name;
        String ext = dot > 0 ? name.substring(dot) : "";
        return base + " (" + index + ")" + ext;
    }

    private boolean deleteRecursive(Uri doc) {
        ContentResolver resolver = getContext().getContentResolver();
        try {
            String mime = resolver.getType(doc);
            if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) {
                Uri children = childrenUri(doc);
                if (children != null) {
                    Cursor cursor = resolver.query(children, new String[] {
                        DocumentsContract.Document.COLUMN_DOCUMENT_ID
                    }, null, null, null);
                    ArrayList<Uri> list = new ArrayList<>();
                    if (cursor != null) {
                        try {
                            while (cursor.moveToNext()) {
                                list.add(DocumentsContract.buildDocumentUriUsingTree(
                                    treeUri(), cursor.getString(0)
                                ));
                            }
                        } finally {
                            cursor.close();
                        }
                    }
                    for (Uri child : list) {
                        if (!deleteRecursive(child)) {
                            return false;
                        }
                    }
                }
            }
            return DocumentsContract.deleteDocument(resolver, doc);
        } catch (Exception e) {
            return false;
        }
    }

    private String sanitizeName(String name) {
        String safe = name == null ? "file" : name.replaceAll("[\\\\/:*?\"<>|]", "_").trim();
        return safe.length() == 0 ? "file" : safe;
    }

    private String sanitizeFileName(String name) {
        String safe = sanitizeName(name == null ? "manual.pdf" : name);
        if (!safe.toLowerCase().endsWith(".pdf")) {
            safe = safe + ".pdf";
        }
        return safe;
    }

    /** "EcoRI/xxx.pdf" → "xxx.pdf"；不带目录时原样返回 */
    private String leafName(String relative) {
        if (relative == null) {
            return "manual.pdf";
        }
        int slash = relative.lastIndexOf('/');
        return slash >= 0 ? relative.substring(slash + 1) : relative;
    }

    /** manuals 根目录；relative 形如 "EcoRI/xxx.pdf" 时使用 manuals/EcoRI 子目录 */
    private File manualDir(File base, String relative) {
        File dir = new File(base, "manuals");
        if (relative != null) {
            int slash = relative.lastIndexOf('/');
            if (slash >= 0) {
                String sub = relative.substring(0, slash).replaceAll("[^A-Za-z0-9._-]", "_");
                if (sub.length() > 0) {
                    dir = new File(dir, sub);
                }
            }
        }
        return dir;
    }

    private String mimeFromName(String name) {
        String ext = MimeTypeMap.getFileExtensionFromUrl(name == null ? "" : name);
        String mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext == null ? "" : ext.toLowerCase());
        if (mime != null && mime.length() > 0) {
            return mime;
        }
        String lower = name == null ? "" : name.toLowerCase();
        if (lower.endsWith(".gb") || lower.endsWith(".gbk") || lower.endsWith(".gbff") || lower.endsWith(".genbank")) {
            return "chemical/seq-na-genbank";
        }
        if (lower.endsWith(".fa") || lower.endsWith(".fasta") || lower.endsWith(".fna")) {
            return "chemical/seq-na-fasta";
        }
        if (lower.endsWith(".pdf")) {
            return "application/pdf";
        }
        return "application/octet-stream";
    }

    private File uniqueFile(File dir, String name) {
        File candidate = new File(dir, name);
        if (!candidate.exists()) {
            return candidate;
        }
        int dot = name.lastIndexOf('.');
        String base = dot > 0 ? name.substring(0, dot) : name;
        String ext = dot > 0 ? name.substring(dot) : "";
        for (int i = 2; i < 100; i++) {
            candidate = new File(dir, base + " (" + i + ")" + ext);
            if (!candidate.exists()) {
                return candidate;
            }
        }
        return new File(dir, System.currentTimeMillis() + ext);
    }

    private String queryDisplayName(ContentResolver resolver, Uri uri) {
        String name = null;
        Cursor cursor = null;
        try {
            cursor = resolver.query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null);
            if (cursor != null && cursor.moveToFirst()) {
                int index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (index >= 0) {
                    name = cursor.getString(index);
                }
            }
        } catch (Exception ignored) {
        } finally {
            if (cursor != null) {
                cursor.close();
            }
        }
        if (name == null || name.length() == 0) {
            String last = uri.getLastPathSegment();
            name = last == null || last.length() == 0 ? "imported" : last;
            int colon = name.indexOf(':');
            if (colon >= 0) {
                name = name.substring(colon + 1);
            }
            int slash = name.lastIndexOf('/');
            if (slash >= 0) {
                name = name.substring(slash + 1);
            }
        }
        return name;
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

    /** document URI → /storage/emulated/0/...（externalstorage 可精确解析） */
    private String docDisplayPath(Uri docUri) {
        try {
            String docId = DocumentsContract.getDocumentId(docUri);
            int colon = docId.indexOf(':');
            if (colon > 0) {
                String volume = docId.substring(0, colon);
                String rel = docId.substring(colon + 1);
                String root = "primary".equals(volume)
                    ? Environment.getExternalStorageDirectory().getAbsolutePath()
                    : "/storage/" + volume;
                return rel.length() == 0 ? root : root + "/" + rel;
            }
        } catch (Exception ignored) {
        }
        return "";
    }

    /** tree URI → /storage/emulated/0/... */
    private String treeDisplayPath(Uri treeUri) {
        try {
            String docId = DocumentsContract.getTreeDocumentId(treeUri);
            int colon = docId.indexOf(':');
            if (colon > 0) {
                String volume = docId.substring(0, colon);
                String rel = docId.substring(colon + 1);
                String root = "primary".equals(volume)
                    ? Environment.getExternalStorageDirectory().getAbsolutePath()
                    : "/storage/" + volume;
                return rel.length() == 0 ? root : root + "/" + rel;
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    /** 尽力把 content:// 转成人类可读路径（externalstorage 可精确解析） */
    private String resolveDisplayPath(Context context, ContentResolver resolver, Uri uri) {
        String scheme = uri.getScheme();
        if ("file".equals(scheme)) {
            return uri.getPath();
        }
        if ("content".equals(scheme)) {
            try {
                String authority = uri.getAuthority();
                if ("com.android.externalstorage.documents".equals(authority)) {
                    String docId = DocumentsContract.getDocumentId(uri);
                    int colon = docId.indexOf(':');
                    if (colon > 0) {
                        String volume = docId.substring(0, colon);
                        String rel = docId.substring(colon + 1);
                        String root = "primary".equals(volume)
                            ? Environment.getExternalStorageDirectory().getAbsolutePath()
                            : "/storage/" + volume;
                        return root + "/" + rel;
                    }
                }
                Cursor cursor = null;
                try {
                    cursor = resolver.query(uri, new String[] { "_data" }, null, null, null);
                    if (cursor != null && cursor.moveToFirst()) {
                        int index = cursor.getColumnIndex("_data");
                        if (index >= 0) {
                            String path = cursor.getString(index);
                            if (path != null && path.length() > 0) {
                                return path;
                            }
                        }
                    }
                } catch (Exception ignored) {
                } finally {
                    if (cursor != null) {
                        cursor.close();
                    }
                }
            } catch (Exception ignored) {
            }
        }
        return uri.toString();
    }
}
