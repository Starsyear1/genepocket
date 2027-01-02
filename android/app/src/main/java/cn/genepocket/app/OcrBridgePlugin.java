package cn.genepocket.app;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.util.Base64;

import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;

/**
 * OCR 桥：主包不带 ML Kit（省约 19 MB），识别交给可选的「GenePocket OCR 扩展」APK。
 *
 * status()             → 扩展是否已安装
 * recognize({dataUrl}) → 写临时文件 → FileProvider URI → 启动扩展的 RecognizeActivity
 * 扩展返回 Intent.EXTRA_TEXT 即识别文字；没装扩展时直接报错，由前端提示去下载。
 */
@CapacitorPlugin(name = "OcrBridge")
public class OcrBridgePlugin extends Plugin {

    private static final String EXT_PACKAGE = "cn.genepocket.ocr";
    private static final String ACTION = "cn.genepocket.ocr.RECOGNIZE";

    @PluginMethod
    public void status(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("installed", isInstalled());
        call.resolve(ret);
    }

    private boolean isInstalled() {
        try {
            getContext().getPackageManager().getPackageInfo(EXT_PACKAGE, 0);
            return true;
        } catch (PackageManager.NameNotFoundException error) {
            return false;
        }
    }

    @PluginMethod
    public void recognize(PluginCall call) {
        if (!isInstalled()) {
            call.reject("OCR 扩展未安装");
            return;
        }
        String dataUrl = call.getString("dataUrl", "");
        if (dataUrl == null || dataUrl.isEmpty()) {
            call.reject("图片内容为空");
            return;
        }
        Uri uri = writeTempImage(dataUrl);
        if (uri == null) {
            call.reject("图片解析失败");
            return;
        }
        Intent intent = new Intent(ACTION);
        intent.setPackage(EXT_PACKAGE);
        intent.putExtra(Intent.EXTRA_STREAM, uri);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        startActivityForResult(call, intent, "handleResult");
    }

    @ActivityCallback
    private void handleResult(PluginCall call, ActivityResult result) {
        if (call == null) {
            return;
        }
        Intent data = result.getData();
        String text = data == null ? "" : data.getStringExtra(Intent.EXTRA_TEXT);
        if (result.getResultCode() != Activity.RESULT_OK) {
            call.reject(data == null ? "OCR 已取消" : data.getStringExtra("error"));
            return;
        }
        JSObject ret = new JSObject();
        ret.put("text", text == null ? "" : text);
        call.resolve(ret);
    }

    /** data:image/jpeg;base64,xxx → 缓存目录临时文件 → FileProvider URI */
    private Uri writeTempImage(String dataUrl) {
        try {
            int comma = dataUrl.indexOf(',');
            String base64 = comma >= 0 ? dataUrl.substring(comma + 1) : dataUrl;
            byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
            File dir = new File(getContext().getCacheDir(), "ocr");
            if (!dir.exists() && !dir.mkdirs()) {
                return null;
            }
            File file = new File(dir, "input-" + System.currentTimeMillis() + ".jpg");
            try (FileOutputStream out = new FileOutputStream(file)) {
                out.write(bytes);
            }
            return FileProvider.getUriForFile(
                getContext(), getContext().getPackageName() + ".fileprovider", file);
        } catch (Exception error) {
            return null;
        }
    }
}
