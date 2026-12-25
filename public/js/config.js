export const VERSION = '1.8.10';
// The newest Android app. Raise it together with android/app/build.gradle.
export const ANDROID_VERSION = '1.8.0';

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
  'מתוקים', 'חגים', 'בישול', 'אפייה', 'טיגון', 'תוספות', 'עוגות', 'עוגיות',
  'בצקים ולחמים', 'פשטידות', 'סלטים וממרחים', 'מרקים', 'רטבים', 'תבלינים',
  'בשרי', 'חלבי', 'פרווה', 'צמחוני', 'ללא גלוטן'
];

// Categories come in groups. Choosing two in one group shows recipes of either one
// (any), except in "תנאי מיוחד", where a recipe must have both. Between groups: both.
// The id "traits" was used until 1.5.2 and must not come back: saved choices with it now
// fall to the usual group of the category.
export const GROUPS = [
  { id: 'meal', label: 'לאיזו ארוחה', any: true, defaults: ['בשרי', 'חלבי', 'פרווה'] },
  { id: 'dish', label: 'מה להכין', any: true, defaults: ['עוגות', 'עוגיות', 'מתוקים', 'תוספות', 'סלטים', 'סלטים וממרחים', 'ממרחים', 'מרקים', 'פשטידות', 'בצקים ולחמים', 'רטבים', 'תבלינים'] },
  { id: 'terms', label: 'תנאי מיוחד', any: false, defaults: ['חגים', 'ללא גלוטן', 'צמחוני'] },
  { id: 'method', label: 'אופן הכנה', any: true, defaults: ['בישול', 'אפייה', 'טיגון'] }
];
// One line in the filter that chooses all of these. "מתוקים" there means the other sweets:
// a cake that is also marked "מתוקים" counts only as a cake. The recipes do not change.
export const DESSERTS = { label: 'קינוחים', items: ['עוגות', 'עוגיות', 'מתוקים'], rest: 'מתוקים', restLabel: 'מתוקים אחרים' };
// Kept in the recipes, but not offered in the filter ("חלבי" and "פרווה" together do the same).
export const NOT_IN_FILTER = ['צמחוני'];
// Offered in "צריך עוד", together with everything already written in a recipe.
export const DEFAULT_TOOLS = ['קערה', 'קערה גדולה', 'תנור', 'מיקסר', 'מעבד מזון', 'סיר', 'סיר גדול', 'מחבת', 'תבנית', 'נייר אפייה', 'מיקרוגל', 'מטרפה', 'מערוך', 'משקל', 'בלנדר'];
