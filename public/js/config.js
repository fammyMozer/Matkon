export const VERSION = '1.4.0';
// The newest Android app. Raise it together with android/app/build.gradle.
export const ANDROID_VERSION = '1.4.0';

export const APP_URL = 'https://fammymozer.github.io/Matkon/';
export const INSTALL_URL = `${APP_URL}install.html`;
export const APK_URL = 'https://github.com/fammyMozer/Matkon/releases/latest/download/Matkon.apk';

// Automatic invitation e-mails (EmailJS). While these are empty, the invitation
// opens the admin's own mail app with the message ready to send.
export const EMAILJS = { serviceId: '', templateId: '', publicKey: '' };

export const OWNER_EMAIL = 'adi.ruth.moz@gmail.com';

export const firebaseConfig = {
  apiKey: 'AIzaSyDpNhYADBY1Ku5Rk_u8ioGnIsmilkDt2zY',
  authDomain: 'matkon-2d8be.firebaseapp.com',
  projectId: 'matkon-2d8be',
  storageBucket: 'matkon-2d8be.firebasestorage.app',
  messagingSenderId: '933442912119',
  appId: '1:933442912119:web:d46347bf898b69fb736b72'
};

export const DEFAULT_CATEGORIES = [
  'מתוקים', 'חגים', 'בישול', 'אפייה', 'בקר', 'עוף', 'עוגות', 'עוגיות',
  'בצקים ולחמים', 'פשטידות', 'סלטים וממרחים', 'מרקים', 'רטבים', 'תבלינים',
  'צמחוני', 'חלבי'
];
