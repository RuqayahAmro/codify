const test = require('node:test');
const assert = require('node:assert/strict');
const { gradeQuiz } = require('../src/lib/grading');

const questions = [
  { id: 1, points: 2, option_id: 11, is_correct: 1 },
  { id: 1, points: 2, option_id: 12, is_correct: 0 },
  { id: 2, points: 1, option_id: 21, is_correct: 0 },
  { id: 2, points: 1, option_id: 22, is_correct: 1 }
];

test('grades correct and incorrect selections using server answer keys', () => {
  const result = gradeQuiz([
    ...questions
  ], [
    { question_id: 1, selected_option_id: 11 },
    { question_id: 2, selected_option_id: 21 }
  ], 70);

  assert.equal(result.score, 2);
  assert.equal(result.total_points, 3);
  assert.equal(result.percentage, 66.67);
  assert.equal(result.passed, false);
  assert.deepEqual(result.answers.map(answer => answer.is_correct), [true, false]);
});

test('treats omitted answers as incorrect and calculates zero total safely', () => {
  const result = gradeQuiz(questions, [], 50);
  assert.equal(result.score, 0);
  assert.equal(result.percentage, 0);
  assert.equal(result.passed, false);
  assert.equal(result.answers.length, 2);
});

test('rejects unknown questions, foreign options, and duplicate answers', () => {
  assert.throws(() => gradeQuiz(questions, [{ question_id: 99, selected_option_id: 11 }], 50), { statusCode: 400 });
  assert.throws(() => gradeQuiz(questions, [{ question_id: 1, selected_option_id: 22 }], 50), { statusCode: 400 });
  assert.throws(() => gradeQuiz(questions, [
    { question_id: 1, selected_option_id: 11 },
    { question_id: 1, selected_option_id: 12 }
  ], 50), { statusCode: 400 });
});
