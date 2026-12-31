# Building a Studio extension

An extension adds to Studio without changing Studio's code: a sidebar item, a screen, components inside existing screens, file handlers, bottom panels, commands, settings pages, backend handlers, a database connection, the AI agent of a screen, tools for the project agent.

This guide covers what the extension system supports. Studio's own SQL Editor, Analytics, Notebooks, Pipelines, dbt, dbt Charts, the Rosetta CLI and Transfer are extensions built with exactly this API; section 7 says where to find a real example of each point. What is planned and not built yet is in `PLAN.md`.

A complete working example is in [`examples/hello`](examples/hello). [`examples/clickhouse`](examples/clickhouse) adds a database connection.

---

## 1. What an extension is

A folder with a `package.json` and up to two entry files:

```
hello/
  package.json     the manifest
  main.js          main-process half (Node), optional
  renderer.js      UI half (runs in the Studio window), optional
```

Each half exports `activate(api)` and, optionally, `deactivate()`.

- `activate(api)` registers what the extension contributes.
- Everything registered through `api` is tracked. When the extension is disabled or uninstalled, Studio removes all of it. You only clean up things you created outside `api` (timers, child processes): push a disposable onto `api.subscriptions`, or do it in `deactivate()`.
- `activate` may return an object. Extensions that depend on yours read it with `api.extensions.getExports('<your id>')`.

An extension reaches Studio **only through `api`** and the libraries Studio shares (section 5).

## 2. The manifest (`package.json`)

```json
{
  "name": "hello",
  "publisher": "studio-examples",
  "displayName": "Hello",
  "description": "Example extension.",
  "version": "1.0.0",
  "engines": { "rosettaStudio": ">=1.7.8" },
  "main": "main.js",
  "renderer": "renderer.js",
  "extensionDependencies": [],
  "requiresRestart": false
}
```

| Field | Required | Meaning |
|---|---|---|
| `name`, `publisher` | yes | Lowercase letters, digits, dashes. The id is `publisher.name`. |
| `version` | yes | `major.minor.patch` |
| `engines.rosettaStudio` | yes | Studio versions supported: `*`, `1.8.0`, `>=1.8.0`, `^1.8.0` |
| `main` | one of the two | Main-process entry, a path inside the extension |
| `renderer` | one of the two | UI entry, a path inside the extension |
| `displayName`, `description` | no | Shown on the Extensions screen |
| `extensionDependencies` | no | Ids that must be running first. Yours starts after them and stops before them. |
| `requiresRestart` | no | `true` if the extension cannot be switched on or off while Studio runs (for example because it adds an app-wide provider) |

Other fields are ignored, so the file can also hold your build scripts and dependencies.

## 3. Installing, enabling, removing

**Settings → Extensions**:

- **Install from folder** / **Install from file** (`.zip` of the folder). Studio shows the name and asks for confirmation.
- The switch enables or disables an extension. This applies immediately, unless the manifest says `requiresRestart`.
- dbt and the Rosetta CLI are always on: their switch is shown switched on and greyed out, because the rest of Studio relies on them. Only an extension that ships with Studio can be one of these (it is decided in Studio's list of internal extensions, not in a manifest).
- The bin icon uninstalls.
- Replacing an extension that already ran in this session shows **Restart to apply**: code that is already loaded cannot be unloaded.

Installed extensions live in `<userData>/extensions/<id>/`. The folder button on the Extensions screen opens it.

**Trust:** an extension runs with the same access to files, connections and credentials as Studio. There is no sandbox. Install only what you trust.

A broken extension never stops Studio. It is listed as *Failed* or *Cannot start* with the reason, and everything else keeps running.

## 4. The UI half

### 4.1 What `api` offers today

| Call | Adds |
|---|---|
| `api.navigation.addItem(item)` | An item in the sidebar |
| `api.screens.add(screen)` | A page under `/app/...` |
| `api.slots.add(slotId, contribution)` | A component inside an existing screen's slot |
| `api.workspaceTabs.add(screenId, tab)` | A tab in a screen that works on one connection (SQL Editor, Notebooks) |
| `api.schemaViews.add(screenId, view)` | A view of one schema in the SQL Editor, opened from the schema's right-click menu |
| `api.connections.register({ descriptor, ui })` | The tile, form, icon and label of a database (section 4.8) |
| `api.dashboard.addCard(card)` | A card on Home |
| `api.settings.addPage(page)` | A page in Settings |
| `api.fileViews.add(view)` | A handler for a kind of file in the project editor |
| `api.panels.add(panel)` | A tab in the bottom panel of the project screen |
| `api.fileTree.addRowAction(action)` / `api.fileTree.addHoverPreview(preview)` | A button on matching rows of the project file tree, and what shows when the pointer rests on a row |
| `api.fileTree.addIcon(icon)` | The icon of matching files in the project file tree |
| `api.statusBar.addItem(item)` | An entry at the right end of the status bar |
| `api.console.addCommand(command)` | A tool the user can run by name from the CONSOLE panel of the project screen |
| `api.projectTypes.register(definition, ui)` | A kind of project and its icon (section 6.5) |
| `api.newProject.addSource(source)` | Something to start from in the New Project wizard, next to the project types (section 4.7) |
| `api.setup.addItem(item)` | Questions and an install row in the first-run setup wizard |
| `api.projectMenu.addItem(item)` | An entry in the dropdown of the project's Run button, in the top bar |
| `api.projectMenu.addGroup(group)` | Several such entries that share state, from one component |
| `api.editor.addAction(action)` | A button in the bar above the code editor, next to the file's breadcrumb |
| `api.monaco` | The Monaco namespace all editors share: languages, autocomplete, formatting, hover |
| `api.files.onWillSave / onDidSave / onDidOpen / onDidClose` | Hooks before and after a file is saved, and when it is opened or closed |
| `api.commands.add(command)` | A command in the command palette |
| `api.ai.chat.addScope(scope)` | How the assistant of a screen presents itself: header badge, when it cannot be used yet, the text of an empty chat (section 4.9) |
| `api.ai.chat.header.addAction(action)` / `api.ai.chat.header.addMenuItem(item)` | A button in the chat header, and an entry of its three-dots menu (not in the AI workbench, which has no such menu) |
| `api.ai.chat.input.addAction(action)` | A button next to Send, or in its place |
| `api.ai.chat.commands.add(command)` | A slash command that does something in the window (section 4.9) |
| `api.ai.chat.message.addAction(action)` | A button under an assistant message |
| `api.ai.chat.renderers.addCodeBlock(renderer)` | A component for the fenced code blocks of a language |
| `api.ai.chat.renderers.addToolCall(renderer)` | How the chat shows the calls of your tools |
| `api.ai.chat.widgets.add(widget)` | A component right under the finished calls of your tools: a table, a chart (section 4.9) |
| `api.ai.chat.panels.add(panel)` | A panel next to the conversation of the full-window chat (section 4.9) |
| `api.ai.speech.capabilities() / transcribe(audio) / synthesize(text) / requestMicrophone()` | Speech to text and text to speech, done by the AI providers the user configured (section 4.9) |
| `api.ai.providers.add(provider)` | How a kind of AI provider shows in Studio: its name and icon, its fields in the Add AI Provider dialog, its card (section 6.7) |
| `api.app.addProvider(provider)` | A React provider around the whole app |
| `api.ipc.invoke(channel, ...args)` / `api.ipc.on(channel, listener)` | Calls to and events from your main half |
| `api.bridge.handle(operation, handler)` | An answer to `api.bridge.request` from your main half |
| `api.extensions.getExports(id)` | What another extension's `activate` returned, at the moment of the call. In a component use `useExtensionExports(id)` from `@rosetta/studio-api`, which follows the other extension being switched on and off |
| `api.storage.get / set / remove` | Small values in local storage, private to the extension |
| `api.log.info / warn / error` | Console output tagged with the extension id |

Every `add...` returns `{ dispose() }` if you want to remove something yourself before the extension stops.

**Calling the main half from code outside `activate`.** Service files and components do not have `api`. Create one object for the extension, bind it in `activate`, and call it everywhere else:

```ts
// ipc.ts
export const ipc = createExtensionIpc('My extension');   // from '@rosetta/studio-api'

// index.ts
activate(api) { ipc.bind(api.ipc); /* ... */ }

// anywhere in the extension
const pages = await ipc.invoke('myext:list', connectionId);
const stop = ipc.on('myext:progress', (progress) => { /* ... */ });   // stop() when done
```

A listener added this way is removed when the extension is switched off, also when the code never called `stop()`. Studio's own extensions do all their backend calls this way (`src/extensions/sql/renderer/ipc.ts`).

The types are in `src/extensionApi/renderer.ts`.

### 4.2 Sidebar item and screen

```js
api.navigation.addItem({
  id: 'hello',
  path: '/app/hello',        // where the item goes
  label: 'Hello',
  description: 'Example extension screen',   // shown in the command palette
  icon: HelloIcon,           // a React component
  order: 750,                // position; Studio's items use 100, 200, ...
});

api.screens.add({
  id: 'hello',
  paths: ['hello'],          // relative to /app; 'notes/:id' style params work
  Component: HelloScreen,
});
```

Other `ScreenDefinition` fields: `redirects: [{ from, to }]` (relative paths that redirect to an absolute route) and `assistant: true` (the top bar shows the AI assistant button on this screen).

Other `NavigationItem` fields: `area: 'bottom'` (the group at the bottom), `activePaths` (other routes that should highlight the item), `isEnabled({ hasProject })`, `testId`.

A screen renders inside `AppLayout`, which sets the side panel and the top bar for that screen:

```jsx
<AppLayout panelTitle="Hello" sidebarContent={<MySidePanel />} topMenuActions={<MyButtons />}>
  <MyContent />
</AppLayout>
```

Always use `AppLayout`; without it the previous screen's side panel stays visible.

**The Run button of the top bar.** The top bar has one Run button for whatever is in front: the project's selected command, the open SQL tab, the open notebook, the open pipeline. When your screen or file view has something to run, put it there instead of drawing your own Run button:

```jsx
import { useRunAction } from '@rosetta/studio-api';

useRunAction(
  job
    ? {
        id: 'my-jobs.run',        // unique; one entry per id
        label: 'Run Job',
        run: () => start(job),
        stop: () => cancel(job),  // optional: the button is Stop while isRunning
        isRunning,
        disabled: !canRun,
        tooltip: canRun ? undefined : 'Pick a connection first',
        priority: 100,            // optional, see below
      }
    : null,                       // null: nothing to run right now
);
```

The action is on the button while the component is mounted; with nothing registered the button is hidden. The handlers may change on every render. Without `stop` the button shows a spinner while `isRunning`. When several actions are registered the highest `priority` is shown (the latest among equals): a whole screen uses the default `0`, and the file or item that is open inside a screen uses `100` so it takes the button over while it is in front, as an open pipeline does on the project screen. `options`, `selectedOptionId` and `onSelectOption` add a dropdown of things to pick from.

### 4.3 Components inside an existing screen (slots)

A screen that accepts contributions renders `<Slot id="..." props={...} />` (or reads `useSlot(id)` to lay them out itself). You add to it:

```js
api.slots.add('some.slot.id', {
  id: 'my-button',
  order: 10,
  Component: MyButton,            // receives the slot's props
  when: (props) => props.isDbt,   // optional
});
```

Slot ids are published by the screen that owns them. Studio's own slots are in `STUDIO_SLOTS` (from `@rosetta/studio-api`):

| Slot | Where | Props |
|---|---|---|
| `STUDIO_SLOTS.projectExplorerFooter` | Under the file tree of the project screen | `{ project }` |
| `STUDIO_SLOTS.projectOverlays` | Always mounted while the project screen is open; for dialogs | `{ project }` |
| `STUDIO_SLOTS.homeOverlays` | Always mounted while Home is open; for dialogs | none |

**Opening a project first.** When something needs a project (the Pipelines card on Home does), send the user to the project list with a command to run afterwards:

```js
navigate('/app/select-project', {
  state: {
    afterOpen: { command: 'my.command-id', message: 'Pick the project to add this to.' },
    startNewProject: false,   // true opens the new project form straight away
  },
});
```

The list shows `message`, and the project that is picked or created opens and runs the command (registered with `api.commands.add`, `hidden: true` if it should not be in the palette).

**A tab in a connection screen.** The SQL Editor and Notebooks screens (`STUDIO_WORKSPACES.sql`, `STUDIO_WORKSPACES.notebooks`) take tabs from other extensions: an entry in the screen's side panel tabs, what the side panel shows, and what the main area shows while the tab is selected.

```js
api.workspaceTabs.add(STUDIO_WORKSPACES.sql, {
  id: 'my-tab',
  order: 200,
  label: 'My tab',
  icon: MyIcon,
  Sidebar: MySidebar,     // receives { connectionId, connectionName, state, setState, onSchemaChange }
  Main: MyMain,           // same props
  assistant: (state) => ({ scope: 'sql' }),       // which AI assistant to use; optional
});
```

`state` is whatever the tab needs to remember while the screen is open (the item that is open, for example). `Sidebar` and `Main` share it, and it is reset when the connection changes. Call `onSchemaChange()` after the tab created or dropped a table, so the screen reloads its Data tree; a screen may not give one, so check it first.

**A view of a schema.** The SQL Editor (`STUDIO_WORKSPACES.sql`) takes schema views: an entry in the right-click menu of every schema in its Data tree, and what the main area shows, in place of the editor, after it is picked. Studio's ER diagram is added this way.

```js
api.schemaViews.add(STUDIO_WORKSPACES.sql, {
  id: 'my-view',          // the menu entry's test id is schema-tree-menu-my-view
  order: 200,
  label: 'Show my view',
  icon: MyIcon,
  Component: MyView,      // receives { connectionId, connectionName, schema, tables, schemaNames, isLoading, error, onClose }
});
```

`schema` is the schema that was right-clicked; `tables` are the tables of every schema of the connection, as the Data tree has them, and are empty while `isLoading`. The component fills the main area and is mounted anew every time the entry is picked. Call `onClose()` to go back to the editor (a "Back to editor" button). The screen closes the view itself when the user switches the connection or the editor tab, or does something that needs the editor. The editor stays mounted underneath, so the query and a running query survive.

### 4.4 File handlers

Decides which component shows an open file in the project editor.

```js
api.fileViews.add({
  id: 'my-csv',
  priority: 10,                              // higher wins; Studio's default views use 0
  matches: (tab, { project }) => tab.path.endsWith('.csv'),
  Component: CsvView,                        // receives { tab, project, ...props }
  props: { compact: true },                  // your own props, passed through
});
```

`matches` gets the tab (`path`, `content`, `isModified`, ...) and the project the file is open in, so a view can take a kind of file only in its own kind of project. The first matching view by priority wins; the code editor is the fallback, so a file no view takes is shown as plain text. While an extension is off its views are gone and its files go to whichever view is next.

A view that is "the code editor, plus something" renders `EditorTabs` (from `@rosetta/studio-api`) with its additions: `sqlLanguage` (the Monaco language of `.sql` files), `onExecuteQuery` / `onExecuteCte` (which switch on the Execute code lenses) and `extraActions` (buttons above the editor). The same component can be registered more than once with different `props`.

**`.sql` files are handled in layers**, each adding to the one below:

1. Studio shows any file as text in the code editor (the fallback).
2. The SQL Editor extension takes every `.sql` file (`id: 'sql.file'`, priority 5) and shows `EditorTabs` with what plain SQL needs: a gutter arrow per statement and Run on the top bar, run as written on the connection picked in the Data section under the file tree, with the rows in the SQL RESULTS panel and that connection's tables and columns in the autocomplete (`src/extensions/sql/renderer/fileView/`).
3. The dbt extension takes dbt SQL only (priority 10): a `.sql` file in `models/`, `analyses/`, `macros/`, `tests/` or `snapshots/` of a dbt project. It adds Jinja SQL, the lenses that run the compiled model, the AI actions and the model's run menu (`src/extensions/dbt/renderer/run/DbtSqlFileView.tsx`), drawn on the SQL Editor's file editor while that extension is on, and on `EditorTabs` while it is off. A `.sql` file anywhere else in a dbt project is plain SQL and stays with layer 2.

An extension with its own kind of SQL file builds on the SQL Editor the same way. The SQL Editor's `activate` returns its file editor, which takes the props of `EditorTabs`, and `useExtensionExports` (from `@rosetta/studio-api`) reads it in a component and renders the component again when the SQL Editor is switched on or off:

```tsx
const sql = useExtensionExports('rosetta.sql');     // undefined while it is off
const FileEditor = sql?.FileEditor ?? EditorTabs;
return <FileEditor project={project} sqlLanguage="jinja-sql" extraActions={<MyButtons />} />;
```

The types are in `src/extensionApi/sql.ts`. Which `.sql` files run as written is asked the other way round: the SQL Editor gives no run controls to a file the dbt extension says is dbt SQL (`getExports('rosetta.dbt')?.isDbtSqlFile(project, filePath)`: a file in `models/`, `analyses/`, `macros/`, `tests/` or `snapshots/` of a dbt project).

### 4.5 File tree rows and the project run menu

```js
api.fileTree.addRowAction({
  id: 'my-run',
  order: 100,
  when: (row) => !row.isFolder && row.name.endsWith('.job.yml'),
  Component: RunButton,     // receives { path, name, isFolder, projectPath, gitStatus }
});

api.fileTree.addHoverPreview({
  id: 'my-preview',
  when: (row) => row.name.endsWith('.job.yml'),
  Component: JobPreview,    // same props; shown in a tooltip on the row's name
});

api.projectMenu.addItem({
  id: 'my-run-all',
  order: 100,
  name: 'Run all jobs',
  subTitle: 'Run every job in the project',
  icon: JobIcon,
  localOnly: true,          // or cloudOnly; omit both to always show
  dividerBefore: true,
  onSelect: ({ project, settings }) => { /* ... */ },
});
```

```js
api.fileTree.addIcon({
  id: 'my-job-icon',
  when: (row) => !row.isFolder && row.name.endsWith('.job.yml'),
  Component: JobIcon,       // same props; render the icon with fontSize="inherit"
});
```

The first icon whose `when` accepts a file replaces the one Studio picks from the file name. Folders keep theirs.

A row action renders its own button and may return `null` when it does not apply (for example when a tool is not installed).

**The dropdown of the project's Run button.** On the project screen the Run button of the top bar has a dropdown: picking an entry makes it what the Run button runs (Studio remembers the pick per project), and `onSelect` is called when the user then presses Run. Everything in it comes from extensions, followed by the user's own commands; Studio itself adds none and does not know which extension added what.

More an entry can say:

- `when: (project) => boolean` is which projects get it; without it, every project. Decide it from the project yourself (`projectTypeOf(project).capabilities`, for example).
- `order` is its position among the entries and groups of all extensions, lowest first. The Rosetta layers use -300 to -100, the dbt commands 0, "Run Pipeline" 100 and 200.
- `isDefault: true` makes it what the Run button runs until the user picks something else. The first one in the dropdown that says so wins; without any, the first entry.
- `useIsBusy` is a React hook that returns true while what the entry started is still running. The Run button shows progress meanwhile, and the other entries wait.
- `command: { id, label }` also offers the entry in the command palette while it can be run.

`src/extensions/rosetta-cli/renderer/layers/layerMenuItems.tsx` uses all of these but `isDefault`.

**Entries that share state** (several commands on one runner, with one dialog) come from a group: a component that is mounted while a matching project is open, calls `children` with its options on every render, and renders what that returns next to its own dialogs. It draws no button.

```jsx
const JobOptions = ({ project, children }) => {
  const { start, cancel, isRunning } = useJobs(project);
  return children([
    {
      id: 'my-jobs.run-all',
      label: 'Run all jobs',
      run: start,
      stop: cancel,           // optional: the Run button is Stop while isRunning
      isRunning,
      isDefault: true,
    },
  ]);
};

api.projectMenu.addGroup({
  id: 'my-jobs',
  order: 300,
  when: (project) => projectTypeOf(project).id === 'jobs',
  Component: JobOptions,
});
```

An option can also say `disabled`, `tooltip`, `subTitle`, `icon`, `dividerBefore`, and `independent: true` for something that runs apart from the rest (a server that stays up): it neither waits for the others nor makes them wait. `src/extensions/dbt/renderer/run/ProjectDbtRunOptions.tsx` is the dbt commands.

To open a dialog from a row button or a menu entry, keep the "what should be open" state in a small store of your own and render the dialog from a contribution to `STUDIO_SLOTS.projectOverlays`.

### 4.6 The code editor: breadcrumb buttons, language features, save hooks

**A button above the editor** ("Run", "Preview", "Format"):

```js
api.editor.addAction({
  id: 'my-run',
  order: 100,
  when: ({ language, tab }) => language === 'sql' && !tab.isReadOnly,
  Component: RunButton,     // receives { tab, projectId, projectPath, language }
});
```

The component renders its own button. `tab` is the open file (`path`, `content`, `isModified`, ...).

**Autocomplete, formatting, hover, a new language** go on the shared Monaco namespace. Each `register...` returns a disposable; push it onto `api.subscriptions` so it is removed with the extension:

```js
api.subscriptions.push(
  api.monaco.languages.registerCompletionItemProvider('sql', {
    provideCompletionItems: (model, position) => ({ suggestions: [/* ... */] }),
  }),
  api.monaco.languages.registerDocumentFormattingEditProvider('sql', {
    provideDocumentFormattingEdits: (model) => [
      { range: model.getFullModelRange(), text: format(model.getValue()) },
    ],
  }),
);
```

Providers are global per language id: they apply to every editor that shows that language.

**Hooks around saving and opening:**

```js
// Before a file is written. Return a string to change what is written.
api.files.onWillSave(({ path, content, reason }) => {
  if (reason !== 'manual' || !path.endsWith('.sql')) return undefined;
  return format(content);
});

// After a file was written, by the editor ('user') or an AI agent ('agent').
api.files.onDidSave(({ path, source }) => { /* ... */ });

api.files.onDidOpen(({ path }) => { /* ... */ });
api.files.onDidClose(({ path }) => { /* ... */ });
```

- `reason` is `manual` (Save, Ctrl/Cmd+S, Save All, Save and close), `auto` (saved on the user's behalf, for example before a run) or `programmatic` (written by code: an applied AI edit, a restore, a new file). A formatter normally acts on `manual` only.
- Every save from the window goes through these hooks. Participants run one after the other; each sees what the previous one returned. When the content changes, the open tab is updated to what was written.
- A participant that throws, or takes longer than 3 seconds, is skipped and the file is saved anyway.
- Files written by an AI agent are written in the main process: they fire `onDidSave` but not `onWillSave`.

### 4.7 Bottom panels, commands, dashboard cards, settings pages

```js
api.panels.add({
  id: 'my-logs',
  label: 'MY LOGS',
  order: 850,                                       // Studio's panels use 100, 200, ... 900
  useState: ({ project }) => ({ visible: true }),   // a hook: visibility, and `activity` to request focus
  Component: MyLogs,                                // receives { project }
});

api.commands.add({ id: 'hello.greet', label: 'Hello: Greet', run: () => { /* ... */ } });
// `hidden: true` keeps a command out of the palette; it can still be run by id.

api.dashboard.addCard({
  id: 'hello', title: 'Hello', category: 'Example',
  description: 'Opens the Hello screen.', icon: HelloIcon, path: '/app/hello',
});

api.settings.addPage({
  id: 'hello',                 // opens at /app/settings/hello
  label: 'Hello', icon: HelloIcon, description: 'Settings of the Hello extension.',
  category: 'Extensions',      // group heading; an existing heading joins that group
  Component: HelloSettings,
});
```

**A status bar entry** (a tool's version, for example):

```js
api.statusBar.addItem({
  id: 'my-tool',
  order: 450,               // Studio's own: dbt 100, Python 200, DuckDB 300, Rosetta 400, Flowfile 500
  Component: MyToolStatus,  // renders <StatusBarValue icon label value tooltip />, or null to show nothing
});
```

`StatusBarValue` and `STATUS_BAR_FONT_SIZE` come from `@rosetta/studio-api`. An entry that renders nothing leaves no separator behind.

**A command in the CONSOLE panel.** The panel runs only the commands it knows: `git` and `python` (Studio's own) and those extensions add.

```js
api.console.addCommand({
  id: 'mytool',                // what the typed line starts with
  order: 300,                  // rosetta 100, dbt 200
  resolve: (typed, { project, settings }) =>
    `cd "${project.path}" && ${typed.replace('mytool', '"/path/to/mytool"')}`,
});
```

`resolve` returns the command line that is actually run: the tool's real path in place of its name, in the folder it must run in.

**A settings page in an existing group.** `order` places a page among the built-in pages of its `category` (in "Plugins": dbt 100, Python 200, Rosetta CLI 300, DuckDB 400, Flowfile 500). A page without an order comes after them.

**Something to start a new project from.** A source is a card next to the project types in the New Project wizard, for a catalog of templates or examples on a website. The card opens the catalog; the link `rosetta://<id of the source>/<id of the item>` on the website brings the user back to Studio, on the Details step:

```tsx
api.newProject.addSource({
  id: 'my-templates',                    // the link is rosetta://my-templates/<item>
  title: 'From my templates',
  description: 'Start from one of our templates.',
  Icon: MyIcon,                          // receives { size }
  openCatalog: () => window.open('https://example.com/templates', '_blank'),
  stepLabel: 'Template',
  load: (itemId) => ipc.invoke('mytemplates:get', itemId),
  nameOf: (template) => template.name,   // shown above the details
  projectType: (template) => 'dbt',      // decides which connections Details offers
  create: (template, { projectPath, name, connectionId }) =>
    ipc.invoke('mytemplates:create', template.id, projectPath, connectionId),
});
```

Any website can open such a link, so `load` must look the item up at a place you trust. `create` runs when the user clicks Create: it makes the files, saves the project (`ProjectsService.addProject` or `addProjectFromVCS` in the main half) and returns it; Studio then opens it. An error that either throws is shown to the user. `src/extensions/hub/` is the example.

**The first-run setup wizard.** An item is a few questions and what is then installed for the answers:

```js
api.setup.addItem({
  id: 'my-tool',                       // also the key of its install row
  order: 300,                          // dbt 100, Studio's optional tools 500
  initialState: { version: null },
  load: (setState) => { /* fetch the versions to offer, then setState(...) */ },
  choices: [{
    id: 'my-tool-version',
    title: (state) => 'Which version of My Tool?',
    doneTitle: 'My Tool',
    summary: (state) => state.version ?? 'Latest',
    Component: VersionChoice,          // receives { state, setState, onDone }
  }],
  install: (state) => ({
    label: `My Tool ${state.version ?? ''}`,
    icon: <MyToolIcon fontSize="small" />,
    run: async (report) => { report.detail('Downloading...', 40); /* ... */ return { version: '1.2.0' }; },
  }),
  pythonRequirement: (state) => null,  // or { minMinor: 11, neededBy: 'My Tool' }
});
```

The questions of all items are asked one after another; a component calls `onDone()` when an answer is picked (`onDone({ resetFollowing: true })` when the answer changes what the later questions are about), or sets `continueButton: true` to get a Continue button. Studio installs Python first (new enough for every `pythonRequirement`), then each item's row in order; a row that throws shows as failed with Retry. `src/extensions/dbt/renderer/setup/dbtSetupItem.tsx` is the example.

**The Python autocomplete.** A tool with its own Python API adds to every Python editor with `registerPythonCompletionContributor` (from `@rosetta/studio-api`): `itemsAt(position)` returns the items of a position the tool owns (inside `dbt.ref('`), or null; `codeSnippets(range)` returns snippets for ordinary code. It returns a disposable; push it onto `api.subscriptions`.

### 4.8 A database connection

A database has two parts, one in each half, with the same `descriptor` in both.

The main half says how to reach it:

```js
api.connections.register({
  descriptor: { type: 'clickhouse', displayName: 'ClickHouse' },
  validate: async (conn) => { if (!conn.host) throw new Error('Host is required'); },
  test: async (conn) => true,                       // can the server be reached
  query: async (conn, sql, ctx) => ({               // one statement
    success: true, data: [{ id: 1 }], fields: [{ name: 'id', type: -1 }], rowCount: 1,
  }),                                               // on failure: { success: false, error: 'message' }
  extractSchema: async (conn) => ({ tables: [] }),  // tables and columns for the Data tree
});
```

`conn` is the object your form saved. `ctx.onCancelable(fn)` gives Studio the function that stops a running statement (the Stop button). Optional: `sameTarget(a, b)`, `nameHint(conn)`, `agentHint(ctx)`, `validatesOnSave`, `dispose()`.

The UI half says how it looks:

```js
api.connections.register({
  descriptor: { type: 'clickhouse', displayName: 'ClickHouse' },
  ui: {
    icon,                                  // an image URL
    Form: ClickHouseForm,                  // add / edit form; receives { onCancel, connection, duplicateFrom, suggestedName }
    listDetails: (conn) => `${conn.host}:${conn.port}`,   // the line under the name in the connection list
  },
});
```

The form saves with Studio's own hooks from `@rosetta/studio-api`: `useConfigureConnection` (new), `useUpdateConnection` (edit), `useTestConnection`, `useGetConnections` and `useConnectionNameValidation` for the name, and `ConnectionHeader` for the title bar with Save and Close. The saved object must have `type` (your descriptor's type) and `name`.

In the descriptor only `type` and `displayName` are required. Optional: `aliases`, `secrets`, `sql.rules` (`quote`: `double` / `backtick` / `bracket`, `folding`, `limit`; used when Studio writes SQL for the Data tree menu), `sql.renameView` (a function that writes the view rename when `ALTER TABLE` doesn't work on views, or `null` when views can't be renamed), `sql.renameColumns` (`false` when columns can't be renamed), `sql.renameViewColumns` (`true` when `ALTER TABLE` can rename a view's columns), `capabilities.nativeExport`, `capabilities.dbt` (below).

From then on the database has a tile on the add-connection screen, can be saved, tested and edited, is listed with its icon, runs statements in the SQL Editor and Notebooks, and shows its tables in the Data tree. Studio's own twelve databases are registered through the same call.

**dbt projects on your database.** A database works for the SQL Editor, Notebooks and Analytics without anything more. To also let dbt projects use it, the main half declares how, as a block under the dbt extension's id, and both halves say so in the descriptor:

```js
const descriptor = { type: 'clickhouse', displayName: 'ClickHouse', capabilities: { dbt: true } };

api.connections.register({
  descriptor, validate, test, query, extractSchema,
  integrations: {
    'rosetta.dbt': {
      adapterType: 'clickhouse',            // `type:` in profiles.yml
      adapterPackage: 'dbt-clickhouse',     // the adapter's Python package, for dbt on Python
      toProfileOutput: (conn, refs) => ({   // the `outputs.dev` object of profiles.yml
        type: 'clickhouse',
        host: conn.host,
        port: Number(conn.port),
        user: refs.env('user'),             // {{ env_var("db-user-<connection name>") }}
        password: refs.env('password'),     // never the value itself
        schema: conn.database,
        threads: 4,
      }),
      fromProfileOutput: (output) => ({ host: output.host, database: output.schema }),   // optional
    },
    'rosetta.rosetta-cli': {                // optional: the JDBC URL for the Rosetta CLI
      toJdbcUrl: (conn, refs) => `jdbc:clickhouse://${conn.host}:${conn.port}/${conn.database}`,
    },
  },
});
```

- The block is a declaration. The driver does not call the dbt extension, has no dependency on it, and works the same when dbt is not running: then only the dbt features are missing.
- With it the database has the "dbt" mark on the add-connection screen, dbt projects accept it, Studio writes the project's `profiles.yml` from `toProfileOutput`, updates it when the connection is edited (leaving the user's `threads`), and reads it back with `fromProfileOutput` when a dbt project is cloned or imported.
- Secrets never go into the file. `refs.env(field)` writes a reference to the environment variable `db-<field>-<connection name>`, which Studio sets before a dbt command runs: `user`, `password` and `token` from the keystore (the descriptor's `secrets`), and every field the UI half lists in `ui.envFields` (with `ui.envFieldValue(conn, field)` for a derived value). `refs.envInt(field)` is the same cast to an integer.
- `adapterPackage` is listed with Studio's own adapters in Settings → dbt™ Core, where the user installs it. It must be a plain PyPI project name.
- The two dbt engines differ here. On Python (`v1`) the database can be used once that package is installed. The Rust engine (`v2`) has a fixed set of built-in adapters, so the database can be used there only if `adapterType` is one of them; otherwise Studio says so before a command runs. An extension, or the driver itself, asks with `getExports('rosetta.dbt')?.getConnectionSupport('clickhouse')`: `{ declared, usable, adapterType, adapterPackage, installedPackageVersion, notes }` (section 6.4).
- The descriptor and the block must agree: `capabilities.dbt: true` without a block, or a block without it, is refused when the extension starts, with the reason. The UI half has no access to the block, so it relies on the descriptor.
- Without `rosetta.rosetta-cli` the project's `rosetta/main.conf` gets an entry with an empty URL, and the Rosetta layers cannot be generated for that database.
- `rosetta.rosetta-cli` also works on its own, without `rosetta.dbt`: the database then cannot back a dbt project, but the Rosetta CLI can reach it, which is what the Transfer screen needs. Whether it is then offered as a source or a target is the installed CLI's answer (`rosetta capabilities`), by the database's `type`.

The types are `DbtConnectionSupport` in `src/extensionApi/dbt.ts` and `RosettaConnectionSupport` in `src/extensionApi/rosettaCli.ts`.

Limits today:

- A type that already exists (a built-in one, or another extension's) is refused, and the extension fails to start with that message.
- Connections saved for it stay in the list when the extension is disabled or removed; they cannot be used until it is back.

`examples/clickhouse` is a complete adapter in two plain files, with no dependencies (it talks to ClickHouse over HTTP). It declares dbt support, so dbt projects can use a ClickHouse connection.

### 4.9 The AI chat

The chat itself is Studio's: the window, the conversation list, the message stream. An extension adds pieces to it under `api.ai.chat`. Studio adds its own pieces (the header menu, the display of its own tools) through the same calls, so an extension's piece is not treated differently.

**The chat context.** Every piece gets what the chat is about, and can use it to decide whether it shows (`when`):

| Field | |
|---|---|
| `scope` | The kind of chat: `project`, `sql`, `notebooks`, `analytics`, or the scope your screen gave its assistant (`<ChatWindow scope="...">`, or `assistant` in section 4.3). Any string. |
| `conversationId` | The open conversation, once there is one |
| `projectId`, `projectPath` | The selected project |
| `connectionId`, `notebookId`, `pageId` | What the screen of the chat has open |
| `lastConnectionId` | The connection the conversation last worked on: the one the latest tool call named in its input or result. The full-window chat has no screen, so this is what a piece there goes by (the Run of a SQL code block). Missing until a call named one. |
| `toolMode` | `chat` is Ask (read-only), `agent` is Code |
| `isStreaming` | True while the assistant is answering |

A component deeper in your tree reads the same with `useChatContext()` from `@rosetta/studio-api`.

**The scope of a screen.** The extension that owns a screen says how the assistant of that screen presents itself:

```tsx
api.ai.chat.addScope({
  id: 'notebooks',                                   // the scope of the screen's assistant
  badge: { label: 'NOTEBOOKS', color: '#7b1fa2', tooltip: (chat) => 'Notebooks — notebook tools active' },
  disabledReason: (chat) => (chat.notebookId ? null : 'Select a notebook to start AI Agent'),
  emptyState: { title: 'Notebook Agent Ready', subtitle: '...', bullets: [{ text: 'Explain and fix failing cells', icon: BugReportIcon }] },
});
```

All three are optional. With `disabledReason` the input is usable exactly when it returns null, and its text shows in the input while it is not. Without `emptyState` an empty chat shows Studio's general text. `src/extensions/notebooks/renderer/notebooksChat.ts` is the example.

**Buttons.** Each is a small component; `order` places it (lowest first), `when` hides it.

```tsx
api.ai.chat.header.addAction({ id: 'my.export', Component: ExportButton });          // left of New Chat; gets the chat context
api.ai.chat.header.addMenuItem({                                                      // the three-dots menu, which the AI workbench does not have; Studio's own use 100 to 500
  id: 'my.settings', order: 600, label: 'My settings', icon: TuneIcon,
  onSelect: ({ navigate }) => navigate('/app/settings/my-extension'),
});
api.ai.chat.input.addAction({                                                         // left of Send
  id: 'my.dictate',
  when: (chat) => chat.scope === 'sql',
  Component: ({ text, setText, send, disabled }) => <DictateButton disabled={disabled} onText={setText} />,
});
api.ai.chat.input.addAction({                                                         // in the place of Send
  id: 'my.talk',
  placement: 'send',
  Component: ({ isEmpty, disabled, sendButton, size }) =>
    isEmpty && !disabled ? <TalkButton size={size} /> : sendButton,
});
api.ai.chat.message.addAction({ id: 'my.read-aloud', Component: ReadAloudButton });   // under a finished assistant message; gets { messageId, content }
```

An input action gets `text` (what is typed, without formatting), `setText(text)` (replaces it and puts the focus into the input, so what you put there can be typed on or sent with Enter while the focus was on your button), `send(text?)` (sends `text`, or what is typed; a `text` the chat cannot take at that moment is put into the input instead of being lost) `disabled` (no session, or a run in flight) and `isHidden` (the chat is kept but not shown, as the AI workbench's chat is while its settings or plugins are open; close a microphone then).

With `placement: 'send'` the component stands in the place of Send and also gets `isEmpty` (no text, image or file to send), `sendButton` (the button Studio would show: Send, or Stop while the assistant works) and `size` (its width and height in pixels). Return `sendButton` whenever you have nothing of your own to show, always while `disabled` is true, or the user cannot send or stop. The component stays mounted while it returns `sendButton`. When several actions ask for this place, the first one by `order` gets it.

In the AI workbench the actions of the chat header and its three-dots menu are shown in the bar of the workspace, not in a header of the chat; they get the same context and need no change. The chat of the AI workbench looks different from a chat next to a screen (larger and rounded); what a contribution gets and does is the same in both.

**Slash commands.** Typing `/` in the message input opens a menu of commands; the arrows move, Tab completes the marked one for its arguments, Enter runs it, Escape closes the menu. A command that does something in the window is added here:

```tsx
api.ai.chat.commands.add({
  id: 'my.format',
  name: 'format',                                   // typed as /format; lowercase letters, digits, - _ :
  description: 'Formats the query in the editor',   // the line in the menu
  argumentHint: '[dialect]',
  when: (chat) => chat.scope === 'sql',
  run: async ({ args, setText, send, connectionId }) => {
    await formatEditor(connectionId, args);         // nothing is sent unless the command sends it
  },
});
```

`run` gets the chat context plus `args` (what was typed after the name), `setText(text)` and `send(text)`. An error it throws is shown as a toast. A command that only sends a prompt to the assistant is added from the main half (`api.ai.commands.add`, section 6.6); the menu lists both, and when both halves have a command of one name, the one of the window runs. A `/text` that is no command of the chat is sent as an ordinary message.

**Code blocks.** A renderer takes the fenced code blocks of its languages, in place of Studio's code box:

```tsx
api.ai.chat.renderers.addCodeBlock({
  id: 'my.mermaid',
  languages: ['mermaid'],                            // lowercase
  Component: ({ code, language, filename }) => <Diagram source={code} />,
});
```

The first renderer that lists the language and whose `when` accepts the chat is used, lowest `order` first. Inline code and blocks without a language stay Studio's. `Component` gets the chat context too. The SQL Editor's renderer for `sql` blocks in the full-window chat is the example (`sqlCodeBlockRenderer` in `src/extensions/sql/renderer/sqlChatWidgets.tsx`): the statement as a `ChatSqlCard` whose Run and "Open in SQL Editor" go to `lastConnectionId`, and with Copy only while the conversation has used no connection.

**Tool calls.** The extension that gives the assistant a tool (section 6.2) also says how its calls show. A tool nobody describes shows as "Used <tool name>" with the plug icon and its arguments and result as JSON. Give every tool of yours a renderer: the label says what was done in the user's words ("Added SQL cell", "Ran page Sales"), not which tool was called, and the icon says what it was done to.

```tsx
api.ai.chat.renderers.addToolCall({
  id: 'pipeline.write',
  tools: ['studio_pipeline_generate', 'studio_pipeline_update'],
  kind: 'write',
  hideRawResult: true,
  summary: (call) => ({ icon: <FileTypeBadge filename="load.yml" />, label: toolCallLabel(call, { done: 'Updated load.yml', error: 'Failed updating load.yml', running: 'Updating load.yml' }) }),
  renderArguments: (call) => <Box>Update pipeline: {String(call.args.path)}</Box>,
  renderResult: (call) => ((call.result as any).success ? <Box>Updated</Box> : undefined),
  fileChange: (call, projectPath) => pipelineFileChange(call, projectPath),
});
```

| Field | What Studio does with it |
|---|---|
| `tools` | The tool names the renderer shows. The first renderer registered for a name is used. |
| `summary(call)` | The line of the call: `icon`, `label`, and `suffix` right after the label. `call` has `toolName`, `args`, `result`, `error`, `status` (`running`, `done`, `error`) and `durationMs`. |
| `renderArguments(call)` / `renderResult(call)` | What the opened row shows. Return undefined for the general display. One that throws also falls back to it. |
| `hideRawResult` | Leaves out the raw JSON of the result the opened row offers. Set it when the result holds content the chat should not repeat. |
| `kind` | `read`, `write` or `run`: the group the call is in for conversations saved before steps were kept in order. Defaults to `read`. |
| `navigationItemId` | The `id` of the item of the left sidebar of the screen your tools work in (your own item of `api.navigation.addItem`, or Studio's `project`, `sql`, `connections`). When an answer of the assistant ends, its icon blinks and keeps a dot until the user opens it, if one of them with `kind: 'write'` or `'run'` finished. Leave it out for tools that work in no screen. |
| `fileChange(call, projectPath)` | The project file a finished call wrote: `{ path (absolute), added, removed, discard }`, or null. The chat lists it under "Files With Changes" and the project editor refreshes its tab. `discard` says how Discard takes it back: `{ action: 'delete' }` for a file the call created, `{ action: 'restore', content }` with the text before the call, or `{ action: 'rollback', mutationId }` for a write of Studio's file tools. Without `discard` the file is refreshed but not listed. Return null for a path outside the project. |

`@rosetta/studio-api` has the pieces Studio's own displays are built from: `toolCallLabel`, `ChatToolIcon`, `ChatToolCode` (a code box, highlighted on request), `ChatToolDuration`, `fileReadToolDisplay` and `fileWriteToolDisplay` (the whole display of a tool that reads or writes one file by `filePath`, the way `readFile` and `writeFile` show), `fileWriteToolChange`, `resolveProjectFileMutationPath`, `FileTypeBadge`.

`<ChatToolIcon kind="..." />` is the icon of a line, in the size and color of the others. Its kinds: `sql`, `python`, `shell`, `markdown`, `notebook`, `file`, `folder`, `database`, `connection`, `cloud`, `chart`, `page`, `package`, `secret`, `memory`, `toolset`. Use `FileTypeBadge` for a call about one file, where the file name says more.

The line of `useTools` (section 6.8) reads "Using Notebooks, SQL Editor": it names the toolsets by their `title` (section 6.1).

`src/extensions/pipeline/renderer/pipelineToolCalls.tsx` (own display, results hidden, discard by restore), `src/extensions/dbt/renderer/dbtToolCalls.tsx` (Studio's file displays reused for the dbt model tools) and `src/extensions/notebooks/renderer/notebooksToolCalls.tsx` (a label that depends on what the call worked on) are the examples.

**The full-window chat.** The AI workbench (its item in the sidebar, under Flows, or "Go to AI Workbench" in the command palette) turns the whole window into a chat with the scope `studio`. Its sidebar lists the conversations of the workspace (searched by name, grouped by project or repository, renamed and deleted there), starts new ones, and opens the Plugins page (skills, MCP servers, extensions) and the settings, which are shown inside the workspace. A conversation started in a project belongs to that project; one started in Recents or in a section has no project of its own and works on the project selected in Studio, until the assistant creates or selects one for it, so its project can change between messages; the sidebar of the screens stays next to it, so they are a click away, and clicking one of them leaves the workspace. The screens stay mounted behind the workspace, so what is open in them is still there on the way back, and going to a screen from the chat (any route but the settings) leaves the workspace. The user can pick a model and, where the model has levels, an effort for each conversation there; a chat next to a screen runs on the active provider as before. Its agent has every tool of Studio and of the extensions (section 6.8). Because there is no screen next to it, what a tool did is shown in the conversation, by widgets, and what should stay in view is shown in a side panel. Decide with `when: (chat) => chat.scope === 'studio'` whether a piece is for it.

**Widgets.** A widget is a component the chat shows right under a finished call of your tools, without the user opening the call:

```tsx
api.ai.chat.widgets.add({
  id: 'my.chart-preview',
  tools: ['my_chart_build'],                              // the calls it shows
  when: (chat) => chat.scope === 'studio',                // next to your own screen the screen shows it
  Component: ({ call, connectionId }) => <ChartPreview spec={(call.result as any).spec} />,
});
```

- `Component` gets the chat context plus `call` (`toolName`, `args`, `result`, `durationMs`). Return null to show nothing for a call.
- A call that failed or is still running has no widget. The first widget that lists the tool and whose `when` accepts the chat is used, lowest `order` first. A widget that throws shows nothing; the line of the call stays.
- The result of a tool is also what the model reads on every later step, so keep it small: return what the widget needs to fetch the rest (an id, a path), not the data itself.
- Studio's own example is the table of rows under a call that read a result (`src/renderer/components/chat/queryResultWidget.tsx`).

**Cards.** In the full-window chat the user should not have to go to a screen to see or run what the assistant wrote. `@rosetta/studio-api` has the cards Studio's own widgets are built from:

```tsx
api.ai.chat.widgets.add({
  id: 'sql.query-card',
  order: 100,                                             // before Studio's own card of the same tools
  tools: ['studio_sql_query', 'studio_ducklake_query', 'studio_monaco_update'],
  when: (chat) => chat.scope === 'studio',
  Component: ({ call }) => {
    const openInIde = useOpenInIde();
    const connectionId = connectionIdOfToolCall(call);
    const sql = sqlOfToolCall(call);
    if (!sql) return null;
    return (
      <ChatSqlCard
        cardKey={call.id}
        sql={sql}
        connectionId={runnableConnectionId(connectionId)} // without it the card has no Run
        initialTable={tableOfToolCall(call)}              // the rows the call came back with
        actions={[{ id: 'open', label: 'Open in SQL Editor', icon: <OpenInNewIcon />,
          onClick: () => openInIde('/app/sql', { open: { connectionId, sql } }) }]}
      />
    );
  },
});
```

| Piece | |
|---|---|
| `ChatSqlCard` | A SQL statement with Copy and, given a `connectionId`, Run and Stop. Run executes the statement on the connection and shows the first 200 rows under it; a statement that changes data or the schema asks first. `actions` adds buttons of your own. A DuckLake instance has no Run here (`runnableConnectionId` leaves it out); send the user to the SQL Editor for it. |
| `ChatCodeCard` | The card without the SQL: `icon`, `title`, `subtitle`, `code` with its `language`, `actions`, and what you render under it as children. For a card that runs something of your own (the cell of a notebook). |
| `ChatRunConfirmDialog` | The question before a run that changes data, for a card that runs through a channel of its own. |
| `QueryResultTableView`, `tableOfQueryResponse` | The table of a result, and the rows of a query answer as that table. |
| `useChatPreview(key)` | Moves what a card shows into the Preview side panel and back: `place(inline, inPanel)` renders `inline` in the card, or `inPanel` in the panel while the card is the one shown there (`isShown`, `toggle()`; `available` is false in a chat without side panels). The card stays the owner of its state, so a new run shows in the panel too. One card is in the panel at a time. |
| `useOpenInIde()` | `openInIde(path, state?)`: goes to a screen and leaves the AI workbench. `state` is the `location.state` of the route; the screen reads what to open from it (below). |

The result of a tool call is what a card goes by, so a tool whose card needs to know where it worked says so in its result: `meta.connectionId`, and for a notebook `meta.notebookId`, also when the call named none and the tool fell back to the chat's.

**Landing on the right place of a screen.** A card sends the user to a screen with `openInIde('/app/notebooks', { open: { connectionId, notebookId, cellId } })`. The screen reads `location.state.open` in an effect, waits until what it names is loaded, opens it, and clears the state (`navigate(location.pathname, { replace: true, state: {} })`) so that it is not opened again on the way back. When the connection or document is gone it says so in a toast. `src/extensions/sql/renderer/SqlScreen.tsx` (the tab of a connection, with the statement added to its SQL when it is not in it) and `src/extensions/notebooks/renderer/NotebooksScreen.tsx` (a notebook, scrolled to a cell) are the examples; `src/extensions/sql/renderer/sqlChatWidgets.tsx` and `src/extensions/notebooks/renderer/notebookCellWidget.tsx` are the cards.

A card that runs something of the extension's own does it through a channel of its main half (`api.ipc.handle`), which runs it where the agent's tool would (the open document in the window, else the stored one) and only as the card shows it: the Notebooks card sends the source it shows, and the cell does not run when it reads differently by then (`src/extensions/notebooks/main/chatCellHandlers.ts`).

**Side panels.** A panel sits to the right of the conversation of the full-window chat and stays while the user talks. Its button is in the chat header; one panel is open at a time:

```tsx
api.ai.chat.panels.add({
  id: 'my.lineage',
  title: 'Lineage',                                       // the tooltip of the button and the heading
  icon: AccountTreeIcon,
  when: (chat) => Boolean(chat.projectPath),
  Component: ({ projectPath, conversationId }) => <LineagePanel projectPath={projectPath} />,
});
```

The docked chat of a screen has no room for panels and does not show them.

Studio's own panel is **Preview** (`studio.preview`): empty until a card moves its result there with `useChatPreview` ("Show the result in the side panel"). A card of yours uses that panel; add a panel of your own for something that is not the result of one card.

**Speech.** `api.ai.speech` lets an extension listen and speak without holding a key: Studio has an AI provider do the work in the main process (the kind of a provider says it can, section 6.7).

```ts
const { transcribe, synthesize } = await api.ai.speech.capabilities();   // what the configured providers can do now
if (await api.ai.speech.requestMicrophone()) { /* record with MediaRecorder */ }
const words = await api.ai.speech.transcribe(recordingBlob, { language: 'en' });   // at most 25 MB
const audio = await api.ai.speech.synthesize('There are 42 orders.');              // at most 4 000 characters; a Blob to play
```

- `capabilities()` is false for both until the user has a provider whose kind has speech (of the ones Studio ships with: OpenAI). Ask again when a chat opens; the providers may have changed.
- `requestMicrophone()` asks the operating system (macOS shows its dialog the first time) and is false when the user has to allow the microphone in the system settings.
- The **Voice** extension (`src/extensions/voice/`) is built on this and on `api.ai.chat` alone: a microphone next to Send that is held down to talk (`input.addAction`), voice mode in the place of Send while the input is empty (`input.addAction` with `placement: 'send'`), Read aloud under an answer (`message.addAction`) and `/voice` (`commands.add`). Without a provider voice it reads with the voice of the operating system.

## 5. Libraries Studio shares with the UI half

These must be Studio's own copies; do **not** bundle them. Mark them as externals:

`react`, `react-dom`, `react/jsx-runtime`, `@mui/material`, `@mui/material/styles`, `@emotion/react`, `@emotion/styled`, `react-router-dom`, `react-query`, `monaco-editor`, `@rosetta/studio-api`

`@rosetta/studio-api` is Studio's API module. Besides the contract helpers (`Slot`, `useSlot`, `STUDIO_SLOTS`, `toDisposable`) it carries the pieces of Studio that extensions may use, listed in `src/extensionApi/studio/`:

| Area | Exports |
|---|---|
| Layout and dialogs | `AppLayout`, `Modal`, `ConfirmationModal`, `PushToCloudModal`, `UnsavedChangesDialog`, the settings-page building blocks (`SettingsStack`, `SettingsSection`, `SettingsRow`, `SettingsStatus`, ...) |
| Editor and tabs | `Editor`, `useTabs`, `useTerminalMinimize`, `useRefreshProjectFiles` |
| Project, settings, connections | `useGetSelectedProject`, `useGetSettings`, `useGetConnectionById`, `useSetConnectionEnvVariable`, `getConnectionUi`, `projectTypeOf`, `useAppContext`, `useSecureStorage` |
| Cloud runs and tasks | `useCloudRuns`, `useCloudRunActionId`, `useActiveCloudRun`, `useCloudActionStatus`, `useCloudActionLogs`, `usePipelineActionId`, `useTaskManager`, `useTaskChannel`, `useIsTaskTypeActive` |
| Services | `projectsServices`, `settingsServices`, `getFileContent`, `getFileStatus`, `isFileUnpushed`, `secureStorageService`, `materializeSnowflakeToken`, `client` (typed calls to Studio's main process), `QUERY_KEYS` |
| Paths | `path`, `splitSegments`, `toPosix`, `isInside` |
| AI chat | `useChatContext`, `toolCallLabel`, `ChatToolIcon`, `ChatToolCode`, `ChatToolDuration`, `fileReadToolDisplay`, `fileWriteToolDisplay`, `fileWriteToolChange`, `resolveProjectFileMutationPath`, `FileTypeBadge`, the cards (`ChatSqlCard`, `ChatCodeCard`, `ChatRunConfirmDialog`, `QueryResultTableView`, `useChatPreview`, `useOpenInIde`) (section 4.9) |
| Types | `Project`, `FileNode`, `SettingsType`, cloud action types, ... |

This list grows as more of Studio's own tools become extensions. Anything else your extension needs is bundled into it.

### The renderer file format

The renderer entry is one script in AMD shape:

```js
window.rosettaStudio.define('publisher.name', ['react', '@rosetta/studio-api'], (React, studio) => {
  return { activate(api) { /* ... */ } };
});
```

Studio loads the script from the extension folder, passes its own copies of the listed libraries, and calls `activate`. Nothing is evaluated from a string.

`examples/hello/renderer.js` is written by hand in this shape. For a real extension, let the bundler produce it:

**webpack**

```js
module.exports = {
  entry: './src/renderer.tsx',
  output: {
    filename: 'renderer.js',
    library: { type: 'amd', name: 'publisher.name', amdContainer: 'window.rosettaStudio' },
  },
  externals: [
    'react', 'react-dom', 'react/jsx-runtime', '@mui/material', '@mui/material/styles',
    '@emotion/react', '@emotion/styled', 'react-router-dom', 'react-query',
    'monaco-editor', '@rosetta/studio-api',
  ],
};
```

**rollup**

```js
export default {
  input: 'src/renderer.tsx',
  external: [/* the same list */],
  output: { file: 'renderer.js', format: 'amd', amd: { id: 'publisher.name', define: 'window.rosettaStudio.define' } },
};
```

## 6. The main half

Runs in Node inside Studio's main process. A CommonJS file:

```js
exports.activate = (api) => {
  api.ipc.handle('hello:greet', (_event, name) => `Hello, ${name}!`);
};
exports.deactivate = () => { /* stop what you started outside api */ };
```

| Call | Does |
|---|---|
| `api.ipc.handle(channel, handler)` | Answers `api.ipc.invoke(channel, ...)` from the UI half |
| `api.ipc.send(channel, payload, target?)` | Sends an event to the UI half (`api.ipc.on`) in every window, or one |
| `api.bridge.request(operation, payload, { target, timeoutMs })` | Asks the UI half for something only the open UI knows; it answers with `api.bridge.handle`. Goes to every window unless `target` is given. Rejects after 15 s by default if no window answers. Section 6.1 has the pattern. |
| `api.workspace.onDidSaveFile(listener)` | Runs after a project file was written |
| `api.windows.getMainWindow()` | Studio's main window, or null while it is not open |
| `api.connections.register(connection)` | Adds a database Studio can connect to (section 4.8) |
| `api.connections.onWillDelete(listener)` | Runs before a connection is deleted. Studio waits for it; a listener that throws stops the deletion and the user sees the message. A DuckLake instance comes as `ducklake-<id>`. |
| `api.ai.agents.add(scope, factory, options?)` | The AI agent of a screen's chat (section 6.1) |
| `api.ai.tools.add(toolset)` | Makes the extension's own tools for the assistant known to Studio (section 6.1) |
| `api.ai.agents.addFileContextEnhancer(enhancer)` | What the extension knows about the file the user has open, when it goes to an assistant as context (section 6.3) |
| `api.ai.projectAgent.addTools(toolset)` | Tools for the project agent (section 6.2) |
| `api.ai.projectAgent.setProfile(projectType, profile)` | The tools and instructions of the project agent in one kind of project (section 6.2) |
| `api.ai.skills.add(skill)` | Instructions the assistant loads only when a request calls for them (section 6.6) |
| `api.ai.commands.add(command)` | A slash command of the chat that sends a prompt (section 6.6) |
| `api.ai.attachments.add(handler)` | Reads a kind of file the user attaches to a message, as text (section 6.6) |
| `api.ai.mcp.addServer(serverId, server)` | An MCP server that is there while the extension is on (section 6.6) |
| `api.ai.providers.add(definition)` | A kind of AI provider: how its models are built, listed and tested (section 6.7) |
| `api.ai.mcp.setServerCommand(serverId, resolve)` | Says which program a local (stdio) MCP server is started with, in place of the command in its saved entry. `resolve` runs each time the server starts; undefined leaves the saved command. One extension per server. |
| `api.projectTypes.register(definition, main)` | A kind of project: what it does in the main process (section 6.5) |
| `api.factoryReset.addTargets(provider)` | Files and folders outside Studio's own folders that "Reset to factory settings" must delete too |
| `api.startup.addTask({ id, run })` | Work to do while Studio starts, behind the splash screen. `run({ setMessage })` can change the splash line. A task that throws is logged and Studio still starts. |
| `api.studio` | Studio's own backend pieces (below) |
| `api.storagePath` | A folder for the extension's own files |
| `api.extensions.getExports(id)` | What another extension's main `activate` returned |
| `api.log` | Console output tagged with the extension id |

The types are in `src/extensionApi/main.ts`.

**Channel names are global.** Prefix them with your extension's name (`hello:greet`). Registering a channel that already exists fails the activation.

`deactivate` runs when the extension is disabled or uninstalled, and when Studio quits (Studio waits for it).

**Studio's own backend pieces: `api.studio`.** Everything the extensions that ship with Studio are built from is handed to every extension:

```js
exports.activate = (api) => {
  const { ConnectorsService, ToolLoopAgent, tool, z, createStudioSqlTools, composeAgentRuntime } = api.studio;
  // ...
};
```

| Group | Pieces |
|---|---|
| Agents | `ToolLoopAgent`, `tool`, `stepCountIs`, `z` (Studio's copies of the AI SDK and zod: use these, not your own bundled copies), `composeAgentRuntime`, `AgentService` (the context of a running chat), `TerminalConfirmGate`, `truncateToolResult`, `isToolEnabled` |
| Tool sets for an agent | `createStudioSqlTools`, `createSqlResultInspectorTools`, `createStudioDuckLakeTools`, `createStudioCloudTools`, `createStudioConnectionsTools`, `createFilesystemTools`. The dbt tools of a project come from the dbt extension (section 6.4). |
| Connections and data | `ConnectorsService`, `DuckLakeService`, `getConnector`, `agentHintFor`, `databaseStore` (database.json), `MainDatabaseService` (SQLite), `onWillDeleteConnection` |
| Databases as dbt sees them | `getDbtConnector`, `requireDbtConnector`, `dbtConnectorForAdapter`: the part of a connection that writes and reads its entry in a project's profiles.yml and gives its JDBC URL and `main.conf` entry, for Studio's own databases and those an extension declared dbt support for |
| Databases as the Rosetta CLI reaches them | `rosettaSupportOf(connection)` (whether it can, and why not), `rosettaConfEntryOf(connection, entryName, { secretFile })` (the connection's entry in a CLI `main.conf`; secrets are `${db-<field>-<connection name>}` references or files, never values) and `rosettaEnvironmentOf(connection, entry)` (what the CLI needs in its environment to read that entry, from the keystore and the connection's settings). For every saved connection, also the ones dbt cannot use (MySQL, Oracle, Spanner, SQLite) |
| Project files | `createNewFolder` |
| Settings, installs, processes | `SettingsService`, `ProjectsService`, `TaskManagerService`, `PythonRuntimesService`, `runInstallTask`, `ProcessAdapter`, `broadcastToRenderers`, `emitFileDidSave` |
| Helpers | `toDisposable`, `extensionIdOf`, `DEFAULT_SECRETS` |

The list is `src/extensionApi/studioMain/index.ts` plus `src/extensionApi/shared.ts`. Extensions that ship with Studio import the same files from `src/extensionApi/studioMain/` at build time; `tests/unit/extensionHost/apiParity.test.ts` fails when a file of that folder is not in the list, so an internal extension cannot use something an installed one does not get. The same test guards the UI side (`src/extensionApi/studio/` and `@rosetta/studio-api`).

`src/extensions/pipeline/main/index.ts` is a complete main half: backend handlers, a start-up task, and stopping a child process in `deactivate`.

### 6.1 The AI agent of a screen

Everything about the assistant is under `api.ai`. (Until Studio 2.0 these calls were `api.agents`, `api.projectAgent` and `api.mcp`; those names are gone.)

A screen that opens the assistant gives its chat a `scope` (the SQL Editor uses `sql`). The extension that owns the screen says which agent answers there:

```ts
api.ai.agents.add('sql', (base, context) => createSqlAgent(base, {
  connectionMeta: context.connectionMeta,
  enabledTools: context.enabledTools,
  skills: context.skills,
  conversationId: context.conversationId,
  toolMode: context.toolMode,
}));
```

- `base` is what Studio gives every agent: the model the user chose, the MCP tools, the skills, the step limit and the step hooks.
- `context` is the run: `conversationId`, `toolMode` (`chat` is Ask, read-only; `agent` is Code), `connectionMeta` and `connectionId`, `notebookId`, `pageId`, `enabledTools` (the project tools the user allows, without the ones that write), `disabledTools`, `skills`.
- The factory returns the agent (Studio's own are `ToolLoopAgent`s from the `ai` package, put together with `composeAgentRuntime`).
- `options.emptyAnswerFallback(toolCalls)` may return what to say when the model ends a run without writing anything; null leaves Studio's general message.

One agent per scope. `project` is Studio's own. While the extension is off, the chat of its screen cannot run.

**The extension's own tools.** The tools an extension wrote for its screen (the cells of the open notebook, the SQL in the open editor) are declared once as a toolset and registered, so Studio knows their names and which of them only read, and can give them to its other agents too:

```ts
export const sqlEditorToolset = {
  id: 'sql.editor',                                  // prefixed with the extension's name
  title: 'SQL Editor',                               // what the chat calls it: "Using SQL Editor"
  description: 'Read and replace the SQL in the SQL Editor tab the user has open.',
  tools: [
    { name: 'studio_monaco_read', description: 'Read the SQL in the open SQL Editor tab', readOnly: true },
    { name: 'studio_monaco_update', description: 'Replace the SQL in the open SQL Editor tab with corrected SQL', readOnly: false },
  ],
  createTools: ({ conversationId, connectionId }) => createStudioMonacoTools(conversationId, { connectionId }),
};

api.ai.tools.add(sqlEditorToolset);
```

`title` is the name of the set for the user, a word or two. The chat shows it when the model switches the set on ("Using SQL Editor"); without it the chat makes a name from the first part of the id (`notebooks.cells` becomes "Notebooks").

`description` is one line that says what the set is for. An agent with many toolsets (the full-window chat) does not give the model all tools at once: it lists each set with this line, and the model switches a set on with `useTools` when a request needs it. Without a description the set is listed with the descriptions of its tools.

`tools` names every tool `createTools` can return. `createTools` gets the run (the conversation and what its screen has open: `connectionId`, `notebookId`, `pageId`, each possibly missing) and may be async. An id or a tool name that is already taken is refused. The extension's own agent builds its tools from the same object (`await sqlEditorToolset.createTools({ conversationId })`).

**Tools do not need their screen.** A tool can be called from a chat that is not on the extension's screen, so it must not assume its screen is open:

- It takes the ids of what it works on as optional inputs (`connectionId`, `notebookId`, `pageId`), and falls back to what `createTools` was given, then to the chat (`AgentService.getAgentContext(conversationId)`). With none of them it returns an error that names the id it needs.
- It works on the open document when the document is open in the window of the chat, because that holds what the user sees, unsaved changes included. Otherwise it does the same thing in the main half, on the stored document. Only a tool about something that exists nowhere but in the window (the text in an editor that is not saved anywhere) may answer "open it first".
- It does not check which screen the chat is on.

**Reaching the open document: `api.bridge`.** This is the one way from a tool to the window. The UI half registers one handler in `activate`, which answers for the documents that are mounted and says at once when the one asked for is not:

```ts
// UI half
const openEditors = new Map<string, EditorHandlers>();          // mounted editors, by connection
export const registerSqlEditorBridge = (connectionId, handlers) => {
  openEditors.set(connectionId, handlers);
  return () => { if (openEditors.get(connectionId) === handlers) openEditors.delete(connectionId); };
};

api.bridge.handle('editor', async ({ op, connectionId, args }) => {
  const editor = openEditors.get(connectionId);
  if (!editor) return { open: false };                           // at once: main does not wait for a time-out
  if (op === 'read') return { open: true, data: { content: editor.getContent() } };
  editor.setContent(args.content);
  return { open: true, data: { applied: true } };
});
```

```ts
// main half
const target = AgentService.getAgentContext(conversationId)?.event.sender;   // the window of the chat
const answer = await api.bridge.request('editor', { op: 'read', connectionId }, { target });
if (!answer.open) { /* work on the stored document, or say that it must be open */ }
```

The handler is registered once, not per mounted component: a component only adds itself to the extension's own map while it is mounted (a `useEffect`). A handler that throws fails the request in the main half with its message. `timeoutMs` (default 15 s) is for a window that never answers; raise it for a request that waits for work in the window, such as running the queries of a page. Requests that still wait when the extension is switched off, or when Studio is factory reset, are failed by Studio. Do not build request/response channel pairs of your own for this.

**Ask mode.** In Ask mode an agent must not change anything. `composeAgentRuntime` does that part when it is told which tools only read:

```ts
const runtime = composeAgentRuntime(base, instructions, tools, {
  toolMode: context.toolMode,                        // `chat` is Ask
  readOnlyTools: [...readOnlyToolNames(sqlEditorToolset), 'studio_sql_schema_extract', 'readFile'],
  codeModeFor: 'execute queries or modify the editor',
});
return new ToolLoopAgent({ model: base.model, ...runtime, stopWhen: stepCountIs(base.maxSteps), prepareStep: base.prepareStep });
```

In Ask mode every tool of `tools` that is not in `readOnlyTools` is replaced by a stand-in: the model can still call it and is told at once that the user has to switch to Code mode to `codeModeFor`. In Code mode, and without the fourth argument, the tools are given as they are. The MCP tools, `loadSkill` and the memory tools Studio adds are never replaced.

Shared tool sets an agent can use are in `api.studio` (section 6): connection SQL tools, DuckLake, cloud storage, connections, and the file tools of a linked project. The dbt tools of a linked dbt project come from the dbt extension: `api.extensions.getExports('rosetta.dbt')?.createAgentTools(projectPath)` (section 6.4). Build the agent with `api.studio.ToolLoopAgent` and `api.studio.tool`.

**Running SQL.** `studio_sql_query` and `studio_ducklake_query` (from `createStudioSqlTools` / `createStudioDuckLakeTools`) take an optional `connectionId` / `instanceId`. When the SQL Editor has the connection open in the window of the chat, the statement is appended to the editor and runs there, and `studio_sql_get_agent_run_result` reads the outcome. Otherwise the tool runs the statement on the connection itself and returns the first rows. Statements that change data ask the user first in both cases.

**Asking the user first.** A tool that runs a command, changes data or installs something asks with `TerminalConfirmGate.request({ event, conversationId, toolName, command, cwd, allowScope? })` and goes on only when it resolves `true`. The chat shows what is about to run with Deny, Allow once and Allow for this chat. "Allow for this chat" covers later requests with the same `allowScope` in the same conversation until Studio is restarted; without an `allowScope` that is the same tool on the same `cwd` (name the connection, project or notebook there). Give an `allowScope` of your own when one answer should cover more or less than that, and say in the `command` text what it covers. With the conversation in Autopilot mode (picked next to Ask and Code, saved with the conversation) nothing is asked: every request resolves `true` at once, also the ones that were waiting. So keep the check a call to the gate; do not build a prompt of your own that Autopilot would not know of.

`src/extensions/sql/main/index.ts` (agent, editor bridge), `src/extensions/analytics/main/index.ts` (agent, page bridge) and `src/extensions/notebooks/main/index.ts` (agent, notebook bridges, the empty-answer text, `onWillDelete`) are the examples.

### 6.2 Tools for the project agent

The assistant of the project screen is Studio's. An extension adds tools to it:

```ts
api.ai.projectAgent.addTools({
  id: 'pipeline',
  tools: [
    { name: 'studio_pipeline_list', description: 'List pipeline YAML files in the active project', readOnly: true },
    { name: 'studio_pipeline_update', description: 'Update an existing validated pipeline ...', readOnly: false },
  ],
  createTools: (projectPath) => createStudioPipelineTools(projectPath),
  promptSection: '### Pipeline Authoring Tools\n- studio_pipeline_list: ...\n\nAlways list before selecting a pipeline. ...',
  context: { tag: 'pipeline_authoring_context', build: (projectPath, project) => buildProjectPipelineContext(projectPath, project) },
  guardWrite: (projectPath, filePath) => (isPipelineFile(projectPath, filePath) ? 'Pipeline files must be written with the pipeline tools.' : null),
});
```

| Field | What Studio does with it |
|---|---|
| `projectTypes` | The kinds of project the toolset is for (`['dbt']`). In another kind of project its tools, text and context are left out. Without it the toolset is for every project. |
| `tools` | Names and one-line descriptions. A `readOnly` tool is offered in Ask mode and listed there; one that changes something is left out in Ask mode. They also show in the tool list of AI settings (`listDescription` if given). |
| `createTools(projectPath)` | The tools themselves, keyed by name, built for every run. |
| `promptSection` | A section of the tool list in the Code-mode instructions of dbt projects. |
| `relatedTools` | Tools of Studio the section tells the agent to use; listed after yours for projects without dbt. |
| `context` | A block of text built for every run and put into the instructions inside `<tag>...</tag>`. |
| `guardWrite(projectPath, filePath)` | A message when the general file tools (`writeFile`, `writeDbtModel`) must not write that file because it belongs to your tools; null lets them. |

The text goes into fixed places of the agent's instructions, so with one toolset the instructions read as if the tools were built in. A tool name that is already taken is refused. `src/extensions/pipeline/main/pipelineToolset.ts` is the example.

How the chat shows the calls of these tools (the line "Read pipeline", the result box, the file under "Files With Changes") comes from the UI half of the same extension: `api.ai.chat.renderers.addToolCall` (section 4.9). A tool without a renderer gets the general display.

**The profile of a project type.** What the project agent is in one kind of project comes from the extension that owns that kind: the dbt extension sets the profile of dbt projects.

```ts
api.ai.projectAgent.setProfile('dbt', {
  tools: [{ name: 'readDbtModel', description: '...', readOnly: true }, /* ... */],
  createTools: ({ projectPath, conversationId, mainWindow, onFileWritten }) => ({ /* keyed by name */ }),
  createUnboundTools: () => ({ /* when no project is open */ }),
  toolAliases: { runDbtCommand: 'studio_cli_run_dbt' },
  readOnlyToolNames: ['readDbtModel', 'listDbtModels', 'getDbtLogs'],
  buildInstructions: (context) => `You are ... ${context.connectionBlock} ...`,
});
```

`buildInstructions` returns the whole instructions text. `context` carries the pieces Studio builds for every project, already formatted: the connection, the session context, the project's own instructions file, the context blocks and tool-list sections of the toolsets, the skills and the MCP tool list, plus `mode` (`ask` or `code`). One profile per project type. A project type without a profile gets Studio's general instructions and the file tools; a dbt project whose profile is missing (the dbt extension is not running) is told that dbt tools are not available. `src/extensions/dbt/main/agent/dbtAgentProfile.ts` is the example.

### 6.3 The open file as context

When the file the user has open goes to an assistant, an extension can say what it is:

```ts
api.ai.agents.addFileContextEnhancer(async ({ filePath, content, projectPath }) => {
  if (!filePath.endsWith('.job.yml')) return undefined;   // not mine
  return {
    fileType: 'job',
    context: { type: 'job', summary: 'Job "nightly" with 3 steps', dependencies: ['load', 'build'], metadata: {} },
    notes: ['Has a schedule'],
  };
});
```

The first enhancer that returns something is used. `summary`, `dependencies` and `notes` are shown to the assistant above the file's content; `fileType` and `context` also go to the window with the context item. The dbt extension's is `src/extensions/dbt/main/selectedFileContext.ts`.

### 6.4 Asking the dbt and Rosetta CLI extensions

dbt and the Rosetta CLI ship with Studio as extensions that are always on. What they offer other extensions is a typed contract in `src/extensionApi/dbt.ts` and `src/extensionApi/rosettaCli.ts`:

```ts
// main half
const dbt = api.extensions.getExports('rosetta.dbt');          // DbtMainExports | undefined
const runtime = await dbt?.getRuntime();
// { installed, engine: 'v1' | 'v2' | null, version, executablePath }

await dbt?.getInstalledPackages();          // { 'dbt-core': '1.10.4', 'dbt-postgres': '1.9.0' }
await dbt?.getAdapterSupport('postgres');   // { adapter, displayName, status, canExecute, notes }
await dbt?.getConnectionSupport('clickhouse');
// { declared, usable, adapterType, adapterPackage, installedPackageVersion, notes }
await dbt?.getProjectAdapterSupport(projectPath);
dbt?.createAgentTools(projectPath);         // the dbt tools of a project, for an agent
await dbt?.getProfileEnvVars(projectPath);  // [{ name }]: the env vars the project's profiles.yml reads
dbt?.addProjectParticipant(participant);    // keep a file of your own in dbt projects (below)

const rosetta = api.extensions.getExports('rosetta.rosetta-cli');
await rosetta?.getRuntime();                // { installed, version, executablePath }
await rosetta?.getCapabilities();           // what the installed CLI says it can do, or null (below)
rosetta?.onDidChangeRuntime(() => {});      // a CLI version was installed or removed; returns the function that stops listening
const run = await rosetta?.run(['extract', '-s', 'source'], { cwd, env, onLine: (line, stream) => {} });
await run?.result;                          // { code, stopped, error? }; run.stop() ends it

// UI half
const runtime = api.extensions.getExports('rosetta.dbt')?.useRuntime();   // a React hook
```

The two dbt engines take the same commands but differ in what they can connect to. `v1` is dbt Core on Python: an adapter is a Python package installed next to it, so any database with such a package can be used. `v2` is the Rust engine: its adapters are built in and cannot be added to. That is what `getAdapterSupport` answers: on `v1` an adapter is `supported` (check `getInstalledPackages` for its package), on `v2` only the built-in ones are and the rest are `unsupported` with `canExecute: false`.

**What the installed Rosetta CLI can do.** `getCapabilities()` is the answer of `rosetta capabilities`, the CLI's own description of itself: its version and commands, the options it has (`features.transferProgressJson`, `features.applySafeMode`, ...), per kind of database what is there for it (`databases.postgres.apply`, `translatesTo`), and the pairs of databases it can copy data between (`transfer.pairs`, each with `verified`). The type is `RosettaCliCapabilities` in `src/extensionApi/rosettaCli.ts`; the CLI documents the format in its `docs/markdowns/capabilities.md` and only ever adds to it. It is null without a CLI and for a CLI older than 3.0.0, which has no such command: an extension that needs a feature of the CLI shows it only when the answer says so, and does not compare version numbers. The CLI is asked once per installed binary; `onDidChangeRuntime` says when to ask again. The Transfer extension is built on these three calls (section 7).

`run(args, options)` starts the installed CLI in `options.cwd` (the folder with its `main.conf`) with `options.env` added to Studio's environment, and hands every line it prints to `onLine`. It rejects when no CLI is installed.

- Ask when the answer is needed (inside a handler, a tool or a component), not at the top of `activate`, unless the manifest lists `rosetta.dbt` in `extensionDependencies`: without that the dbt extension may start after yours.
- `getExports` returns undefined while the extension is not running (it failed to start). Code that can do without dbt checks for that and carries on. An extension that cannot do without it lists it in `extensionDependencies`; Studio then does not start that extension without dbt.
- `apiVersion` is raised when something is removed or changes meaning. Additions keep the number.
- An extension reads these through `getExports` only; it does not import the files of another extension (lint enforces it for the ones that ship with Studio).

**Keeping a file of your own in dbt projects.** The dbt extension writes `profiles.yml`; an extension whose tool needs its own file about the project's connection takes part in the same steps with `addProjectParticipant`. Every step is optional:

```ts
api.subscriptions.push(
  dbt.addProjectParticipant({
    scaffold: async ({ projectPath, name }) => {},            // a new dbt project's files are being written
    connectionChanged: async (project, connection) => {},     // the project's connection was set or replaced, after profiles.yml was written
    readProjectFiles: async (projectPath) => ({}),            // extra fields of the project, read from its files
    connectionEdited: async (project, connection) => [],      // the saved connection was edited; one line per problem, for the user
    prepareImported: async ({ projectPath, name }) => {},     // a cloned or imported project is about to be saved
  }),
);
```

Participants run one after the other, in the order they were added, after the dbt extension's own step. An extension that does this lists `rosetta.dbt` in `extensionDependencies`. The Rosetta CLI extension keeps `rosetta/main.conf` this way: `src/extensions/rosetta-cli/main/project/mainConfParticipant.ts`.

`src/extensions/dbt-charts/main/dbtApi.ts` (which dbt to run `dbt parse` with), `src/extensions/sql/main/dbtTools.ts` (the dbt tools of a linked project) and `src/extensions/pipeline/main/studioTools.ts` (where dbt and the Rosetta CLI are, for the local runner) are the examples.

### 6.5 A kind of project

A project has a type, which decides what Studio creates in its folder, which connections it accepts and what the project screen shows. Analytics projects are Studio's own; dbt projects are the dbt extension's. An extension adds a type with the same `definition` in both halves:

```ts
// shared by both halves
export const jobsProjectType = {
  id: 'jobs',
  order: 300,                              // place in the New Project wizard; dbt 100, Analytics 1000
  label: 'jobs project', title: 'Jobs Project',
  description: 'Schedule and run jobs.',
  capabilities: { dbt: false, rosettaLayers: false, lineage: false, runHistory: false, pipelines: true, datalakeAsInstance: true },
  acceptsConnection: (connectionType) => true,
  templateItems: [{ id: 'readme', label: 'README', description: 'README.md', defaultOn: true }],
};

// main half
api.projectTypes.register(jobsProjectType, {
  scaffold: async ({ projectPath, name, include, connectionId }) => { /* write the new project's files */ },
  onConnectionChanged: async (project) => { /* the project connection was set or changed */ },
  readConnectionFiles: async (project) => ({}),          // extra fields read from the project's own files
  detectRoot: async (folder) => null,                    // the project root when a cloned or imported folder is one of these

  // Optional: a type that keeps files of its own about the project
  onConnectionEdited: async (project, connection) => ({ success: true, errors: [] }),   // the saved connection was edited
  findInArchive: async (extractedFolder) => null,        // the project root inside an unpacked ZIP or TAR
  readCloned: async (folder) => null,                    // { root, connectionInput?, fields? } of a cloned repository
  nameForClone: async (projectPath, repositoryName) => undefined,   // the name of a cloned project, if not the repository's
  inspectImported: async (projectPath) => ({ errors: [] }),         // refuse an imported folder, or name it
  prepareImported: async (imported) => {},               // { projectPath, name, source: 'clone' | 'folder', hasConnection }, before it is saved
  finishImported: async (imported) => {},                // the same, after it was saved
});

// UI half
api.projectTypes.register(jobsProjectType, {
  Icon: JobsIcon,                                        // receives { size }
});
```

- An id that is already taken is refused. Register in both halves, or the type is only half there.
- On clone and import the types are asked in the order they were added; the first whose `detectRoot` finds a root wins, and Analytics takes whatever is left.
- A project whose type is not known right now (its extension is switched off or did not start) still opens: it is shown as a plain folder of files, with the Analytics icon and none of what its own type adds, and nothing is read from or written to its config files. Its stored type is kept, so it is itself again once the extension is back.
- A project saved before project types existed has no type and is a dbt project.
- Studio keeps nothing about a connection in a project's folder itself. `onConnectionChanged` runs when a project gets a connection or another one; `onConnectionEdited` runs for every project that uses a saved connection when that connection is edited, and its `errors` are shown to the user. A connection is refused for a project when the type's `acceptsConnection` says no.
- `readCloned` is asked of every type after a clone, in the order they were added; the first that returns something decides where the project is. Its `connectionInput` is saved as a connection, and its `fields` go to the window with the result of the clone.

`src/extensions/dbt/shared/dbtProjectType.ts`, `main/dbtProjectTypeMain.ts` and `renderer/dbtProjectTypeUi.tsx` are the example.

### 6.6 Skills, slash commands, attachments and MCP servers

These four add to every assistant of Studio at once (the project chat and the chats of the screens), not to one agent. Each is there while the extension is on.

**Skills.** A skill is a name, one line that says when it helps, and instructions. The assistant is told only the name and the line; it loads the instructions with the `loadSkill` tool when a request calls for them, so a skill costs almost nothing until it is used. `loadSkill` also names the files that come with the skill (those of its folder, or `files`); the assistant reads one with `readSkillFile` when the instructions refer to it. Keep `SKILL.md` short and put long reference material into such files.

```ts
api.ai.skills.add({
  name: 'acme-incremental-models',                 // lowercase letters, digits, dashes
  description: 'How to build and debug incremental models on Acme',
  scopes: ['project', 'sql'],                      // without it: every chat
  directory: path.join(api.extension.location!, 'skills', 'incremental'),   // a folder with SKILL.md and the files it refers to
});

api.ai.skills.add({
  name: 'acme-naming',
  description: 'The naming rules of Acme projects',
  content: () => fs.promises.readFile(rulesFile, 'utf-8'),   // or the text itself
  files: { 'examples.md': () => fs.promises.readFile(examplesFile, 'utf-8') },
});
```

- Give `directory` (a folder that holds `SKILL.md`; frontmatter is left out of what the model gets) or `content` (a string, or a function that returns it when the skill is loaded). `api.extension.location` is the folder of an installed extension; an internal extension has no folder and gives `content`.
- A skill of the user with the same name (Settings > AI > Skills) is used in place of the extension's. A name another extension took is refused.
- The skills of extensions are listed under Settings > AI > Skills, "From extensions"; the user cannot edit or delete them there.
- Every skill is also a slash command: `/acme-naming check this model` asks the assistant to load the skill and adds what was typed after it.

**Slash commands that send a prompt.** `/name some text` in the message input sends what `prompt` returns, in place of what was typed:

```ts
api.ai.commands.add({
  name: 'explain',                                 // lowercase letters, digits, - _ :
  description: 'Explains the query step by step',  // the line in the menu on "/"
  argumentHint: '[what to focus on]',
  scopes: ['sql'],                                 // without it: every chat
  prompt: (args, { connectionId }) =>
    `Explain the query in the editor step by step.${args ? ` Focus on ${args}.` : ''}`,
});
```

- `prompt` gets what was typed after the name and the chat it was typed in (`scope`, `conversationId`, `projectPath`, `connectionId`, `notebookId`, `pageId`), and may be async. Returning an empty text fails the command with a message to the user.
- The menu also lists every skill (`/skill-name`) and every prompt of a connected MCP server (`/server:prompt`; what is typed after it fills the prompt's arguments, as `name=value` pairs or as its first argument). When names clash the first one counts: an extension's command, then a skill, then an MCP prompt.
- A command that does something in the window instead (no prompt) is added from the UI half: `api.ai.chat.commands.add` (section 4.9).

**Attachments.** A handler lets the user attach a kind of file to a message ("+" > "Attach file" appears once one handler is there) and turns the picked file into text:

```ts
api.ai.attachments.add({
  id: 'acme.pdf',
  label: 'PDF documents',                          // the name of the kind in the file dialog
  extensions: ['pdf'],                             // lowercase, without the dot
  read: async ({ path: filePath, name, size }, { scope, conversationId }) => {
    const { text, pages } = await extractPdfText(filePath);
    return { text, description: `${pages} pages` };
  },
});
```

- `read` returns `{ text, description? }`. Throw with a message the user can act on ("the PDF is password protected"); it is shown as it is. A file without text is refused by Studio.
- Studio opens the dialog, refuses files over 50 MB, and keeps at most 1 000 000 characters of a file's text and at most 5 files per message. The first handler registered for a file extension reads those files; `scopes` limits a handler to some chats.
- The text is kept with the user's message. The message itself carries only the first 12 000 characters of each attachment; the assistant reads the rest in parts with the `readAttachment` tool, which every agent gets as soon as the conversation has an attachment. A long document therefore does not fill the context on every turn.

**MCP servers.** `api.ai.mcp.addServer` adds a server to the ones under Settings > AI > MCP Servers:

```ts
api.ai.mcp.addServer('acme.docs', {
  name: 'Acme docs',
  description: 'Search the Acme documentation',
  disabled: false,
  transport: 'http',                               // or 'stdio' with command and args
  url: 'https://docs.acme.example/mcp',
});
```

- The entry has the shape of a server in `mcp.config.json`. It is listed like one of Studio's own servers: the user can connect it and switch it off, not edit or remove it. It is never written into the user's file; only that the user switched it off is kept there, also while the extension is off.
- An id that Studio or another extension uses is refused. When the extension is switched off, the server is disconnected and leaves the list.
- Its tools reach every agent like those of any connected MCP server, and its prompts show as slash commands.

**The tool switches.** Every tool of a toolset (`api.ai.tools.add`, `api.ai.projectAgent.addTools`, a project type's profile) is listed under Settings > AI > Tools with its `listDescription` (or `description`). A tool the user switches off there is given to no agent: `composeAgentRuntime` leaves it out, so an agent built with it needs no check of its own.

### 6.7 AI providers

A kind of AI provider (OpenAI, Ollama, a company gateway) is added in two parts with the same `type`: the main half says how its models are reached, the UI half how it shows. Studio keeps everything else: the provider rows, which one is active, the API key in the system keystore, the Test Connection run and the model picker of the chat. Studio's own seven kinds are added the same way, by the AI Providers extension (section 7).

```ts
// main half
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';

const acme = (apiKey: string) =>
  createOpenAICompatible({ name: 'acme', baseURL: 'https://ai.acme.example/v1', apiKey });
const MODELS = [{ id: 'acme-large', name: 'Acme Large', supportsStreaming: true }];

api.ai.providers.add({
  type: 'acme',                                    // the `type` of the saved providers it serves
  requiresApiKey: () => true,
  defaultModel: () => 'acme-large',                // when neither the request nor the saved settings name a model
  createModel: async ({ getApiKey, modelId }) => { // the model of a run, for a saved provider
    const apiKey = await getApiKey();
    if (!apiKey) throw new Error('No API key configured for acme provider');
    return acme(apiKey)(modelId);
  },
  listModels: async () => MODELS,                  // the models to offer
  prepareTest: async ({ getApiKey }) => {          // Test Connection in the dialog, before anything is saved
    const apiKey = await getApiKey();
    if (!apiKey) return { error: 'An API key is needed to test Acme' };
    return { model: acme(apiKey)('acme-large'), models: MODELS };
  },
});
```

- Every function gets `{ providerId?, config, getApiKey }`. `config` is the saved settings (`baseUrl`, `model`, whatever your dialog part saved) and never holds the key. `getApiKey()` reads the keystore for a saved provider and gives the typed key while the dialog tests one that is not saved yet; it reads once, and only when you call it.
- `createModel` returns a model of the AI SDK (`ai`, version 6). The SDK package of your provider (`@ai-sdk/openai-compatible` above) is bundled into your extension.
- `prepareTest` answers the model Studio sends its test prompt to and the models to list, or `{ error }` with the reason nothing can be tried. `probe` is for a server that counts as connected when it answers at all: it is asked when the test prompt failed.
- Optional: `effort`, for models that can be told how hard to think: `{ levelsOf: (modelId) => ['low', 'medium', 'high'], providerOptions: (modelId, level) => ({ acme: { reasoningEffort: level } }) }`. `levelsOf` answers the levels of a model, lowest first, and `[]` for a model without them; the model picker of the AI workbench offers them, and the level the user picked is sent with every call of the run as the provider options you return. A level the model of a run does not have is left out.
- Optional: `completionModel` (the model of one-shot completions), `fetchContextWindows` (read when the provider becomes the active one) and `contextWindowOf` (the context window of a model you built, when Studio's table does not know it), `clearsEmptyApiKey` (saving an empty key removes the stored one).
- A provider that keeps something else than an API key (a sign-in) gives `prepareSave`: it turns what the dialog sent into the settings that are saved, and its `afterCreate(providerId)` runs once the row exists. Keep the secret yourself; such a kind gets no API key handling. `src/extensions/ai-providers/main/providers/chatgpt.ts` is the example.
- One definition per `type`; a second one is refused. A saved provider whose kind is not there (its extension is off) stays in the list and fails with "The AI provider acme is not available: its extension is switched off."

```ts
// UI half
api.ai.providers.add({
  type: 'acme',
  label: 'Acme AI',                                // in the Provider Type list and on the card
  order: 800,                                      // place in the Provider Type list; Studio's own use 100 to 700
  icon: acmeIcon,                                  // an image URL; `monochromeIcon: false` keeps its colours in dark mode
  apiKey: { required: true, label: 'Acme API Key', placeholder: 'acme-...' },
  baseUrl: { placeholder: 'https://ai.acme.example/v1', helperText: 'Leave empty for the default' },
  testRequirement: 'Enter Acme API key to test',   // under a Test Connection button that cannot be used yet
});
```

- `apiKey` and `baseUrl` are the two fields the dialog draws for you; leave one out and the field is not shown. `Info` is a component under the fields (a hint how to start a local server).
- `FormSection` is for a kind with a part of its own in place of the fields (a sign-in). It gets `{ selected, provider, savedConfig, disabled, onChange }` and reports `{ ready, config, credentials, models }`: Save waits for `ready`, `config` is saved (and passes through `prepareSave`), `credentials` go to `prepareTest`. A kind with a `FormSection` keeps its type when a provider is edited.
- `card` adds to the provider's card under Settings > AI: `detail(config)` a line (the account), `activationBlocked(config)` a reason the provider cannot be made active, `Actions` buttons.
- `errors` are failures of this kind the chat shows in its own words: `parse(raw)` answers `{ title, body }` for an error text it knows, `severity` the colour, `Action` a button under it. `src/extensions/ai-providers/renderer/chatgpt/chatgptErrors.tsx` is the example.

**Speech.** A kind of provider that can listen or speak says so in the same definition, and `api.ai.speech` (section 4.9) becomes available to every extension:

```ts
api.ai.providers.add({
  type: 'acme',
  // ...
  speech: {
    transcribe: async ({ getApiKey }, { data, mimeType, language }) => acmeTranscribe(await getApiKey(), data, mimeType, language),   // the words
    synthesize: async ({ getApiKey }, { text }) => ({ data: await acmeSpeak(await getApiKey(), text), mimeType: 'audio/mpeg' }),
  },
});
```

Both are optional. Studio uses the active provider when its kind has the capability that is asked for, otherwise the first saved provider whose kind has it, and checks the sizes (25 MB of audio, 4 000 characters of text) before it calls. Throw in words for the user. `src/extensions/ai-providers/main/providers/openaiSpeech.ts` is the example.

### 6.8 The full-window chat

The chat of the AI workbench has the scope `studio` and Studio's own agent. That agent is given everything: Studio's tools (projects: list, create, select; connections, SQL, DuckLake, cloud storage), the file tools and the project tools of the project of the conversation (its type's profile, `api.ai.projectAgent.addTools`), every toolset registered with `api.ai.tools.add`, and the tools of the connected MCP servers. Nothing has to be registered a second time for it.

The project of a conversation is the one it was started in, whatever is selected by the time a message arrives. A conversation started in Recents or in a section has no project of its own until the assistant creates or selects one for it; until then, and when its project was deleted, it works on the project selected in Studio, which can change between messages.

To keep that from filling the context, the model is not shown all of them. It always has a small core (the lists of projects and connections, reading files of the project of the conversation, skills, attachments, the memory) and an index of the rest as toolsets, one line each:

```
- notebooks.cells: Work on SQL and Python notebooks: list them, create a Python notebook, read, add, change and run cells, ... Tools: notebooks_list, notebooks_create, notebooks_get_state, ...
- mcp.github: GitHub: Issues and pull requests Tools: gh_search, ...
```

It switches a set on with the `useTools` tool when a request needs it; the tools of the set can be called from the next step on and stay on for the conversation. What this asks of an extension:

- Give a toolset a `description`: the one line the model decides with. Without it the line is put together from the descriptions of the tools.
- Give it a `title`: the chat shows the switch as "Using <title>", not the id. An MCP server's set is called by the server's name.
- Give its tools a renderer, and the ones that write or run something a card (section 4.9): this chat has no screen that shows what a tool did.
- The tools of a toolset must work without their screen being open (section 6.1): they are called from a chat that has no screen. Take the ids (`connectionId`, `notebookId`, `pageId`) as input, and reach an open document with `api.bridge` only when there is one.
- An MCP server is one set, `mcp.<server id>`, described by its `name` and `description`.
- A tool the user switched off under Settings > AI > Tools is left out here too, and Ask mode replaces every tool that is not `readOnly` by a stand-in, as in every agent.

The file tools and the project tools of an answer are built for the project the conversation has when the message arrives. When the assistant creates or selects a project (`studio_projects_create`, `studio_projects_select`), the window switches at once, the conversation moves to that project, and those tools work on it from the user's next message.

The scope `studio` cannot be given another agent with `api.ai.agents.add`. Skills, slash commands and attachment handlers registered without `scopes` are there in this chat like in any other; name `studio` in `scopes` to limit one to it.

## 7. Internal extensions

The tools that ship with Studio as extensions live in `src/extensions/<name>/` and are compiled into the app. They use the same `activate(api)` and the same API, and are listed in `src/extensionHost/main/builtinExtensions.main.ts` and `src/extensionHost/renderer/builtinExtensions.renderer.ts`.

Lint enforces the boundary:

- A file under `src/extensions/` imports only from `src/extensionApi/`, its own extension folder and npm packages.
- Nothing outside `src/extensions/` imports from it, except those two list files.

If an internal extension needs something from Studio, it is exported through `src/extensionApi/`, which makes it available to installed extensions as well.

The **SQL Editor** (`src/extensions/sql/`) is the second: a sidebar entry, a screen with the assistant button, a Home card, and in its main half the saved queries and the AI agent of the SQL Editor screen.

**Analytics** (`src/extensions/analytics/`) is the third: a sidebar entry under Notebooks, a screen with the assistant button, its own connection picker and a side panel with Analytics and Data tabs, a Home card with `onSelect`, and in its main half the Analytics page channels, the static site export (which uses `api.windows.getMainWindow()` to report progress), and the AI agent of the Analytics screen.

**Notebooks** (`src/extensions/notebooks/`) is the fourth: a sidebar entry, a screen that itself takes tabs from other extensions (`STUDIO_WORKSPACES.notebooks`), a Home card, and a main half with the notebook stores, environments and kernels, the AI agent of the Notebooks screen, and a `deactivate()` that stops every running kernel when Studio quits or the extension is switched off.

**dbt** (`src/extensions/dbt/`) is always on. So far it holds dbt projects as a project type (the template files, `profiles.yml` written from the connection and updated when the connection is edited, and how a cloned, imported or unpacked folder becomes a dbt project: `main/project/`), running dbt commands (the project run menu, the model run menu, the dbt SQL view of `.sql` files with its Execute code lenses, run history), the dbt runtime (the versions, switching between the `v1` and `v2` engines, the adapter packages, the checks before a dbt command) with its settings page and its questions in the setup wizard, lineage and the dbt autocomplete, the dbt tools and instructions of the project agent, what the assistant is told about an open dbt file, and its status bar entry. It publishes the contract of section 6.4.

**Rosetta CLI** (`src/extensions/rosetta-cli/`) is always on and needs the dbt extension. It holds the CLI's versions, installing and removing them (the Linux package is asked for as `linux-x64` from 3.0.0 on and as `linux_x64` before, the name each release has), what the installed CLI says it can do and a way to run it (section 6.4), the first-run download as a start-up task, the folder a factory reset must delete, its settings page and its status bar entry, the Raw, Staging and Incremental layer entries of the project run menu with their dialogs, `rosetta/main.conf` in dbt projects (as a participant, section 6.4), the models the CLI generated (copied into the project, and kept in step with the project's `models/` folder when the user saves one), and where the `rosetta` MCP server is started from.

**Transfer** (`src/extensions/transfer/`) needs the Rosetta CLI extension and can be switched off. It holds the Transfer screen, which copies tables and their rows from one saved connection into another with `rosetta transfer`: its sidebar entry, Home card and palette command, the form for a new transfer (connections, tables), the review of what will change on the target with the safe mode switch, and the list of earlier transfers. A transfer is shown in tabs: a diagram drawn with React Flow as the Pipeline and the ER diagram are (`renderer/diagram/`: the source tables on the left, the target tables on the right, a line for each with a pulse while its rows are copied, the target table filling with green), the same tables as a list that can be searched and filtered, the statements run on the target, and the CLI's output. Diagram and list are worked out from the run (`tablesOf` in `transferDiagramModel.ts`); nothing is stored for them. All of it is there only while the installed CLI says it can transfer: the UI half asks its main half, which asks `getCapabilities()`, and adds or removes its contributions with the answer, again whenever a CLI version is installed or removed. Which connections can be a source or a target is not a list in Studio either: it is the CLI's `transfer.pairs` together with `rosettaSupportOf` for each saved connection. Its main half runs a transfer as CLI commands in a folder of its own under `api.storagePath` (`extract`, `apply --dry-run`, then after the user's go-ahead `apply [--safe-mode]` and `transfer --progress-json`), reports it to the task manager, and stops the CLI in `deactivate()`.

**dbt Charts** (`src/extensions/dbt-charts/`) needs the dbt extension and can be switched off. It holds the board view of files under `charts/`, the board server and its panel, the board icon in the file tree, and the chart tools of the project agent (a toolset for dbt projects). Its `deactivate()` stops the board server.

**Voice** (`src/extensions/voice/`) has a UI half only and can be switched off. It holds dictation, reading answers aloud and voice mode for the assistant, built on `api.ai.speech` and `api.ai.chat` (section 4.9).

**Rosetta Hub** (`src/extensions/hub/`) can be switched off. It adds "From the Hub" to the New Project wizard, which opens the Hub on Rosetta Cloud. "Open in Studio" there comes back to the wizard, and the main half downloads the product and makes the project from it.

**AI Providers** (`src/extensions/ai-providers/`) is always on. It holds the seven kinds of AI provider Studio ships with (OpenAI, ChatGPT sign-in, Anthropic, Gemini, Ollama, LM Studio, OpenAI-compatible): how each builds, lists and tests its models (`main/providers/`), the whole ChatGPT sign-in with its own channels (`main/chatgpt/`, `renderer/chatgpt/`), and how each kind shows in the dialog, on its card and in the chat (`renderer/providers.ts`).

The first internal extension is **Pipelines** (`src/extensions/pipeline/`): `manifest.shared.ts` is its manifest and `renderer/index.ts` its `activate`, which shows most UI injection points in use. Its main half has the local runner, the pipeline templates, and the pipeline tools of the project agent (`main/pipelineToolset.ts`).

Where to look for a real example of each injection point:

| Injection point | Example |
|---|---|
| Sidebar item, screen, Home card | `src/extensions/sql/renderer/index.ts`, `contributions.tsx` |
| Screen with the assistant button | `src/extensions/notebooks/renderer/index.ts` (`assistant: true`) |
| A tab in a connection screen | none built in yet; the hosting side is `src/extensions/sql/renderer/SqlScreen.tsx` |
| A screen that takes tabs from others | `src/extensions/sql/renderer/SqlScreen.tsx` (`useWorkspaceTabs`) |
| A view of a schema | `src/renderer/components/erDiagram/ErDiagramSchemaView.tsx` (Studio's own, added to the registry directly); the hosting side is `SqlScreen.tsx` (`useSchemaViews`) |
| Slots, file tree buttons, project menu entries | `src/extensions/pipeline/renderer/index.ts` |
| File handler | `src/extensions/pipeline/renderer/PipelineFileView.tsx` |
| File handler for a kind of file in one kind of project, built on the code editor | `src/extensions/dbt/renderer/run/DbtSqlFileView.tsx` |
| Entries in the dropdown of the project's Run button, with busy state and palette commands | `src/extensions/rosetta-cli/renderer/layers/layerMenuItems.tsx` |
| A group of such entries that share state | `src/extensions/dbt/renderer/run/ProjectDbtRunOptions.tsx` |
| Bottom panel, settings page, app provider, commands | `src/extensions/pipeline/renderer/index.ts` |
| Home card with its own action | `src/extensions/analytics/renderer/contributions.tsx` (`onSelect`) |
| Backend handlers | `src/extensions/sql/main/index.ts` |
| Start-up task, stopping a process on `deactivate` | `src/extensions/pipeline/main/index.ts` |
| Stopping kernels on `deactivate` | `src/extensions/notebooks/main/index.ts` |
| Progress events to the main window | `src/extensions/analytics/main/staticSiteHandlers.ts` |
| The AI agent of a screen | `src/extensions/sql/main/index.ts`, `sqlAgent.ts` |
| How the chat shows tool calls, a card under a call, a card for a code block | `src/extensions/notebooks/renderer/notebooksToolCalls.tsx`, `notebookCellWidget.tsx`, `src/extensions/sql/renderer/sqlChatWidgets.tsx` |
| Opening a screen at what a chat card shows | `src/extensions/sql/renderer/SqlScreen.tsx`, `src/extensions/notebooks/renderer/NotebooksScreen.tsx` (`location.state.open`) |
| An agent's bridge to the open window (`api.bridge`) | `src/extensions/sql/main/sqlEditorBridge.ts` and `src/extensions/sql/renderer/editorBridge.service.ts` |
| Tools for the project agent | `src/extensions/pipeline/main/pipelineToolset.ts` |
| Tools for the project agent in one kind of project | `src/extensions/dbt-charts/main/chartsToolset.ts` (`projectTypes`) |
| The project agent's profile for a project type | `src/extensions/dbt/main/agent/dbtAgentProfile.ts` |
| The open file as context for an assistant | `src/extensions/dbt/main/selectedFileContext.ts` |
| Status bar entry, a settings page placed by `order` | `src/extensions/rosetta-cli/renderer/index.ts` |
| A screen, sidebar entry and Home card that are there only while a tool supports the feature | `src/extensions/transfer/renderer/index.ts` (`show` / `hide`) |
| A long-running external command with live progress, a task manager entry and Stop | `src/extensions/transfer/main/transferService.ts` |
| State of a screen that outlives the screen (a run that goes on while the user is elsewhere) | `src/extensions/transfer/renderer/transferStore.ts` |
| File tree icon | `src/extensions/dbt-charts/renderer/index.ts` |
| A kind of project | `src/extensions/dbt/shared/dbtProjectType.ts`, `main/dbtProjectTypeMain.ts`, `renderer/dbtProjectTypeUi.tsx` |
| Something to start a new project from | `src/extensions/hub/renderer/index.tsx` |
| Questions and an install row in the setup wizard | `src/extensions/dbt/renderer/setup/dbtSetupItem.tsx` |
| Start-up task, factory reset target, exports for other extensions, the command of an MCP server, reacting to a saved file | `src/extensions/rosetta-cli/main/index.ts` |
| Taking part in dbt projects with a file of your own | `src/extensions/rosetta-cli/main/project/mainConfParticipant.ts` |
| Reading another extension's exports | `src/extensions/dbt-charts/main/dbtApi.ts`, `src/extensions/dbt-charts/renderer/dbtApi.ts` |
| Adding to the Python autocomplete | `src/extensions/dbt/renderer/languageIntelligence/pythonDbtCompletions.ts` |
| Before a connection is deleted | `src/extensions/notebooks/main/index.ts` (`onWillDelete`) |
| A kind of AI provider | `src/extensions/ai-providers/main/providers/ollama.ts`, `src/extensions/ai-providers/renderer/providers.ts` |
| An AI provider with a sign-in in place of an API key | `src/extensions/ai-providers/main/providers/chatgpt.ts`, `src/extensions/ai-providers/renderer/chatgpt/ChatGptFormSection.tsx` |
| A database connection | `docs/extensions/examples/clickhouse/` |
| A database dbt projects can use | `docs/extensions/examples/clickhouse/main.js` (`dbtSupport`) |

## 8. Testing an extension

Test it through the real hosts, not by calling its functions one by one: that is what proves the extension adds what it should and takes everything back.

- **UI half:** create an `ExtensionHostRenderer`, `registerBuiltin(manifest, module)`, `apply([description])` with the state `active`, check the registries (`navigationItems`, `screens`, `dashboardCards`, `workspaceTabRegistry(screenId)`, the connection lookups, and for the chat `chatScopes`, `chatToolCallRenderers` and the others of `src/renderer/components/chat/contributions/registry.ts`), then `apply` again with `disabled` and check they are empty.
- **Main half:** create an `ExtensionHostMain`, `registerBuiltin(manifest, module)`, `start()`, check `host.list()` says `active` and that `ipcMain.handle` got the channels; `deactivateAll()` and check what was given to Studio is gone (a screen agent with `getScreenAgent(scope)`, AI toolsets with `listAiToolsets()`, project agent tools, a database).
- **An installed extension:** `host.install(folder)` runs the real install from a folder, as Settings → Extensions does.
- Stop every host a test started (`deactivateAll()`), or what it registered stays for the next test.
- Mock what is not under test at its own module (the AI SDK, a heavy service). Studio pieces reached through `src/extensionApi/` are mocked at their original Studio path; the API file only re-exports them.

Examples: `tests/unit/extensions/sql.activate.test.ts` (both halves and the agent), `notebooks.activate.test.ts` (agent, bridge, connection deletion, kernel shutdown), `sql.editorBridge.test.ts` (what the window answers for an open editor, and for none), `pipeline.main.test.ts` (handlers, start-up task, project agent tools), `clickhouseExample.test.ts` (install from a folder, a database used through Studio's services), `clickhouseExampleForm.test.tsx` (a UI script loaded the way the loader does).

## 9. Rules

1. Reach Studio only through `api` (`api.studio` in the main half) and the shared libraries (`@rosetta/studio-api` in the UI half).
2. Register everything through `api` so it is removed with the extension; clean up the rest in `deactivate`.
3. Prefix IPC channel names and ids with the extension's name.
4. Do not change data that belongs to Studio or to another extension.
5. If the extension cannot be switched live, say so with `requiresRestart`.
6. Keep what users already have: the same routes, labels, stored keys and IPC channel names when a tool moves into an extension.
