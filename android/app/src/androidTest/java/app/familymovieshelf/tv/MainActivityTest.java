package app.familymovieshelf.tv;

import android.content.Intent;
import android.net.Uri;
import android.test.AndroidTestCase;

public class MainActivityTest extends AndroidTestCase {
    public void testNetflixTvTitleIntentIncludesDeepLinkParameters() {
        Uri url = Uri.parse("https://www.netflix.com/title/81277950");
        Intent intent = MainActivity.netflixIntent(url, "com.netflix.ninja");

        assertEquals(Intent.ACTION_VIEW, intent.getAction());
        assertEquals(url, intent.getData());
        assertEquals("com.netflix.ninja", intent.getPackage());
        assertEquals("30", intent.getStringExtra("source"));
        int flags = Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK;
        assertEquals(flags, intent.getFlags() & flags);
    }

    public void testOtherNetflixLinksKeepNormalIntent() {
        for (String[] link : new String[][]{
                {"https://www.netflix.com/search?q=Enola", "com.netflix.ninja"},
                {"https://www.netflix.com/title/81277950", "com.netflix.mediaclient"}
        }) {
            Intent intent = MainActivity.netflixIntent(Uri.parse(link[0]), link[1]);
            assertNull(intent.getStringExtra("source"));
            assertEquals(0, intent.getFlags());
        }
    }
}
