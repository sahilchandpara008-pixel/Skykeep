/// Build-time configuration (pass with --dart-define).
class Config {
  static const appName = 'SkyKeep';
  static const shortCode = 'SK';
  static const supportEmail = 'help.skykeep@gmail.com';
  static const websiteUrl = String.fromEnvironment('WEBSITE_URL', defaultValue: 'https://skykeep-web.vercel.app');
  static const supabaseUrl = String.fromEnvironment('SUPABASE_URL');
  static const supabaseKey = String.fromEnvironment('SUPABASE_PUBLISHABLE_KEY');

  /// Google Play build (package com.skykeep.play, Play Integrity for 15 GB free).
  static const playStore = bool.fromEnvironment('PLAY_STORE');

  /// Owner's choice: the Play build also sells plans with UPI (PLAY_SELLS_UPI=true).
  /// Without it the Play build shows no prices, UPI or plans.
  static const sellsPlans = !playStore || bool.fromEnvironment('PLAY_SELLS_UPI');

  /// Set only for the ads APK, e.g. utm_source=meta&utm_medium=paid_social&utm_campaign=apk_download.
  static const apkReferrer = String.fromEnvironment('APK_REFERRER');

  static const androidAppId = String.fromEnvironment('ANDROID_APP_ID',
      defaultValue: playStore ? 'com.skykeep.play' : 'com.skykeep.app');
  static String get authCallback => '$androidAppId://login-callback';

  /// SkyKeep's Meta (Facebook) app id + client token for the Meta SDK. Public client values, not secrets (they ship
  /// inside every APK). A --dart-define=META_APP_ID / META_CLIENT_TOKEN overrides them; an empty define keeps these.
  static const _metaAppIdDefine = String.fromEnvironment('META_APP_ID');
  static const _metaClientTokenDefine = String.fromEnvironment('META_CLIENT_TOKEN');
  static const metaAppId = _metaAppIdDefine == '' ? '29252587534409726' : _metaAppIdDefine;
  static const metaClientToken = _metaClientTokenDefine == '' ? 'f8940eac9e50246345ea4167a10a25ec' : _metaClientTokenDefine;

  /// SkyKeep's own Firebase project (skykeep-a345c) for push notifications. Public client values, not secrets.
  static const firebaseApiKey = 'AIzaSyBFloSqXBySoPJ4u8CprmUXqbrFmmXQQ_k';
  static const firebaseSenderId = '129670905169';
  static const firebaseProjectId = 'skykeep-a345c';
  static const firebaseStorageBucket = 'skykeep-a345c.firebasestorage.app';

  /// Firebase app id per package (com.skykeep.app for website/ads APKs, com.skykeep.play for the Play build).
  static const firebaseDirectAppId = '1:129670905169:android:867b5c8efcab4d6b2de770';
  static const firebasePlayAppId = String.fromEnvironment('FIREBASE_PLAY_APP_ID', defaultValue: '1:129670905169:android:8f435e6b69837a002de770');
  static const firebaseAppId = playStore ? firebasePlayAppId : firebaseDirectAppId;

  /// "Continue with Google" (keeps the guest account and its plan/files). Off until the owner turns on the Google
  /// provider in Supabase Auth: the button shows when --dart-define=GOOGLE_LOGIN=true, or when the server's auth
  /// settings report Google as enabled (checked at start; offline / not configured = hidden).
  static const googleLogin = bool.fromEnvironment('GOOGLE_LOGIN');

  static const jsChannel = '${appName}App';
  static const policyVersion = '2026-11';}
