package app.familymovieshelf.tv;

import java.io.IOException;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.URL;

final class ReleasePolicy {
    static final String REPOSITORY = "michael-motornyi/shelf";
    static final String ASSET_NAME = "shelf-tv.apk";
    static final long MAX_APK_SIZE = 200L * 1024 * 1024;
    private static final String TAG_PREFIX = "android-tv-v";

    static long version(String tag) throws IOException {
        if (!tag.matches("android-tv-v[1-9][0-9]{0,8}")) {
            throw new IOException("Latest release is not an Android TV release");
        }
        return Long.parseLong(tag.substring(TAG_PREFIX.length()));
    }

    static void validateAsset(String tag, String address, String digest, long size) throws IOException {
        try {
            URI uri = new URI(address);
            if (!"https".equals(uri.getScheme()) || !"github.com".equals(uri.getHost())
                    || uri.getPort() != -1 || uri.getUserInfo() != null
                    || !("/" + REPOSITORY + "/releases/download/" + tag + "/" + ASSET_NAME).equals(uri.getPath())
                    || uri.getQuery() != null || uri.getFragment() != null) {
                throw new IOException("Unexpected release asset URL");
            }
        } catch (URISyntaxException error) {
            throw new IOException("Invalid release asset URL", error);
        }
        if (!digest.matches("sha256:[0-9a-f]{64}") || size <= 0 || size > MAX_APK_SIZE) {
            throw new IOException("Invalid release asset digest or size");
        }
    }

    static boolean trustedUrl(URL url) {
        String host = url.getHost();
        return "https".equals(url.getProtocol()) && url.getPort() == -1 && url.getUserInfo() == null
                && ("api.github.com".equals(host) || "github.com".equals(host)
                || "release-assets.githubusercontent.com".equals(host)
                || "objects.githubusercontent.com".equals(host)
                || "github-releases.githubusercontent.com".equals(host));
    }

    private ReleasePolicy() {}
}
