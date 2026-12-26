/**
 * Agent Pilot - Screenshot Annotation Spec Parser
 * Parses shorthand CLI/API annotation strings and coordinate targets before DOM lookup.
 */

export function parseCoordinateTarget(rawTarget) {
  if (!rawTarget || typeof rawTarget !== "string") return null;
  const nums = rawTarget.split(",").map((s) => Number(s.trim()));
  if (nums.some((n) => !Number.isFinite(n))) return null;
  if (nums.length === 2) {
    return { x: nums[0], y: nums[1], width: 4, height: 4 };
  }
  if (nums.length === 3) {
    const r = Math.max(4, nums[2]);
    return { x: nums[0] - r, y: nums[1] - r, width: r * 2, height: r * 2 };
  }
  if (nums.length === 4 && nums[2] > 0 && nums[3] > 0) {
    return { x: nums[0], y: nums[1], width: nums[2], height: nums[3] };
  }
  return null;
}

const CSS_PSEUDO_PREFIX_RE = /^(nth-[a-z-]+|first-(?:child|of-type)|last-(?:child|of-type)|only-(?:child|of-type)|not|has|is|where|hover|focus(?:-[a-z]+)?|active|checked|disabled|enabled|empty|root|visited|link|target|required|optional|valid|invalid|read-only|read-write|placeholder-shown)\b/i;

function splitTargetAndLabel(str) {
  // Scan left-to-right, skipping CSS pseudo-classes/elements (:nth-child(1), :not(...), :first-child, ::after)
  // and splitting at the FIRST non-pseudo colon so labels containing ':' or '()' stay intact.
  const s = String(str || "").trim();
  let i = 0;
  let parenDepth = 0;
  let bracketDepth = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === "[") {
      bracketDepth++;
      i++;
      continue;
    }
    if (ch === "]" && bracketDepth > 0) {
      bracketDepth--;
      i++;
      continue;
    }
    if (ch === "(") {
      parenDepth++;
      i++;
      continue;
    }
    if (ch === ")" && parenDepth > 0) {
      parenDepth--;
      i++;
      continue;
    }
    if (ch === ":" && parenDepth === 0 && bracketDepth === 0) {
      if (s[i + 1] === ":") {
        // Skip ::pseudo-element
        i += 2;
        while (i < s.length && /[a-zA-Z0-9_-]/.test(s[i])) i++;
        continue;
      }
      const rest = s.slice(i + 1);
      const pseudoMatch = rest.match(CSS_PSEUDO_PREFIX_RE);
      if (pseudoMatch) {
        i += 1 + pseudoMatch[0].length;
        if (s[i] === "(") {
          let depth = 0;
          while (i < s.length) {
            if (s[i] === "(") depth++;
            else if (s[i] === ")") {
              depth--;
              if (depth === 0) {
                i++;
                break;
              }
            }
            i++;
          }
        }
        continue;
      }
      return {
        targetPart: s.slice(0, i).trim(),
        labelPart: s.slice(i + 1).trim()
      };
    }
    i++;
  }
  return { targetPart: s, labelPart: "" };
}

function parseStyleModifiers(rawStr) {
  const parts = String(rawStr || "").split("|").map((p) => p.trim()).filter(Boolean);
  const head = parts.shift() || "";
  let color = "";
  let dashed = false;
  let position = "";
  for (const mod of parts) {
    const lower = mod.toLowerCase();
    if (lower === "dashed" || lower === "dash") dashed = true;
    else if (lower === "top" || lower === "bottom" || lower === "left" || lower === "right") position = lower;
    else if (!color) color = mod;
  }
  return { head, color, dashed, position };
}

/**
 * Parse shorthand CLI string or object into normalized annotation item before DOM lookup.
 */
export function parseAnnotationSpecItem(kind, rawItem, index = 0) {
  if (!rawItem) return null;
  if (typeof rawItem === "object") return { ...rawItem };
  const str = String(rawItem).trim();
  if (!str) return null;

  if (kind === "redact") {
    const { targetPart, labelPart } = splitTargetAndLabel(str);
    const { head: selector } = parseStyleModifiers(targetPart);
    const labelMods = parseStyleModifiers(labelPart);
    return { selector, ...(labelMods.head ? { label: labelMods.head } : {}) };
  }

  if (kind === "box" || kind === "circle") {
    const { targetPart, labelPart } = splitTargetAndLabel(str);
    const { head: selector, color, dashed } = parseStyleModifiers(targetPart);
    const labelMods = parseStyleModifiers(labelPart);
    return {
      selector,
      label: labelMods.head,
      color: color || labelMods.color,
      dashed: dashed || labelMods.dashed
    };
  }

  if (kind === "arrow") {
    const { targetPart, labelPart } = splitTargetAndLabel(str);
    const { head: arrowTarget, color, position } = parseStyleModifiers(targetPart);
    const labelMods = parseStyleModifiers(labelPart);
    if (arrowTarget.includes("->")) {
      const [rawFrom, rawTo] = arrowTarget.split("->").map((s) => s.trim());
      const fromMods = parseStyleModifiers(rawFrom);
      const toMods = parseStyleModifiers(rawTo);
      return {
        from: fromMods.head,
        to: toMods.head,
        label: labelMods.head,
        color: color || toMods.color || fromMods.color || labelMods.color,
        position: position || toMods.position || fromMods.position || labelMods.position
      };
    }
    return {
      to: arrowTarget,
      label: labelMods.head,
      color: color || labelMods.color,
      position: position || labelMods.position
    };
  }

  if (kind === "callout") {
    const { targetPart, labelPart } = splitTargetAndLabel(str);
    const { head: selector, color, position } = parseStyleModifiers(targetPart);
    const labelMods = parseStyleModifiers(labelPart);
    return {
      selector,
      text: labelMods.head,
      label: labelMods.head,
      color: color || labelMods.color,
      position: position || labelMods.position
    };
  }

  if (kind === "badge") {
    const firstColon = str.indexOf(":");
    if (firstColon > 0) {
      const firstMods = parseStyleModifiers(str.slice(0, firstColon).trim());
      if (/^\d+[a-zA-Z]?$/.test(firstMods.head)) {
        const number = firstMods.head;
        const rest = str.slice(firstColon + 1).trim();
        const { targetPart, labelPart } = splitTargetAndLabel(rest);
        const { head: selector, color } = parseStyleModifiers(targetPart);
        const labelMods = parseStyleModifiers(labelPart);
        return {
          number,
          selector,
          label: labelMods.head,
          color: firstMods.color || color || labelMods.color
        };
      }
    }
    const { targetPart, labelPart } = splitTargetAndLabel(str);
    const { head: selector, color } = parseStyleModifiers(targetPart);
    const labelMods = parseStyleModifiers(labelPart);
    return {
      number: String(index + 1),
      selector,
      label: labelMods.head,
      color: color || labelMods.color
    };
  }

  if (kind === "icon") {
    const firstColon = str.indexOf(":");
    if (firstColon > 0) {
      const firstMods = parseStyleModifiers(str.slice(0, firstColon).trim());
      const typeCandidate = firstMods.head.toLowerCase();
      if (["check", "success", "ok", "pass", "error", "cross", "fail", "x", "warn", "warning", "alert", "info", "click", "cursor", "pointer"].includes(typeCandidate)) {
        const rest = str.slice(firstColon + 1).trim();
        const { targetPart, labelPart } = splitTargetAndLabel(rest);
        const { head: selector, color } = parseStyleModifiers(targetPart);
        const labelMods = parseStyleModifiers(labelPart);
        return {
          type: typeCandidate,
          selector,
          label: labelMods.head,
          color: firstMods.color || color || labelMods.color
        };
      }
    }
    const { targetPart, labelPart } = splitTargetAndLabel(str);
    const { head: selector, color } = parseStyleModifiers(targetPart);
    const labelMods = parseStyleModifiers(labelPart);
    return {
      type: "check",
      selector,
      label: labelMods.head,
      color: color || labelMods.color
    };
  }

  return null;
}
