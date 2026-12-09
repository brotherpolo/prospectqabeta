// The Firestore rules that make the database itself enforce admin-only changes.
// Shown to admins under Account › Admins › Firestore rules, and saved as firestore.rules in the app folder.
import { OWNERS } from './config.js';
import { ADMIN_CONFIG_KEYS } from './store.js';

const list = (xs) => xs.map((x) => `'${x}'`).join(', ');

export const firestoreRules = () => `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    // Who may use the app. KEEP YOUR OWN LIST: copy every user ID from the rules you have now.
    function isTeam() {
      return request.auth != null && request.auth.uid in [
        "BJYNIOG65MebPqza3JKvtqQ1xeN2",
        "xT0Lzm2YKJambi7BWmY5mIJWUTJ2"
      ];
    }

    function myEmail() {
      return request.auth.token.get('email', '').lower();
    }

    // Owners are always admins (the same emails as OWNERS in config.js).
    function isOwner() {
      return isTeam() && myEmail() in [${list(OWNERS.map((e) => e.toLowerCase()))}];
    }

    // The dataset ("data" for real use; another name such as "data-staging" for testing).
    match /artifacts/{appId}/public/{dataDoc} {

      // Admins: the owners, plus the emails added in the app (Account › Admins).
      function isAdmin() {
        let settings = /databases/$(database)/documents/artifacts/$(appId)/public/$(dataDoc)/meta/settings;
        return isOwner() || (isTeam() && exists(settings)
          && myEmail() in get(settings).data.get('config', {}).get('admins', []));
      }

      // What a non-admin may change in the shared settings: everyday things (To do, reviews, objection
      // types, discovery runs, new categories), but not matching settings, admins, categories they'd
      // remove or rename, or discovery paths.
      function everydaySettingsChange() {
        let before = resource.data;
        let after = request.resource.data;
        let cfgBefore = before.get('config', {});
        let cfgAfter = after.get('config', {});
        return after.diff(before).affectedKeys().hasOnly(['config', 'categories'])
          && after.get('categories', []).hasAll(before.get('categories', []))
          && !cfgAfter.diff(cfgBefore).affectedKeys().hasAny([${list(ADMIN_CONFIG_KEYS)}])
          && cfgAfter.get('discovery', {}).diff(cfgBefore.get('discovery', {})).affectedKeys().hasOnly(['runs']);
      }

      // The original single-document layout.
      allow read, write: if isTeam();

      // Questions and objections, and calls: everyone adds and edits; only admins delete.
      match /questions/{id} {
        allow read, create, update: if isTeam();
        allow delete: if isAdmin();
      }
      match /calls/{id} {
        allow read, create, update: if isTeam();
        allow delete: if isAdmin();
      }

      // Themes: everyone creates themes and moves questions in and out;
      // only admins rename, recolor, merge or delete them.
      match /themes/{id} {
        allow read, create: if isTeam();
        allow update: if isTeam()
          && (isAdmin() || !request.resource.data.diff(resource.data).affectedKeys().hasAny(['name', 'color']));
        allow delete: if isAdmin();
      }

      // Matching examples (Review and calibration).
      match /labels/{id} {
        allow read, write: if isTeam();
      }

      // Settings.
      match /meta/{docId} {
        allow read: if isTeam();
        allow create, delete: if isAdmin();
        allow update: if isTeam() && (isAdmin() || (docId == 'settings' && everydaySettingsChange()));
      }

      // Change history: can be added to and read, never edited or deleted.
      match /history/{entryId} {
        allow read, create: if isTeam();
      }
    }
  }
}
`;
