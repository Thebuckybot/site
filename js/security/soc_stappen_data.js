// Data for the Steps view of the rule builder (B5). Words only, no logic.
//
// What does NOT live here: fields, operators, parameter lists and select options. They come from
// registry v2, and a condition without a sentence below is shown with the generic sentence
// "<field> <operator> <value>" built from the registry (see soc_stappen.js), so no condition is ever
// hidden from Steps just because nobody wrote a sentence for it.

/**
 * Sentences per condition type. ONE template per type: `{name}` is an input for that parameter and `{choice}` is the
 * in-sentence choice between the positive form (`yes`) and the negative form (`no`). Choosing the negative form sets
 * the same NOT on the condition as the NOT button in Rows, so the tree does not change. A type without an entry here
 * gets the generic sentence "<field> <operator> <value>" and the NOT button (see soc_stappen.js).
 */
export const SENTENCES = {
  content_contains: { text: "The message {choice} any of the words {keywords}", yes: "contains", no: "contains none of" },
  content_matches_regex: { text: "The message {choice} the pattern {pattern}", yes: "matches", no: "does not match" },
  contains_link: { text: "The message {choice} a link", yes: "contains", no: "does not contain" },
  has_attachment: { text: "The message {choice} an attachment", yes: "has", no: "does not have" },
  caps_percentage_greater: { text: "{choice} {percentage} % of the message is capital letters", yes: "At least", no: "Less than" },
  mentions_greater_equal: { text: "The message has {choice} {count} mentions", yes: "at least", no: "fewer than" },
  duplicate_message: { text: "The user {choice} the same text {limit} times within {seconds} seconds", yes: "sent", no: "did not send" },
  rate_limit: { text: "{choice} {limit} events within {seconds} seconds, counted per {scope}", yes: "More than", no: "No more than" },
  account_age_less_than: { text: "The account is {choice} than {days} days", yes: "younger", no: "not younger" },
  user_has_role: { text: "The user {choice} the role {role_id}", yes: "has", no: "does not have" },
  user_is_bot: { text: "The user {choice} a bot", yes: "is", no: "is not" },
  user_in_global_blacklist: { text: "The user {choice} on the global blacklist", yes: "is", no: "is not" },
  role_permission_added: { text: "The role {choice} the permissions {permissions}", yes: "just gained one of", no: "did not just gain any of" },
  role_has_permission: { text: "The role {choice} the permissions {permissions}", yes: "has one of", no: "has none of" },
};

/**
 * The building-block cards of "What should this rule look for?". A card is a choice that adds one condition of
 * `type`. It is available when registry v2 has that type for the chosen event; otherwise it is shown grey with
 * "coming later" (the three picture cards, until the registry carries the picture conditions).
 * `any: true` puts the condition in the "at least one of these" group.
 */
export const CARDS = [
  { id: "scam-image", type: "image_text_matches", title: "Scam text in an image", text: "Reads the text in pictures (OCR) and looks for scam phrases" },
  { id: "qr-link", type: "image_qr_domain", title: "QR code with a link", text: "Opens QR codes and checks the domain" },
  { id: "known-scam", type: "image_matches_known", title: "Known scam picture", text: "Matches pictures Bucky already knows" },
  { id: "young-account", type: "account_age_less_than", title: "Risky account", text: "A new account", any: true },
  { id: "link", type: "contains_link", title: "Link in the message", text: "Any link in the message", any: true },
  { id: "flood", type: "rate_limit", title: "Too many messages", text: "Flooding: many events in a short time" },
];

/** The ticks of "At least one of these is true (ANY)": a tick adds this condition to the group, untick removes it. `not` is the form a tick adds; the label is the same sentence as the row below (soc_stappen.js: sentenceText). */
export const ANY_OPTIONS = [
  { id: "young", type: "account_age_less_than", not: false },
  { id: "link", type: "contains_link", not: false },
  { id: "norole", type: "user_has_role", not: true },
];

export const STEPS = [
  { id: "when", name: "When", sub: "What it watches", next: "pick conditions" },
  { id: "if", name: "If", sub: "What to look for", next: "choose actions" },
  { id: "then", name: "Then", sub: "What to do", next: "test it" },
  { id: "test", name: "Test", sub: "See it work", next: "review and save" },
  { id: "review", name: "Review", sub: "Save", next: "" },
];
