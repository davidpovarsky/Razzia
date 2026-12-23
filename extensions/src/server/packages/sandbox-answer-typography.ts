import {
  grownSharedAnswerFont,
  largestSharedAnswerFont,
  wholeWordFont,
} from "../../presentation/shared-answer-font"

/** Host code in the opaque renderer. It only adjusts labels already in the DOM. */
export const sandboxAnswerTypography = `(function (largestSharedFont, grownSharedFont, wholeWordFont) {
  "use strict";
  const root = document.getElementById("root");
  const selector = "[data-tadazz-answer-content] > span";
  const titleSelector = "[data-tadazz-question]";
  const layoutMarkers = "[data-tadazz-answer], " + titleSelector;
  const labels = new Map();
  const watched = new Set();
  let frameId = 0;

  const number = (value) => Number.parseFloat(value) || 0;
  const fitSlot = (label) => {
    const frame = label.parentElement;
    const style = getComputedStyle(frame);
    let width = frame.clientWidth - number(style.paddingLeft) - number(style.paddingRight);
    let height = frame.clientHeight - number(style.paddingTop) - number(style.paddingBottom);
    const image = Array.from(frame.children).find((element) => element.tagName === "IMG");
    if (image && image.offsetWidth && image.offsetHeight) {
      if (image.offsetTop + image.offsetHeight <= label.offsetTop + 1) {
        height -= image.offsetHeight + number(style.rowGap);
      } else {
        width -= image.offsetWidth + number(style.columnGap);
      }
    }

    return { label, width, height, ceiling: number(getComputedStyle(label).fontSize) };
  };
  const contrastMeter = (meter) => {
    const css = getComputedStyle(meter);
    const channels = css.color.match(/[\\d.]+/g)?.slice(0, 3).map(Number);
    if (!channels || channels.length !== 3 || !css.color.startsWith("rgb")) return;
    const linear = channels.map((value) => {
      const srgb = value / 255;
      return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
    });
    const darkInk = linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722 < 0.18;
    meter.style.setProperty("color", darkInk ? "#21122f" : "#fff8ec", "important");
    meter.style.setProperty("background-color", darkInk ? "#fff8ec" : "#21122f", "important");
    meter.style.setProperty("text-shadow", "none", "important");
    meter.style.setProperty("-webkit-text-stroke-width", "0", "important");
  };
  const update = () => {
    frameId = 0;
    for (const title of root.querySelectorAll(titleSelector + ":not([dir])")) title.dir = "auto";
    const groups = new Map();
    const visible = new Set();
    const activeFrames = new Set();
    for (const label of root.querySelectorAll(selector)) {
      const card = label.closest("[data-tadazz-answer]");
      // Atelier already owns a shared caption fitter in its reviewed renderer.
      if (!card || label.closest(".answer-footer .caption") || !label.textContent?.trim()) continue;
      const frame = label.parentElement;
      if (!frame.clientWidth || !frame.clientHeight) continue;
      if (!labels.has(label)) {
        labels.set(label, [label.style.getPropertyValue("font-size"), label.style.getPropertyPriority("font-size")]);
      }
      visible.add(label);
      activeFrames.add(frame);
      const [size, priority] = labels.get(label);
      label.style.setProperty("font-size", size, priority);
      label.style.setProperty("overflow-wrap", "anywhere", "important");
      label.style.setProperty("text-shadow", "none", "important");
      label.style.setProperty("-webkit-text-stroke-width", "0", "important");
      if (!label.hasAttribute("dir")) label.dir = "auto";
      if (frame.classList.contains("sp-answer-content")) frame.style.scale = "none";
      if (getComputedStyle(label).display === "inline") label.style.display = "block";
      const group = card.closest('[data-studio-element="answers"]') || root;
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(label);
    }

    for (const [label] of labels) {
      if (!visible.has(label)) labels.delete(label);
    }
    for (const item of watched) {
      if (!activeFrames.has(item)) {
        observer.unobserve(item);
        watched.delete(item);
      }
    }
    for (const item of activeFrames) {
      if (!watched.has(item)) {
        observer.observe(item);
        watched.add(item);
      }
    }
    for (const [element, group] of groups) {
      const slots = group.map(fitSlot).filter(({ width, height, ceiling }) =>
        width > 0 && height > 0 && ceiling >= 1
      );
      if (!slots.length) continue;
      const ceiling = Math.min(...slots.map((slot) => slot.ceiling));
      const apply = (size) => {
        for (const { label } of slots) label.style.setProperty("font-size", size + "px", "important");
      };
      const wrap = (value) => {
        for (const { label } of slots) {
          label.style.setProperty("overflow-wrap", value, "important");
          label.style.setProperty("word-break", "normal", "important");
        }
      };
      let shared = wholeWordFont(ceiling, (size) => {
        apply(size);
        return slots.every(({ label, width, height }) =>
          label.scrollWidth <= width + 1 && label.scrollHeight <= height + 1
        );
      }, wrap, largestSharedFont);
      // A theme that already sized its answers opts out, as on the native stage:
      // growing them again split words such as "cupboar-d" at the folder edge.
      if (shared === ceiling && element.dataset.stageAnswerGroup !== "theme-size") {
        apply(ceiling);
        const settled = slots.map(({ label }) => fitSlot(label));
        shared = grownSharedFont(ceiling, (size) => {
          apply(size);
          return settled.every(({ label, width, height }) => {
            const next = fitSlot(label);
            return Math.abs(next.width - width) < 1 && Math.abs(next.height - height) < 1 &&
              label.scrollWidth <= label.clientWidth + 1 && label.scrollWidth <= width + 1 &&
              label.scrollHeight <= height * 0.94;
          });
        });
      }
      apply(shared);
    }

    for (const meter of root.querySelectorAll("[data-tadazz-answer] [data-tadazz-result]")) {
      // A theme whose own ink reads over its fill needs no plate behind it.
      if (!meter.closest('[data-stage-result="plain"]')) contrastMeter(meter);
    }
  };
  const schedule = () => {
    if (!frameId) frameId = requestAnimationFrame(update);
  };
  const observer = new ResizeObserver(schedule);
  observer.observe(root);
  const changes = new MutationObserver((records) => {
    if (records.some(({ target, type, addedNodes, removedNodes }) =>
      (target instanceof Element && target.matches(layoutMarkers)) ||
      (target.parentElement && target.parentElement.closest(selector + ", " + titleSelector)) ||
      (type === "childList" && [...addedNodes, ...removedNodes].some((node) =>
        node instanceof Element &&
        (node.matches(layoutMarkers) || node.querySelector(layoutMarkers))
      ))
    )) schedule();
  });
  changes.observe(root, {
    attributes: true,
    attributeFilter: ["class", "data-correct", "data-result-stage", "data-display"],
    childList: true,
    characterData: true,
    subtree: true,
  });
  document.fonts.ready.then(schedule);
  document.fonts.addEventListener("loadingdone", schedule);
  schedule();
})(${largestSharedAnswerFont.toString()}, ${grownSharedAnswerFont.toString()}, ${wholeWordFont.toString()});`
