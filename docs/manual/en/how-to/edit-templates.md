# Edit templates

Change the design of an output in the browser's template editor. This page is for anyone who can sign in to the [web admin](use-web-admin.md).

## Open the editor

The editor shows one combination of profile, shot, locale and device at a time. Open it in either of these ways:

- On the **템플릿** (Templates) page, select a template.
- On the **설정 · 프로필** (Configuration) page, select **템플릿 편집** (Edit template) next to a profile or a shot.

A built-in template is read-only. Select **복제해서 편집** (Duplicate and edit) to copy it into the project.

If the shot you opened uses the built-in template, it switches to the copy when you save. A profile without shots switches as a whole. Other shots and profiles keep the built-in template.

## Change the design

- Move, resize and rotate layers on the canvas. Hold Shift to keep the ratio while resizing, or to rotate in 15° steps.
- Add text, images, rectangles and device frames. An image shows a source slot or an uploaded asset. A rectangle takes a solid color or a linear gradient.
- Drop an image file on the canvas to add it where you dropped it.
- Type the text for the current shot and locale in the properties panel.
- Fill an empty combination from the **비어 있는 조합** (Missing combinations) list. Select an entry to jump to the text field or the capture upload it needs.

| Key | Action |
| --- | --- |
| Arrow keys | Move the selected layers 1 px (10 px with Shift) |
| Delete, Backspace | Delete the selected layers |
| Cmd/Ctrl+Z, Shift+Cmd/Ctrl+Z | Undo, redo (up to 100 steps) |
| Cmd/Ctrl+D | Duplicate the selected layers |

## Check the real result

The canvas is an approximation. The **서버 렌더** (Server render) preview is the exact file the server will produce. It refreshes 0.5 seconds after your last change.

## Save

Select **저장** (Save) to save the template and the project configuration together. If someone else saved either one in the meantime, nothing is overwritten. The editor lets you compare the two versions and choose one.

Uploaded images and duplicated templates are stored right away, even if you leave without saving.

## Next

- [Command reference](../reference.md#template) to upload a template from a file instead.
- [Configuration](../configuration.md#project-configuration) to choose a template for a profile or a shot.
