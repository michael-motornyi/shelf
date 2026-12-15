package app.familymovieshelf.tv;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.ProgressDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.util.Log;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

final class UpdateManager {
    private static final String TAG = "TvUpdate";
    private static final String RELEASE_API = "https://api.github.com/repos/" + ReleasePolicy.REPOSITORY + "/releases/latest";
    private static final String ASSET_NAME = ReleasePolicy.ASSET_NAME;
    private static final int INSTALL_PERMISSION_REQUEST = 2301;
    private static final String PENDING_INSTALL = "pendingUpdateInstall";

    private final Activity activity;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private volatile boolean closed;
    private boolean pendingInstall;
    private ProgressDialog progress;

    UpdateManager(Activity activity, Bundle state) {
        this.activity = activity;
        pendingInstall = state != null && state.getBoolean(PENDING_INSTALL);
    }

    void saveState(Bundle state) {
        state.putBoolean(PENDING_INSTALL, pendingInstall);
    }

    void checkForUpdate() {
        if (pendingInstall) return;
        executor.execute(() -> {
            try {
                Release release = fetchRelease();
                if (release != null) onUi(() -> offerUpdate(release));
            } catch (IOException | JSONException | PackageManager.NameNotFoundException error) {
                Log.e(TAG, "Update check failed", error);
                onUi(() -> notifyError("Could not check for TV updates."));
            }
        });
    }

    private Release fetchRelease() throws IOException, JSONException, PackageManager.NameNotFoundException {
        HttpURLConnection connection = openUrl(RELEASE_API);
        JSONObject json;
        try (InputStream input = connection.getInputStream()) {
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int count;
            while ((count = input.read(buffer)) != -1) {
                if (output.size() + count > 1024 * 1024) throw new IOException("Release metadata is too large");
                output.write(buffer, 0, count);
            }
            json = new JSONObject(output.toString("UTF-8"));
        } finally {
            connection.disconnect();
        }
        String tag = json.getString("tag_name");
        long version = ReleasePolicy.version(tag);
        PackageInfo installed = activity.getPackageManager().getPackageInfo(activity.getPackageName(), 0);
        long installedVersion = Build.VERSION.SDK_INT >= 28 ? installed.getLongVersionCode() : installed.versionCode;
        if (version <= installedVersion) return null;

        JSONArray assets = json.getJSONArray("assets");
        for (int i = 0; i < assets.length(); i++) {
            JSONObject asset = assets.getJSONObject(i);
            if (!ASSET_NAME.equals(asset.getString("name"))) continue;
            String url = asset.getString("browser_download_url");
            String digest = asset.optString("digest", "");
            long size = asset.getLong("size");
            ReleasePolicy.validateAsset(tag, url, digest, size);
            return new Release(version, url, digest.substring(7), size);
        }
        throw new IOException("Release APK is missing");
    }

    private void offerUpdate(Release release) {
        new AlertDialog.Builder(activity)
                .setTitle("TV update available")
                .setMessage("Version " + release.version + " is available. Download and install it?")
                .setNegativeButton("Not now", null)
                .setPositiveButton("Download", (dialog, which) -> download(release))
                .show();
    }

    private void download(Release release) {
        progress = ProgressDialog.show(activity, "Updating", "Downloading update...", true, false);
        executor.execute(() -> {
            try {
                downloadApk(release);
                onUi(() -> {
                    dismissProgress();
                    install();
                });
            } catch (IOException | NoSuchAlgorithmException error) {
                Log.e(TAG, "Update download failed", error);
                onUi(() -> {
                    dismissProgress();
                    notifyError("Could not download or verify the TV update.");
                });
            }
        });
    }

    private void downloadApk(Release release) throws IOException, NoSuchAlgorithmException {
        File temporary = new File(activity.getCacheDir(), "shelf-tv.part.apk");
        File apk = new File(activity.getCacheDir(), ASSET_NAME);
        HttpURLConnection connection = openUrl(release.url);
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            long total = 0;
            try (InputStream input = connection.getInputStream();
                 FileOutputStream output = new FileOutputStream(temporary)) {
                byte[] buffer = new byte[32768];
                int count;
                while ((count = input.read(buffer)) != -1) {
                    if (Thread.currentThread().isInterrupted()) throw new IOException("Download interrupted");
                    total += count;
                    if (total > release.size) throw new IOException("APK is larger than advertised");
                    digest.update(buffer, 0, count);
                    output.write(buffer, 0, count);
                }
            }
            StringBuilder actual = new StringBuilder();
            for (byte value : digest.digest()) actual.append(String.format(java.util.Locale.US, "%02x", value & 0xff));
            if (total != release.size || !actual.toString().equals(release.sha256)) {
                throw new IOException("APK size or digest does not match the release");
            }
            PackageInfo archive = activity.getPackageManager().getPackageArchiveInfo(temporary.getAbsolutePath(), 0);
            if (archive == null || !activity.getPackageName().equals(archive.packageName)) {
                throw new IOException("APK package does not match this app");
            }
            long archiveVersion = Build.VERSION.SDK_INT >= 28 ? archive.getLongVersionCode() : archive.versionCode;
            if (archiveVersion != release.version) throw new IOException("APK version does not match the release");
            if (!temporary.renameTo(apk)) throw new IOException("Cannot save update APK");
        } finally {
            connection.disconnect();
            if (temporary.exists() && !temporary.delete()) Log.w(TAG, "Could not remove partial update");
        }
    }

    private HttpURLConnection openUrl(String address) throws IOException {
        for (int redirects = 0; redirects <= 5; redirects++) {
            URL url = new URL(address);
            if (!ReleasePolicy.trustedUrl(url)) {
                throw new IOException("Untrusted update URL");
            }
            HttpURLConnection connection = (HttpURLConnection) url.openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(30000);
            connection.setRequestProperty("User-Agent", "FamilyMovieShelfTV");
            int status = connection.getResponseCode();
            if (status >= 300 && status < 400) {
                String location = connection.getHeaderField("Location");
                connection.disconnect();
                if (location == null) throw new IOException("Update redirect has no location");
                address = new URL(url, location).toString();
                continue;
            }
            if (status != 200) {
                connection.disconnect();
                throw new IOException("Update server returned HTTP " + status);
            }
            return connection;
        }
        throw new IOException("Too many update redirects");
    }

    private void install() {
        File apk = new File(activity.getCacheDir(), ASSET_NAME);
        if (!apk.isFile()) {
            notifyError("The downloaded update is no longer available.");
            return;
        }
        if (Build.VERSION.SDK_INT >= 26 && !activity.getPackageManager().canRequestPackageInstalls()) {
            try {
                pendingInstall = true;
                Intent settings = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + activity.getPackageName()));
                activity.startActivityForResult(settings, INSTALL_PERMISSION_REQUEST);
            } catch (ActivityNotFoundException | SecurityException error) {
                pendingInstall = false;
                Log.e(TAG, "Cannot open install permission settings", error);
                notifyError("Cannot open permission settings for installing updates.");
            }
            return;
        }
        Uri uri = new Uri.Builder().scheme("content")
                .authority(activity.getPackageName() + ".updates").appendPath(ASSET_NAME).build();
        Intent intent = new Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            activity.startActivity(intent);
        } catch (ActivityNotFoundException | SecurityException error) {
            Log.e(TAG, "Cannot open Android installer", error);
            notifyError("No Android installer is available for this update.");
        }
    }

    void onActivityResult(int requestCode) {
        if (requestCode != INSTALL_PERMISSION_REQUEST || !pendingInstall) return;
        pendingInstall = false;
        if (Build.VERSION.SDK_INT >= 26 && !activity.getPackageManager().canRequestPackageInstalls()) {
            notifyError("Install permission was not granted; the app was not updated.");
            return;
        }
        install();
    }

    void close() {
        closed = true;
        executor.shutdownNow();
        dismissProgress();
    }

    private void onUi(Runnable action) {
        activity.runOnUiThread(() -> {
            if (!closed && !activity.isFinishing() && !activity.isDestroyed()) action.run();
        });
    }

    private void dismissProgress() {
        if (progress != null) {
            progress.dismiss();
            progress = null;
        }
    }

    private void notifyError(String message) {
        Toast.makeText(activity, message, Toast.LENGTH_LONG).show();
    }

    private static final class Release {
        final long version;
        final String url;
        final String sha256;
        final long size;

        Release(long version, String url, String sha256, long size) {
            this.version = version;
            this.url = url;
            this.sha256 = sha256;
            this.size = size;
        }
    }
}
