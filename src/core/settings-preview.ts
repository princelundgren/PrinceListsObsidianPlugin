import { dayOf } from './when';

/** A sample row in the settings' preview: its title, its When as `YYYY-MM-DD`, whether it's starred, and its tags. */
export interface PreviewRow {
	readonly title: string;
	readonly when: string;
	readonly starred: boolean;
	readonly tags: readonly string[];
}

/**
 * The preview's sample rows for `now`, in date order: two overdue, due a week before and the day
 * before (that one starred and tagged), one due today, and one due in three days (tagged).
 */
export function previewRows(now: Date): readonly PreviewRow[] {
	const day = (offset: number) => dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset));
	return [
		{ title: 'Return the library books', when: day(-7), starred: false, tags: [] },
		{ title: 'Water the plants', when: day(-1), starred: true, tags: ['home'] },
		{ title: 'Call the dentist', when: day(0), starred: false, tags: [] },
		{ title: 'Pick up the parcel', when: day(3), starred: false, tags: ['errands'] },
	];
}
