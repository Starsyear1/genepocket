package cn.genepocket.app;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * AI 流式输出（SSE）原生通道。
 *
 * WebView 的 fetch 受跨域限制，而 CapacitorHttp 只支持一次性读完响应，
 * 所以这里用 HttpURLConnection 逐行读取 text/event-stream，把每条 data
 * 通过 notifyListeners("chunk") 推给 Web 层，由 TS 侧解析 delta。
 *
 * 事件格式：{ id, type: "data" | "done" | "error", data: string }
 *
 * start 会立刻 resolve（返回 id），后续数据通过事件推送；
 * stop 用于用户点「停止」时断开连接。
 */
@CapacitorPlugin(name = "AiStream")
public class AiStreamPlugin extends Plugin {

    private static final String EVENT = "chunk";
    private static final int CONNECT_TIMEOUT = 45000;
    private static final int READ_TIMEOUT = 300000;

    private final Map<String, HttpURLConnection> connections = new ConcurrentHashMap<>();
    private final Map<String, Boolean> cancelled = new ConcurrentHashMap<>();
    private final AtomicInteger seq = new AtomicInteger();

    @PluginMethod
    public void start(PluginCall call) {
        final String url = call.getString("url", "");
        final JSObject headers = call.getObject("headers", new JSObject());
        final JSObject data = call.getObject("data", new JSObject());
        if (url == null || url.length() == 0) {
            call.reject("url required");
            return;
        }
        final String id = "s" + seq.incrementAndGet();
        JSObject ret = new JSObject();
        ret.put("id", id);
        call.resolve(ret);

        new Thread(new Runnable() {
            @Override
            public void run() {
                stream(id, url, headers, data);
            }
        }, "gp-ai-stream-" + id).start();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        String id = call.getString("id", "");
        if (id != null && id.length() > 0) {
            cancelled.put(id, true);
            HttpURLConnection conn = connections.get(id);
            if (conn != null) {
                try {
                    conn.disconnect();
                } catch (Exception ignored) {
                }
            }
        }
        call.resolve();
    }

    private void stream(String id, String url, JSObject headers, JSObject data) {
        HttpURLConnection conn = null;
        boolean completed = false;
        try {
            conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(CONNECT_TIMEOUT);
            conn.setReadTimeout(READ_TIMEOUT);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setRequestProperty("Accept", "text/event-stream");
            // 长连接不复用，避免 Android 复用到已被服务端关闭的连接
            conn.setRequestProperty("Connection", "close");
            if (headers != null) {
                Iterator<String> keys = headers.keys();
                while (keys.hasNext()) {
                    String key = keys.next();
                    String value = headers.getString(key);
                    if (key != null && value != null) {
                        conn.setRequestProperty(key, value);
                    }
                }
            }
            connections.put(id, conn);

            String body = data == null ? "{}" : data.toString();
            OutputStream out = conn.getOutputStream();
            out.write(body.getBytes(StandardCharsets.UTF_8));
            out.flush();
            out.close();

            int status = conn.getResponseCode();
            if (status < 200 || status >= 300) {
                String text = readAll(conn.getErrorStream());
                emit(id, "error", "HTTP " + status + (text.length() == 0 ? "" : " " + text));
                completed = true;
                return;
            }

            BufferedReader reader = new BufferedReader(
                new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8)
            );
            String line;
            while ((line = reader.readLine()) != null) {
                if (Boolean.TRUE.equals(cancelled.get(id))) {
                    break;
                }
                if (!line.startsWith("data:")) {
                    continue;
                }
                String payload = line.substring(5).trim();
                if (payload.length() == 0) {
                    continue;
                }
                if ("[DONE]".equals(payload)) {
                    break;
                }
                emit(id, "data", payload);
            }
            reader.close();
            completed = true;
        } catch (Exception e) {
            if (!Boolean.TRUE.equals(cancelled.get(id))) {
                String message = e.getMessage() == null ? e.toString() : e.getMessage();
                emit(id, "error", message);
            }
            completed = true;
        } finally {
            if (conn != null) {
                try {
                    conn.disconnect();
                } catch (Exception ignored) {
                }
            }
            connections.remove(id);
            cancelled.remove(id);
            if (completed) {
                emit(id, "done", "");
            }
        }
    }

    private void emit(final String id, final String type, final String payload) {
        final JSObject event = new JSObject();
        event.put("id", id);
        event.put("type", type);
        event.put("data", payload);
        try {
            getActivity().runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    notifyListeners(EVENT, event);
                }
            });
        } catch (Exception ignored) {
        }
    }

    private String readAll(InputStream input) {
        if (input == null) {
            return "";
        }
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            int read;
            while ((read = input.read(buffer)) != -1) {
                out.write(buffer, 0, read);
            }
            input.close();
            return out.toString("UTF-8");
        } catch (Exception e) {
            return "";
        }
    }
}
