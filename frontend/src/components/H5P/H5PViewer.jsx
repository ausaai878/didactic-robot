import { useState } from 'react';
import api from '../../services/api';
import toast from 'react-hot-toast';

// ── Multiple Choice Renderer ──────────────────────────────────────────────────
function MultiChoiceRenderer({ content, onComplete }) {
  const params = content.content_json?.params || content.content_json || {};
  const question = params.question || 'Question';
  const answers = params.answers || [];
  const behaviour = params.behaviour || {};

  const [selected, setSelected] = useState([]);
  const [submitted, setSubmitted] = useState(false);
  const [showSolution, setShowSolution] = useState(false);

  const isSingle = behaviour.singlePoint !== false;

  const toggle = (idx) => {
    if (submitted) return;
    if (isSingle) {
      setSelected([idx]);
    } else {
      setSelected(prev => prev.includes(idx) ? prev.filter(i => i !== idx) : [...prev, idx]);
    }
  };

  const handleSubmit = async () => {
    if (selected.length === 0) return toast.error('Please select an answer');
    setSubmitted(true);
    const correctIndexes = answers.map((a, i) => a.correct ? i : -1).filter(i => i >= 0);
    const isCorrect = correctIndexes.every(i => selected.includes(i)) && selected.every(i => correctIndexes.includes(i));
    const score = isCorrect ? 1 : 0;
    try {
      await api.post(`/h5p/${content.id}/result`, { score, max_score: 1, result_data: { selected, correct: isCorrect } });
    } catch (_) {}
    onComplete && onComplete({ contentId: content.id, score, correct: isCorrect });
  };

  const handleRetry = () => {
    setSelected([]);
    setSubmitted(false);
    setShowSolution(false);
  };

  const correctIndexes = answers.map((a, i) => a.correct ? i : -1).filter(i => i >= 0);
  const isCorrect = submitted && correctIndexes.every(i => selected.includes(i)) && selected.every(i => correctIndexes.includes(i));

  return (
    <div className="space-y-4">
      <div className="text-base font-bold text-gray-800 leading-relaxed" dangerouslySetInnerHTML={{ __html: question }} />
      <div className="space-y-2">
        {answers.map((answer, idx) => {
          let bg = 'bg-white border-gray-200 hover:border-gray-400';
          if (submitted || showSolution) {
            if (answer.correct) bg = 'bg-green-50 border-green-400';
            else if (selected.includes(idx) && !answer.correct) bg = 'bg-red-50 border-red-400';
          } else if (selected.includes(idx)) {
            bg = 'bg-blue-50 border-blue-400';
          }
          return (
            <button key={idx} onClick={() => toggle(idx)}
              className={`w-full text-left px-4 py-3 rounded-xl border-2 transition-all flex items-center gap-3 ${bg} ${submitted ? 'cursor-default' : 'cursor-pointer'}`}>
              <span className={`w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 text-xs font-bold ${
                selected.includes(idx) ? 'bg-blue-600 border-blue-600 text-white' : 'border-gray-300'
              }`}>
                {selected.includes(idx) ? '✓' : String.fromCharCode(65 + idx)}
              </span>
              <span className="text-sm" dangerouslySetInnerHTML={{ __html: answer.text }} />
              {(submitted || showSolution) && answer.correct && <span className="ml-auto text-green-600 font-bold text-xs">✓ Correct</span>}
            </button>
          );
        })}
      </div>

      {!submitted ? (
        <button onClick={handleSubmit}
          className="w-full py-3 bg-gray-800 text-white rounded-xl font-bold text-sm hover:bg-gray-700 transition-all">
          Check Answer
        </button>
      ) : (
        <div className="space-y-3">
          <div className={`p-4 rounded-xl text-center font-bold ${isCorrect ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
            {isCorrect ? '🎉 Correct! Well done!' : '❌ Incorrect. Try again!'}
          </div>
          <div className="flex gap-2">
            {behaviour.enableRetry !== false && (
              <button onClick={handleRetry}
                className="flex-1 py-2 bg-gray-100 text-gray-700 rounded-xl font-bold text-sm hover:bg-gray-200">
                Try Again
              </button>
            )}
            {behaviour.enableSolutionsButton !== false && !showSolution && (
              <button onClick={() => setShowSolution(true)}
                className="flex-1 py-2 bg-blue-50 text-blue-700 rounded-xl font-bold text-sm hover:bg-blue-100">
                Show Solution
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ── True/False Renderer ───────────────────────────────────────────────────────
function TrueFalseRenderer({ content, onComplete }) {
  const params = content.content_json?.params || content.content_json || {};
  const question = params.question || params.statement || 'True or False?';
  const correct = params.correct === 'true' || params.correct === true;

  const [selected, setSelected] = useState(null);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (answer) => {
    setSelected(answer);
    setSubmitted(true);
    const isCorrect = answer === correct;
    try {
      await api.post(`/h5p/${content.id}/result`, { score: isCorrect ? 1 : 0, max_score: 1 });
    } catch (_) {}
    onComplete && onComplete({ contentId: content.id, score: isCorrect ? 1 : 0 });
  };

  const isCorrect = submitted && selected === correct;

  return (
    <div className="space-y-4">
      <div className="text-base font-bold text-gray-800 leading-relaxed" dangerouslySetInnerHTML={{ __html: question }} />
      <div className="grid grid-cols-2 gap-3">
        {[true, false].map(val => {
          let bg = 'bg-white border-gray-200 hover:border-gray-400';
          if (submitted) {
            if (val === correct) bg = 'bg-green-50 border-green-400';
            else if (selected === val) bg = 'bg-red-50 border-red-400';
          } else if (selected === val) bg = 'bg-blue-50 border-blue-400';
          return (
            <button key={String(val)} onClick={() => !submitted && handleSubmit(val)}
              className={`py-4 rounded-xl border-2 font-bold text-lg transition-all ${bg} ${submitted ? 'cursor-default' : 'cursor-pointer'}`}>
              {val ? '✅ True' : '❌ False'}
            </button>
          );
        })}
      </div>
      {submitted && (
        <div className={`p-4 rounded-xl text-center font-bold ${isCorrect ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
          {isCorrect ? '🎉 Correct!' : `❌ Incorrect. The answer is ${correct ? 'True' : 'False'}.`}
        </div>
      )}
    </div>
  );
}

// ── Fill in the Blanks Renderer ───────────────────────────────────────────────
function FillBlanksRenderer({ content, onComplete }) {
  const params = content.content_json?.params || content.content_json || {};
  const questions = params.questions || [];
  const [answers, setAnswers] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const [results, setResults] = useState({});

  const handleSubmit = async () => {
    const newResults = {};
    let correct = 0;
    questions.forEach((q, qi) => {
      const blanks = (q.match(/\*([^*]+)\*/g) || []).map(b => b.replace(/\*/g, '').toLowerCase());
      blanks.forEach((blank, bi) => {
        const key = `${qi}-${bi}`;
        const isCorrect = (answers[key] || '').toLowerCase().trim() === blank;
        newResults[key] = isCorrect;
        if (isCorrect) correct++;
      });
    });
    setResults(newResults);
    setSubmitted(true);
    const score = correct / Math.max(Object.keys(newResults).length, 1);
    try {
      await api.post(`/h5p/${content.id}/result`, { score, max_score: 1 });
    } catch (_) {}
    onComplete && onComplete({ contentId: content.id, score });
  };

  return (
    <div className="space-y-4">
      {questions.map((q, qi) => {
        let blankIdx = 0;
        const parts = q.split(/\*([^*]+)\*/);
        return (
          <div key={qi} className="text-sm leading-loose">
            {parts.map((part, pi) => {
              if (pi % 2 === 0) return <span key={pi}>{part}</span>;
              const bi = blankIdx++;
              const key = `${qi}-${bi}`;
              return (
                <input key={pi} type="text" value={answers[key] || ''}
                  onChange={e => setAnswers({ ...answers, [key]: e.target.value })}
                  disabled={submitted}
                  className={`inline-block mx-1 px-2 py-0.5 border-b-2 text-sm font-bold outline-none w-24 text-center ${
                    submitted ? (results[key] ? 'border-green-500 text-green-700' : 'border-red-500 text-red-700') : 'border-gray-400'
                  }`}
                  placeholder="___" />
              );
            })}
          </div>
        );
      })}
      {!submitted ? (
        <button onClick={handleSubmit}
          className="w-full py-3 bg-gray-800 text-white rounded-xl font-bold text-sm hover:bg-gray-700">
          Check Answers
        </button>
      ) : (
        <div className="p-4 rounded-xl bg-blue-50 text-blue-700 text-center font-bold">
          {Object.values(results).filter(Boolean).length} / {Object.keys(results).length} correct
        </div>
      )}
    </div>
  );
}

// ── Dialog Cards Renderer ─────────────────────────────────────────────────────
function DialogCardsRenderer({ content }) {
  const params = content.content_json?.params || content.content_json || {};
  const cards = params.dialogs || params.cards || [];
  const [idx, setIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);

  if (cards.length === 0) return <p className="text-gray-400 text-center py-8">No cards available</p>;
  const card = cards[idx];

  return (
    <div className="space-y-4">
      <div className="text-xs text-gray-400 text-center">{idx + 1} / {cards.length}</div>
      <div onClick={() => setFlipped(!flipped)}
        className="min-h-40 p-8 rounded-2xl border-2 border-gray-200 cursor-pointer hover:border-gray-400 transition-all flex items-center justify-center text-center">
        <div>
          <p className="text-xs text-gray-400 mb-2">{flipped ? 'Answer' : 'Question'}</p>
          <p className="text-lg font-bold">{flipped ? (card.answer || card.back) : (card.text || card.front)}</p>
          <p className="text-xs text-gray-300 mt-4">Click to flip</p>
        </div>
      </div>
      <div className="flex gap-3">
        <button onClick={() => { setIdx(Math.max(0, idx - 1)); setFlipped(false); }}
          disabled={idx === 0}
          className="flex-1 py-2 bg-gray-100 text-gray-700 rounded-xl font-bold text-sm disabled:opacity-40">
          ← Previous
        </button>
        <button onClick={() => { setIdx(Math.min(cards.length - 1, idx + 1)); setFlipped(false); }}
          disabled={idx === cards.length - 1}
          className="flex-1 py-2 bg-gray-800 text-white rounded-xl font-bold text-sm disabled:opacity-40">
          Next →
        </button>
      </div>
    </div>
  );
}

// ── Question Set Renderer (multiple questions) ────────────────────────────────
function QuestionSetRenderer({ content, params, onComplete }) {
  const questions = params.questions || [];
  const [qIdx, setQIdx] = useState(0);
  const [answers, setAnswers] = useState({}); // { qIdx: selectedAnswerIdx }
  const [submitted, setSubmitted] = useState(false);
  const [score, setScore] = useState(0);

  const handleAnswer = (qIndex, answerIdx) => {
    if (submitted) return;
    setAnswers(prev => ({ ...prev, [qIndex]: answerIdx }));
  };

  const handleSubmit = async () => {
    let correct = 0;
    questions.forEach((q, qi) => {
      const qParams = q.params || q;
      const qAnswers = qParams.answers || [];
      const selected = answers[qi];
      if (selected !== undefined && qAnswers[selected]?.correct) correct++;
    });
    const finalScore = questions.length > 0 ? correct / questions.length : 0;
    setScore(correct);
    setSubmitted(true);
    try {
      await api.post(`/h5p/${content.id}/result`, { score: finalScore, max_score: 1, result_data: { answers, correct } });
    } catch (_) {}
    onComplete && onComplete({ contentId: content.id, score: finalScore });
  };

  const currentQ = questions[qIdx];
  const qParams = currentQ?.params || currentQ || {};
  const qAnswers = qParams.answers || [];
  const question = qParams.question || qParams.text || `Question ${qIdx + 1}`;
  const allAnswered = questions.every((_, qi) => answers[qi] !== undefined);

  if (submitted) {
    return (
      <div className="space-y-4">
        <div className="p-6 rounded-2xl bg-gradient-to-br from-blue-50 to-purple-50 text-center">
          <div className="text-5xl mb-3">{score === questions.length ? '🏆' : score >= questions.length / 2 ? '👍' : '📚'}</div>
          <h3 className="text-2xl font-black mb-1">{score} / {questions.length}</h3>
          <p className="text-sm text-gray-500">{Math.round((score / questions.length) * 100)}% correct</p>
        </div>
        <div className="space-y-3">
          {questions.map((q, qi) => {
            const qp = q.params || q;
            const qas = qp.answers || [];
            const selected = answers[qi];
            const isCorrect = selected !== undefined && qas[selected]?.correct;
            return (
              <div key={qi} className={`p-3 rounded-xl border-2 ${isCorrect ? 'border-green-300 bg-green-50' : 'border-red-300 bg-red-50'}`}>
                <p className="text-xs font-bold mb-1">{isCorrect ? '✓' : '✗'} Q{qi + 1}: <span dangerouslySetInnerHTML={{ __html: qp.question || qp.text || '' }} /></p>
                {!isCorrect && selected !== undefined && (
                  <p className="text-xs text-red-600">Your answer: {qas[selected]?.text}</p>
                )}
                {!isCorrect && (
                  <p className="text-xs text-green-600">Correct: {qas.find(a => a.correct)?.text}</p>
                )}
              </div>
            );
          })}
        </div>
        <button onClick={() => { setAnswers({}); setSubmitted(false); setQIdx(0); }}
          className="w-full py-3 bg-gray-800 text-white rounded-xl font-bold text-sm hover:bg-gray-700">
          Try Again
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-gray-100 p-6 shadow-sm">
        <div className="mb-5">
          <div className="flex items-center gap-2 mb-1">
            <h2 className="text-lg font-black">{content.title}</h2>
            <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full font-bold">Quiz</span>
          </div>
          {content.description && <p className="text-sm text-gray-500">{content.description}</p>}
        </div>

        {/* Progress */}
        <div className="flex items-center gap-3 mb-5">
          <div className="flex-1 h-2 bg-gray-100 rounded-full overflow-hidden">
            <div className="h-full bg-gray-800 rounded-full transition-all"
              style={{ width: `${((qIdx + 1) / questions.length) * 100}%` }} />
          </div>
          <span className="text-xs font-bold text-gray-500 shrink-0">{qIdx + 1} / {questions.length}</span>
        </div>

        {/* Question tabs */}
        <div className="flex gap-1 flex-wrap mb-5">
          {questions.map((_, qi) => (
            <button key={qi} onClick={() => setQIdx(qi)}
              className={`w-8 h-8 rounded-full text-xs font-bold transition-all ${
                qi === qIdx ? 'bg-gray-800 text-white' :
                answers[qi] !== undefined ? 'bg-green-100 text-green-700' :
                'bg-gray-100 text-gray-500 hover:bg-gray-200'
              }`}>
              {qi + 1}
            </button>
          ))}
        </div>

        {/* Current question */}
        <div className="text-base font-bold text-gray-800 leading-relaxed mb-4"
          dangerouslySetInnerHTML={{ __html: question }} />

        <div className="space-y-2">
          {qAnswers.map((answer, ai) => {
            const isSelected = answers[qIdx] === ai;
            return (
              <button key={ai} onClick={() => handleAnswer(qIdx, ai)}
                className={`w-full text-left px-4 py-3 rounded-xl border-2 transition-all flex items-center gap-3 ${
                  isSelected ? 'bg-blue-50 border-blue-400' : 'bg-white border-gray-200 hover:border-gray-400'
                }`}>
                <span className={`w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 text-xs font-bold ${
                  isSelected ? 'bg-blue-600 border-blue-600 text-white' : 'border-gray-300'
                }`}>
                  {isSelected ? '✓' : String.fromCharCode(65 + ai)}
                </span>
                <span className="text-sm" dangerouslySetInnerHTML={{ __html: answer.text }} />
              </button>
            );
          })}
        </div>

        {/* Navigation */}
        <div className="flex gap-3 mt-5">
          <button onClick={() => setQIdx(Math.max(0, qIdx - 1))} disabled={qIdx === 0}
            className="flex-1 py-2 bg-gray-100 text-gray-700 rounded-xl font-bold text-sm disabled:opacity-40 hover:bg-gray-200">
            ← Previous
          </button>
          {qIdx < questions.length - 1 ? (
            <button onClick={() => setQIdx(qIdx + 1)}
              className="flex-1 py-2 bg-gray-800 text-white rounded-xl font-bold text-sm hover:bg-gray-700">
              Next →
            </button>
          ) : (
            <button onClick={handleSubmit} disabled={!allAnswered}
              className="flex-1 py-2 bg-green-600 text-white rounded-xl font-bold text-sm hover:bg-green-700 disabled:opacity-40">
              Submit Quiz
            </button>
          )}
        </div>
        {!allAnswered && qIdx === questions.length - 1 && (
          <p className="text-xs text-amber-600 text-center mt-2">Please answer all questions before submitting</p>
        )}
      </div>
    </div>
  );
}

// ── Essay Renderer ────────────────────────────────────────────────────────────
function EssayRenderer({ content, onComplete }) {
  const params = content.content_json?.params || content.content_json || {};
  // H5P.Essay stores the task description in params.taskDescription
  const taskDescription = params.taskDescription || params.question || params.description || 'Write your answer below.';
  const placeholder = params.placeholderText || 'Enter your answer here…';
  const keywords = params.keywords || []; // [{ keyword, alternatives, forgiveMistakes, caseSensitive }]
  const behaviour = params.behaviour || {};
  const minWords = behaviour.minWordCount || 0;
  const maxWords = behaviour.maxWordCount || 0;
  const enableFeedback = behaviour.enableFeedback !== false;

  const [text, setText] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const wordCount = text.trim() === '' ? 0 : text.trim().split(/\s+/).length;

  const handleSubmit = async () => {
    if (text.trim().length === 0) { toast.error('Please write something before submitting'); return; }
    if (minWords > 0 && wordCount < minWords) { toast.error(`Please write at least ${minWords} words`); return; }

    // Score: check how many keywords appear in the essay (case-insensitive by default)
    let matched = 0;
    const lowerText = text.toLowerCase();
    keywords.forEach(kw => {
      const terms = [kw.keyword, ...(kw.alternatives || [])].filter(Boolean);
      const found = terms.some(t => {
        const needle = kw.caseSensitive ? t : t.toLowerCase();
        const haystack = kw.caseSensitive ? text : lowerText;
        return haystack.includes(needle);
      });
      if (found) matched++;
    });

    const score = keywords.length > 0 ? matched / keywords.length : 1;
    let fb = null;
    if (enableFeedback && keywords.length > 0) {
      if (score >= 0.8) fb = { type: 'success', msg: `Great answer! You covered ${matched} of ${keywords.length} key points.` };
      else if (score >= 0.4) fb = { type: 'partial', msg: `Good effort. You covered ${matched} of ${keywords.length} key points.` };
      else fb = { type: 'weak', msg: `Try to include more key concepts. You covered ${matched} of ${keywords.length} key points.` };
    } else {
      fb = { type: 'success', msg: 'Your answer has been submitted.' };
    }

    setFeedback(fb);
    setSubmitted(true);
    try {
      await api.post(`/h5p/${content.id}/result`, {
        score, max_score: 1,
        result_data: { text, wordCount, matched, total: keywords.length }
      });
    } catch (_) {}
    onComplete && onComplete({ contentId: content.id, score });
  };

  const handleRetry = () => { setText(''); setSubmitted(false); setFeedback(null); };

  const wordCountColor = minWords > 0 && wordCount < minWords ? 'text-red-500' :
    maxWords > 0 && wordCount > maxWords ? 'text-red-500' : 'text-gray-400';

  return (
    <div className="space-y-4">
      <div className="text-base font-bold text-gray-800 leading-relaxed"
        dangerouslySetInnerHTML={{ __html: taskDescription }} />

      <div className="relative">
        <textarea
          value={text}
          onChange={e => setText(e.target.value)}
          disabled={submitted}
          rows={6}
          placeholder={placeholder}
          className={`w-full px-4 py-3 rounded-xl border-2 text-sm resize-y transition-all outline-none
            ${submitted ? 'bg-gray-50 border-gray-200 text-gray-600' : 'border-gray-200 focus:border-gray-400 bg-white'}`}
        />
        <div className={`absolute bottom-2 right-3 text-xs font-bold ${wordCountColor}`}>
          {wordCount} word{wordCount !== 1 ? 's' : ''}
          {minWords > 0 && ` (min ${minWords})`}
          {maxWords > 0 && ` (max ${maxWords})`}
        </div>
      </div>

      {feedback && (
        <div className={`p-4 rounded-xl font-bold text-sm ${
          feedback.type === 'success' ? 'bg-green-50 border border-green-200 text-green-700' :
          feedback.type === 'partial' ? 'bg-amber-50 border border-amber-200 text-amber-700' :
          'bg-red-50 border border-red-200 text-red-700'
        }`}>
          {feedback.type === 'success' ? '✅' : feedback.type === 'partial' ? '📝' : '💡'} {feedback.msg}
        </div>
      )}

      {!submitted ? (
        <button onClick={handleSubmit}
          className="w-full py-3 bg-gray-800 text-white rounded-xl font-bold text-sm hover:bg-gray-700 transition-all">
          Submit Essay
        </button>
      ) : (
        <button onClick={handleRetry}
          className="w-full py-3 bg-gray-100 text-gray-700 rounded-xl font-bold text-sm hover:bg-gray-200 transition-all">
          Write Again
        </button>
      )}
    </div>
  );
}

// ── Guess The Answer Renderer ─────────────────────────────────────────────────
function GuessTheAnswerRenderer({ content, onComplete }) {
  const params = content.content_json?.params || content.content_json || {};
  // H5P.GuessTheAnswer: params.question (the image/media + question text), params.answer
  const question = params.question || params.taskDescription || params.text || 'What is the answer?';
  const correctAnswer = params.answer || params.correctAnswer || '';
  const imageUrl = params.image?.path || params.media?.params?.file?.path || null;
  const behaviour = params.behaviour || {};
  const caseSensitive = behaviour.caseSensitive || false;

  const [guess, setGuess] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [checked, setChecked] = useState(false);
  const [isCorrect, setIsCorrect] = useState(false);

  const normalise = s => caseSensitive ? s.trim() : s.trim().toLowerCase();

  const handleCheck = async () => {
    if (guess.trim() === '') { toast.error('Please enter your guess'); return; }
    const correct = normalise(guess) === normalise(correctAnswer);
    setIsCorrect(correct);
    setChecked(true);
    try {
      await api.post(`/h5p/${content.id}/result`, {
        score: correct ? 1 : 0, max_score: 1,
        result_data: { guess, correctAnswer, correct }
      });
    } catch (_) {}
    onComplete && onComplete({ contentId: content.id, score: correct ? 1 : 0 });
  };

  const handleReveal = async () => {
    setRevealed(true);
    if (!checked) {
      try {
        await api.post(`/h5p/${content.id}/result`, { score: 0, max_score: 1, result_data: { revealed: true } });
      } catch (_) {}
      onComplete && onComplete({ contentId: content.id, score: 0 });
    }
  };

  const handleRetry = () => { setGuess(''); setChecked(false); setRevealed(false); setIsCorrect(false); };

  return (
    <div className="space-y-4">
      {imageUrl && (
        <div className="rounded-xl overflow-hidden border border-gray-200">
          <img src={imageUrl} alt="Question" className="w-full object-contain max-h-64" />
        </div>
      )}

      <div className="text-base font-bold text-gray-800 leading-relaxed"
        dangerouslySetInnerHTML={{ __html: question }} />

      {!revealed && !checked && (
        <div className="flex gap-2">
          <input
            type="text"
            value={guess}
            onChange={e => setGuess(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleCheck()}
            placeholder="Type your answer…"
            className="flex-1 px-4 py-3 rounded-xl border-2 border-gray-200 focus:border-gray-400 text-sm outline-none"
          />
          <button onClick={handleCheck}
            className="px-5 py-3 bg-gray-800 text-white rounded-xl font-bold text-sm hover:bg-gray-700 transition-all shrink-0">
            Check
          </button>
        </div>
      )}

      {checked && !revealed && (
        <div className="space-y-3">
          <div className={`p-4 rounded-xl font-bold text-sm text-center ${
            isCorrect ? 'bg-green-50 border border-green-200 text-green-700' : 'bg-red-50 border border-red-200 text-red-700'
          }`}>
            {isCorrect ? '🎉 Correct! Well done!' : `❌ Not quite. Your answer: "${guess}"`}
          </div>
          {!isCorrect && (
            <button onClick={handleReveal}
              className="w-full py-2.5 bg-blue-50 text-blue-700 rounded-xl font-bold text-sm hover:bg-blue-100 transition-all border border-blue-200">
              👁 Show Answer
            </button>
          )}
          <button onClick={handleRetry}
            className="w-full py-2.5 bg-gray-100 text-gray-700 rounded-xl font-bold text-sm hover:bg-gray-200 transition-all">
            Try Again
          </button>
        </div>
      )}

      {revealed && (
        <div className="space-y-3">
          <div className="p-4 rounded-xl bg-blue-50 border border-blue-200">
            <p className="text-xs font-bold text-blue-500 uppercase tracking-wide mb-1">Answer</p>
            <p className="text-lg font-black text-blue-800">{correctAnswer}</p>
          </div>
          <button onClick={handleRetry}
            className="w-full py-2.5 bg-gray-100 text-gray-700 rounded-xl font-bold text-sm hover:bg-gray-200 transition-all">
            Try Again
          </button>
        </div>
      )}
    </div>
  );
}

// ── Advanced Fill in the Blanks (Cloze) Renderer ─────────────────────────────
// Handles H5P.AdvancedBlanks — supports both short-answer and multichoice sub-questions
// Blank syntax: *answer* for short answer, *answer:option1:option2:option3* for dropdown
function AdvancedBlanksRenderer({ content, onComplete }) {
  const params = content.content_json?.params || content.content_json || {};
  // H5P.AdvancedBlanks stores questions as an array of text segments
  const questions = params.questions || params.text
    ? (params.questions || [{ text: params.text }])
    : [];
  const behaviour = params.behaviour || {};
  const caseSensitive = behaviour.caseSensitive || false;
  const enableRetry = behaviour.enableRetry !== false;
  const showSolutionsButton = behaviour.showSolutionsButton !== false;

  // Parse a question text into segments: { type: 'text'|'blank'|'dropdown', value, options?, correct }
  const parseQuestion = (text) => {
    const segments = [];
    const regex = /\*([^*]+)\*/g;
    let lastIdx = 0;
    let match;
    while ((match = regex.exec(text)) !== null) {
      if (match.index > lastIdx) segments.push({ type: 'text', value: text.slice(lastIdx, match.index) });
      const inner = match[1];
      const parts = inner.split(':');
      if (parts.length > 1) {
        // dropdown: first part is correct answer, rest are distractors
        const correct = parts[0].trim();
        const options = parts.slice(1).map(p => p.trim());
        // shuffle options + correct together
        const allOptions = [correct, ...options].sort(() => Math.random() - 0.5);
        segments.push({ type: 'dropdown', correct, options: allOptions });
      } else {
        segments.push({ type: 'blank', correct: inner.trim() });
      }
      lastIdx = match.index + match[0].length;
    }
    if (lastIdx < text.length) segments.push({ type: 'text', value: text.slice(lastIdx) });
    return segments;
  };

  const parsedQuestions = questions.map(q => parseQuestion(q.text || q));

  // answers[qi][si] = user input string
  const initAnswers = () => parsedQuestions.map(segs =>
    segs.map(s => (s.type === 'blank' || s.type === 'dropdown') ? '' : null)
  );

  const [answers, setAnswers] = useState(initAnswers);
  const [submitted, setSubmitted] = useState(false);
  const [showSolution, setShowSolution] = useState(false);
  const [results, setResults] = useState(null); // same shape as answers but boolean

  const setAnswer = (qi, si, val) => {
    setAnswers(prev => {
      const next = prev.map(r => [...r]);
      next[qi][si] = val;
      return next;
    });
  };

  const normalise = s => caseSensitive ? s.trim() : s.trim().toLowerCase();

  const handleSubmit = async () => {
    let correct = 0, total = 0;
    const res = parsedQuestions.map((segs, qi) =>
      segs.map((seg, si) => {
        if (seg.type !== 'blank' && seg.type !== 'dropdown') return null;
        total++;
        const isOk = normalise(answers[qi][si] || '') === normalise(seg.correct);
        if (isOk) correct++;
        return isOk;
      })
    );
    setResults(res);
    setSubmitted(true);
    const score = total > 0 ? correct / total : 1;
    try {
      await api.post(`/h5p/${content.id}/result`, {
        score, max_score: 1,
        result_data: { answers, correct, total }
      });
    } catch (_) {}
    onComplete && onComplete({ contentId: content.id, score });
  };

  const handleRetry = () => {
    setAnswers(initAnswers());
    setSubmitted(false);
    setShowSolution(false);
    setResults(null);
  };

  // Count totals for score display
  const totalBlanks = parsedQuestions.reduce((acc, segs) =>
    acc + segs.filter(s => s.type === 'blank' || s.type === 'dropdown').length, 0);
  const correctCount = results
    ? results.reduce((acc, row) => acc + row.filter(v => v === true).length, 0)
    : 0;

  return (
    <div className="space-y-5">
      {parsedQuestions.map((segs, qi) => (
        <div key={qi} className="text-sm leading-[2.4rem]">
          {segs.map((seg, si) => {
            if (seg.type === 'text') {
              return <span key={si} dangerouslySetInnerHTML={{ __html: seg.value }} />;
            }

            const userVal = answers[qi][si] || '';
            const isOk = results ? results[qi][si] : null;
            const showCorrect = showSolution || (submitted && isOk === false);

            if (seg.type === 'dropdown') {
              return (
                <span key={si} className="inline-block mx-1 align-middle">
                  <select
                    value={userVal}
                    onChange={e => setAnswer(qi, si, e.target.value)}
                    disabled={submitted}
                    className={`px-2 py-0.5 rounded-lg border-2 text-sm font-bold outline-none transition-all bg-white
                      ${submitted
                        ? isOk ? 'border-green-400 text-green-700 bg-green-50'
                               : 'border-red-400 text-red-700 bg-red-50'
                        : 'border-gray-300 focus:border-gray-500'}`}
                  >
                    <option value="">Choose…</option>
                    {seg.options.map((opt, oi) => (
                      <option key={oi} value={opt}>{opt}</option>
                    ))}
                  </select>
                  {showCorrect && isOk === false && (
                    <span className="ml-1 text-xs text-green-600 font-bold">→ {seg.correct}</span>
                  )}
                </span>
              );
            }

            // type === 'blank' — short answer input
            return (
              <span key={si} className="inline-block mx-1 align-middle">
                <input
                  type="text"
                  value={userVal}
                  onChange={e => setAnswer(qi, si, e.target.value)}
                  disabled={submitted}
                  placeholder="___"
                  className={`px-2 py-0.5 border-b-2 text-sm font-bold outline-none text-center transition-all bg-transparent
                    ${submitted
                      ? isOk ? 'border-green-500 text-green-700'
                             : 'border-red-500 text-red-700'
                      : 'border-gray-400 focus:border-gray-700'}
                  `}
                  style={{ width: `${Math.max(4, (seg.correct.length + 2))}ch` }}
                />
                {showCorrect && isOk === false && (
                  <span className="ml-1 text-xs text-green-600 font-bold">({seg.correct})</span>
                )}
              </span>
            );
          })}
        </div>
      ))}

      {submitted && results && (
        <div className={`p-4 rounded-xl text-center font-bold text-sm ${
          correctCount === totalBlanks ? 'bg-green-50 border border-green-200 text-green-700' :
          correctCount >= totalBlanks / 2 ? 'bg-amber-50 border border-amber-200 text-amber-700' :
          'bg-red-50 border border-red-200 text-red-700'
        }`}>
          {correctCount === totalBlanks ? '🎉 Perfect!' : `${correctCount} / ${totalBlanks} correct`}
        </div>
      )}

      {!submitted ? (
        <button onClick={handleSubmit}
          className="w-full py-3 bg-gray-800 text-white rounded-xl font-bold text-sm hover:bg-gray-700 transition-all">
          Check Answers
        </button>
      ) : (
        <div className="flex gap-2">
          {enableRetry && (
            <button onClick={handleRetry}
              className="flex-1 py-2.5 bg-gray-100 text-gray-700 rounded-xl font-bold text-sm hover:bg-gray-200 transition-all">
              Try Again
            </button>
          )}
          {showSolutionsButton && !showSolution && (
            <button onClick={() => setShowSolution(true)}
              className="flex-1 py-2.5 bg-blue-50 text-blue-700 rounded-xl font-bold text-sm hover:bg-blue-100 transition-all border border-blue-200">
              Show Solution
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ── Generic JSON Viewer ───────────────────────────────────────────────────────
function GenericRenderer({ content }) {
  return (
    <div className="space-y-3">
      <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-sm text-amber-700">
        <p className="font-bold mb-1">Content Type: {content.library_name || 'Unknown'}</p>
        <p className="text-xs">This content type is stored and will be rendered when the H5P runtime is available.</p>
      </div>
      {content.content_json && (
        <details className="text-xs">
          <summary className="cursor-pointer text-gray-400 hover:text-gray-600 font-bold">View Content JSON</summary>
          <pre className="mt-2 p-3 bg-gray-50 rounded-lg overflow-auto text-xs text-gray-600 max-h-48">
            {JSON.stringify(content.content_json, null, 2)}
          </pre>
        </details>
      )}
    </div>
  );
}

// ── Main H5P Viewer ───────────────────────────────────────────────────────────
export default function H5PViewer({ content, onComplete }) {
  if (!content) return null;

  const library = content.library_name || content.content_json?.library || '';
  const params = content.content_json?.params || content.content_json || {};

  // Handle QuestionSet (multiple questions)
  if (library.includes('QuestionSet') || params.questions?.length > 0) {
    return <QuestionSetRenderer content={content} params={params} onComplete={onComplete} />;
  }

  const renderContent = () => {
    if (library.includes('MultiChoice') || library.includes('SingleChoice')) {
      return <MultiChoiceRenderer content={content} onComplete={onComplete} />;
    }
    if (library.includes('TrueFalse')) {
      return <TrueFalseRenderer content={content} onComplete={onComplete} />;
    }
    if (library.includes('AdvancedBlanks') || library.includes('AdvancedFill')) {
      return <AdvancedBlanksRenderer content={content} onComplete={onComplete} />;
    }
    if (library.includes('Blanks') || library.includes('FillIn')) {
      return <FillBlanksRenderer content={content} onComplete={onComplete} />;
    }
    if (library.includes('Dialogcards') || library.includes('Flashcard')) {
      return <DialogCardsRenderer content={content} />;
    }
    if (library.includes('Essay')) {
      return <EssayRenderer content={content} onComplete={onComplete} />;
    }
    if (library.includes('GuessTheAnswer') || library.includes('Guess')) {
      return <GuessTheAnswerRenderer content={content} onComplete={onComplete} />;
    }
    return <GenericRenderer content={content} />;
  };

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-6 shadow-sm">
      <div className="mb-5">
        <div className="flex items-center gap-2 mb-1">
          <h2 className="text-lg font-black">{content.title}</h2>
          {content.is_quiz && <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full font-bold">Quiz</span>}
          {content.is_lesson && <span className="text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded-full font-bold">Lesson</span>}
        </div>
        {content.description && <p className="text-sm text-gray-500">{content.description}</p>}
      </div>
      {renderContent()}
    </div>
  );
}
