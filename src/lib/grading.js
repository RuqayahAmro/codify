function gradeQuiz(questionRows, submittedAnswers, passingScore) {
  const questions = new Map();
  for (const row of questionRows) {
    const id = Number(row.id);
    if (!questions.has(id)) {
      questions.set(id, {
        id,
        points: Number(row.points),
        correctOptionId: null,
        optionIds: new Set()
      });
    }
    const question = questions.get(id);
    question.optionIds.add(Number(row.option_id));
    if (row.is_correct) question.correctOptionId = Number(row.option_id);
  }

  const submitted = new Map();
  for (const answer of submittedAnswers) {
    const questionId = Number(answer.question_id);
    const question = questions.get(questionId);
    if (!question) throw Object.assign(new Error('Answer contains a question that does not belong to this quiz'), { statusCode: 400 });
    if (submitted.has(questionId)) throw Object.assign(new Error('Each question may be answered only once'), { statusCode: 400 });

    let selectedOptionId = null;
    if (answer.selected_option_id != null) {
      selectedOptionId = Number(answer.selected_option_id);
      if (!Number.isSafeInteger(selectedOptionId) || !question.optionIds.has(selectedOptionId)) {
        throw Object.assign(new Error('Selected option does not belong to the submitted question'), { statusCode: 400 });
      }
    }
    submitted.set(questionId, selectedOptionId);
  }

  let score = 0;
  let totalPoints = 0;
  const answers = [];
  for (const question of questions.values()) {
    totalPoints += question.points;
    const selectedOptionId = submitted.has(question.id) ? submitted.get(question.id) : null;
    const isCorrect = selectedOptionId !== null && selectedOptionId === question.correctOptionId;
    const awardedPoints = isCorrect ? question.points : 0;
    score += awardedPoints;
    answers.push({
      question_id: question.id,
      selected_option_id: selectedOptionId,
      is_correct: isCorrect,
      awarded_points: awardedPoints
    });
  }

  const percentage = totalPoints > 0 ? Math.round((score / totalPoints) * 10000) / 100 : 0;
  return {
    score,
    total_points: totalPoints,
    percentage,
    passed: percentage >= Number(passingScore),
    answers
  };
}

module.exports = { gradeQuiz };
