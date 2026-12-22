package com.matkon.app;

import android.content.Context;
import android.content.pm.PackageManager;

final class BuildInfo {
    private BuildInfo() { }

    static String version(Context ctx) {
        try {
            return ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).versionName;
        } catch (PackageManager.NameNotFoundException e) {
            return "0";
        }
    }
}
