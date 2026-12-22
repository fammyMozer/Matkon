# Matkon

Family recipe app: save, organize and browse recipes. Hebrew, works on phone and computer.

- `public/` – the app itself (published with GitHub Pages)
- `android/` – the Android app: shows the same pages, adds daily Drive backup, timers and dictation
- `google-services.json` – Firebase settings of the Android app (downloaded from the Firebase console)
- `firestore.rules` – database security rules (pasted into the Firebase console)
- `.github/workflows/deploy.yml` – publishes `public/` to GitHub Pages and builds the Android app when its version is new
- `CHANGELOG.md` – what changed in each version
