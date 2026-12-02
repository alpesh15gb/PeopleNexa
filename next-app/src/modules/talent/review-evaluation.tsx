import type { Prisma } from "@prisma/client";
import type { ReactNode } from "react";
import { Input, Textbox } from "./ui";

const ratingDescriptions = ["Improvement needed", "Developing", "Meets expectations", "Exceeds expectations", "Outstanding"];

function answerAt(answers: Prisma.JsonValue | undefined, index: number): { score: number | ""; comment: string } {
  const result = Array.isArray(answers) ? answers[index] : undefined;
  if (!result || typeof result !== "object" || Array.isArray(result)) return { score: "", comment: "" };
  return { score: typeof result.score === "number" ? result.score : "", comment: typeof result.comment === "string" ? result.comment : "" };
}

export function ReviewEvaluationForm({ action, questions, answers, revision, fields }: {
  action: (form: FormData) => Promise<void>;
  questions: string[];
  answers?: Prisma.JsonValue;
  revision?: Date;
  fields?: ReactNode;
}) {
  return <details>
    <summary>Write evaluation</summary>
    <form action={action}>
      {fields}
      <input type="hidden" name="previous revision" value={revision?.toISOString() ?? ""} />
      <p className="muted">{ratingDescriptions.map((description, index) => `${index + 1} ${description}`).join(" · ")}</p>
      <div className="page-stack">{questions.map((question, index) => {
        const answer = answerAt(answers, index);
        return <fieldset key={index} className="field">
          <legend>{question}</legend>
          <div className="form-grid">
            <Input name={`score ${index + 1}`} label="Score (1–5)" type="number" min={1} max={5} value={answer.score} required={false} />
            <Textbox name={`comment ${index + 1}`} label="Comment" maxLength={1500} value={answer.comment} required={false} />
          </div>
        </fieldset>;
      })}</div>
      <div className="form-actions">
        <button className="button button-secondary" type="submit" name="response action" value="DRAFT">Save draft</button>
        <button className="button button-primary" type="submit" name="response action" value="SUBMIT">Submit evaluation</button>
      </div>
    </form>
  </details>;
}

export function ReviewEvaluationAnswers({ title, questions, answers }: { title: string; questions: string[]; answers: Prisma.JsonValue }) {
  return <div>
    <h3>{title}</h3>
    <ul className="activity-list">{questions.map((question, index) => {
      const answer = answerAt(answers, index);
      const rating = answer.score === "" ? undefined : ratingDescriptions[answer.score - 1];
      return <li key={index}><div><strong>{question}</strong><p>{answer.comment}</p></div>
        <span>{answer.score || "—"} / 5{rating && <small className="cell-meta">{rating}</small>}</span>
      </li>;
    })}</ul>
  </div>;
}
