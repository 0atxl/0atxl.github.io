// Only a visitor's reply to a visible, complete draft can authorize delivery.
// Draft text and sender details stay out of the assistant's follow-up history.
const cancel = /^(?:please )?(?:cancel(?: it| the message)?|stop|never ?mind|exit|quit|forget it|discard(?: it)?|do not send(?: it)?|don't send(?: it)?|no(?: thanks)?|nope|nah|not now|n)$/;
const accept = /^(?:y|yes|yeah|yep|yup|sure|ok|okay|please|go ahead|do it|let's do it)(?: please)?$/;
const send = /^(?:(?:yes|yeah|yep|sure|okay|ok|looks good) )?(?:please )?(?:go ahead(?: and)? )?(?:send|deliver|forward)(?: it| this| that| (?:the )?(?:message|note|draft))?(?: to (?:atul|him))?(?: now)?(?: please)?$/;
const edit = /^(?:edit|change|rewrite|revise)(?: (?:the |my )?(?:draft|message|note|it|this))?$/;
const portfolioQuestion = /^(?:wait[, ]+)?(?:what(?:'s| is| are)|where(?:'s| is| are)|who is|show me|tell me about|list|does atul|has atul|is atul)\b.*(?:\b(?:atul|his|him|trialsync|faintly|0xbin|timelines|morning|clawforge|frost|apsis|stickies|subpoena|door|email|github|linkedin|leetcode|codeforces|codechef|oracle|stack|skills|projects|resume|cgpa|parul)\b)/i;
const reviseCue = /^(?:(?:can you|could you|please) )?(?:make (?:it|the (?:note|message|draft))|add |mention |also (?:add|mention|say|include)|include |say |sound |rewrite |shorten\b|shorter\b|longer\b|more formal\b|more casual\b|warmer\b|friendlier\b|politer\b|concise\b|fix (?:the|my|it))/i;
const inlineSenderUpdate = /^(?:(?:no|nah|nope|wait|actually|sorry|oops)[,!\s]+)?(?:(?:can|could) you\s+)?(?:please\s+)?(?:change|edit|update|set|fix|make)\s+(?:my\s+|the\s+)?(?:name|sender|contact|email)(?:\s+and\s+(?:my\s+)?(?:email|contact|handle))?\s+(?:to|as|is|:)\s+([\s\S]+)$/i;
const alsoEditsMessage = /\band\s+(?:change|make|edit|update|say|mention|add|rewrite)\b/i;
const inlineMessageReplacement = /^(?:(?:no|nah|nope|wait|actually|sorry|oops)[,!\s]+)?(?:(?:can you|could you|please) )?(?:change|edit|replace|update|make)(?: (?:the |my )?(?:message|draft|it|that))?(?: to| with|:)\s+([\s\S]+)/i;
const ambiguousConfirm = /^(?:(?:yes|yeah|yep|sure|ok|okay|send|not yet|wait|hold on|maybe|hmm|i said send)\b)/i;

export function cleanSender(raw) {
  let cleaned = String(raw ?? '').trim();
  cleaned = cleaned.replace(
    /^(?:(?:hi|hey|hello)[,!\s]+)?(?:my name is|name is|i am|i['’]m|i\s+m|im|this is|from|it['’]s|its|call me)\s+/i,
    ''
  );
  cleaned = cleaned.replace(
    /\s*(?:,?\s*and\s+|,\s*)(?:my\s+)?(?:email|e-mail|mail|handle|contact)(?:\s+is|\s*:)?\s+/gi,
    ', '
  );
  cleaned = cleaned.replace(/,?\s+not\s+[^,]+$/i, '');
  cleaned = cleaned.replace(/\s+here[.!]?$/i, '').trim();
  if (!cleaned) return '';

  return cleaned
    .split(/(\s+|[,/|()]+)/)
    .map((part) => {
      if (!part || /^[\s,/|()]+$/.test(part)) return part;
      if (part.includes('@') || /^https?:/i.test(part) || part.includes('.')) return part;
      if (/[A-Z]/.test(part)) return part;
      return part.charAt(0).toUpperCase() + part.slice(1);
    })
    .join('')
    .trim();
}

export function rewriteThirdPersonNote(raw) {
  const text = String(raw ?? '').trim();
  const tellMatch = text.match(
    /^(?:(?:hi|hey|please)[,!\s]+)?(?:(?:can|could|would) you\s+)?(?:please\s+)?(?:tell|let|message|dm|text)\s+(?:atul|him)\s+(?:know\s+)?(?:that\s+)?([\s\S]+)$/i
  );
  const askMatch = !tellMatch && text.match(
    /^(?:(?:hi|hey|please)[,!\s]+)?(?:(?:can|could|would) you\s+)?(?:please\s+)?ask\s+(?:atul|him)\s+(if|whether|about)\s+([\s\S]+)$/i
  );
  if (!tellMatch && !askMatch) {
    return { rewritten: text, wasThirdPerson: false };
  }

  let body = tellMatch
    ? tellMatch[1].trim()
    : (askMatch[1].toLowerCase() === 'about'
        ? `I wanted to ask about ${askMatch[2].trim()}`
        : `I wanted to ask if ${askMatch[2].trim()}`);

  body = body
    .replace(/\bi\s+wanna\b/gi, "I'd like to")
    .replace(/\bwanna\b/gi, 'want to')
    .replace(/\bi\s+gotta\b/gi, 'I need to')
    .replace(/\bi\s+m\b/gi, "I'm")
    .replace(/\bim\b/gi, "I'm")
    .replace(/\bi['’]m\b/gi, "I'm")
    .replace(/\bi['’]d\b/gi, "I'd")
    .replace(/\bi['’]ll\b/gi, "I'll")
    .replace(/\bi['’]ve\b/gi, "I've")
    .replace(/(^|[\s(])i(?=[\s.,!?;:)]|$)/g, '$1I')
    .replace(/\bwith\s+him\b/gi, 'with you')
    .replace(/\bto\s+him\b/gi, 'to you')
    .replace(/\bfor\s+him\b/gi, 'for you')
    .replace(/\babout\s+his\b/gi, 'about your')
    .replace(/\bhis\s+(work|project|projects|repo|repos|code|portfolio|resume|experience)\b/gi, 'your $1')
    .replace(/\s+/g, ' ')
    .trim();

  if (!body || body.length < 2) {
    return { rewritten: text, wasThirdPerson: false };
  }

  if (!/^hi\b|^hey\b|^hello\b/i.test(body)) {
    body = `Hi Atul, ${body}`;
  }
  if (!/[.!?]$/.test(body)) {
    body += askMatch ? '?' : '.';
  }
  return { rewritten: body, wasThirdPerson: true };
}

export function startDraft(message = '', sender = '') {
  const step = !message ? 'message' : !sender ? 'name' : 'confirm';
  return { step, message, sender };
}

export function advanceDraft(state, input) {
  const text = input.trim();
  const command = text.toLowerCase().replaceAll('’', "'").replace(/[,.!]+/g, ' ').replace(/\s+/g, ' ').trim();
  const { step, message, sender } = state;
  if (cancel.test(command)) return { step: 'cancel' };

  if (step === 'offer') {
    return accept.test(command) || send.test(command) || /^(?:message (?:atul|him)|send a message)$/.test(command)
      ? startDraft() : { step: 'chat' };
  }

  if (step === 'message') {
    if (portfolioQuestion.test(text)) return { step: 'chat' };
    if (text.length < 2 || text.length > 1000) return { ...state, error: 'Write a message of 2 to 1,000 characters.' };
    const { rewritten, wasThirdPerson } = rewriteThirdPersonNote(text);
    return {
      ...startDraft(rewritten, sender),
      ...(wasThirdPerson ? { needsAiDraft: true, rawRequest: text } : {})
    };
  }

  if (edit.test(command)) return { ...startDraft('', sender), prefill: message };

  const senderMatch = text.match(inlineSenderUpdate);
  if (senderMatch && !alsoEditsMessage.test(senderMatch[1])) {
    const updatedSender = cleanSender(senderMatch[1]);
    if (updatedSender && updatedSender.length <= 160 && !/[?\n]/.test(updatedSender)) {
      return startDraft(message, updatedSender);
    }
  }

  if (!senderMatch) {
    const replacement = text.match(inlineMessageReplacement);
    if (replacement) {
      if (replacement[1].length < 2) return { ...state, error: 'Please include the full replacement message.' };
      return startDraft(replacement[1], sender);
    }
  }

  if (/^(?:change|edit) (?:my |the )?(?:name|sender|contact)$/.test(command)) {
    return { ...startDraft(message), prefill: sender };
  }
  if (step === 'name') {
    if (portfolioQuestion.test(text)) return { step: 'chat' };
    const name = cleanSender(text);
    if (accept.test(command) || send.test(command) || !name || name.length > 160 || /[?\n]/.test(name)) {
      return { ...state, error: 'What name or handle should I put on the note? You can also type “cancel”.' };
    }
    return startDraft(message, name);
  }
  if (step === 'confirm') {
    if (message && sender && (accept.test(command) || send.test(command))) {
      return { ...state, step: 'send' };
    }
    if (portfolioQuestion.test(text)) return { step: 'chat' };
    const wordCount = command ? command.split(' ').length : 0;
    const isUnsafeOrShort = text.endsWith('?') || ambiguousConfirm.test(command) || (wordCount < 3 && !reviseCue.test(text));
    if (!isUnsafeOrShort && (reviseCue.test(text) || wordCount >= 3)) {
      return { step: 'revise', message, sender, instruction: text };
    }
  }
  return { ...state, error: 'Nothing sent. Reply “send it”, “edit”, “change name” or “cancel”.' };
}
