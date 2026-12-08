---
princelists: true
---
Test editable texts between items versus untouched gray Markdown blocks.

## Editable texts

Heading text right under the heading, with **bold**, *italic* and a [[Start here (Tests)|link]].

- [ ] First item above separator
- [ ] Second item above separator

Separator text between items — click to edit, drag to move.

- [ ] Item below separator

Text at the end of a section.

## Untouched blocks (must stay gray and non-editable)

> [!note] Callout
> This callout stays untouched.

- [ ] Item after callout

```ts
const untouched = 'fenced code block';
```

- [ ] Item after code block

- plain bullet one
- plain bullet two

| col A | col B |
| --- | --- |
| 1 | 2 |

%% Obsidian comment stays untouched %%

- [ ] Final item after untouched blocks
