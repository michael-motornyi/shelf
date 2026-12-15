package app.familymovieshelf.tv;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.IOException;
import java.net.URLConnection;
import java.util.Collections;

public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private WebView webView;
    private WebChromeClient chromeClient;
    private View videoView;
    private WebChromeClient.CustomViewCallback videoCallback;
    private UpdateManager updateManager;

    @Override
    public void onCreate(Bundle state) {
        super.onCreate(state);
        webView = new WebView(this);
        webView.getSettings().setJavaScriptEnabled(true);
        webView.getSettings().setDomStorageEnabled(true);
        webView.getSettings().setAllowFileAccess(false);
        webView.getSettings().setAllowContentAccess(false);
        webView.getSettings().setMediaPlaybackRequiresUserGesture(false);
        chromeClient = new WebChromeClient() {
            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (videoView != null) {
                    callback.onCustomViewHidden();
                    return;
                }
                videoView = view;
                videoCallback = callback;
                setContentView(view);
            }

            @Override
            public void onHideCustomView() {
                if (videoView == null) return;
                videoView = null;
                setContentView(webView);
                videoCallback.onCustomViewHidden();
                videoCallback = null;
            }
        };
        webView.setWebChromeClient(chromeClient);
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (!"https".equals(url.getScheme()) || !HOST.equals(url.getHost())) return null;
                String path = url.getPath();
                if (path == null || path.equals("/")) path = "/index.html";
                if (path.contains("..")) return notFound();
                if (request.isForMainFrame() && path.matches("^/tv/movie/[^/]+/?$")) {
                    path = "/index.html";
                }
                try {
                    String mime = URLConnection.guessContentTypeFromName(path);
                    if (path.endsWith(".js")) mime = "text/javascript";
                    if (path.endsWith(".css")) mime = "text/css";
                    if (mime == null) mime = "application/octet-stream";
                    return new WebResourceResponse(mime, "UTF-8", getAssets().open(path.substring(1)));
                } catch (IOException error) {
                    return notFound();
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (!request.isForMainFrame()) return false;
                if ("https".equals(url.getScheme()) && HOST.equals(url.getHost())) return false;
                if ("https".equals(url.getScheme()) || "http".equals(url.getScheme())) {
                    if ("https".equals(url.getScheme()) && "www.netflix.com".equals(url.getHost())) {
                        for (String packageName : new String[]{"com.netflix.ninja", "com.netflix.mediaclient"}) {
                            try {
                                startActivity(netflixIntent(url, packageName));
                                return true;
                            } catch (ActivityNotFoundException error) {
                                // Try the next Netflix app or a browser.
                            }
                        }
                        Toast.makeText(MainActivity.this, "Netflix app cannot open this link; trying a browser.", Toast.LENGTH_LONG).show();
                    }
                    Intent filmix = filmixIntent(url);
                    if (filmix != null) {
                        try {
                            startActivity(filmix);
                            return true;
                        } catch (ActivityNotFoundException error) {
                            Toast.makeText(MainActivity.this, "Filmix UHD cannot open this link; trying a browser.", Toast.LENGTH_LONG).show();
                        }
                    }
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, url));
                    } catch (ActivityNotFoundException error) {
                        Toast.makeText(MainActivity.this, "No app can open this link.", Toast.LENGTH_LONG).show();
                    }
                }
                return true;
            }
        });
        setContentView(webView);
        webView.loadUrl("https://" + HOST + "/");
        updateManager = new UpdateManager(this, state);
        updateManager.checkForUpdate();
    }

    static Intent netflixIntent(Uri url, String packageName) {
        Intent intent = new Intent(Intent.ACTION_VIEW, url).setPackage(packageName);
        String path = url.getPath();
        if ("com.netflix.ninja".equals(packageName) && path != null
                && path.matches("/title/\\d{6,8}")) {
            intent.putExtra("source", "30");
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        }
        return intent;
    }

    static Intent filmixIntent(Uri url) {
        if (!"https".equals(url.getScheme()) || !"filmix.gg".equals(url.getHost())) return null;
        String filename = url.getLastPathSegment();
        if (filename == null || !filename.matches("[1-9][0-9]*-[^/]+\\.html")) return null;
        int separator = filename.indexOf('-');
        try {
            Integer.parseInt(filename.substring(0, separator));
        } catch (NumberFormatException error) {
            return null;
        }
        String slug = filename.substring(separator + 1, filename.length() - 5);
        Uri deepLink = new Uri.Builder().scheme("fx").authority("filmix.biz")
                .appendPath("full-movie")
                .appendPath(filename.substring(0, separator))
                .appendPath(slug)
                .build();
        return new Intent(Intent.ACTION_VIEW, deepLink).setPackage("net.filmix.filmix");
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        if (updateManager != null) updateManager.saveState(state);
        super.onSaveInstanceState(state);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (updateManager != null) updateManager.onActivityResult(requestCode);
    }

    private WebResourceResponse notFound() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                Collections.emptyMap(), null);
    }

    @Override
    public void onBackPressed() {
        if (videoView != null) {
            chromeClient.onHideCustomView();
            return;
        }
        webView.evaluateJavascript(
                "!document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true, cancelable:true}))",
                handled -> {
                    if (!"true".equals(handled)) finish();
                });
    }

    @Override
    protected void onDestroy() {
        if (updateManager != null) updateManager.close();
        webView.destroy();
        super.onDestroy();
    }
}
