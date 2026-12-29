# Data or code that arrives later than it should

A waterfall is work that waits for work it does not need.
Start independent work together, and keep the current screen usable while new data or code loads.

## 1. Independent awaits run together

Incorrect.
The screen waits for the sum of the two requests.

```ts
const user = await fetchUser(userId)
const teams = await fetchTeams()
```

Correct.
The screen waits for the slower one.

```ts
const [user, teams] = await Promise.all([fetchUser(userId), fetchTeams()])
```

A partial dependency needs no library.
Start every request you can start now, and await the dependent one after the value it needs arrives.

```ts
// Correct. fetchTeams starts before the user arrives, and fetchPosts cannot.
const userPromise = fetchUser(userId)
const teamsPromise = fetchTeams()
const user = await userPromise
const posts = await fetchPosts(user.teamId)
const teams = await teamsPromise
```

## 2. Await inside the branch that needs the value

Incorrect.
The cheap answer is known before the request starts, and the request runs anyway.

```ts
const task = await loadTask(taskId)
if (!canEdit(user)) return null
```

Correct.
The synchronous check comes first, and the `await` moves into the branch that reads it.

```ts
if (!canEdit(user)) return null

const task = await loadTask(taskId)
if (!showComments) return {task}
return {task, comments: await loadComments(taskId)}
```

## 3. `beforeLoad` stays synchronous

The matched loaders of a route run in parallel, and `beforeLoad` runs serially from the root down.
So async work in `beforeLoad` is the one real waterfall left in a TanStack SPA: every child waits, and no loader has started.

```ts
// Incorrect. Each route in the match adds its own round trip before any loader runs.
beforeLoad: async () => ({session: await fetchSession()}),

// Correct. beforeLoad decides and redirects, and the loader does the async work.
beforeLoad: ({context}) => {
  if (!context.session) throw redirect({to: '/login'})
},
```

## 4. `loaderDeps` returns only what the loader reads

`loaderDeps` is the cache key of the loader, so a wide key reloads the route for a search param the loader never reads.

```ts
// Incorrect. Opening a tab reloads the whole page of results.
loaderDeps: ({search}) => search,

// Correct.
loaderDeps: ({search}) => ({page: search.page}),
```

## 5. A query key states every variable the query function reads

The key is what the cache compares, so it decides both what a read waits for and what it gets back.
A variable the key omits gives two different results one cache entry, so the second read returns the first result without waiting, and never fetches its own.

```ts
// Incorrect. Every filter reads the first filter's result.
queryOptions({queryKey: ['tasks'], queryFn: () => fetchTasks(filter)})

// Correct.
queryOptions({queryKey: ['tasks', filter], queryFn: () => fetchTasks(filter)})
```

## 6. One component, one suspending read

A component suspends at the first read, so a second `useSuspenseQuery` below it does not start until the first resolves.

```tsx
// Incorrect. Two round trips, one after the other.
const {data: task} = useSuspenseQuery(taskOptions(taskId))
const {data: comments} = useSuspenseQuery(commentsOptions(taskId))

// Correct. Both start together.
const [{data: task}, {data: comments}] = useSuspenseQueries({
  queries: [taskOptions(taskId), commentsOptions(taskId)],
})
```

Splitting the reads into two sibling components under their own boundaries works too, and it also lets each part paint when it is ready.

## 7. A suspending route needs a boundary, on purpose

A route that suspends with no boundary of its own blanks the nearest ancestor boundary, so the user loses a screen that was already painted.
The boundary is a `pendingComponent`, `wrapInSuspense`, or a local `<Suspense>`.

```tsx
// Correct. The route owns its pending state.
export const Route = createFileRoute('/tasks/$taskId')({
  component: TaskPage,
  pendingComponent: TaskPageSkeleton,
})
```

A spinner that flashes for 80 milliseconds is worse than no spinner, and the router owns that timing.
Set `defaultPendingMs` and `defaultPendingMinMs` on the router, rather than writing a delay into a component.

## 8. Keep previous results visible when a filter changes

Keep the text input controlled by the current text and use its deferred value for the results query.
`TaskSearch` runs under a `QueryClientProvider`. The Tasks feature owns the search query's key and fetch function; `TaskListSkeleton` mirrors the list's layout and is hidden from assistive technology.

```tsx
import {keepPreviousData, useQuery} from '@tanstack/react-query'
import {useDeferredValue, useState} from 'react'

import {TaskListSkeleton} from './task-list-skeleton'
import {type Task, Tasks} from './tasks-api'

export function TaskSearch() {
  const [filter, setFilter] = useState('')
  const deferredFilter = useDeferredValue(filter)
  // oxlint-disable-next-line operator/suspending-query -- Keep the input and previous results mounted while placeholder data covers the new key.
  const {data, isError, isPending, isPlaceholderData} = useQuery({
    ...Tasks.queryOptions.search({filter: deferredFilter}),
    placeholderData: keepPreviousData,
  })

  const resultsAreStale = filter !== deferredFilter || isPlaceholderData
  const hasTasks = data !== undefined && data.length > 0
  let status
  if (resultsAreStale) {
    status = hasTasks ? 'Showing previous results.' : 'Updating tasks…'
  } else if (isPending) {
    status = 'Loading tasks…'
  } else if (isError) {
    status =
      data === undefined ? 'Could not load tasks.' : 'Could not refresh tasks.'
  } else if (hasTasks) {
    status =
      data.length === 1 ? '1 matching task.' : `${data.length} matching tasks.`
  } else {
    status = 'No matching tasks.'
  }

  return (
    <>
      <label>
        Filter tasks
        <input
          value={filter}
          onChange={event => setFilter(event.target.value)}
        />
      </label>
      <p role="status">{status}</p>
      {isPending ? <TaskListSkeleton /> : null}
      {hasTasks ? <TaskList tasks={data} /> : null}
    </>
  )
}

interface TaskListProps {
  tasks: Task[]
}

function TaskList(props: TaskListProps) {
  const {tasks} = props

  return (
    <ul>
      {tasks.map(task => (
        <li key={task.id}>{task.title}</li>
      ))}
    </ul>
  )
}
```

On an uncached first load, `isPending` means there is no data or error yet.
The request can be paused (for example, offline); use `isFetching` to tell whether a request is in flight.
On a filter change, React updates the input first.
While the query still reads the deferred filter, label its rows as previous even if its last refetch failed.
React Compiler lets the list skip work when its data is unchanged.
In an app without the compiler, wrap `TaskList` in `memo` to skip that render.

Once the deferred filter catches up, Query shows cached results for the new key if available.
For an uncached key, `keepPreviousData` supplies the prior data while the new query is pending, including during retries.
`isPlaceholderData` identifies that data, which is never written to the new key's cache.
The placeholder ends on success or terminal failure.
On terminal failure for an uncached key, the previous rows disappear and the load error appears.
A failed refetch of the current key can still show that key's cached rows alongside the refresh error.

Keep the status region mounted.
While updating, label any previous rows and leave the no-match message out.
When the current filter succeeds, announce its count or empty result in that same region.

Keep only the input text in local state and render results from the query.
`useDeferredValue` controls render priority.
It neither debounces nor tracks requests.
If request volume matters, debounce the value used by both the query key and query function.
Keep the input immediate and compare it with the filter the query actually uses when marking results as stale.

## 9. Split the code the first screen does not draw

Follow the project's route-splitting policy.
When the project permits lazy loading a heavy leaf component, load it with `React.lazy` when the feature turns on.

```tsx
// Correct. The editor bundle arrives when the user opens the editor.
const MarkdownEditor = lazy(() => import('./markdown-editor'))

return isEditing ? (
  <Suspense fallback={<EditorSkeleton />}>
    <MarkdownEditor />
  </Suspense>
) : (
  <MarkdownPreview />
)
```

A Base UI dialog is the exception.
Its popup renders its children from a layout effect, outside the opener's transition, so a `lazy` child there suspends the page's boundary.
Cache one import promise that settles either way, and `use` it in the dialog component's own render so the opener's transition holds until the chunk has loaded.

The import path must be a literal string.
Vite documents the constraint and does not enforce it, so `import(path)` builds and then fails as a 404 for the user.

```ts
// Incorrect. Nothing warns you, and the chunk does not exist at runtime.
const Panel = lazy(() => import(panelPath))
```
