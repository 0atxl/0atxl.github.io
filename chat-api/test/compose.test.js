import test from 'node:test';
import assert from 'node:assert/strict';
import { startDraft, advanceDraft, cleanSender, rewriteThirdPersonNote } from '../lib/compose.js';
import { matchFastPath } from '../lib/knowledge.js';

test('typed opt-in, message and name lead to a review, never an immediate send', () => {
  const writing = advanceDraft({ step: 'offer' }, 'Yes please!');
  assert.equal(writing.step, 'message');
  const note = advanceDraft(writing, 'Can we talk about Go?');
  assert.equal(note.step, 'name');
  assert.equal(advanceDraft(note, 'send it').step, 'name');
  const review = advanceDraft(note, 'I’m Ana, @ana');
  assert.deepEqual(review, { step: 'confirm', message: 'Can we talk about Go?', sender: 'Ana, @ana' });
  for (const reply of ['yes', 'sure', 'go ahead and send it', 'Yes, please send it!', 'send it to Atul']) {
    assert.deepEqual(advanceDraft(review, reply), { ...review, step: 'send' });
  }
});

test('a complete draft can be edited, reattributed or cancelled by typing', () => {
  const review = startDraft('First draft', 'Sam');
  const edit = advanceDraft(review, 'edit');
  assert.equal(edit.prefill, review.message);
  assert.deepEqual(advanceDraft(edit, 'Revised note'), startDraft('Revised note', 'Sam'));
  assert.deepEqual(advanceDraft(review, 'change it to Thanks!'), startDraft('Thanks!', 'Sam'));
  const rename = advanceDraft(review, 'Change name');
  assert.equal(rename.prefill, 'Sam');
  assert.deepEqual(advanceDraft(rename, 'My name is Ava'), startDraft('First draft', 'Ava'));
  for (const state of [review, edit, rename, { step: 'offer' }]) {
    assert.equal(advanceDraft(state, 'never mind').step, 'cancel');
  }
});

test('ambiguous replies and invalid drafts never authorize delivery', () => {
  const draft = startDraft('Are you available?', 'Sam');
  for (const reply of ['send it?', 'yes but wait', 'not yet', 'don’t send it', 'what about tomorrow?', 'I said send it', '']) {
    assert.notEqual(advanceDraft(draft, reply).step, 'send');
  }
  assert.equal(advanceDraft({ step: 'offer' }, 'What is his stack?').step, 'chat');
  assert.ok(advanceDraft(startDraft(), 'x'.repeat(1001)).error);
  assert.ok(advanceDraft(startDraft('Hello'), 'x'.repeat(161)).error);
});

test('literal notes, conversational starters, and achievements work without a provider', () => {
  assert.equal(matchFastPath('Message Atul: Would you like to chat?').draft, 'Would you like to chat?');
  assert.equal(matchFastPath('Can I leave him a message?').action, 'start_message');
  assert.equal(matchFastPath('I want to send Atul a message').action, 'start_message');
  assert.match(matchFastPath('What are his achievements?').paragraphs[0], /1514/);
  assert.match(matchFastPath('Where do his ideas come from?').paragraphs[0], /online/);
});

test('casual sender cleanup, third-person rewrite, natural revisions, and mid-draft escapes', () => {
  assert.equal(cleanSender('i m arvind'), 'Arvind');
  assert.equal(cleanSender('im arvind, arvind@x.com'), 'Arvind, arvind@x.com');
  assert.equal(cleanSender('my name is McDonald @mcd'), 'McDonald @mcd');

  const third = rewriteThirdPersonNote('tell him that i wanna connect');
  assert.equal(third.wasThirdPerson, true);
  assert.equal(third.rewritten, "Hi Atul, I'd like to connect.");
  assert.ok(!/tell him/i.test(third.rewritten));

  const drafted = advanceDraft(startDraft(), 'tell him that i wanna connect');
  assert.equal(drafted.step, 'name');
  assert.equal(drafted.needsAiDraft, true);
  assert.equal(drafted.message, "Hi Atul, I'd like to connect.");

  const named = advanceDraft(drafted, 'i m arvind');
  assert.deepEqual(named, { step: 'confirm', message: "Hi Atul, I'd like to connect.", sender: 'Arvind' });

  const revised = advanceDraft(named, 'make it more formal');
  assert.equal(revised.step, 'revise');
  assert.equal(revised.sender, 'Arvind');
  assert.equal(revised.instruction, 'make it more formal');

  assert.equal(advanceDraft(startDraft(), "what's his email?").step, 'chat');
  assert.equal(advanceDraft(drafted, "what's his github?").step, 'chat');
  assert.equal(advanceDraft(named, "what's his email?").step, 'chat');
  assert.notEqual(advanceDraft(named, 'send it?').step, 'send');
  assert.notEqual(advanceDraft(named, 'make it shorter?').step, 'send');

  // Inline sender/contact update & compound edits
  const renamed = advanceDraft(named, 'no change the name to puja and my email is puja@2xyc.cn');
  assert.deepEqual(renamed, {
    step: 'confirm',
    message: "Hi Atul, I'd like to connect.",
    sender: 'Puja, puja@2xyc.cn'
  });

  assert.equal(cleanSender('puja, not arvinf'), 'Puja');

  const compound1 = advanceDraft(named, "actually I'm Puja (puja@2xyc.cn) and change 500 to 600");
  assert.equal(compound1.step, 'revise');
  assert.equal(compound1.instruction, "actually I'm Puja (puja@2xyc.cn) and change 500 to 600");

  const compound2 = advanceDraft(named, 'no change the name to puja and make it 600');
  assert.equal(compound2.step, 'revise');

  const priceEdit = advanceDraft(named, 'make it 600 instead');
  assert.equal(priceEdit.step, 'revise');
  assert.equal(priceEdit.sender, 'Arvind');
});
