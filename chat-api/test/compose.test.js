import test from 'node:test';
import assert from 'node:assert/strict';
import { startDraft, advanceDraft } from '../lib/compose.js';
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
