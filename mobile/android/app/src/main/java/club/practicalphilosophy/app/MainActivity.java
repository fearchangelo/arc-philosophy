package club.practicalphilosophy.app;

import android.os.Bundle;
import android.view.View;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;
import java.util.Locale;

public class MainActivity extends BridgeActivity {

    // Capacitor's SystemBars plugin is supposed to hand the page the system
    // bar sizes (--safe-area-inset-*), but on at least one Samsung phone with
    // 3-button navigation the bottom one arrived as 0, so the welcome
    // screen's buttons sat under the navigation buttons. This reads the bars
    // straight from Android and sets --android-inset-top/-bottom as well;
    // index.css takes the larger of the two.
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        bridge.addWebViewListener(
            new WebViewListener() {
                @Override
                public void onPageCommitVisible(WebView view, String url) {
                    injectBarInsets();
                }
            }
        );
        View decor = getWindow().getDecorView();
        decor.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> injectBarInsets());
    }

    @Override
    public void onResume() {
        super.onResume();
        injectBarInsets();
    }

    private void injectBarInsets() {
        if (bridge == null || bridge.getWebView() == null) return;
        WindowInsetsCompat insets = ViewCompat.getRootWindowInsets(getWindow().getDecorView());
        if (insets == null) return;
        Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
        float density = getResources().getDisplayMetrics().density;
        String script = String.format(
            Locale.US,
            "document.documentElement.style.setProperty('--android-inset-top','%dpx');" +
            "document.documentElement.style.setProperty('--android-inset-bottom','%dpx');",
            Math.round(bars.top / density),
            Math.round(bars.bottom / density)
        );
        bridge.getWebView().post(() -> bridge.getWebView().evaluateJavascript(script, null));
    }
}
