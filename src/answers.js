// Turn the options a user tapped into the answers the matcher reads
// (settings.matcher.answers_shape). Generic: every field name comes from
// the questions in the settings file.
//
// For each question:
//   - default_sets are applied first.
//   - Single choice: if the chosen option has `sets`, those fields are set;
//     otherwise the option value is stored under the question's answer field
//     (`answer_field`, or the question id).
//   - Multi choice: the list of chosen values is stored under the answer
//     field, then each chosen option's `sets` are applied. An option whose
//     `sets` writes the question's own answer field ("Prefer not to say") is
//     exclusive: it clears the others.
//   - An "Other" option with `opens` and `store_child_only` stores the
//     sub-choice, never "other".
// Unanswered questions leave their fields null, which the matcher treats as
// "passes" (null_rule).

export const answerField = (q) => q.answer_field ?? q.id;

/** All options of a question, including sub-options opened by "Other". */
export function allOptions(question) {
  return question.options.flatMap((o) => [o, ...(o.opens ?? [])]);
}

/** True when choosing this option should clear the other choices. */
export function isExclusive(question, option) {
  return Boolean(question.multi_select && option.sets && answerField(question) in option.sets);
}

/**
 * Toggle an option in a multi-choice selection, respecting exclusive options.
 * Returns a new list.
 */
export function toggleMulti(question, selected, value) {
  const option = question.options.find((o) => o.value === value);
  if (!option) return selected;
  if (selected.includes(value)) return selected.filter((v) => v !== value);
  if (isExclusive(question, option)) return [value];
  const exclusive = new Set(question.options.filter((o) => isExclusive(question, o)).map((o) => o.value));
  return [...selected.filter((v) => !exclusive.has(v)), value];
}

/** The answers_shape keys, all null: the starting point. */
export function emptyAnswers(settings) {
  return Object.fromEntries(Object.keys(settings.matcher.answers_shape).map((k) => [k, null]));
}

/**
 * Build answers from selections: { [questionId]: value | value[] }.
 * Values are option values (for "Other", the sub-option value).
 */
export function buildAnswers(settings, selections) {
  const answers = emptyAnswers(settings);
  for (const q of settings.questions) {
    if (q.default_sets) Object.assign(answers, q.default_sets);
    const chosen = selections[q.id];
    if (chosen === undefined || chosen === null) continue;
    const options = allOptions(q);
    const field = answerField(q);

    if (q.multi_select) {
      const values = Array.isArray(chosen) ? chosen : [chosen];
      const picked = values.map((v) => options.find((o) => o.value === v)).filter(Boolean);
      answers[field] = picked.filter((o) => !isExclusive(q, o)).map((o) => o.value);
      for (const o of picked) if (o.sets) Object.assign(answers, o.sets);
    } else {
      const o = options.find((x) => x.value === chosen);
      if (!o) continue;
      if (o.sets) Object.assign(answers, o.sets);
      else answers[field] = o.value;
    }
  }
  return answers;
}

/** A question is answered when a single choice is made or a multi list is non-empty. */
export function isAnswered(question, chosen) {
  if (question.multi_select) return Array.isArray(chosen) && chosen.length > 0;
  return chosen !== undefined && chosen !== null;
}
