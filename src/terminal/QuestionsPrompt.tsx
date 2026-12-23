import { useContext, useId, useState, type FormEvent } from 'react';
import type { AuthQuestion } from '../backend';
import { useI18n } from '../i18n/useI18n';
import { Icon } from '../ui/Icon';
import { DelayedRequestContext } from '../ui/Overlay';

type QuestionsPromptProps = {
  server: string;
  name: string;
  instructions: string;
  questions: AuthQuestion[];
  onSubmit: (answers: string[]) => void;
  onCancel: () => void;
};

export const QuestionsPrompt = ({ server, name, instructions, questions, onSubmit, onCancel }: QuestionsPromptProps) => {
  const { messages } = useI18n();
  const isDelayed = useContext(DelayedRequestContext);
  const formId = useId();
  const text = messages.questions;
  const [answers, setAnswers] = useState(() => questions.map(() => ''));
  const serverMessage = [name, instructions].map((part) => part.trim()).filter(Boolean).join(' · ');

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit(answers);
  };

  return (
    <form
      className="prompt"
      aria-labelledby={`${formId}-title`}
      onSubmit={handleSubmit}
    >
      <Icon name="key" size={32} strokeWidth={1.4} />
      <h3 id={`${formId}-title`} className="prompt__title">
        {text.title(server)}
      </h3>
      {serverMessage && <p className="prompt__text">{text.fromServer(serverMessage)}</p>}
      {questions.map((question, index) => {
        const id = `${formId}-question-${index}`;
        return (
          <div className="field" key={id}>
            <label htmlFor={id} className="field__label">
              {question.text.trim() || text.untitled}
            </label>
            <input
              id={id}
              className="input mono"
              type={question.echo ? 'text' : 'password'}
              autoComplete="one-time-code"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              data-answer-focus={index === 0 || undefined}
              value={answers[index]}
              onChange={(event) =>
                setAnswers((current) => current.map((answer, position) => (position === index ? event.target.value : answer)))
              }
            />
          </div>
        );
      })}
      <div className="prompt__actions">
        <button type="button" className="button button--secondary" aria-disabled={isDelayed || undefined} onClick={onCancel}>
          {text.cancel}
        </button>
        <button type="submit" className="button button--primary" aria-disabled={isDelayed || undefined}>
          {text.submit}
        </button>
      </div>
    </form>
  );
};
