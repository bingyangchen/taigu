// Shows a draft as a device board; see README.md in this folder.
(() => {
  const DEVICES = {
    phone: { label: "手機", width: 390, height: 844, input: "touch" },
    tablet: { label: "平板直立", width: 768, height: 1024, input: "touch" },
    laptop: { label: "筆電", width: 1280, height: 800, input: "mouse" },
    "phone-landscape": { label: "手機橫放", width: 844, height: 390, input: "touch" },
    "laptop-short": { label: "筆電矮視窗", width: 1280, height: 450, input: "mouse" },
  };
  const INPUTS = ["touch", "mouse"];
  const DEFAULT_DEVICE_IDS = ["phone", "tablet", "laptop"];
  const MESSAGE_TYPE = "device-board-state";

  const script = document.currentScript;
  const params = new URLSearchParams(location.search);

  // Chrome gives every file:// page an opaque origin that no target origin
  // matches, so a draft opened from disk can only post with "*". The frames
  // accept a message only from their parent window.
  const targetOrigin = location.protocol === "file:" ? "*" : location.origin;

  // Drafts style touch and mouse from data-input on <html>, never from the
  // hover or pointer media features: every frame on a desktop board would
  // otherwise report a mouse. The board gives each frame its device's input;
  // a page opened on its own reports the input of the device it runs on.
  // Set here in <head> so the first paint already has it.
  const requestedInput = params.get("input");
  if (requestedInput !== null && !INPUTS.includes(requestedInput)) {
    throw new Error(`Unknown input "${requestedInput}"; use one of: ${INPUTS.join(", ")}`);
  }
  document.documentElement.dataset.input =
    requestedInput ??
    (matchMedia("(hover: hover) and (pointer: fine)").matches ? "mouse" : "touch");

  const stateListeners = [];
  let isObservingState = false;

  function isStateAttribute(name) {
    return name.startsWith("data-");
  }

  function getState() {
    return Object.fromEntries(
      [...document.body.attributes]
        .filter((attribute) => isStateAttribute(attribute.name))
        .map((attribute) => [attribute.name, attribute.value]),
    );
  }

  function setState(state) {
    const body = document.body;
    for (const attribute of [...body.attributes]) {
      if (isStateAttribute(attribute.name) && !(attribute.name in state)) {
        body.removeAttribute(attribute.name);
      }
    }
    for (const [name, value] of Object.entries(state)) {
      if (body.getAttribute(name) !== value) body.setAttribute(name, value);
    }
  }

  // The script runs in <head>, before <body> exists, so the observer starts
  // on the first onStateChange call or when the board starts, whichever
  // comes first.
  function observeState() {
    if (!document.body) {
      throw new Error("Call DeviceBoard.onStateChange from a script in <body>");
    }
    if (isObservingState) return;
    isObservingState = true;
    new MutationObserver((mutations) => {
      if (mutations.some((mutation) => isStateAttribute(mutation.attributeName))) {
        for (const listener of stateListeners) listener();
      }
    }).observe(document.body, { attributes: true });
  }

  window.DeviceBoard = {
    // Calls the listener now and after every change to the data-* attributes
    // of <body>, whether the draft's own toggles or the board made it.
    onStateChange(listener) {
      observeState();
      stateListeners.push(listener);
      listener();
    },
  };

  function addStyle(css) {
    const style = document.createElement("style");
    style.textContent = css;
    document.head.append(style);
  }

  function runBare() {
    document.documentElement.classList.add("device_board_bare");
    addStyle(`
      .device_board_bare [data-draft-controls] {
        display: none !important;
      }
    `);
    window.addEventListener("message", (event) => {
      if (event.source === window.parent && event.data?.type === MESSAGE_TYPE) {
        setState(event.data.state);
      }
    });
  }

  function getDeviceIds() {
    const requested =
      params.get("device")?.split(",") ??
      script.dataset.devices?.split(/\s+/).filter(Boolean) ??
      DEFAULT_DEVICE_IDS;
    for (const id of requested) {
      if (!(id in DEVICES)) {
        throw new Error(
          `Unknown device "${id}"; use one of: ${Object.keys(DEVICES).join(", ")}`,
        );
      }
    }
    return requested;
  }

  function runBoard() {
    const deviceIds = getDeviceIds();
    document.documentElement.classList.add("device_board_page");

    // The board replaces the draft's own screen on this page, so its rules
    // override whatever layout the draft gives <body>. The stable scrollbar
    // gutter keeps the board's width, which the frames are fitted to, from
    // changing when their new sizes add or remove the page's scrollbar.
    addStyle(`
      .device_board_page {
        scrollbar-gutter: stable;
      }

      .device_board_page body {
        display: block !important;
        height: auto !important;
        min-height: 100dvh;
        margin: 0 !important;
        padding: var(--space-400) !important;
        overflow: visible !important;
        background: var(--color-bg-subtle) !important;
      }

      .device_board_page body > :not([data-draft-controls], .device_board) {
        display: none !important;
      }

      .device_board {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-start;
        gap: var(--space-400);
        margin-top: var(--space-300);
      }

      .device_board_device {
        margin: 0;
      }

      .device_board_caption {
        display: flex;
        gap: var(--space-100);
        margin-bottom: var(--space-100);
        color: var(--color-text-secondary);
        font-size: var(--font-size-caption);
      }

      .device_board_name {
        color: var(--color-text-primary);
        font-weight: var(--font-weight-semibold);
      }

      .device_board_viewport {
        overflow: hidden;
        border-radius: var(--radius-lg);

        /* A ring instead of a border, which would take 2px from the device's
           size inside the border-box viewport. */
        box-shadow:
          0 0 0 1px var(--color-border-default),
          var(--shadow-sm);
      }

      .device_board_viewport iframe {
        display: block;
        border: 0;
        transform-origin: 0 0;
      }
    `);

    const board = document.createElement("div");
    board.className = "device_board";

    const frames = deviceIds.map((id) => {
      const device = DEVICES[id];
      const url = new URL(location.href);
      url.searchParams.delete("device");
      url.searchParams.set("bare", "");
      url.searchParams.set("input", device.input);

      const figure = document.createElement("figure");
      figure.className = "device_board_device";

      const caption = document.createElement("figcaption");
      caption.className = "device_board_caption";
      const name = document.createElement("span");
      name.className = "device_board_name";
      name.textContent = device.label;
      const size = document.createElement("span");
      size.textContent = `${device.width}×${device.height}・${device.input === "touch" ? "觸控" : "滑鼠"}`;
      const scaleNote = document.createElement("span");
      caption.append(name, size, scaleNote);

      const viewport = document.createElement("div");
      viewport.className = "device_board_viewport";
      const iframe = document.createElement("iframe");
      iframe.src = url.href;
      iframe.title = `${device.label}的畫面`;
      iframe.width = device.width;
      iframe.height = device.height;
      iframe.addEventListener("load", () => postState(iframe));
      viewport.append(iframe);

      figure.append(caption, viewport);
      board.append(figure);
      return { device, iframe, viewport, scaleNote };
    });

    function postState(iframe) {
      iframe.contentWindow.postMessage(
        { type: MESSAGE_TYPE, state: getState() },
        targetOrigin,
      );
    }

    // Frames show at 1:1 and wrap; only a frame wider than the board shrinks,
    // so the media queries inside it still see the device's real width.
    function fitFrames() {
      const availableWidth = board.clientWidth;
      for (const { device, iframe, viewport, scaleNote } of frames) {
        const scale = Math.min(1, availableWidth / device.width);
        viewport.style.width = `${device.width * scale}px`;
        viewport.style.height = `${device.height * scale}px`;
        iframe.style.transform = scale < 1 ? `scale(${scale})` : "";
        scaleNote.textContent =
          scale < 1 ? `縮放 ${Math.round(scale * 100)}%` : "";
      }
    }

    document.body.append(board);
    fitFrames();
    window.addEventListener("resize", fitFrames);
    observeState();
    stateListeners.push(() => {
      for (const { iframe } of frames) postState(iframe);
    });
  }

  // data-* URL parameters set the starting state, so a headless screenshot
  // can show any state without clicking the toggles.
  function applyStateFromUrl() {
    for (const [name, value] of params) {
      if (isStateAttribute(name)) document.body.setAttribute(name, value);
    }
  }

  function start() {
    applyStateFromUrl();
    if (params.has("bare")) {
      runBare();
    } else {
      runBoard();
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();
