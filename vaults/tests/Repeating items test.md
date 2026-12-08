---
princelists: true
tags: [test, repeat]
---
Test every repeat rule, end condition, checklist reset, and refusal handling.

## Standard intervals
- [ ] Daily repeat 🔁 every day ⏳ 2026-10-28
- [ ] Every 3 days 🔁 every 3 days ⏳ 2026-10-28
- [ ] Weekly repeat with time ⏰ 2026-10-28 09:00 🔁 every week ⏳ 2026-10-28
- [ ] Every 2 weeks 🔁 every 2 weeks ⏳ 2026-10-31
- [ ] Monthly repeat 🔁 every month ⏳ 2026-11-05
- [ ] Monthly on the last day 🔁 every month on the last ⏳ 2026-10-31
- [ ] Yearly repeat 🔁 every year ⏳ 2026-11-10
- [ ] Repeat when done ⭐ 🔁 every 3 days when done ⏳ 2026-10-27

## End rules and checklists
- [ ] Repeat with end date 🔚 2026-11-21 🔁 every 2 days ⏳ 2026-10-28

	Check that ticking keeps `🔚 2026-11-21`.
- [ ] Repeat with 3 times left 🔚 3x 🔁 every week ⏳ 2026-10-28

	Count should drop to `2x` when it comes back.
- [ ] Final repeat (1x left — should NOT come back) 🔚 1x 🔁 every day ⏳ 2026-10-28

	Ticking this should show no "Back ..." notice and stay done.
- [ ] Repeat with checklist in notes 🔁 every week ⏳ 2026-10-28

	Checklist items below should untick when this item comes back:

	- [x] Step one (done)
	- [x] Step two (done)
	- [ ] Step three (open)

## Unrepeatable rule (Tasks)
- [ ] Unsupported Tasks rule (read-only in popover, refused on tick) 🔁 every weekday ⏳ 2026-10-28
