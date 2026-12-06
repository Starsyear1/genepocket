package cn.genepocket.app;

import android.app.Dialog;
import android.graphics.Color;
import android.os.Handler;
import android.os.Looper;
import android.view.ViewGroup;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONTokener;

/**
 * 应用内供应商网页读取（混合方案）：
 * 打开一个全屏 WebView，用户点「读取本页」后把 document.body.innerText 返回给 JS。
 * 页面有反爬/登录时读取会失败，JS 侧自动退回手动粘贴。
 */
@CapacitorPlugin(name = "SupplierWeb")
public class SupplierWebPlugin extends Plugin {

    private Dialog dialog;

    @PluginMethod
    public void readPage(PluginCall call) {
        String url = call.getString("url", "");
        if (url == null || !(url.startsWith("http://") || url.startsWith("https://"))) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("reason", "invalidUrl");
            call.resolve(ret);
            return;
        }
        if (getActivity() == null) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("reason", "noActivity");
            call.resolve(ret);
            return;
        }
        getActivity().runOnUiThread(() -> showDialog(call, url));
    }

    private void showDialog(PluginCall call, String url) {
        Dialog d = new Dialog(getActivity());
        dialog = d;
        LinearLayout root = new LinearLayout(getContext());
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.WHITE);

        TextView title = new TextView(getContext());
        title.setText("供应商网页读取");
        title.setTextSize(16);
        title.setPadding(28, 24, 28, 8);
        root.addView(title, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        TextView hint = new TextView(getContext());
        hint.setText("请在页面加载完成后点「读取本页」；若读取失败，可返回后手动粘贴。");
        hint.setTextSize(11);
        hint.setPadding(28, 0, 28, 12);
        root.addView(hint, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        WebView webView = new WebView(getContext());
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        final boolean[] loadError = { false };
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                loadError[0] = true;
            }
        });
        webView.loadUrl(url);
        root.addView(webView, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            0,
            1f
        ));

        LinearLayout buttons = new LinearLayout(getContext());
        buttons.setOrientation(LinearLayout.HORIZONTAL);
        buttons.setPadding(20, 12, 20, 20);

        Button read = new Button(getContext());
        read.setText("读取本页");
        buttons.addView(read, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        Button close = new Button(getContext());
        close.setText("关闭");
        buttons.addView(close, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        root.addView(buttons, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        read.setOnClickListener(v -> {
            read.setEnabled(false);
            read.setText("读取中…");
            webView.evaluateJavascript(
                "(function(){try{return (document.body&&document.body.innerText)||'';}catch(e){return '';}})()",
                value -> new Handler(Looper.getMainLooper()).post(() -> {
                    String text = "";
                    try {
                        Object parsed = new JSONTokener(value).nextValue();
                        if (parsed instanceof String) {
                            text = (String) parsed;
                        }
                    } catch (Exception ignored) {
                    }
                    JSObject ret = new JSObject();
                    if (loadError[0] || text.trim().length() == 0) {
                        ret.put("ok", false);
                        ret.put("reason", "empty");
                        ret.put("text", text);
                    } else {
                        ret.put("ok", true);
                        ret.put("text", text);
                    }
                    call.resolve(ret);
                    closeDialog();
                })
            );
        });
        close.setOnClickListener(v -> {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("reason", "cancelled");
            call.resolve(ret);
            closeDialog();
        });
        d.setOnDismissListener(di -> {
            if (dialog != null) {
                dialog = null;
            }
        });
        d.setContentView(root);
        d.show();
        if (d.getWindow() != null) {
            d.getWindow().setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
        }
    }

    private void closeDialog() {
        if (dialog != null) {
            dialog.dismiss();
            dialog = null;
        }
    }
}
