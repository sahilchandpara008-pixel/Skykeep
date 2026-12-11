/** Example values shown in the phone previews in place of {placeholders}. */
export const EXAMPLE: Record<string, string> = {
  title: 'Goa Trip Highlights', channel: 'Travel Diaries', plan: 'Pro Monthly', price: '149', duration: '30 days',
  end_date: '12 Jan 2027', count: '12', more: '11', views: '2,340', from_price: '49', trial_price: '9', trial_duration: '1 day',
  best_plan: 'Pro Yearly', best_price: '999', best_duration: '1 year',
};
export const fill = (s: string) => s.replace(/\{(\w+)\}/g, (m, k: string) => EXAMPLE[k] ?? m);
