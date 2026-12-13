import { usStatesByCode } from "../location-eligibility.mjs";
/** Legal consent/agreement checkbox labels — same pattern as session.ts's
 *  CONSENT_LABEL_RX. Auto-fill deliberately never ticks these, so an unticked
 *  consent box is an intentional human deferral, not a fill failure: verifyFill
 *  must not flag it. The authoritative consent gate is submitSession, which
 *  refuses to submit while any consent control is unchecked. */
const CONSENT_LABEL_RX = /\b(i (have )?read|i agree|i consent|i accept|consent to|privacy(?: notice| policy)?|terms|gdpr|data protection|functional cookies|targeting cookies|performance cookies|strictly necessary cookies|cookie preferences?)\b/i;
/** READ THE REAL FORM BACK after filling: did every answer land? required fields
 *  still empty? any validation error visible? — the self-verification a blind
 *  selector script can't do. Returns warnings to show BEFORE the human submits. */
export async function verifyFill(frame, fields, answers) {
    const meta = fields
        .filter((f) => !(f.type === "checkbox" && CONSENT_LABEL_RX.test(f.label || "")))
        .map((f) => ({ id: f.id, label: f.label || "this field", type: f.type, required: !!f.required, combobox: !!f.combobox, multiple: !!f.multiple, options: f.options || [] }));
    const res = await frame
        .evaluate(({ meta, answers, states }) => {
        const queryAll = (root, selector) => {
            const direct = Array.from(root.querySelectorAll(selector));
            const nested = Array.from(root.querySelectorAll("*"))
                .flatMap((node) => node.shadowRoot ? queryAll(node.shadowRoot, selector) : []);
            return Array.from(new Set([...direct, ...nested]));
        };
        const rootOf = (el) => el.getRootNode();
        const findField = (selector) => queryAll(document, selector)[0] || null;
        const norm = (s) => (s || "").replace(/\s+/g, " ").trim().toLowerCase();
        const matchesTypedValue = (type, expected, actual) => {
            if (type === "tel") {
                const wanted = expected.replace(/\D/g, "");
                const observed = actual.replace(/\D/g, "");
                return wanted && observed ? wanted === observed : norm(expected) === norm(actual);
            }
            if (type === "url") {
                // Host spelling/default ports may normalize, but URL paths and
                // query values can be case-sensitive. Never lowercase the URL.
                try {
                    return new URL(expected.trim()).href === new URL(actual.trim()).href;
                }
                catch {
                    return expected.trim() === actual.trim();
                }
            }
            if (type === "number") {
                const numeric = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
                if (numeric.test(expected.trim()) && numeric.test(actual.trim())) {
                    const wanted = Number(expected), observed = Number(actual);
                    if ((Number.isInteger(wanted) && !Number.isSafeInteger(wanted)) || (Number.isInteger(observed) && !Number.isSafeInteger(observed)))
                        return expected.trim() === actual.trim();
                    return Number.isFinite(wanted) && Number.isFinite(observed) && wanted === observed;
                }
            }
            return norm(expected) === norm(actual);
        };
        const canonicalDate = (value) => {
            const raw = (value || "").trim();
            if (!raw)
                return raw;
            const toIso = (year, month, day) => {
                if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day) || month < 1 || month > 12 || day < 1 || day > 31)
                    return raw;
                const date = new Date(Date.UTC(year, month - 1, day));
                return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
                    ? `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
                    : raw;
            };
            const iso = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|T)/);
            if (iso)
                return toIso(Number(iso[1]), Number(iso[2]), Number(iso[3]));
            const us = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
            if (us)
                return toIso(Number(us[3]), Number(us[1]), Number(us[2]));
            const named = raw.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/);
            if (named) {
                const month = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"]
                    .indexOf(named[1].toLowerCase()) + 1;
                if (month > 0)
                    return toIso(Number(named[3]), month, Number(named[2]));
            }
            return raw;
        };
        const placeholder = (s) => /^(?:select|choose|please select|start typing|search|type|--)(?:\b|\.\.\.)/i.test(s.trim());
        // Only compare complete US city/state pairs on location controls.
        const usCity = (text) => {
            const parts = norm(text).split(/\s*,\s*/);
            if (parts.length !== 2 && parts.length !== 3)
                return "";
            const [city, region, country] = parts;
            if (!city || (parts.length === 3 && !/^(us|usa|united states( of america)?)$/.test(country)))
                return "";
            const state = Object.hasOwn(states, region) ? states[region] : Object.values(states).includes(region) ? region : "";
            return state ? city + "," + state : "";
        };
        const matchesOption = (expected, actual, options) => {
            const wanted = norm(expected), observed = norm(actual);
            if (observed === wanted)
                return true;
            // Without a captured option list, only the exact displayed value is proof.
            // Do not collapse distinct answers just because they begin with the same words.
            const countryLabel = (v) => v.replace(/\s+\+\d{1,4}$/, '').replace(/^united states of america$/, 'united states');
            if (!options.length || countryLabel(wanted) !== countryLabel(observed))
                return false;
            return new Set(options.map(norm).filter(v => countryLabel(v) === countryLabel(wanted))).size === 1;
        };
        const splitMulti = (value, options = []) => {
            const raw = value.trim();
            if (!raw)
                return [];
            const exact = options.find((option) => norm(option) === norm(raw));
            if (exact)
                return [norm(exact)];
            if (raw.startsWith("[") && raw.endsWith("]")) {
                try {
                    const parsed = JSON.parse(raw);
                    if (Array.isArray(parsed) && parsed.every((item) => typeof item === "string"))
                        return parsed.map(norm).filter(Boolean);
                }
                catch {
                    // Fall through to delimiter parsing.
                }
            }
            return raw.split(/[,;|\n]+/).map(norm).filter(Boolean);
        };
        const matchesMultiple = (expected, actual, options) => {
            const wanted = splitMulti(expected, options);
            const observed = Array.isArray(actual) ? actual.map(norm) : splitMulti(actual, options);
            return wanted.length === observed.length && wanted.every((value) => observed.includes(value));
        };
        const mismatches = [];
        const requiredEmpty = [];
        const missingControls = [];
        const nativeErrors = [];
        for (const f of meta) {
            const intended = answers[f.id];
            const expected = f.type === "date" ? canonicalDate(intended) : intended;
            const el = findField(`[data-co-field="${f.id}"]`);
            if (!el) {
                if (f.required || (expected && expected.trim()))
                    missingControls.push(f.label);
                continue;
            }
            if (f.type === "file") {
                // confirm a file actually landed on the input (the CV attach can fail
                // silently on a custom dropzone). Only warn if the field is required.
                const filesEl = el;
                const has = !!(filesEl.files && filesEl.files.length > 0);
                if (f.required && !has)
                    requiredEmpty.push(f.label);
                continue;
            }
            let actual = "";
            if (f.type === "checkbox") {
                actual = el.getAttribute("aria-checked") === "true" || el.checked ? "true" : "";
            }
            else if (f.type === "radio") {
                const grp = queryAll(rootOf(el), `[data-co-field="${f.id}"]`);
                const isSelected = (r) => r.checked ||
                    r.getAttribute("aria-checked") === "true" ||
                    r.getAttribute("aria-pressed") === "true";
                const optionValue = (r) => (r.getAttribute("data-co-option") || r.getAttribute("aria-label") || r.value || r.textContent || "").trim();
                if (f.multiple) {
                    const selectedLabels = grp.filter(isSelected).map(optionValue).filter(Boolean);
                    actual = selectedLabels.join(", ");
                    if (expected && actual && !matchesMultiple(expected, selectedLabels, f.options))
                        mismatches.push(f.label);
                }
                else {
                    const selected = grp.find(isSelected);
                    actual = selected ? optionValue(selected) : "";
                    if (expected && actual && !matchesOption(expected, actual, f.options))
                        mismatches.push(f.label);
                }
            }
            else if (f.combobox) {
                // react-select keeps the chosen value in a sibling .select__single-value
                // (the tagged input may hold a search query). A typed query alone
                // never proves that a provider accepted a list selection.
                const selectShell = el.closest('[class*="select-shell" i], [class*="select__container" i], [class*="select__control" i], [class*="value-container" i]');
                const shell = selectShell || el.parentElement?.parentElement || el.parentElement;
                const sv = shell?.querySelector('.select__single-value, [class*="single-value" i], [class*="singleValue" i], [class*="multi-value" i]');
                const ph = shell?.querySelector('.select__placeholder, [class*="placeholder" i]');
                const svText = (sv?.textContent || "").trim();
                const ariaText = (el.getAttribute("aria-valuetext") || el.getAttribute("data-value") || "").trim();
                const closedAutocompleteValue = !selectShell && el instanceof HTMLInputElement && el.getAttribute("aria-expanded") === "false"
                    ? el.value.trim()
                    : "";
                const chips = f.multiple ? Array.from(shell?.querySelectorAll('.select__multi-value__label, [class*="multiValueLabel" i]') ?? [])
                    .map(chip => (chip.textContent || "").trim()).filter(Boolean) : [];
                if (f.multiple && ariaText)
                    actual = ariaText;
                else if (chips.length)
                    actual = chips.join(", ");
                else if (svText) {
                    actual = svText; // a value is shown in react-select's value chip
                    // Greenhouse's country react-select renders the committed chip
                    // as a flag icon plus the bare dial code ("<flagdiv>+1</span>")
                    // even though "United States +1" is fully selected. A pure
                    // dial-code chip carries no country words: treat it as a landed
                    // answer when the expected value contains the same dial code —
                    // the answer itself came from this option list, so matching the
                    // dial code pins the same choice.
                    const codeOptions = (f.options ?? []).filter(option => norm(option).split(/\s+/).includes(actual));
                    if (/^\+\d{1,4}$/.test(actual) && codeOptions.length === 1 && norm(codeOptions[0]) === norm(expected)) {
                        actual = norm(expected);
                    }
                }
                else if (ariaText)
                    actual = ariaText; // button/div-based ARIA combobox
                else if (closedAutocompleteValue)
                    actual = closedAutocompleteValue; // standalone ARIA autocomplete input after popup closed
                else if (ph && ph.offsetParent !== null)
                    actual = ""; // placeholder visible → empty
                else
                    actual = ""; // no observable selection is still an unverified answer
                if (placeholder(actual))
                    actual = "";
                const location = !f.multiple && /\b(location|city)\b/i.test(f.label) ? usCity(expected || "") : "";
                if (expected && actual && !(location && location === usCity(actual)) &&
                    (f.multiple ? !matchesMultiple(expected, actual, f.options) : !matchesOption(expected, actual, f.options)))
                    mismatches.push(f.label);
            }
            else if (f.type === "select") {
                // Native selects expose an internal value that may be an opaque id
                // (for example `US`). Verify the visible selected label instead.
                const select = el;
                const selected = Array.from(select.selectedOptions || []);
                const selectedLabels = selected
                    .map((option) => (option.textContent || option.label || option.value || "").trim())
                    .filter((value) => value && !placeholder(value));
                actual = selectedLabels.join(", ");
                if (expected && actual) {
                    const matched = f.multiple ? matchesMultiple(expected, selectedLabels, f.options) : matchesOption(expected, actual, f.options);
                    if (!matched)
                        mismatches.push(f.label);
                }
            }
            else {
                const rawActual = el.value || "";
                actual = f.type === "date" ? canonicalDate(rawActual) : rawActual;
                // ATS schemas may describe every short-answer field as text even
                // when the live input has stronger semantics (e.g. a masked phone).
                // Use the live native type without guessing from question wording.
                const nativeType = el instanceof HTMLInputElement ? el.type.toLowerCase() : "";
                const comparisonType = ["tel", "url", "number"].includes(nativeType) ? nativeType : f.type;
                if (expected && expected.trim() && norm(actual) && !matchesTypedValue(comparisonType, expected, actual))
                    mismatches.push(f.label);
            }
            const validity = el.validity;
            if (validity && !validity.valid) {
                const reason = validity.rangeUnderflow || validity.rangeOverflow ? "is outside the allowed range" : validity.badInput ? "is not a valid value" : validity.valueMissing ? "is required" : "has an invalid value";
                nativeErrors.push(`${f.label} ${reason}`);
            }
            if (f.type === "checkbox" && expected && expected.trim()) {
                const wantsChecked = ["true", "1", "yes", "on", "checked"].includes(norm(expected));
                const isChecked = norm(actual) === "true";
                if (wantsChecked !== isChecked)
                    mismatches.push(f.label);
                if (f.required && !isChecked)
                    requiredEmpty.push(f.label);
            }
            else if (expected && expected.trim() && !norm(actual))
                mismatches.push(f.label);
            else if (f.required && !norm(actual) && !(expected && expected.trim()))
                requiredEmpty.push(f.label);
        }
        const errSel = '[aria-invalid="true"], [role="alert"], [class*="error" i]:not([class*="clear" i]):not([class*="error-free" i])';
        const valErrors = [...nativeErrors];
        for (const e of queryAll(document, errSel)) {
            const txt = (e.textContent || "").replace(/\s+/g, " ").trim();
            if (txt && txt.length > 2 && txt.length < 160 && e.offsetParent !== null)
                valErrors.push(txt);
        }
        return { mismatches, requiredEmpty, missingControls, valErrors: Array.from(new Set(valErrors)).slice(0, 5), inspectionFailed: false };
    }, { meta, answers, states: usStatesByCode })
        .catch(() => ({ mismatches: [], requiredEmpty: [], missingControls: [], valErrors: [], inspectionFailed: true }));
    const out = [];
    if (res.inspectionFailed)
        out.push({ level: "block", code: "verification-unavailable", message: "DreamHuntr could not verify that the answers landed on the live ATS form. Review the form before continuing." });
    const missingControls = res.missingControls || [];
    if (missingControls.length)
        out.push({ level: "warn", code: "missing-control", fields: missingControls, message: `The live form control could not be found for ${missingControls.slice(0, 4).join(", ")}${missingControls.length > 4 ? "…" : ""}. Open the employer form and complete those fields there.` });
    if (res.mismatches.length)
        out.push({ level: "warn", code: "fill-mismatch", fields: res.mismatches, message: `These answers didn't seem to land on the real form — check them: ${res.mismatches.slice(0, 4).join(", ")}${res.mismatches.length > 4 ? "…" : ""}.` });
    if (res.requiredEmpty.length)
        out.push({ level: "warn", code: "required-empty", fields: res.requiredEmpty, message: `Required and still empty — you'll need to fill ${res.requiredEmpty.length > 1 ? "these" : "this"}: ${res.requiredEmpty.slice(0, 4).join(", ")}${res.requiredEmpty.length > 4 ? "…" : ""}.` });
    for (const v of res.valErrors)
        out.push({ level: "warn", code: "validation", message: `The form flagged: “${v}”.` });
    return out;
}
