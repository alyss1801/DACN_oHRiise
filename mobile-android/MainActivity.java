package vn.ohriise.mobiledemo;

import android.app.Activity;
import android.app.AlertDialog;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.io.ByteArrayInputStream;
import java.util.Collections;

public final class MainActivity extends Activity {
    private static final String PUBLIC_SERVER = "https://ohriise.vercel.app";
    private static final String SERVER_PREFERENCE = "server-v2";
    private static final int CANVAS = 0xFFF8FAFC;
    private static final int INK = 0xFF0F172A;
    private static final int ACCENT = 0xFF6D28D9;
    private WebView workspace;
    private TextView connection;
    private Uri server;
    private String address;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(Color.WHITE);
        getWindow().setNavigationBarColor(Color.WHITE);
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);

        LinearLayout screen = new LinearLayout(this);
        screen.setOrientation(LinearLayout.VERTICAL);
        screen.setBackgroundColor(CANVAS);

        LinearLayout toolbar = new LinearLayout(this);
        toolbar.setPadding(dp(16), 0, dp(8), 0);
        toolbar.setGravity(android.view.Gravity.CENTER_VERTICAL);
        toolbar.setBackgroundColor(Color.WHITE);
        TextView brand = new TextView(this);
        brand.setText("oHRiise Mobile");
        brand.setTextColor(ACCENT);
        brand.setTextSize(16);
        brand.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        toolbar.addView(brand, new LinearLayout.LayoutParams(0, dp(48), 1));
        brand.setGravity(android.view.Gravity.CENTER_VERTICAL);
        Button settings = new Button(this, null, android.R.attr.borderlessButtonStyle);
        settings.setText("Máy chủ");
        settings.setAllCaps(false);
        settings.setTextColor(ACCENT);
        settings.setOnClickListener(view -> showServerSettings());
        toolbar.addView(settings, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(48)));
        screen.addView(toolbar);

        FrameLayout content = new FrameLayout(this);
        workspace = new WebView(this);
        workspace.setBackgroundColor(CANVAS);
        workspace.getSettings().setJavaScriptEnabled(true);
        workspace.getSettings().setDomStorageEnabled(true);
        workspace.getSettings().setAllowFileAccess(false);
        workspace.getSettings().setAllowContentAccess(false);
        workspace.getSettings().setSupportMultipleWindows(false);
        workspace.setWebChromeClient(new WebChromeClient());
        workspace.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri target = request.getUrl();
                if (!sameOrigin(target)) return true;
                return request.isForMainFrame() && !"/mobile".equals(target.getPath()) && !"/mobile/".equals(target.getPath());
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (sameOrigin(request.getUrl())) return null;
                return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden",
                        Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) showConnectionError();
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse error) {
                if (request.isForMainFrame()) showConnectionError();
            }
        });
        content.addView(workspace, new FrameLayout.LayoutParams(-1, -1));

        connection = new TextView(this);
        connection.setTextSize(16);
        connection.setTextColor(INK);
        connection.setBackgroundColor(CANVAS);
        connection.setPadding(dp(24), dp(32), dp(24), dp(24));
        connection.setVisibility(View.GONE);
        content.addView(connection, new FrameLayout.LayoutParams(-1, -1));
        screen.addView(content, new LinearLayout.LayoutParams(-1, 0, 1));
        setContentView(screen);

        connect(getPreferences(MODE_PRIVATE).getString(SERVER_PREFERENCE, ServerDefaults.ADDRESS));
    }

    private boolean sameOrigin(Uri target) {
        Uri current = server;
        return current != null && current.getScheme().equals(target.getScheme())
                && current.getHost().equals(target.getHost()) && current.getPort() == target.getPort();
    }

    private void connect(String value) {
        address = value;
        server = Uri.parse(PUBLIC_SERVER.equals(value) ? value : "http://" + value);
        connection.setVisibility(View.GONE);
        workspace.loadUrl(server.toString() + "/mobile");
    }

    private void showConnectionError() {
        String help = PUBLIC_SERVER.equals(address)
                ? "Kiểm tra kết nối Internet. Chọn Máy chủ để kết nối lại."
                : "Kiểm tra điện thoại và máy chạy oHRiise có cùng Wi-Fi. Chọn Máy chủ để đổi địa chỉ hoặc kết nối lại.";
        connection.setText("Không kết nối được oHRiise.\n\n" + help + "\n\n" + address);
        connection.setVisibility(View.VISIBLE);
    }

    private void showServerSettings() {
        EditText field = new EditText(this);
        field.setSingleLine(true);
        field.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_URI);
        field.setText(address);
        field.setSelectAllOnFocus(true);
        AlertDialog dialog = new AlertDialog.Builder(this).setTitle("Máy chủ oHRiise")
                .setMessage("Chọn oHRiise Web hoặc nhập IP và cổng của máy chạy bản local.")
                .setView(field).setNegativeButton("Hủy", null)
                .setNeutralButton("oHRiise Web", (ignored, which) -> saveServer(PUBLIC_SERVER))
                .setPositiveButton("Kết nối", null).create();
        dialog.setOnShowListener(ignored -> dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(button -> {
            String entered = field.getText().toString().trim();
            if (!PUBLIC_SERVER.equals(entered) && !isLocalAddress(entered)) {
                field.setError("Nhập https://ohriise.vercel.app hoặc IP nội bộ kèm cổng.");
                return;
            }
            saveServer(entered);
            dialog.dismiss();
        }));
        dialog.show();
    }

    private void saveServer(String value) {
        getPreferences(MODE_PRIVATE).edit().putString(SERVER_PREFERENCE, value).apply();
        connect(value);
    }

    private static boolean isLocalAddress(String value) {
        if (!value.matches("[0-9]{1,3}(\\.[0-9]{1,3}){3}:[0-9]{1,5}")) return false;
        String[] parts = value.split("[.:]");
        int[] ip = new int[4];
        for (int i = 0; i < ip.length; i++) {
            if (parts[i].length() > 1 && parts[i].startsWith("0")) return false;
            ip[i] = Integer.parseInt(parts[i]);
            if (ip[i] > 255) return false;
        }
        int port = Integer.parseInt(parts[4]);
        return port > 0 && port <= 65535 && (ip[0] == 10 || ip[0] == 192 && ip[1] == 168
                || ip[0] == 172 && ip[1] >= 16 && ip[1] <= 31);
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    @Override
    protected void onDestroy() {
        ((ViewGroup) workspace.getParent()).removeView(workspace);
        workspace.destroy();
        super.onDestroy();
    }
}
