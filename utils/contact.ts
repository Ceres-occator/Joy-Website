/** Contact details shown across the site; change them here once. */
export const CONTACT = {
  messengerUrl: 'https://m.me/100092158506002',
  facebookUrl: 'https://www.facebook.com/profile.php?id=100092158506002',
  phones: ['0916 107 2015', '0922 882 2828'],
  email: 'joyspartyplace@gmail.com',
  supportHours: 'Monday to Sunday, 8:00 AM to 9:00 PM',
  supportHoursShort: '8 AM to 9 PM daily',
} as const;

/** "0916 107 2015" -> "09161072015" for tel: and sms: links */
export function dialable(phone: string): string {
  return phone.replace(/[^\d+]/g, '');
}
