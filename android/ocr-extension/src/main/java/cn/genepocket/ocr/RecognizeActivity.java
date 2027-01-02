package cn.genepocket.ocr;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.chinese.ChineseTextRecognizerOptions;

/**
 * 接收主 App 传来的图片，用 ML Kit 中文模型离线识别，把文字回传。
 *
 * 入参：Intent.EXTRA_STREAM（FileProvider content URI）
 * 出参：setResult(RESULT_OK) + Intent.EXTRA_TEXT（识别出的文字）
 * 无 UI（透明主题），用完立即 finish，不出现在最近任务里。
 */
public class RecognizeActivity extends Activity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Uri uri = getIntent() == null ? null : getIntent().getParcelableExtra(Intent.EXTRA_STREAM);
        if (uri == null) {
            finishWith("", "缺少图片");
            return;
        }
        InputImage image;
        try {
            image = InputImage.fromFilePath(this, uri);
        } catch (Exception error) {
            finishWith("", "图片读取失败");
            return;
        }
        TextRecognition.getClient(new ChineseTextRecognizerOptions.Builder().build())
            .process(image)
            .addOnSuccessListener(result -> finishWith(result.getText(), null))
            .addOnFailureListener(error -> finishWith("", error.getMessage()));
    }

    private void finishWith(String text, String error) {
        Intent result = new Intent();
        result.putExtra(Intent.EXTRA_TEXT, text == null ? "" : text);
        if (error != null) {
            result.putExtra("error", error);
            setResult(RESULT_CANCELED, result);
        } else {
            setResult(RESULT_OK, result);
        }
        finish();
    }
}
