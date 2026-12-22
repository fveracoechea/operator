# Components

Which variant a component takes, and what its axes mean.
Whether a color carries meaning at all is [color-and-variants.md](color-and-variants.md); this file assumes that question is answered.

## Pick the label by what it says: a kind, a state or a count

Three labels cover every small tag, and each has one job. `Badge` and
`BadgeDot` are **deprecated**: do not write a new one, and replace one when you
touch it.

| The label says | Component   | Looks like                                                 |
| -------------- | ----------- | ---------------------------------------------------------- |
| A **kind**     | `MonoTag`   | Mono capitals at 10px in a 20px box                        |
| A **state**    | `StatusTag` | The role at 10% under the role's ink, 20px tall            |
| A **count**    | `CountPill` | An 18px square box, plum in a filter, grey everywhere else |

Anything else is plain `Text`. A supplier is its logo and name, with no box.

**`MonoTag`** takes a required `tone`:

| `tone`    | For                         | Example      |
| --------- | --------------------------- | ------------ |
| `brand`   | A money move                | SAVE         |
| `notice`  | A deadline                  | NOTICE       |
| `soft`    | A product mark              | BETA         |
| `neutral` | A document type, a category | MSA          |
| `bare`    | An insight type, set inline | FIXED UPLIFT |

Every plain kind is `neutral`. Two categories are told apart by their word,
never by a color. Write the label in sentence case; the capitals are CSS.

**`StatusTag`** takes a required `status`, and has one size. Do not pass
`size`: it is deprecated and changes nothing.

| `status`      | Words                                                |
| ------------- | ---------------------------------------------------- |
| `success`     | Active, Open, Paid, Authorized, Confirmed, Evidenced |
| `warning`     | Expiring soon                                        |
| `destructive` | Overdue, overpaid                                    |
| `info`        | Draft, an open invoice, Modeled                      |
| `muted`       | Expired, Closed, Archived, unpaid                    |

An icon in a status tag sits first, with `data-icon="inline-start"`, and is
sized to 12px by the tag.

**`CountPill`** is plum by default, for a filter trigger that carries two or
more picks, and `variant="neutral"` for a count anywhere else.

- A filter with one pick shows the pick's name and no count. With two or more
  it shows the plural and the count ("Suppliers 3").
- Pass `aria-hidden` when the trigger's `aria-label` already names the picks.

```tsx
// Incorrect. A deprecated pill, a category color, and a dot for the state.
<Badge variant="indigo">MSA</Badge>
<Badge variant="stone">
  <BadgeDot variant="destructive" />
  Overdue
</Badge>
<Badge variant="secondary">12</Badge>

// Correct. One label per job.
<MonoTag tone="neutral">MSA</MonoTag>
<StatusTag status="destructive">Overdue</StatusTag>
<CountPill variant="neutral">12</CountPill>
```

A value with both a kind and a state takes both labels, side by side, from two
tables: one mapping to a `MonoTag` tone, one to a `StatusTag` status.

A deadline-free action renders **no label at all** rather than a warning-toned
one. Choosing absence over a misleading color is the judgment this whole skill
is asking for.

Bare mono capitals above a group are not a label but the **mono eyebrow**, in
[typography.md](typography.md).

A test that checks which state a tag shows reads its `data-status`, never its
fill class: `expect(tag).toHaveAttribute('data-status', 'destructive')`.

`Alert` **keeps** the semantic variants: `default`, `destructive`, `success`,
`warning`, `info`. It is the place meaning lives. `edge` (`rounded` | `flat`) is
an opt-in left-edge accent; omitting it keeps the bordered-card look.
Pair every semantic alert with an icon and text that say the same thing.

## Reach for `AgentBadge` to mark something as the agent's

The tag that marks something as the agent's: an insight it found, an action it
took, content it authored. Always the `Bot` icon, always `--brand` text on a
`--brand-soft` wash. It owns both the icon and the color, so neither is exposed
as a prop a consumer could swap out. It is not deprecated with `Badge`.

```tsx
// Incorrect. Step 1 of the decision order has a component for this.
<MonoTag tone="soft">
  <BotIcon />
  Renewal
</MonoTag>

// Correct.
<AgentBadge>Renewal</AgentBadge>
```

`bg-brand-soft` is still right for a tinted chip, an avatar fill or a selected
pill. It is this one case it no longer answers.

## Pass `Button` the variant that carries the emphasis

```
variant: default | outline | surface | secondary | ghost | destructive | link
size:    default | xs | sm | lg | xl | icon | icon-2xs | icon-xs | icon-sm | icon-lg
```

- `default` is the primary action, filled with the brand gradient
  (`--brand-gradient`, white text in both themes). **One per view**, at most.
  There is no separate gradient variant; the primary action _is_ the brand.
- `outline` and `secondary` are peers for secondary actions. `outline` carries a
  `border-border` edge, brand-colored text and no fill; `secondary` carries a
  plum tint (the button-only `--button-secondary` roles) and no border.
  `Badge` and `Bubble` keep their own `secondary`.
- `surface` is `outline` on the card fill, for a button in a stack of cards.
  The "add row" under a list of cards is `variant="surface" size="xl"`; it fills
  the column when it sits in a `Flex direction="column"`.
- `ghost` for low-emphasis actions inside dense surfaces (toolbars, table rows).
- `destructive` fills from the destructive ramp (destructive-100 / 200 / 300 in
  light, 950 / 900 / 800 in dark) with `text-destructive`. That is the design.
  Do not swap it for a solid `bg-destructive` by hand.
- `link` for a navigation action that must sit inline in a sentence: brand
  text, no underline, no horizontal padding, a 20px box. If it navigates and is
  not inline, use an actual link element via `render`.

`Button` renders polymorphically through Base UI's `render`. When the rendered
element is not a button, also pass `nativeButton={false}` so Base UI does not
apply button ARIA that does not fit:

```tsx
<Button render={<a href="/docs" />} nativeButton={false}>
  View docs
</Button>
```

Two known contrast findings on `Button`, tracked and not fixed by a call site:
`destructive`'s old 10% tint failed 4.5:1 on hover in both themes and at rest
in dark (#251), which the ramp fill addresses pending the contrast report. The
focus indicator is `focus-ring`'s `--ring-contrast` outline on every variant,
the destructive one included, and clears 3:1.

## Leave `Tabs` triggers their own width

`default` is the enclosed pill list. `line` is the underline treatment.

Triggers are **not** `flex-1`, because the design sizes each tab to its own
label. Do not add `flex-1` back. If tabs must fill a width, that is a layout
question for the container.

The inactive label is `text-muted-foreground` in **both** themes. It was
`text-foreground/60` in light only, which meant the two themes disagreed about
what "inactive" looks like.

## Build a filter picker from `Combobox` parts, not local CSS

A multi-select filter counts its picks with `ComboboxValueCount` on the
`ComboboxTrigger` and anchors Clear with `<ComboboxFooter><ComboboxClear />
</ComboboxFooter>` after `ComboboxList`. Do not hand-roll a count square or a
footer row. The count is `aria-hidden`, so the trigger takes an `aria-label`
naming the picks, and `ComboboxContent` takes one too: opened from a trigger,
the popup is a `dialog`.

An icon trigger, such as an assignee's avatar in an `icon-sm` `Button`, takes
`showChevron={false}` on `ComboboxTrigger`; the chevron would overflow the box.
Do not hide it with a class.

A popup opened from a trigger narrower than its rows, an icon or a filter
trigger, takes `size="sm"` on `ComboboxContent`. Do not size it with a
`w-*` class.

## Give `Table` the column's alignment, not a class

`TableHead` and `TableCell` take `align` (`start | center | end`), in logical
values, and `numeric` for a figures column: end-aligned, and on the cells the
number face with tabular digits. Not `className="text-right"`, which is not
logical and leaves the figures in the body face.

```tsx
// Incorrect.
<TableHead className="text-right">Amount</TableHead>
<TableCell className="text-right"><Text numeric>{amount}</Text></TableCell>

// Correct.
<TableHead numeric>Amount</TableHead>
<TableCell numeric>{amount}</TableCell>
```

A prose table, such as a markdown table in a chat answer or an artifact
table, takes `wrap` on the `Table`, so a long cell wraps instead of pushing
the other columns off screen; `wrap={false}` on a short column's head and
cells pins it to one line, and `wrap="anywhere"` on a column of unbroken
tokens such as URLs or IDs lets it break inside the word. Not
`className="whitespace-normal"` on each cell, and not `layout="fixed"`, which
truncates a cell rather than wrapping it.

A `TableHead` label is already a muted eyebrow (12px, medium, capitals), so
it is plain text: no `Text` round it, no `font-*` or `uppercase` class on it.

A sortable column is `TableSortHead`, never a `Button` round the label: it
carries `aria-sort`, its button has no padding, and its label lands where a
plain head's does. `sort` is the column's direction and `onSortChange` gets the
next step, unsorted → ascending → descending → unsorted (`undefined`); the
state is yours, so store `undefined` as "no sort" rather than dropping it.

A column the user drags wider is `TableHead resizable`, paired with `pin` so it
holds its place as the body scrolls under it; a drag handle rides the trailing
edge, keyboard-reachable as a `separator`. `defaultWidth` seeds the width,
`minWidth` and `maxWidth` bound it (96–600 by default), and `onResize` reports
the settled width on each change, so persisting it is yours. The width props are
gated on `resizable`, so they type-check only on a resizable head. A sortable
column resizes too: `TableSortHead` takes the same props.

A column that may go as the table narrows takes `priority` on its head and
its cells, inside a `<Table query>`: `3` goes first (below 896px), `2` next
(below 576px), and the name column takes none. Shelves of the same table line
up with `<Table layout="fixed" query>` and a width class on each head
(`w-24 @4xl/table:w-35`); that `@4xl/table:` prefix is the one container name
a consumer types. A table in a narrow panel takes `<Table size="sm">`, which
tightens the cell inset to 8px and the header and body rows together; a table
whose first column lines up under a title takes `<Table flush>`, which drops
that column's start inset to 0. Set either once on the `Table`, never `px-*`,
`h-auto` or `pl-0` on each head and cell. Another row height sets
`--table-row-height` on the `Table`; every body row reads it, 48px by default.

A table with no visible header takes `<TableHeader visuallyHidden>`, never
`className="sr-only"`. `sr-only` takes the `<thead>` out of table layout, so
`layout="fixed"` loses the head widths. A hidden header holds labels only: no
`TableSortHead` and no checkbox, which would be focusable but unseen. A
`TableSortHead` in it throws outside production.

```tsx
// Incorrect.
<TableHeader className="sr-only">…</TableHeader>

// Correct.
<TableHeader visuallyHidden>…</TableHeader>
```

## Hide text with `VisuallyHidden`, not a class

Text that only a screen reader gets is `VisuallyHidden`, never a `span` with
`sr-only`. It takes no `className` or `style`.

```tsx
// Incorrect.
{low}<Text color="muted" aria-hidden>–</Text><span className="sr-only"> to </span>{high}

// Correct.
{low}<Text color="muted" aria-hidden>–</Text><VisuallyHidden> to </VisuallyHidden>{high}
```

## Show cut text in full with `TruncatedText`

A single line that ellipsizes and must be readable in full is `TruncatedText`,
not a ref on `Text wrap="truncate"` and a `Tooltip` that checks `scrollWidth`.
While the line is cut it shows the full text in a tooltip on hover and on
focus, and becomes a tab stop, so a keyboard reaches it. It needs a
`TooltipProvider` above it. Not inside a link, button or menu item: a tab stop
inside a control is a nested interactive element.

```tsx
// Incorrect: a span trigger takes no focus, so a keyboard never sees the tooltip.
<Tooltip open={open} onOpenChange={next => setOpen(next && isCut())}>
  <Text ref={ref} wrap="truncate">
    <TooltipTrigger render={<span />}>{name}</TooltipTrigger>
  </Text>
  <TooltipContent>{name}</TooltipContent>
</Tooltip>

// Correct.
<TruncatedText>{name}</TruncatedText>
```

## Take files in with `FileDrop`, not a dashed `button`

A target that takes dragged files and opens the picker is `FileDrop`. It owns
the hidden input, the drag state and the `accept` check, so a consumer passes
the rules and handles the two outcomes. `Attachment`'s `idle` state is a file
card's look, not a drop target: it has no input and no drop handling.

```tsx
// Incorrect. No drop handling, no validation, no drag-over state.
<button className="border border-dashed" onClick={() => input.current?.click()}>
  Drop or add files
</button>

// Correct.
<FileDrop accept={['.pdf', '.csv']} multiple disabled={atCap} onFiles={upload} onReject={announce}>
  <FileDropIcon />
  <FileDropLabel>Drop or add files</FileDropLabel>
  <FileDropHint>{atCap ? 'Limit reached' : 'PDF or CSV'}</FileDropHint>
</FileDrop>
```

Announce every `onReject`, such as with `toast.error`. Nothing else tells the
user a file was refused.

The label is medium weight by default; a drop zone inside a card opts in to a
regular-weight one with `<FileDropLabel weight="regular">`.

## Reorder rows with `Sortable`, not hand-rolled drag and drop

A list whose rows the user reorders, by drag or by keyboard, is `Sortable` with
a `SortableGroup` per list, a `SortableItem` per row and a `SortableHandle` in
each row. It owns the drag, the drop line, the keyboard path and the
announcements; the order stays in your state, applied from `onMove`. Write no
`draggable`, no drop-line CSS and no live region of your own. A group's heading
that takes a drop is a `SortableGroupTarget` around it, never an `onDrop` of
your own.

```tsx
// Incorrect.
<li draggable onDragOver={…} className="relative after:…">…</li>

// Correct.
<Sortable
  onMove={({id, index}) =>
    setTodos(current => {
      const moved = current.find(todo => todo.id === id)
      const next = current.filter(todo => todo.id !== id)
      if (moved) next.splice(index, 0, moved)
      return next
    })
  }
>
  <SortableGroup id="todo" aria-label="To do">
    {todos.map(todo => (
      <SortableItem key={todo.id} id={todo.id}>
        <SortableHandle aria-label={`Reorder: ${todo.text}`} />
        {todo.text}
      </SortableItem>
    ))}
  </SortableGroup>
</Sortable>
```

## Raise a held selection's count and actions with `SelectionBar`

"3 selected · Clear · Archive" is `SelectionBar`, never a `Flex` with a local
tint. It is a named group with the count in a polite live region, and Escape
inside it clears. Put it last in the page inside the scroll container, and make
the page `flex min-h-full flex-col`, so a short page still docks the bar at the
foot. When the page has bottom padding, give the bar the same `bottom-*`. Pass
`finalFocus` the list, so focus has somewhere to go when it closes.

```tsx
// Incorrect.
<Flex px={4} py={2} className="bg-brand/5 rounded-lg border">
  <Text>{selected.size} selected</Text>
  <Button variant="link" onClick={clear}>Clear</Button>
</Flex>

// Correct.
<SelectionBar open={selected.size > 0} onClear={clear} finalFocus={tableRef}>
  <SelectionBarCount>{selected.size} selected</SelectionBarCount>
  <SelectionBarClear>Clear</SelectionBarClear>
  <SelectionBarActions>
    <Button variant="outline" size="sm" onClick={archive}>Archive</Button>
  </SelectionBarActions>
</SelectionBar>
```

## Edit a value in place with `EditableText`, not a swapped `Input`

A heading or a line of text that becomes a field where it stands is
`EditableText`. It owns the keyboard (Enter and blur commit, Escape cancels and
doesn't bubble), returns focus, and keeps the `h1` in the outline. Its type
comes from the `render` element, so never size the field with a class: the
root takes no `className` or `style`. The field opens at its text's width and
the trigger keeps its place, so nothing around it moves. A long value truncates
beside the trigger, icon or labelled, rather than wrapping it, and an icon
trigger centres on the heading's line, so never cap the preview's width or
nudge the trigger with a margin.

```tsx
// Incorrect.
{editing ? <Input className="text-heading-section" … /> : <h1>{name}</h1>}

// Correct.
<EditableText
  value={name}
  onCommit={rename}
  aria-label="Project name"
  render={<Heading as="h1" size="section" />}
>
  <EditableTextPreview />
  <EditableTextInput />
  <EditableTextTrigger />
</EditableText>
```

A draft row whose field is a bordered `Input` (a new stage's name) is still
`EditableText`: give the field `render={<Input width="fit" size={26} />}` rather than
copying its commit, cancel and IME handling.
