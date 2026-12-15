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

    public void testFilmixTitleLinksOpenMatchedTitleInFilmixUhd() {
        for (String link : new String[]{
                "https://filmix.gg/film/drama/45-v-dune-2021.html",
                "https://filmix.gg/45-dune-2021.html",
                "https://filmix.gg/45-%D0%B4%D1%8E%D0%BD%D0%B0.html"
        }) {
            Intent intent = MainActivity.filmixIntent(Uri.parse(link));
            assertNotNull(intent);
            assertEquals(Intent.ACTION_VIEW, intent.getAction());
            assertEquals("net.filmix.filmix", intent.getPackage());
            assertEquals("45", intent.getData().getPathSegments().get(1));
            assertEquals(link.contains("/film/") ? "v-dune-2021"
                    : link.contains("%") ? "дюна" : "dune-2021",
                    intent.getData().getPathSegments().get(2));
        }
    }

    public void testFilmixIntentRejectsUnrelatedOrInvalidLinks() {
        for (String link : new String[]{
                "https://evil.example/45-dune.html",
                "http://filmix.gg/45-dune.html",
                "https://filmix.gg/search",
                "https://filmix.gg/0-dune.html",
                "https://filmix.gg/999999999999-dune.html"
        }) {
            assertNull(MainActivity.filmixIntent(Uri.parse(link)));
        }
    }
}
