package app.familymovieshelf.tv;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLConnection;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import java.util.Set;

public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String MEGOGO_PREFIX = "/__megogo";
    private static final int MEGOGO_MAX_BYTES = 8 * 1024 * 1024;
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
        String userAgent = webView.getSettings().getUserAgentString();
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
                if (path.startsWith(MEGOGO_PREFIX + "/")) {
                    if (request.isForMainFrame() || !"GET".equals(request.getMethod())) {
                        return notFound();
                    }
                    Uri target = megogoUrl(url);
                    return target == null ? notFound() : fetchMegogo(target, userAgent);
                }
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
                    Intent uaflix = uaflixIntent(url);
                    if (uaflix != null) {
                        try {
                            startActivity(uaflix);
                            return true;
                        } catch (ActivityNotFoundException error) {
                            Toast.makeText(MainActivity.this, "UAFLIX TV cannot open this link; trying a browser.", Toast.LENGTH_LONG).show();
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

    static Intent uaflixIntent(Uri url) {
        if (!"https".equals(url.getScheme()) || !"app.uafix.net".equals(url.getHost())
                || (url.getPort() != -1 && url.getPort() != 443)
                || url.getUserInfo() != null || url.getQuery() != null || url.getFragment() != null
                || url.getEncodedPath() == null
                || !url.getEncodedPath().matches("/title/[1-9][0-9]*")) return null;
        Uri deepLink = new Uri.Builder().scheme("uaflix").authority("title")
                .appendPath(url.getLastPathSegment())
                .build();
        return new Intent(Intent.ACTION_VIEW, deepLink).setPackage("net.uaflix.tv");
    }

    static Uri megogoUrl(Uri request) {
        if (!"https".equals(request.getScheme()) || !HOST.equals(request.getHost())
                || (request.getPort() != -1 && request.getPort() != 443)
                || request.getUserInfo() != null) return null;
        String path = request.getPath();
        if (path == null || !path.startsWith(MEGOGO_PREFIX + "/")) return null;
        String targetPath = path.substring(MEGOGO_PREFIX.length());
        Uri.Builder target = new Uri.Builder().scheme("https").authority("megogo.net")
                .path(targetPath);
        Set<String> names = request.getQueryParameterNames();
        if ("/ua/search-extended".equals(targetPath)) {
            if (!names.contains("q") || !names.contains("tab")) return null;
            for (String name : names) {
                if (!name.equals("q") && !name.equals("tab") && !name.equals("pageToken")) {
                    return null;
                }
            }
            String query = request.getQueryParameter("q");
            String tab = request.getQueryParameter("tab");
            String token = request.getQueryParameter("pageToken");
            if (request.getQueryParameters("q").size() != 1
                    || request.getQueryParameters("tab").size() != 1
                    || request.getQueryParameters("pageToken").size() > 1
                    || query == null || query.isEmpty() || query.length() > 1024
                    || !"video".equals(tab)
                    || (token != null && (token.isEmpty() || token.length() > 2048))) {
                return null;
            }
            target.appendQueryParameter("q", query).appendQueryParameter("tab", tab);
            if (token != null) target.appendQueryParameter("pageToken", token);
        } else if (!targetPath.matches("/ua/view/[0-9]+-[a-zA-Z0-9_-]+\\.html")
                || !names.isEmpty()) {
            return null;
        }
        return target.build();
    }

    private WebResourceResponse fetchMegogo(Uri target, String userAgent) {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(target.toString()).openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(10000);
            connection.setReadTimeout(10000);
            connection.setRequestProperty("User-Agent", userAgent);
            if (connection.getResponseCode() != 200) {
                Log.w("MovieShelf", "MEGOGO request returned HTTP " + connection.getResponseCode());
                return megogoResponse(502, "Bad Gateway", "MEGOGO request failed.".getBytes(StandardCharsets.UTF_8));
            }
            try (InputStream input = connection.getInputStream();
                 ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[8192];
                int count;
                while ((count = input.read(buffer)) != -1) {
                    if (output.size() + count > MEGOGO_MAX_BYTES) {
                        throw new IOException("MEGOGO response is too large.");
                    }
                    output.write(buffer, 0, count);
                }
                return megogoResponse(200, "OK", output.toByteArray());
            }
        } catch (IOException error) {
            Log.e("MovieShelf", "MEGOGO request failed.", error);
            return megogoResponse(502, "Bad Gateway", "MEGOGO request failed.".getBytes(StandardCharsets.UTF_8));
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private static WebResourceResponse megogoResponse(int status, String reason, byte[] body) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        headers.put("X-Content-Type-Options", "nosniff");
        headers.put("Content-Security-Policy", "sandbox; default-src 'none'");
        return new WebResourceResponse("text/plain", "UTF-8", status, reason, headers,
                new ByteArrayInputStream(body));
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
