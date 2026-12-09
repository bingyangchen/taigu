# Shared Draft Styles

`components.css` holds the frontend's real styles, compiled from `frontend/src`: the design tokens of `frontend/src/styles/` as CSS custom properties (`var(--color-text-secondary)`, `var(--font-size-data)`, `var(--space-200)`), the base styles, and the styles of the shared components that drafts use. Do not edit it by hand; regenerate it with the command in the `product-designer` skill.

A draft links it before its own styles:

```html
<link rel="stylesheet" href="shared/components.css" />
```

To draw a shared component, copy the DOM that the component's `.tsx` renders and use its classes:

- Classes from a component's `.module.scss` file are prefixed with the component's name, such as `Button_main Button_primary_fill Button_l`, `LabeledInput_main`, and `SegmentedControl_trigger`.
- A state class that the component toggles from JavaScript, such as `LabeledInput_focused`, is toggled by the draft's own script.

# Device Board

`device-board.js` shows a draft as a device board: one frame per device, each at the device's real CSS size, so a desktop window shows the phone, tablet, and laptop layouts side by side without the browser's devtools. Each frame loads the draft itself, so the draft's media queries switch the layout inside each frame. Frames show at 1:1 and wrap to the next row; a frame wider than the window shrinks to fit and its caption shows the scale.

A draft that uses it:

- Loads the script in `<head>`, after `components.css`: `<script src="shared/device-board.js"></script>`. To show only some devices, list them: `<script src="shared/device-board.js" data-devices="phone laptop"></script>`. The devices are `phone` (手機 390×844, touch), `tablet` (平板直立 768×1024, touch), and `laptop` (筆電 1280×800, mouse), which the board shows by default, and `phone-landscape` (手機橫放 844×390, touch) and `laptop-short` (筆電矮視窗 1280×450, mouse, which takes the narrow layout because it is less than 480px tall), which it shows only when listed.
- Puts its state and variant toggles in one element with the `data-draft-controls` attribute, as a direct child of `<body>`. The board shows that element above the frames and hides it inside them.
- Keeps every toggle's state in `data-*` attributes of `<body>`, such as `data-state="empty"` or `data-variant="b"`, with the defaults written in the markup. The board copies these attributes into every frame whenever they change.
- Styles touch and mouse from `data-input` on `<html>`, which is `touch` or `mouse`, such as `:root[data-input="touch"] .stepper { display: none; }` or `:root[data-input="mouse"] .row:hover`, never from the `hover` or `pointer` media features. Every frame runs on the desktop that opens the board, so those media features report a mouse even in the phone frame. The board gives each frame its device's input; a page opened with `?bare` alone gets the input of the device it runs on.
- Renders from those attributes: CSS selectors such as `[data-state="empty"] .list`, or for script `DeviceBoard.onStateChange(render)`, called from a script in `<body>`, which calls `render` now and after every change. The toggles draw their own selected look from the attributes too, so a state set from the URL shows on them.

URL parameters:

- `?device=phone,laptop` shows only the devices listed.
- `?bare` shows the plain screen without the board and without the toggle bar, sized to the window, for a screenshot at a width no device frame has.
- `?input=touch` or `?input=mouse` sets `data-input` on `<html>`, so a `?bare` screenshot can show either input.
- A `data-*` parameter, such as `?data-state=empty`, sets that attribute of `<body>` when the page opens, so a screenshot can show any state without clicking a toggle. It works with or without `?bare`.
