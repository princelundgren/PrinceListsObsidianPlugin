// The README's Calendar sync picture, under a caption, as the listing's fourth desktop shot.
import calendarSync, { shootCalendarSync } from './calendar-sync.mjs';

const scene = {
	...calendarSync,
	name: 'desktop-4-calendar-sync',
	caption: 'Sync reminders with Google Calendar, iCloud or CalDAV',
	shoot: (session, out) => shootCalendarSync(session, scene, out),
};
export default scene;
