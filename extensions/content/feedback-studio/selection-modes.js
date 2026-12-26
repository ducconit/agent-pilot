/**
 * Agent Pilot - Feedback Studio Selection Modes
 * Element inspection, Region drag-crop, Screen Viewport, and Full Page capture modes.
 */
(function () {
  window.__AP_INTERNAL__ = window.__AP_INTERNAL__ || {};
  window.__AP_INTERNAL__.feedbackStudio = window.__AP_INTERNAL__.feedbackStudio || {};

  window.__AP_INTERNAL__.__guards = window.__AP_INTERNAL__.__guards || {};
  if (window.__AP_INTERNAL__.__guards.fsSelection) return;
  window.__AP_INTERNAL__.__guards.fsSelection = true;

  const constants = window.__AP_INTERNAL__.feedbackStudio.constants || {};
  const showToast = constants.showToast || (() => {});
  const escapeHtml = constants.escapeHtml || ((s) => s);

  // =========================================================================
  // DOM Elements Setup (mounted lazily when Feedback Studio starts on HTML pages)
  // =========================================================================

  function createEl(tagName = "div", html = "") {
    if (window.__AP_INTERNAL__.createHtmlElement) {
      return window.__AP_INTERNAL__.createHtmlElement(tagName, html);
    }
    const el = document.createElement(tagName);
    if (html) el.innerHTML = html;
    return el;
  }

  // 1. Element Highlighter Box & Tooltip
  const existingHighlighter = document.getElementById("agent-pilot-feedback-highlighter");
  if (existingHighlighter) existingHighlighter.remove();
  const highlighter = createEl("div");
  highlighter.id = "agent-pilot-feedback-highlighter";
  highlighter.className = "agent-pilot-feedback-highlighter hidden";
  highlighter.style.display = "none";

  const existingTooltip = document.getElementById("agent-pilot-feedback-tooltip");
  if (existingTooltip) existingTooltip.remove();
  const elementTooltip = createEl("div");
  elementTooltip.id = "agent-pilot-feedback-tooltip";
  elementTooltip.className = "agent-pilot-feedback-tooltip hidden";
  elementTooltip.style.display = "none";

  // 2. Region Crop Overlay & Box
  const existingCropOverlay = document.getElementById("agent-pilot-feedback-crop-overlay");
  if (existingCropOverlay) existingCropOverlay.remove();
  const cropOverlay = createEl("div", `
    <div class="ap-crop-hint">Kéo chuột để chọn vùng cần sửa • Nhấn Esc để hủy</div>
    <div class="ap-crop-box" id="ap-feedback-crop-box" style="display: none;"></div>
  `);
  cropOverlay.id = "agent-pilot-feedback-crop-overlay";
  cropOverlay.className = "agent-pilot-feedback-crop-overlay hidden";
  cropOverlay.style.display = "none";
  const cropBox = cropOverlay.querySelector("#ap-feedback-crop-box");

  function canMountUi() {
    return !window.__AP_INTERNAL__.isHtmlDocument || window.__AP_INTERNAL__.isHtmlDocument();
  }

  function ensureMounted() {
    if (!canMountUi()) return false;
    const parent = document.body || document.documentElement;
    if (!highlighter.isConnected) {
      const stale = document.getElementById("agent-pilot-feedback-highlighter");
      if (stale && stale !== highlighter) stale.remove();
      parent.appendChild(highlighter);
    }
    if (!elementTooltip.isConnected) {
      const stale = document.getElementById("agent-pilot-feedback-tooltip");
      if (stale && stale !== elementTooltip) stale.remove();
      parent.appendChild(elementTooltip);
    }
    if (!cropOverlay.isConnected) {
      const stale = document.getElementById("agent-pilot-feedback-crop-overlay");
      if (stale && stale !== cropOverlay) stale.remove();
      parent.appendChild(cropOverlay);
    }
    return true;
  }

  // =========================================================================
  // Mode Controller
  // =========================================================================

  function setMode(mode) {
    const state = window.__AP_INTERNAL__.feedbackStudio.state;
    if (state) state.setMode(mode);

    const hud = window.__AP_INTERNAL__.feedbackStudio.hud;
    if (hud) hud.setMode(mode);

    hideHighlighter();
    cropOverlay.classList.add("hidden");
    cropOverlay.style.display = "none";

    if (mode === "region") {
      if (ensureMounted()) {
        cropOverlay.classList.remove("hidden");
        cropOverlay.style.display = "";
      }
    } else if (mode === "screen") {
      triggerScreenCapture();
    } else if (mode === "fullpage") {
      triggerFullPageCapture();
    }
  }

  // =========================================================================
  // Mode 1: Element Selection Mode
  // =========================================================================

  let elHoverRaf = 0;
  let pendingElHoverTarget = null;
  let lastElHoverTarget = null;

  function renderElementHover(target) {
    const state = window.__AP_INTERNAL__.feedbackStudio.state;
    if (!state || !state.isActive() || state.getMode() !== "element") return;
    state.setHoveredElement(target);
    const rect = target.getBoundingClientRect();

    ensureMounted();
    highlighter.style.left = `${rect.left}px`;
    highlighter.style.top = `${rect.top}px`;
    highlighter.style.width = `${rect.width}px`;
    highlighter.style.height = `${rect.height}px`;
    highlighter.classList.remove("hidden");
    highlighter.style.display = "";

    if (target !== lastElHoverTarget) {
      lastElHoverTarget = target;
      let tagInfo = target.tagName.toLowerCase();
      if (target.id) tagInfo += `#${target.id}`;
      else if (target.className && typeof target.className === "string") {
        const cls = target.className.trim().split(/\s+/).filter((c) => !c.startsWith("agent-pilot")).slice(0, 2);
        if (cls.length) tagInfo += `.${cls.join(".")}`;
      }
      elementTooltip.textContent = `🎯 Click để chọn: <${tagInfo}>`;
    }
    elementTooltip.style.left = `${Math.max(10, Math.min(window.innerWidth - 220, rect.left))}px`;
    elementTooltip.style.top = `${Math.max(10, rect.top - 28)}px`;
    elementTooltip.classList.remove("hidden");
    elementTooltip.style.display = "";
  }

  function onElementMouseMove(e) {
    const state = window.__AP_INTERNAL__.feedbackStudio.state;
    if (!state || !state.isActive() || state.getMode() !== "element") return;

    if (e.target.closest("#agent-pilot-feedback-hud") ||
        e.target.closest("#agent-pilot-feedback-popover") ||
        e.target.closest("#agent-pilot-feedback-annotator") ||
        e.target.closest("#agent-pilot-feedback-list-modal") ||
        e.target.closest("#agent-pilot-feedback-pinned-layer")) {
      lastElHoverTarget = null;
      pendingElHoverTarget = null;
      hideHighlighter();
      return;
    }

    const target = e.target;
    if (target === document.body || target === document.documentElement) {
      lastElHoverTarget = null;
      pendingElHoverTarget = null;
      hideHighlighter();
      return;
    }

    pendingElHoverTarget = target;
    if (elHoverRaf) return;
    const flush = () => {
      elHoverRaf = 0;
      if (!pendingElHoverTarget) return;
      renderElementHover(pendingElHoverTarget);
    };
    if (typeof requestAnimationFrame === "function") {
      elHoverRaf = requestAnimationFrame(flush);
    } else {
      flush();
    }
  }

  async function onElementClick(e) {
    const state = window.__AP_INTERNAL__.feedbackStudio.state;
    if (!state || !state.isActive() || state.getMode() !== "element") return;

    if (e.target.closest("#agent-pilot-feedback-hud") ||
        e.target.closest("#agent-pilot-feedback-popover") ||
        e.target.closest("#agent-pilot-feedback-annotator") ||
        e.target.closest("#agent-pilot-feedback-list-modal") ||
        e.target.closest("#agent-pilot-feedback-pinned-layer")) {
      return;
    }

    e.preventDefault();
    e.stopPropagation();

    const target = state.getHoveredElement() || e.target;
    if (!target) return;

    hideHighlighter();

    const rect = target.getBoundingClientRect();
    // getBoundingClientRect() is viewport-relative, but the capture is cropped in the
    // full-page screenshot space. We therefore record BOTH: x/y (viewport px, used to
    // crop the visible screenshot) and pageX/pageY (viewport + current scroll, used to
    // place the pinned overlay so it stays glued to the element after scrolling).
    const clip = {
      x: Math.round(rect.left),
      y: Math.round(rect.top),
      pageX: Math.round(rect.left + window.scrollX),
      pageY: Math.round(rect.top + window.scrollY),
      scrollX: Math.round(window.scrollX),
      scrollY: Math.round(window.scrollY),
      width: Math.max(10, Math.round(rect.width)),
      height: Math.max(10, Math.round(rect.height)),
      pageWidth: window.innerWidth,
      pageHeight: window.innerHeight,
      devicePixelRatio: window.devicePixelRatio || 1
    };

    // 1. Inspect DOM & Framework Source
    const detailedInfo = window.__AP_INTERNAL__.inspector?.getDetailedElementInfo
      ? window.__AP_INTERNAL__.inspector.getDetailedElementInfo(target, true)
      : {
          tagName: target.tagName.toLowerCase(),
          selector: target.tagName.toLowerCase() + (target.id ? `#${target.id}` : ""),
          xpath: "",
          text: (target.innerText || "").slice(0, 200)
        };

    const captureService = window.__AP_INTERNAL__.feedbackStudio.capture;
    const pinned = window.__AP_INTERNAL__.feedbackStudio.pinned;
    const modals = window.__AP_INTERNAL__.feedbackStudio.modals;

    const componentSource = captureService?.queryFrameworkSource ? await captureService.queryFrameworkSource(target) : null;

    // 2. Capture Screenshot & Crop
    try {
      showToast("📸 Đang chụp ảnh phần tử...");
      const items = state.getItems();
      if (pinned?.showDraftBox) {
        pinned.showDraftBox(clip, items.length + 1);
      }

      const fullShot = await captureService.requestCapture("visible");
      const croppedShot = await captureService.cropDataUrl(fullShot, clip);

      const pendingCapture = {
        mode: "element",
        title: `<${detailedInfo.tagName}${detailedInfo.id ? `#${detailedInfo.id}` : ""}>`,
        dom: detailedInfo,
        component: componentSource,
        clip,
        screenshotDataUrl: croppedShot
      };

      if (modals?.openCommentPopover) {
        modals.openCommentPopover(pendingCapture, rect);
      }
    } catch (err) {
      if (pinned?.hideDraftBox) pinned.hideDraftBox();
      showToast("❌ Lỗi chụp ảnh: " + (err?.message || String(err)));
    }
  }

  function hideHighlighter() {
    const state = window.__AP_INTERNAL__.feedbackStudio.state;
    if (state) state.setHoveredElement(null);
    highlighter.classList.add("hidden");
    highlighter.style.display = "none";
    elementTooltip.classList.add("hidden");
    elementTooltip.style.display = "none";
  }

  // =========================================================================
  // Mode 2: Region Crop Mode
  // =========================================================================

  function onCropMouseDown(e) {
    if (e.target.closest("#agent-pilot-feedback-hud")) return;
    const state = window.__AP_INTERNAL__.feedbackStudio.state;
    if (!state) return;

    state.setCropState({
      dragging: true,
      startX: e.clientX,
      startY: e.clientY,
      currentRect: null
    });

    cropBox.style.display = "block";
    cropBox.style.left = `${e.clientX}px`;
    cropBox.style.top = `${e.clientY}px`;
    cropBox.style.width = "0px";
    cropBox.style.height = "0px";
  }

  function onCropMouseMove(e) {
    const state = window.__AP_INTERNAL__.feedbackStudio.state;
    if (!state) return;
    const cropState = state.getCropState();
    if (!cropState.dragging) return;

    const x = Math.min(cropState.startX, e.clientX);
    const y = Math.min(cropState.startY, e.clientY);
    const w = Math.abs(e.clientX - cropState.startX);
    const h = Math.abs(e.clientY - cropState.startY);

    cropBox.style.left = `${x}px`;
    cropBox.style.top = `${y}px`;
    cropBox.style.width = `${w}px`;
    cropBox.style.height = `${h}px`;
    state.setCropState({ currentRect: { x, y, width: w, height: h } });
  }

  async function onCropMouseUp() {
    const state = window.__AP_INTERNAL__.feedbackStudio.state;
    if (!state) return;
    const cropState = state.getCropState();
    if (!cropState.dragging) return;

    state.setCropState({ dragging: false });
    const rect = cropState.currentRect;
    cropBox.style.display = "none";

    if (!rect || rect.width < 15 || rect.height < 15) {
      showToast("⚠️ Vùng chọn quá nhỏ, vui lòng kéo lại.");
      return;
    }

    const clip = {
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      pageX: Math.round(rect.x + window.scrollX),
      pageY: Math.round(rect.y + window.scrollY),
      scrollX: Math.round(window.scrollX),
      scrollY: Math.round(window.scrollY),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      pageWidth: window.innerWidth,
      pageHeight: window.innerHeight,
      devicePixelRatio: window.devicePixelRatio || 1
    };

    const captureService = window.__AP_INTERNAL__.feedbackStudio.capture;
    const pinned = window.__AP_INTERNAL__.feedbackStudio.pinned;
    const modals = window.__AP_INTERNAL__.feedbackStudio.modals;

    try {
      showToast("📸 Đang cắt vùng chọn...");
      const items = state.getItems();
      if (pinned?.showDraftBox) {
        pinned.showDraftBox(clip, items.length + 1);
      }

      const fullShot = await captureService.requestCapture("visible");
      const croppedShot = await captureService.cropDataUrl(fullShot, clip);

      const pendingCapture = {
        mode: "region",
        title: `Vùng chọn (${clip.width}×${clip.height}px)`,
        dom: null,
        component: null,
        clip,
        screenshotDataUrl: croppedShot
      };

      if (modals?.openCommentPopover) {
        modals.openCommentPopover(pendingCapture, rect);
      }
    } catch (err) {
      if (pinned?.hideDraftBox) pinned.hideDraftBox();
      showToast("❌ Lỗi chụp vùng chọn: " + (err?.message || String(err)));
    }
  }

  // =========================================================================
  // Mode 3: Screen Viewport & Mode 4: Full Page Modes
  // =========================================================================

  async function triggerScreenCapture() {
    const captureService = window.__AP_INTERNAL__.feedbackStudio.capture;
    const modals = window.__AP_INTERNAL__.feedbackStudio.modals;
    try {
      showToast("📸 Đang chụp màn hình hiển thị...");
      const shot = await captureService.requestCapture("visible");
      if (modals?.openAnnotatorModal) {
        modals.openAnnotatorModal("screen", "Toàn màn hình (Viewport)", shot);
      }
    } catch (err) {
      showToast("❌ Lỗi chụp màn hình: " + (err?.message || String(err)));
    }
  }

  async function triggerFullPageCapture() {
    const captureService = window.__AP_INTERNAL__.feedbackStudio.capture;
    const modals = window.__AP_INTERNAL__.feedbackStudio.modals;
    try {
      showToast("📸 Đang chụp toàn bộ trang web (Full Page)...");
      const shot = await captureService.requestCapture("fullpage");
      if (modals?.openAnnotatorModal) {
        modals.openAnnotatorModal("fullpage", "Toàn bộ trang web (Full Page)", shot);
      }
    } catch (err) {
      showToast("❌ Lỗi chụp toàn trang: " + (err?.message || String(err)));
    }
  }

  // =========================================================================
  // Event Listeners Lifecycle
  // =========================================================================

  function attachSelectionListeners() {
    document.addEventListener("mousemove", onElementMouseMove, true);
    document.addEventListener("click", onElementClick, true);
    cropOverlay.addEventListener("mousedown", onCropMouseDown);
    cropOverlay.addEventListener("mousemove", onCropMouseMove);
    cropOverlay.addEventListener("mouseup", onCropMouseUp);
  }

  function detachSelectionListeners() {
    document.removeEventListener("mousemove", onElementMouseMove, true);
    document.removeEventListener("click", onElementClick, true);
    cropOverlay.removeEventListener("mousedown", onCropMouseDown);
    cropOverlay.removeEventListener("mousemove", onCropMouseMove);
    cropOverlay.removeEventListener("mouseup", onCropMouseUp);
  }

  window.__AP_INTERNAL__.feedbackStudio.selection = {
    highlighter,
    elementTooltip,
    cropOverlay,
    ensureMounted,
    setMode,
    hideHighlighter,
    attachSelectionListeners,
    detachSelectionListeners,
    triggerScreenCapture,
    triggerFullPageCapture
  };
})();
