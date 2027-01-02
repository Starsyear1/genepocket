package cn.genepocket.app;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.chinese.ChineseTextRecognizerOptions;

/**
 * 图片文字识别（ML Kit，端侧离线）。
 *
 * 纯文本模型读不了图时，Web 层把图片 data URL 传进来，这里识别成文字再回传，
 * 图片不出设备。中文模型同时识别中英文与数字，正好覆盖电泳图标注、文献截图、
 * 测序报告等场景。
 */
@CapacitorPlugin(name = "Ocr")
public class OcrPlugin extends Plugin {

    private TextRecognizer recognizer;

    private TextRecognizer recognizer() {
        if (recognizer == null) {
            recognizer = TextRecognition.getClient(new ChineseTextRecognizerOptions.Builder().build());
        }
        return recognizer;
    }

    @PluginMethod
    public void recognize(PluginCall call) {
        String dataUrl = call.getString("dataUrl", "");
        if (dataUrl == null || dataUrl.isEmpty()) {
            call.reject("图片内容为空");
            return;
        }
        final Bitmap bitmap = decodeDataUrl(dataUrl);
        if (bitmap == null) {
            call.reject("图片解析失败");
            return;
        }
        InputImage image = InputImage.fromBitmap(bitmap, 0);
        recognizer()
            .process(image)
            .addOnSuccessListener(result -> {
                JSObject ret = new JSObject();
                ret.put("text", result.getText());
                bitmap.recycle();
                call.resolve(ret);
            })
            .addOnFailureListener(error -> {
                bitmap.recycle();
                call.reject(error.getMessage() == null ? "OCR 识别失败" : error.getMessage());
            });
    }

    /** data:image/jpeg;base64,xxxx → Bitmap */
    private Bitmap decodeDataUrl(String dataUrl) {
        try {
            int comma = dataUrl.indexOf(',');
            String base64 = comma >= 0 ? dataUrl.substring(comma + 1) : dataUrl;
            byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
            return BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
        } catch (Exception error) {
            return null;
        }
    }
}
