---
name: add-screenshots
description: Capture before and after screenshots of a PR's UI changes from two URLs and embed them in the PR body.
disable-model-invocation: true
---

# Add screenshots

Run this skill only when the user typed `/add-screenshots`.

The user gives you three things:

- **The PR.**
- **An after URL**: the app with the PR's changes, usually running locally.
- **A before URL**: the app without the PR's changes, usually a dev environment. Skip it when the PR only adds something new.

The user's Chrome is already signed in to both URLs. The two URLs have different origins but the same paths. For each shot, open the same path on both origins and put the page in the same state on both, so the only difference between a before and its after is the PR.

GitHub has no API for images in a PR body. The comment box on the PR's page is the only uploader, and it opens a native file picker you can't drive. So you screenshot each page, load the screenshot into a file input you add to the PR page, and send it to the comment box as a synthetic paste. GitHub hosts the image and writes an `<img>` tag into the box. You copy the tags into the PR body and clear the box. The comment is never posted.

Load the Chrome tools in one ToolSearch call: `select:mcp__claude-in-chrome__tabs_context_mcp,mcp__claude-in-chrome__tabs_create_mcp,mcp__claude-in-chrome__navigate,mcp__claude-in-chrome__javascript_tool,mcp__claude-in-chrome__find,mcp__claude-in-chrome__computer,mcp__claude-in-chrome__upload_image,mcp__claude-in-chrome__tabs_close_mcp`

## Steps

1. **List the shots.** Read the diff with `gh pr diff <pr>`. List every screen or state the PR changes. For each one, note its path and any clicks or scrolling it takes to get the change on screen. A change to something already on screen gets a before shot and an after shot. Something new gets only an after shot. Done when the list covers every visible change in the diff.

2. **Open two tabs.** Call `tabs_context_mcp` with `createIfEmpty: true`, then call `tabs_create_mcp` twice. One tab is the **PR tab**: `navigate` it to the PR's URL. The other is the **capture tab**. Take every shot in the capture tab, so all shots share one window size. Done when the PR's page has loaded in the PR tab.

3. **Add a file input** to the PR tab with `javascript_tool`:

   ```js
   const input = document.createElement('input')
   input.type = 'file'
   input.setAttribute('aria-label', 'screenshot upload')
   document.body.prepend(input)
   ```

   Then `find` "file input labeled screenshot upload" in the PR tab to get its ref. The input goes at the start of `<body>` because `find` searches only the first part of a long page.

4. **Take one shot.** In the capture tab, `navigate` to the shot's path on the before URL or the after URL. Click or scroll until the change is on screen, then take a `computer` screenshot. Done when the screenshot shows the change.

   If the page shows a login screen or an error, or won't load, follow [When it fails](#when-it-fails) and name the blocked URL. Making both URLs reachable is the user's job.

5. **Paste it into the comment box.** Screenshot IDs expire after a few minutes, so do this right after step 4. Call `upload_image` with the screenshot's `imageId`, the PR tab's `tabId`, the input's `ref`, and a filename of the shot's screen and side, such as `select-before.jpg`. Screenshots are JPEGs, and GitHub rejects one named `.png`. Then run this with `javascript_tool` in the PR tab. It pastes the file, waits up to 30 seconds for GitHub's tag, and returns whether the tag arrived along with the box's text:

   ```js
   const file = document.querySelector('input[aria-label="screenshot upload"]')
     .files[0]
   const box = document.querySelector(
     'form[aria-label="Add comment form"] textarea'
   )
   const tags = () =>
     (box.value.match(/user-attachments\/assets/g) ?? []).length
   const before = tags()
   const data = new DataTransfer()
   data.items.add(file)
   box.focus()
   box.dispatchEvent(
     new ClipboardEvent('paste', {
       clipboardData: data,
       bubbles: true,
       cancelable: true,
     })
   )
   for (let i = 0; i < 60 && tags() === before; i++) {
     await new Promise(resolve => setTimeout(resolve, 500))
   }
   ;({uploaded: tags() > before, value: box.value})
   ```

   Each paste adds a tag like `<img width="2560" height="1640" alt="select-before" src="https://github.com/user-attachments/assets/…" />`. The `alt` comes from the filename, which is how you match each tag to its shot. When `uploaded` is `false`, `value` holds GitHub's reason, such as `<!-- Failed to upload "select-before.jpg" -->`. That counts as a failed attempt. Repeat steps 4 and 5 for each shot on the list. Done when the box holds one tag per shot.

6. **Clean up.** Click into the comment box, press select-all (`cmd+a` on macOS, `ctrl+a` elsewhere), then `Delete`. GitHub keeps a draft of the box, so it must end empty. Leave the Comment button alone, because the box is only an uploader. Remove the input with `document.querySelector('input[aria-label="screenshot upload"]').remove()`, then close the capture tab. Keep the PR tab open for step 8. Done when the box is empty, the input is gone, and only the PR tab is open.

7. **Fill the body.** In each tag, delete `width` and `height` so the image sizes itself to the page, and set `alt` to `Before` or `After`. Put before/after pairs in one table, one row per pair, labeled with what the pair shows:

   ```markdown
   ### Screenshots

   |                          | Before                           | After                           |
   | ------------------------ | -------------------------------- | ------------------------------- |
   | Select opens below input | <img alt="Before" src="<url>" /> | <img alt="After" src="<url>" /> |
   ```

   Put after-only shots below the table, outside it.

   Read the current body with `gh pr view <pr> --json body -q .body`. Add the section to it, or replace the `### Screenshots` section if the body already has one, write the result to a file, and run `gh pr edit <pr> --body-file <file>`. Done when the body holds every shot and everything it held before.

8. **Check it.** Reload the PR tab and confirm each image renders. Check on the PR page itself: GitHub serves images there through signed links, while a bare `user-attachments/assets/…` link returns 404 to anyone logged out. Then close the PR tab. Done when every image shows on the page and the tab is closed.

## When it fails

Stop when Chrome isn't connected, when a URL is blocked in step 4, or when a step still fails after one retry. Before stopping, run step 6's cleanup on whatever exists, then close every tab you opened. Leave the PR body unchanged. Tell the user which step failed, or which URL is blocked.

The selectors in step 5 depend on GitHub's current markup. If `box` comes back `null`, GitHub has changed its comment form: find the comment textarea on the page and update the selector.
