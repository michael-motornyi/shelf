package app.familymovieshelf.tv;

import java.io.IOException;
import java.net.URL;

public class ReleasePolicyTest {
    private static final String TAG = "android-tv-v2";
    private static final String ASSET = "https://github.com/michael-motornyi/shelf/releases/download/"
            + TAG + "/shelf-tv.apk";
    private static final String DIGEST = "sha256:" + "a".repeat(64);

    public static void main(String[] args) throws Exception {
        check(ReleasePolicy.version(TAG) == 2, "valid version");
        rejects(() -> ReleasePolicy.version("v2"));
        rejects(() -> ReleasePolicy.version("android-tv-v0"));
        rejects(() -> ReleasePolicy.version("android-tv-v02"));
        rejects(() -> ReleasePolicy.version("android-tv-v9999999999"));
        ReleasePolicy.validateAsset(TAG, ASSET, DIGEST, 1024);
        rejects(() -> ReleasePolicy.validateAsset(TAG, ASSET.replace("https:", "http:"), DIGEST, 1024));
        rejects(() -> ReleasePolicy.validateAsset(TAG, ASSET.replace("/shelf/", "/other/"), DIGEST, 1024));
        rejects(() -> ReleasePolicy.validateAsset(TAG, ASSET + "?redirect=1", DIGEST, 1024));
        rejects(() -> ReleasePolicy.validateAsset(TAG, ASSET, "sha256:bad", 1024));
        rejects(() -> ReleasePolicy.validateAsset(TAG, ASSET, DIGEST, 0));
        rejects(() -> ReleasePolicy.validateAsset(TAG, ASSET, DIGEST, ReleasePolicy.MAX_APK_SIZE + 1));
        check(ReleasePolicy.trustedUrl(new URL("https://release-assets.githubusercontent.com/file?signature=1")),
                "GitHub asset redirect");
        check(!ReleasePolicy.trustedUrl(new URL("https://github.com.evil.example/file")), "untrusted host");
        check(!ReleasePolicy.trustedUrl(new URL("http://github.com/file")), "HTTP redirect");
        check(!ReleasePolicy.trustedUrl(new URL("https://github.com:443/file")), "explicit port");
        System.out.println("Release policy tests passed");
    }

    private static void rejects(CheckedRunnable action) throws Exception {
        try {
            action.run();
        } catch (IOException expected) {
            return;
        }
        throw new AssertionError("Expected validation failure");
    }

    private static void check(boolean value, String message) {
        if (!value) throw new AssertionError(message);
    }

    private interface CheckedRunnable {
        void run() throws Exception;
    }
}
