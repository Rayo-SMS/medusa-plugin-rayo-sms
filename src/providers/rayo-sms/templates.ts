import { BigNumber } from "@medusajs/framework/utils";

/** SMS texts by template name, with placeholders such as `{{order.display_id}}`. */
export type Templates = Record<string, string>;

// A third brace on either side is a mistake: it would stay in the text.
const PLACEHOLDER = /(?<!\{)\{\{\s*([\w-]+(?:\.[\w-]+)*)\s*\}\}(?!\})/g;

/** Returns what is wrong with the `templates` option, or `undefined` when it is fine. */
export function templatesProblem(templates: unknown): string | undefined {
  if (typeof templates !== "object" || templates === null || Array.isArray(templates)) {
    return "the 'templates' option must be an object of texts by template name.";
  }
  for (const [name, text] of Object.entries(templates)) {
    if (typeof text !== "string" || text.trim() === "") {
      return `the template '${name}' must be a text that is not empty.`;
    }
    // Braces that are left over belong to a placeholder that would be sent to customers as it is.
    if (/\{\{|\}\}/.test(text.replace(PLACEHOLDER, ""))) {
      return `the template '${name}' has a malformed placeholder. Write them as {{name}} or {{order.name}}.`;
    }
  }
  return undefined;
}

/**
 * Fills the template's placeholders with values from `data`.
 *
 * @throws {MissingValueError} If `data` has no text or number for a placeholder: a customer should
 * get no SMS rather than one with a hole in it.
 */
export function renderTemplate(text: string, data: unknown): string {
  return text.replace(PLACEHOLDER, (_, path: string) => {
    const found = valueAt(data, path);
    // Medusa keeps amounts in an object of its own, whose text has 20 digits.
    const value = found instanceof BigNumber ? found.numeric : found;
    if (typeof value === "string" || Number.isFinite(value)) return String(value);
    throw new MissingValueError(path);
  });
}

export class MissingValueError extends Error {
  constructor(readonly placeholder: string) {
    super(`no text or number for {{${placeholder}}}`);
  }
}

function valueAt(data: unknown, path: string): unknown {
  let value = data;
  for (const key of path.split(".")) {
    // Own properties only, so that {{constructor.name}} finds nothing.
    if (typeof value !== "object" || value === null) return undefined;
    if (!Object.prototype.hasOwnProperty.call(value, key)) return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}
