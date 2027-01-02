package cn.genepocket.app;

import android.content.Intent;
import android.content.res.Configuration;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewTreeObserver;
import android.webkit.WebView;

import androidx.activity.EdgeToEdge;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.BridgeActivity;

/**
 * 唯一 Activity：继承 Capacitor 的 BridgeActivity。
 *
 * 关键点（ARCHITECTURE §9.3）：
 * - registerPlugin 必须在 super.onCreate 之前调用，否则插件注册不进 Bridge
 * - 冷启动的 intent 在 onCreate 里取；热启动（launchMode=singleTask）走 onNewIntent
 * - 两种入口都把 intent 交给 IntentFilePlugin 暂存，由 Web 层 consumePendingImport() 取走
 *
 * 说明：本工程未启用 Kotlin Gradle 插件（android/build.gradle 只有 AGP + google-services），
 * 因此按「稳定优先」用 Java 实现，类名与包名与设计文档完全一致。
 */
public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // 全面屏（edge-to-edge）：统一 Android 8+ 的窗口行为，
        // 由 Capacitor SystemBars 把状态栏 / 导航栏安全区注入 WebView。
        EdgeToEdge.enable(this);
        registerPlugin(IntentFilePlugin.class);
        registerPlugin(FileToolsPlugin.class);
        registerPlugin(SupplierWebPlugin.class);
        registerPlugin(PrintPdfPlugin.class);
        registerPlugin(AiStreamPlugin.class);
        registerPlugin(OcrBridgePlugin.class);
        super.onCreate(savedInstanceState);
        IntentFilePlugin.setPendingIntent(getIntent());
        installKeyboardLayoutGuard();
    }

    /**
     * 键盘收起后的高度兜底。
     *
     * Capacitor Keyboard 插件（resizeOnFullScreen）在键盘弹出时会把 WebView 容器
     * 高度改成键盘上方的可用高度；部分 ROM（华为 / 荣耀等）在键盘收起后不会
     * 还原，整个应用停留在被顶起的半屏状态（下方留大片空白）。
     * 这里在每次全局布局后检查：IME 不可见而容器还不是 MATCH_PARENT 时强制还原。
     */
    private void installKeyboardLayoutGuard() {
        View content = findViewById(android.R.id.content);
        if (!(content instanceof ViewGroup)) {
            return;
        }
        final ViewGroup group = (ViewGroup) content;
        group.getViewTreeObserver().addOnGlobalLayoutListener(
            new ViewTreeObserver.OnGlobalLayoutListener() {
                @Override
                public void onGlobalLayout() {
                    View child = group.getChildAt(0);
                    if (child == null) {
                        return;
                    }
                    WindowInsetsCompat insets = ViewCompat.getRootWindowInsets(child);
                    boolean imeVisible =
                        insets != null && insets.isVisible(WindowInsetsCompat.Type.ime());
                    ViewGroup.LayoutParams params = child.getLayoutParams();
                    if (!imeVisible && params.height != ViewGroup.LayoutParams.MATCH_PARENT) {
                        params.height = ViewGroup.LayoutParams.MATCH_PARENT;
                        child.setLayoutParams(params);
                    }
                }
            }
        );
    }

    @Override
    public void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        IntentFilePlugin.setPendingIntent(intent);
    }

    /**
     * 横竖屏切换：WebView 不会自动重新测量，导致回到竖屏后页面只占上半屏、
     * 下方留白。这里强制 requestLayout + 派发 resize，让 CSS 视口立即恢复。
     */
    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (getBridge() == null) {
            return;
        }
        WebView webView = getBridge().getWebView();
        if (webView == null) {
            return;
        }
        webView.post(new Runnable() {
            @Override
            public void run() {
                webView.requestLayout();
                webView.invalidate();
                webView.evaluateJavascript(
                    "window.dispatchEvent(new Event('resize'));",
                    null
                );
            }
        });
    }
}
