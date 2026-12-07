---
princelists: true
tags: [test, inherited-list]
---
Test list-level frontmatter tags, heading-level tags, inline tags, nested tags, and **No tag** filtering.

## Section A #section-a
- [ ] Inherits list and section-a only
- [ ] Also has inline tag #alpha
- [ ] Has nested tag #work/backend

## Section B #section-b #urgent
- [ ] Inherits list, section-b and urgent ⭐
- [ ] Has inline and nested tags #beta #work/frontend

## Untagged section

A text block with its own tag #text-only-tag (does not pass to items below).

- [ ] Inherits only list tags
- [ ] Inline tag only #alpha
