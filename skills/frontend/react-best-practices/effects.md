# An effect, or state that mirrors a prop

An effect runs after React commits a render.
Scheduling an effect does not itself cause another render.
A state update inside it can.

Work down sections 1–5 in order and stop at the first one that applies.
Use section 6 when the component needs to synchronize with an external system.

## 1. Derive values from props and state during render

A value you can compute from props and state is not state.

Incorrect.
The list is stored twice, and the first paint shows the stale copy.

```tsx
function TaskList({tasks, filter}: {tasks: Task[]; filter: string}) {
  const [visible, setVisible] = useState<Task[]>([])
  useEffect(
    function copyVisibleTasks() {
      setVisible(tasks.filter(task => task.title.includes(filter)))
    },
    [tasks, filter]
  )
  return <List tasks={visible} />
}
```

Correct.
The same inputs produce the list during render, with no state update to copy it.

```tsx
function TaskList({tasks, filter}: {tasks: Task[]; filter: string}) {
  const visible = tasks.filter(task => task.title.includes(filter))
  return <List tasks={visible} />
}
```

The React Compiler memoises `visible` for you, so an expensive derivation needs no hand-rolled `useMemo`.

### Keep editable drafts in state and reset them with a key when identity changes

A local draft can differ from the saved value as the user types.
If a different task needs a fresh draft, key the editor by task ID.
React recreates that subtree and its local state, while state outside the keyed subtree is preserved.

```tsx
<TaskEditor key={taskId} taskId={taskId} />
```

## 2. Handle interactions in the event handler

When a click causes work, start it in the handler.
Lift state if the handler needs to coordinate more than one component.

Incorrect.
The click stores a task and the effect notifies the parent.
If the parent re-renders with a new `onCreated` function, the dependency changes.
The effect runs again, finds the task still stored and notifies the parent again without another click.

```tsx
function TaskForm({onCreated}: {onCreated: (task: Task) => void}) {
  const [task, setTask] = useState<Task | null>(null)
  useEffect(
    function notifyTaskCreated() {
      if (task) onCreated(task)
    },
    [task, onCreated]
  )
  return (
    <button type="button" onClick={() => setTask(buildTask())}>
      Create
    </button>
  )
}
```

Correct.
The handler builds the task and starts the mutation.
The mutation's success callback notifies the parent when the write succeeds.
To check the difference, click once, let the write succeed, then re-render with a new `onCreated` function.
There should be one write and one notification.

```tsx
function TaskForm({onCreated}: {onCreated: (task: Task) => void}) {
  const {mutate} = useCreateTask()
  return (
    <button
      type="button"
      onClick={() => mutate(buildTask(), {onSuccess: onCreated})}
    >
      Create
    </button>
  )
}
```

## 3. Read remote data with TanStack Query

Let the query own the read, including its cache, deduplication and retry policy.
If the route loader warms the cache, have the component read the same query.

```tsx
const {data: task} = useSuspenseQuery(taskOptions(taskId))
```

If the app also uses Effect, load `deep-modules`, topic `effect.md`, and follow [Run Effect reads at the TanStack Query boundary](https://github.com/fveracoechea/operator/blob/main/skills/tooling/deep-modules/effect.md#run-effect-reads-at-the-tanstack-query-boundary).

## 4. Read the world outside React with `useSyncExternalStore`

Use `useSyncExternalStore` when React can read a snapshot and subscribe to changes outside React.
Define `subscribeToViewport` at module scope so its identity stays stable across renders and React need not resubscribe.
Each subscription below installs its own `resize` listener: two subscribers install two listeners.
When one unmounts, its cleanup removes its listener and the other still receives updates.
This hook is client-only.
To use it in an SSR-rendered tree, also pass a `getServerSnapshot` that returns the same initial value on the server and during hydration.

```tsx
function subscribeToViewport(onChange: () => void) {
  window.addEventListener('resize', onChange)
  return () => window.removeEventListener('resize', onChange)
}

function getViewportWidth() {
  return window.innerWidth
}

export function useViewportWidth() {
  return useSyncExternalStore(subscribeToViewport, getViewportWidth)
}
```

Use a passive `wheel` or touch listener when it does not need to cancel scrolling.

```tsx
element.addEventListener('wheel', onWheel, {passive: true})
```

## 5. Run once per app, at module scope

For startup that belongs to the whole app, run it in the app entry module.
A component can unmount and mount again, so an effect with `[]` can start it more than once.

```tsx
analytics.start()
```

## 6. Synchronize with an external system

### Name the effect and clean up the external work

Name the inline function expression for the system it synchronizes with.
Use its dependencies to say when to resynchronize and return cleanup that undoes the setup.

### Read the latest non-reactive values in an Effect Event

Use an Effect Event when a value affects what an external callback does without changing when the effect must resynchronize.
Here the room ID determines which connection to hold.
Changing it closes the old connection before opening the new one.
The theme affects only what gets logged when the connection reports that it is ready.

```tsx
function ChatRoom({roomId, theme}: {roomId: string; theme: string}) {
  const onConnected = useEffectEvent(() => log(theme))

  useEffect(
    function connectToRoom() {
      const connection = connect(roomId)
      connection.on('connected', () => onConnected())
      return () => connection.close()
    },
    [roomId]
  )
  return <h2>{roomId}</h2>
}
```

Check the lifetime by switching rooms and observing close before open.
Then change only the theme and emit `connected` on the same connection: it should log the new theme without opening or closing a connection.
