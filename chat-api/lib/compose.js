// Only a visitor's reply to a visible, complete draft can authorize delivery.
// Draft text and sender details stay out of the assistant's follow-up history.
const cancel = /^(?:please )?(?:cancel(?: it| the message)?|stop|never ?mind|exit|quit|forget it|discard(?: it)?|do not send(?: it)?|don't send(?: it)?|no(?: thanks)?|nope|nah|not now|n)$/;
const accept = /^(?:y|yes|yep|yeah|yup|sure|ok|okay|please|go ahead|do it|let's do it)(?: please)?$/;
const send = /^(?:(?:yes|yeah|yep|sure|okay|ok|looks good) )?(?:please )?(?:go ahead(?: and)? )?(?:send|deliver|forward)(?: it| this| that| (?:the )?(?:message|note|draft))?(?: to (?:atul|him))?(?: now)?(?: please)?$/;
const edit = /^(?:edit|change|rewrite|revise)(?: (?:the |my )?(?:draft|message|note|it|this))?$/;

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
    if (text.length < 2 || text.length > 1000) return { ...state, error: 'Write a message of 2 to 1,000 characters.' };
    return startDraft(text, sender);
  }

  if (edit.test(command)) return { ...startDraft('', sender), prefill: message };
  const replacement = text.match(/^(?:(?:can you|please) )?(?:change|edit|replace|update|make)(?: (?:the |my )?(?:message|draft|it|that))?(?: to| with|:)\s+([\s\S]+)/i);
  if (replacement) {
    if (replacement[1].length < 2) return { ...state, error: 'Please include the full replacement message.' };
    return startDraft(replacement[1], sender);
  }
  if (/^(?:change|edit) (?:my |the )?(?:name|sender|contact)$/.test(command)) {
    return { ...startDraft(message), prefill: sender };
  }
  if (step === 'name') {
    const name = text.replace(/^(?:my name is|i am|i['’]m|this is|from|it['’]s)\s+/i, '').trim();
    if (accept.test(command) || send.test(command) || !name || name.length > 160 || /[?\n]/.test(name)) {
      return { ...state, error: 'What name or handle should I put on the note? You can also type “cancel”.' };
    }
    return startDraft(message, name);
  }
  if (step === 'confirm' && message && sender && (accept.test(command) || send.test(command))) {
    return { ...state, step: 'send' };
  }
  return { ...state, error: 'Nothing sent. Reply “send it”, “edit”, “change name” or “cancel”.' };
}
