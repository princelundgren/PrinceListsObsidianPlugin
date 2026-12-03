import { type App, DropdownComponent, Modal, Platform } from 'obsidian';
import { Report } from './report';

interface WeekInfo {
	firstDay?: number;
}

type LocaleWithWeekInfo = Intl.Locale & {
	getWeekInfo?: () => WeekInfo;
	weekInfo?: WeekInfo;
};

function readLocaleInfo(): { language: string; region: string; firstDay: string } {
	const language = navigator.language || '(empty)';
	try {
		const locale = new Intl.Locale(navigator.language) as LocaleWithWeekInfo;
		const region = locale.region ?? '(none)';
		let firstDay = '(neither getWeekInfo nor weekInfo)';
		if (typeof locale.getWeekInfo === 'function') {
			firstDay = `getWeekInfo().firstDay=${locale.getWeekInfo().firstDay ?? 'undefined'}`;
		} else if (locale.weekInfo) {
			firstDay = `weekInfo.firstDay=${locale.weekInfo.firstDay ?? 'undefined'}`;
		}
		return { language, region, firstDay };
	} catch (err) {
		const msg = err instanceof Error ? err.message : String(err);
		return { language, region: '(error)', firstDay: msg };
	}
}

function quarterHourOptions(): Record<string, string> {
	const options: Record<string, string> = {};
	for (let h = 0; h < 24; h++) {
		for (let m = 0; m < 60; m += 15) {
			const label = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
			options[label] = label;
		}
	}
	return options;
}

function buildSelectorContent(container: HTMLElement, report: Report): void {
	const info = readLocaleInfo();
	const localeLine = `language=${info.language}, region=${info.region}, ${info.firstDay}`;
	void report.section('Try the date selector');
	void report.record('info', 'Locale and week start', localeLine);

	container.createEl('p', { text: localeLine });
	const row = container.createDiv();
	row.createEl('label', { text: 'Time ' });
	const dropdownHost = row.createSpan();

	let currentValue = '09:00';
	let changeCount = 0;
	const logList = container.createEl('ul');

	const refill = (dropdown: DropdownComponent, value: string): void => {
		dropdown.selectEl.empty();
		dropdown.addOptions(quarterHourOptions());
		dropdown.setValue(value);
	};

	const dropdown = new DropdownComponent(dropdownHost);
	refill(dropdown, currentValue);
	dropdown.onChange((value) => {
		changeCount += 1;
		currentValue = value;
		refill(dropdown, currentValue);
		const entry = `change #${changeCount}: ${value}`;
		logList.createEl('li', { text: entry });
		void report.record('info', 'Dropdown change', entry);
	});
}

class DateSelectorSpikeModal extends Modal {
	constructor(
		app: App,
		private readonly report: Report,
	) {
		super(app);
	}

	override onOpen(): void {
		this.setTitle('Try the date selector');
		buildSelectorContent(this.contentEl, this.report);
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}

let activePopover: HTMLElement | null = null;
let activeCleanup: (() => void) | null = null;

function closeActivePopover(): void {
	activeCleanup?.();
	activeCleanup = null;
	activePopover?.remove();
	activePopover = null;
}

export function openDateSelectorCheck(app: App): void {
	const report = new Report(app);
	if (Platform.isPhone) {
		new DateSelectorSpikeModal(app, report).open();
		return;
	}

	closeActivePopover();
	const activeLeaf = app.workspace.getMostRecentLeaf();
	const container = activeLeaf?.view?.containerEl;
	const titleEl = container?.querySelector<HTMLElement>('.princelists-title, .view-header-title');
	if (!container || !titleEl) {
		new DateSelectorSpikeModal(app, report).open();
		return;
	}

	const popover = container.doc.body.createDiv({
		cls: 'princelists-spike-popover',
		attr: { role: 'dialog', 'aria-label': 'Try the date selector' },
	});
	const rect = titleEl.getBoundingClientRect();
	popover.setCssProps({
		'--spike-popover-top': `${Math.round(rect.bottom + 6)}px`,
		'--spike-popover-left': `${Math.round(rect.left)}px`,
	});

	const closeBtn = popover.createEl('button', { text: 'Close' });
	closeBtn.addEventListener('click', closeActivePopover);
	buildSelectorContent(popover, report);

	const onKey = (evt: KeyboardEvent) => {
		if (evt.key === 'Escape') closeActivePopover();
	};
	container.win.addEventListener('keydown', onKey);
	activePopover = popover;
	activeCleanup = () => container.win.removeEventListener('keydown', onKey);
}
