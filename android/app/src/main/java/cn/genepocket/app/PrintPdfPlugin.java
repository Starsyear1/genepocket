package cn.genepocket.app;

import android.app.Activity;
import android.graphics.Color;
import android.os.Handler;
import android.os.Looper;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.view.ViewGroup;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 图谱 PDF：用系统 WebView 的打印管线输出 A4 矢量 PDF。
 *
 * 版式由 JS 传入的 HTML（@page A4，内嵌矢量 SVG）决定；本插件只负责：
 * 1. 建一个全尺寸的离屏 WebView 加载 HTML（放在应用 WebView 下层，不可见）；
 * 2. 页面加载完成后调用系统打印面板：纸张固定 A4、页边距 0、彩色；
 * 3. 用户在面板里选择「另存为 PDF」（或打印机）即可得到矢量 PDF。
 *
 * 为什么走系统打印面板：WebView 的 PrintDocumentAdapter 回调类
 * （LayoutResultCallback / WriteResultCallback）构造器在 Android SDK 中不可见，
 * 应用无法直接驱动它写文件；系统打印面板是公开、稳定的入口，
 * 输出同样是 Skia PDF：文字是字形、图形是路径，全部为矢量，没有图片。
 */
@CapacitorPlugin(name = "PrintPdf")
public class PrintPdfPlugin extends Plugin {

    private static final long SETTLE_DELAY_MS = 500;
    private static final long CLEANUP_DELAY_MS = 90000;

    @PluginMethod
    public void printHtml(PluginCall call) {
        String html = call.getString("html", "");
        String rawName = call.getString("name", "map");
        if (html == null || html.length() == 0) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("reason", "html required");
            call.resolve(ret);
            return;
        }
        final Activity activity = getActivity();
        if (activity == null) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("reason", "no activity");
            call.resolve(ret);
            return;
        }
        final String name = sanitize(rawName);
        activity.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                start(activity, call, html, name);
            }
        });
    }

    private void start(Activity activity, PluginCall call, String html, String name) {
        final Handler handler = new Handler(Looper.getMainLooper());
        final WebView web = new WebView(activity);
        final ViewGroup content = activity.findViewById(android.R.id.content);

        web.setBackgroundColor(Color.WHITE);
        web.setClickable(false);
        web.setFocusable(false);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);

        if (content != null) {
            content.addView(
                web,
                0,
                new ViewGroup.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                )
            );
        }

        final Runnable cleanup = new Runnable() {
            @Override
            public void run() {
                handler.removeCallbacksAndMessages(null);
                try {
                    if (content != null) {
                        content.removeView(web);
                    }
                    web.destroy();
                } catch (Exception ignored) {
                }
            }
        };

        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                handler.postDelayed(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            PrintAttributes attributes = new PrintAttributes.Builder()
                                .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                                .setResolution(new PrintAttributes.Resolution("pdf", "pdf", 600, 600))
                                .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                                .setColorMode(PrintAttributes.COLOR_MODE_COLOR)
                                .build();
                            PrintManager manager = (PrintManager) activity.getSystemService(
                                Activity.PRINT_SERVICE
                            );
                            if (manager == null) {
                                JSObject ret = new JSObject();
                                ret.put("ok", false);
                                ret.put("reason", "no print service");
                                call.resolve(ret);
                                cleanup.run();
                                return;
                            }
                            manager.print(name, web.createPrintDocumentAdapter(name), attributes);
                            JSObject ret = new JSObject();
                            ret.put("ok", true);
                            ret.put("mode", "system");
                            call.resolve(ret);
                            // 打印面板还开着时不能销毁 WebView，延迟回收
                            handler.postDelayed(cleanup, CLEANUP_DELAY_MS);
                        } catch (Exception error) {
                            JSObject ret = new JSObject();
                            ret.put("ok", false);
                            ret.put("reason", String.valueOf(error.getMessage()));
                            call.resolve(ret);
                            cleanup.run();
                        }
                    }
                }, SETTLE_DELAY_MS);
            }
        });

        web.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
    }

    private static String sanitize(String name) {
        String safe = name == null ? "map" : name.replaceAll("[\\\\/:*?\"<>|]", "_").trim();
        return safe.length() == 0 ? "map" : safe;
    }
}
