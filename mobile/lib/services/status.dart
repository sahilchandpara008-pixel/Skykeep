/// What the server says about the current user (my_status + plan_offers). The app never decides access itself.
class AppStatus {
  const AppStatus({
    this.userId,
    this.isGuest = true,
    this.isAdmin = false,
    this.source = 'organic',
    this.hasAdsAccess = false,
    this.isPremium = false,
    this.canPlayPremium = false,
    this.hasPlan = false,
    this.planName,
    this.planEndsAt,
    this.usedBytes = 0,
    this.quotaBytes = 0,
    this.freeMode = false,
    this.paidEnabled = true,
    this.accessStatus = 'none',
    this.paymentsAvailable = false,
    this.plansVisible = false,
    this.playVerified = false,
    this.playBillingEnabled = false,
    this.freePlanIds = const [],
    this.recommendedPlanId,
    this.displayName,
    this.avatarUrl,
    this.loaded = false,
  });

  final String? userId;
  final bool isGuest, isAdmin, hasAdsAccess, isPremium, hasPlan;

  /// Full Premium videos (server: can_play_premium, else is_premium). Free users get previews.
  final bool canPlayPremium;
  final String source, accessStatus;
  final String? planName, displayName, avatarUrl;
  final DateTime? planEndsAt;
  final int usedBytes, quotaBytes;
  final bool freeMode, paidEnabled, paymentsAvailable, plansVisible, playVerified, playBillingEnabled;

  /// False until the server answered once. The defaults above are placeholders, not "organic guest with no plan":
  /// screens show a neutral loading state while this is false.
  final bool loaded;
  final List<String> freePlanIds;

  /// The plan the owner marked "Recommended" (admin › Plans): pre-selected, with a MOST POPULAR badge.
  final String? recommendedPlanId;

  bool get isOrganic => source == 'organic';

  factory AppStatus.fromServer(Map<String, dynamic> s, Map<String, dynamic>? offers) => AppStatus(
        userId: s['user_id'] as String?,
        isGuest: s['is_guest'] as bool? ?? true,
        isAdmin: s['is_admin'] as bool? ?? false,
        source: s['source'] as String? ?? 'organic',
        hasAdsAccess: s['has_ads_access'] as bool? ?? false,
        isPremium: s['is_premium'] as bool? ?? false,
        canPlayPremium: (s['can_play_premium'] ?? s['is_premium']) as bool? ?? false,
        hasPlan: s['has_plan'] as bool? ?? false,
        planName: s['plan_name'] as String?,
        planEndsAt: DateTime.tryParse(s['plan_ends_at']?.toString() ?? '')?.toLocal(),
        usedBytes: (s['used_bytes'] as num?)?.toInt() ?? 0,
        quotaBytes: (s['quota_bytes'] as num?)?.toInt() ?? 0,
        freeMode: s['free_mode'] as bool? ?? false,
        paidEnabled: s['paid_enabled'] as bool? ?? true,
        accessStatus: s['access_status'] as String? ?? 'none',
        paymentsAvailable: (offers?['payments_available'] ?? s['payments_available']) as bool? ?? false,
        plansVisible: (offers?['plans_visible'] ?? s['plans_visible']) as bool? ?? false,
        playVerified: s['play_verified'] as bool? ?? false,
        playBillingEnabled: s['play_billing_enabled'] as bool? ?? false,
        freePlanIds: ((offers?['free_plan_ids'] as List?) ?? const []).map((e) => e.toString()).toList(),
        recommendedPlanId: recommendedFrom(offers),
        displayName: s['display_name'] as String?,
        avatarUrl: s['avatar_url'] as String?,
        loaded: true,
      );
}

/// plan_offers' recommended plan: `recommended_plan_id` (uuid), or `recommended` as an id. Older servers: null.
String? recommendedFrom(Map<String, dynamic>? offers) {
  final v = offers?['recommended_plan_id'] ?? offers?['recommended'];
  return v is String && v.isNotEmpty ? v : null;
}

/// Which Premium experience this build + status should show.
enum PremiumMode { freeAccount, hidden, web }

PremiumMode premiumMode(AppStatus s, {required bool playStore}) {
  // A build that sells no plans (the Play build without PLAY_SELLS_UPI): never any purchase or price.
  if (playStore) return PremiumMode.freeAccount;
  if (s.freeMode) return PremiumMode.freeAccount;
  if (!s.plansVisible) return PremiumMode.hidden;
  return PremiumMode.web;
}

String formatBytes(num n) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  var v = n.toDouble();
  var i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return '${v.toStringAsFixed(i == 0 || v >= 100 ? 0 : 1)} ${units[i]}';
}

String formatDate(DateTime? d) {
  if (d == null) return '—';
  const m = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return '${d.day} ${m[d.month - 1]} ${d.year}';
}

/// Plan end: adds the time when it ends within 3 days (hour plans), e.g. "12 Nov 2026, 8:30 PM".
String formatPlanEnd(DateTime? d, {DateTime? now}) {
  if (d == null) return '—';
  if (d.difference(now ?? DateTime.now()).inHours >= 72) return formatDate(d);
  final h = d.hour % 12 == 0 ? 12 : d.hour % 12;
  return '${formatDate(d)}, $h:${d.minute.toString().padLeft(2, '0')} ${d.hour < 12 ? 'AM' : 'PM'}';
}

/// ₹ with Indian grouping: 123456.5 → ₹1,23,456.50
String rupees(num v, {bool paise = false}) {
  final whole = v.truncate().abs().toString();
  String g;
  if (whole.length <= 3) {
    g = whole;
  } else {
    final last3 = whole.substring(whole.length - 3);
    var rest = whole.substring(0, whole.length - 3);
    final parts = <String>[];
    while (rest.length > 2) {
      parts.insert(0, rest.substring(rest.length - 2));
      rest = rest.substring(0, rest.length - 2);
    }
    if (rest.isNotEmpty) parts.insert(0, rest);
    g = '${parts.join(',')},$last3';
  }
  var frac = ((v.abs() - v.truncate().abs()) * 100).round();
  if (frac >= 100) frac = 99; // rounding guard: 1.999 shows as 1.99, never 1.100
  final showFrac = paise || frac != 0;
  return '${v < 0 ? '-' : ''}₹$g${showFrac ? '.${frac.toString().padLeft(2, '0')}' : ''}';
}

/// "2 hours ago"
String timeAgo(DateTime? d, {DateTime? now}) {
  if (d == null) return '';
  final diff = (now ?? DateTime.now()).difference(d);
  if (diff.inMinutes < 1) return 'just now';
  if (diff.inHours < 1) return '${diff.inMinutes} min ago';
  if (diff.inDays < 1) return '${diff.inHours} ${diff.inHours == 1 ? 'hour' : 'hours'} ago';
  if (diff.inDays < 7) return '${diff.inDays} ${diff.inDays == 1 ? 'day' : 'days'} ago';
  return formatDate(d);
}

/// 245000 → "245K"
String compactCount(num n) => n >= 1000000 ? '${(n / 1000000).toStringAsFixed(n >= 10000000 ? 0 : 1)}M'
    : n >= 1000 ? '${(n / 1000).toStringAsFixed(n >= 10000 ? 0 : 1)}K' : '$n';
