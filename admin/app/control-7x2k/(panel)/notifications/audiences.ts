/** Who a message goes to: SkyKeep's groups plus Flixvault's (channel members, picked channels, logged in, guests, never bought). */
export const AUDIENCES: [string, string, string][] = [
  ['all', 'Everyone', 'Every phone that allowed notifications'],
  ['members', 'All channel members', 'Follow at least one channel'],
  ['channels', 'Pick channels', 'Followers of the channels you tick'],
  ['ads', 'Ads users', 'Came from Meta ads'],
  ['organic', 'Organic users', 'Everyone else'],
  ['premium', 'Paid users', 'Have an active plan'],
  ['free', 'Free users', 'No active plan — good for offers'],
  ['never_bought', 'Never bought', 'Never paid for a plan'],
  ['logged_in', 'Logged in', 'Have an account'],
  ['guests', 'Guests', 'Not logged in yet'],
];
