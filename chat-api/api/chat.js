import { handleChat } from '../lib/handler.js';
import { classifyQuestion, generateWithFailover } from '../lib/providers.js';

export default {
  fetch(request) {
    return handleChat(request, {
      guardQuestion(params) {
        return classifyQuestion(params);
      },
      generateAnswer(params) {
        return generateWithFailover(params);
      }
    });
  }
};
