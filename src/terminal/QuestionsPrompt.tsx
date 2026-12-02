import { useState, type FormEvent } from 'react';
import type { AuthQuestion } from '../backend';
import { useI18n } from '../i18n/useI18n';
import { Icon } from '../ui/Icon';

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
      aria-labelledby="questions-title"
      onSubmit={handleSubmit}
      onKeyDown={(event) => event.key === 'Escape' && onCancel()}
    >
      <div className="prompt__icon">
        <Icon name="key" size={18} />
      </div>
      <h3 id="questions-title" className="prompt__title">
        {text.title(server)}
      </h3>
      {serverMessage && <p className="prompt__text">{text.fromServer(serverMessage)}</p>}
      {questions.map((question, index) => {
        const id = `auth-question-${index}`;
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
              autoFocus={index === 0}
              value={answers[index]}
              onChange={(event) =>
                setAnswers((current) => current.map((answer, position) => (position === index ? event.target.value : answer)))
              }
            />
          </div>
        );
      })}
      <div className="prompt__actions">
        <button type="button" className="button button--ghost" onClick={onCancel}>
          {text.cancel}
        </button>
        <button type="submit" className="button button--primary">
          {text.submit}
        </button>
      </div>
    </form>
  );
};
