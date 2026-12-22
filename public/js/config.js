export const VERSION = '1.5.0';
// The newest Android app. Raise it together with android/app/build.gradle.
export const ANDROID_VERSION = '1.5.0';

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
  'צמחוני', 'חלבי', 'ללא גלוטן'
];

// Categories come in groups. Choosing two in one group shows recipes of either one
// (any), except in "מאפיינים", where a recipe must have both. Between groups: both.
export const GROUPS = [
  { id: 'method', label: 'אופן הכנה', any: true, defaults: ['בישול', 'אפייה'] },
  { id: 'dish', label: 'סוג המאכל', any: true, defaults: ['עוגות', 'עוגיות', 'בצקים ולחמים', 'פשטידות', 'סלטים וממרחים', 'מרקים', 'רטבים', 'תבלינים'] },
  { id: 'main', label: 'מרכיב עיקרי', any: true, defaults: ['עוף', 'בקר', 'חלבי'] },
  { id: 'traits', label: 'מאפיינים', any: false, defaults: ['מתוקים', 'חגים', 'צמחוני', 'ללא גלוטן'] }
];
// Offered in "צריך עוד", together with everything already written in a recipe.
export const DEFAULT_TOOLS = ['קערה', 'קערה גדולה', 'תנור', 'מיקסר', 'מעבד מזון', 'סיר', 'סיר גדול', 'מחבת', 'תבנית', 'נייר אפייה', 'מיקרוגל', 'מטרפה', 'מערוך', 'משקל', 'בלנדר'];
